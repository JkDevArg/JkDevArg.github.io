---
title: "Del emulador a AWS real: tu primer laboratorio de detección con Terraform"
description: "GuardDuty, EventBridge, SNS y una EC2 de blanco: un laboratorio de detección en tu cuenta de AWS que se levanta y destruye con Terraform, y sus trampas."
date: 2026-12-29
cloud: aws
tags: [AWS, GuardDuty, Detección, Terraform, Blue Team, Laboratorio]
draft: true
---

En [Prueba tu detección en local](/blog/probar-deteccion-en-local/) cerramos con una advertencia: el emulador te deja probar **la regla**, pero el camino completo —que la nube emita el evento, que llegue a algún lado y que alguien reciba la alerta— solo se valida en una cuenta real. Esta nota es ese siguiente paso: un laboratorio mínimo de detección en AWS que **te manda un correo cuando algo pasa**, que se levanta con `terraform apply` y desaparece con `terraform destroy`.

> Todo esto se hace en **tu propia cuenta personal** de AWS, con datos sintéticos. Las capturas son de una ejecución real, con los IDs, IPs y correos reemplazados por los de documentación (`123456789012`, `203.0.113.0/24`, `example.test`); algunos comandos los ejecuté desde PowerShell y aquí aparecen en bash. Las técnicas ofensivas que vienen en las siguientes notas se practican solo en recursos propios o con autorización.

## Qué vamos a montar

![Arquitectura del laboratorio: GuardDuty detecta, EventBridge filtra, SNS manda el correo; una EC2 t3.micro hace de blanco, sin SSH y solo accesible desde tu IP](../../assets/blog/lab-deteccion-aws-real/arquitectura.png)
*Lo mínimo para ver detección real: un detector gestionado, una tubería de notificación y un blanco controlado.*

| Pieza | Para qué | Notas |
|---|---|---|
| **GuardDuty** | Detector gestionado: C2, minería, uso raro de credenciales, fuerza bruta | 30 días de prueba gratis por región |
| **EventBridge** | Recoge cada hallazgo de GuardDuty | Los eventos de servicios AWS en el bus por defecto no se cobran |
| **SNS** | Convierte el hallazgo en un correo | Los primeros 1 000 correos al mes son gratis |
| **EC2 `t3.micro`** | El blanco: una app PHP mínima | Sin SSH: se entra por **SSM**. **IMDSv2** obligatorio |
| **Security group** | Puerto de la app abierto **solo a tu IP** | Nada expuesto a todo Internet |

Nada de NAT Gateway, Elastic IP, WAF ni Inspector: todo eso cobra y no hace falta para empezar.

## Antes de tocar nada: el presupuesto

Lo primero en cualquier cuenta de práctica es la red de seguridad de [AWS Budgets](/blog/aws-budgets-guia/). Yo puse dos presupuestos mensuales, de 5 y 10 USD, con alertas al 50/80/100 % real y al 100 % proyectado. No frenan el gasto, pero te enteras.

## Trampa 1: tu perfil `default` puede no ser AWS

En mi máquina, `aws configure list` mostraba credenciales y una región… que **no era de AWS**: el perfil `default` apuntaba a un almacenamiento compatible con S3 de otro proveedor, con su propio `endpoint_url`. Si Terraform hubiera usado ese perfil, habría fallado en el mejor caso.

La solución es simple: **un perfil propio para el laboratorio** y fijarlo en el proveedor.

```bash
aws configure --profile lab
aws sts get-caller-identity --profile lab
```

![Salida de aws sts get-caller-identity con el perfil lab: usuario IAM lab-admin en la cuenta 123456789012](../../assets/blog/lab-deteccion-aws-real/01-identidad.png)
*Un usuario IAM dedicado (nunca la cuenta root) y un perfil con nombre propio.*

```hcl
provider "aws" {
  region  = var.region
  profile = var.perfil_aws # "lab": nunca el default
}
```

## La pieza clave: hallazgo → correo

El corazón del laboratorio son cuatro recursos. GuardDuty no necesita configuración (detecta solo); lo que haces tú es **llevar sus hallazgos a algún sitio**:

```hcl
resource "aws_guardduty_detector" "main" {
  enable = true
}

resource "aws_sns_topic" "alertas" {
  name = "lab-deteccion-hallazgos"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alertas.arn
  protocol  = "email"
  endpoint  = var.email_alertas # confirma el correo o no llega nada
}

resource "aws_cloudwatch_event_rule" "guardduty" {
  name = "lab-deteccion-guardduty-findings"
  event_pattern = jsonencode({
    source        = ["aws.guardduty"]
    "detail-type" = ["GuardDuty Finding"]
  })
}
```

Más el `aws_cloudwatch_event_target` que apunta la regla al tema SNS y la política del tema que deja publicar a `events.amazonaws.com`. Ojo con ese patrón tan abierto: **manda todos los hallazgos**, incluidos los de prueba. En [Pedí 3 hallazgos de prueba y me llegaron 382 correos](/blog/guardduty-hallazgos-de-muestra/) cuento por qué conviene filtrarlo desde el día uno.

## El blanco: una EC2 que no se deja entrar por SSH

```hcl
resource "aws_instance" "lab" {
  ami                    = data.aws_ami.al2023.id
  instance_type          = var.instance_type # t3.micro
  vpc_security_group_ids = [aws_security_group.lab.id]
  iam_instance_profile   = aws_iam_instance_profile.lab.name # AmazonSSMManagedInstanceCore

  user_data                   = templatefile("${path.module}/user_data.sh", { puerto_http = 8080 })
  user_data_replace_on_change = true

  metadata_options {
    http_tokens = "required" # IMDSv2
  }
}
```

Tres decisiones que valen para cualquier servidor, no solo para el laboratorio:

- **Sin puerto 22.** Entras con `aws ssm start-session`; no hay llaves SSH que perder ni puerto que escanear.
- **IMDSv2 obligatorio.** Corta el robo clásico de credenciales vía SSRF contra el servicio de metadatos.
- **Security group a tu IP `/32`.** La app vulnerable de las siguientes notas no la ve nadie más.

## Trampa 2: «elegible para free tier» no significa «gratis para ti»

El piloto original usaba `t2.micro`, el free tier «de toda la vida». Antes de aplicar, pregunté a la API qué tipos son elegibles en `us-west-2`:

```bash
aws ec2 describe-instance-types --profile lab --region us-west-2 \
  --filters Name=free-tier-eligible,Values=true \
  --query "InstanceTypes[].InstanceType" --output text
```

![Salida: la lista de tipos elegibles incluye t3.micro, t3.small, t4g.micro y otros, pero no t2.micro](../../assets/blog/lab-deteccion-aws-real/02-free-tier.png)
*`t2.micro` ya no aparece; `t3.micro` sí.*

Cambié a `t3.micro`… y aun así, más tarde descubrí que **mi cuenta no tenía free tier**: ese filtro dice qué tipos *podrían* entrar en el free tier, no si **tu cuenta** lo tiene. Lo cuento con números en [Cuánto cuesta de verdad un laboratorio de seguridad en AWS](/blog/cuanto-cuesta-lab-aws/).

## Aplicar, y mirar el plan antes

```bash
terraform init
terraform plan -out=piloto.tfplan
terraform apply piloto.tfplan
```

![Resumen del terraform plan: 11 recursos por crear, ninguno por cambiar ni destruir](../../assets/blog/lab-deteccion-aws-real/03-plan.png)
*11 recursos. Si el plan dice algo que no esperas, para ahí: es gratis mirar.*

Después del `apply`, **confirma la suscripción de SNS** (llega un correo con un enlace). Sin ese clic, la tubería está montada pero no entrega nada.

## Trampa 3: `user_data` corre una sola vez

La verificación de punta a punta me dio una sorpresa:

![Prueba de rutas: la raíz responde 200 pero /health y /login devuelven 404](../../assets/blog/lab-deteccion-aws-real/04-rutas-404.png)
*La app respondía en `/`, pero `/login` y `/health` daban 404.*

Apache solo servía `index.php` en la raíz; las otras rutas nunca llegaban al PHP. La corrección es una línea (`FallbackResource /index.php`), pero hay un detalle: **`user_data` solo se ejecuta en el primer arranque**. Cambiar el script no arregla la instancia que ya existe. Por eso el recurso lleva `user_data_replace_on_change = true`: si el script cambia, Terraform recrea la instancia (o lo fuerzas con `terraform apply -replace=aws_instance.lab`).

![Tras recrear la instancia: /health responde 200 y un login con contraseña mala responde 401](../../assets/blog/lab-deteccion-aws-real/05-rutas-ok.png)
*Con la instancia nueva: `/health` 200 y el login malo 401, como debe ser.*

## Apagar al terminar

```bash
terraform destroy
```

Un comando y no queda nada cobrando. Es la diferencia entre un laboratorio de centavos y una sorpresa a fin de mes.

## Lista para llevarte

- [ ] Presupuesto con alertas **antes** de crear nada.
- [ ] Perfil propio para el laboratorio, fijado en el proveedor de Terraform.
- [ ] GuardDuty → EventBridge → SNS, y la suscripción **confirmada**.
- [ ] EC2 sin SSH (SSM), con IMDSv2 y el puerto abierto solo a tu IP.
- [ ] Comprobado el free tier de **tu** cuenta, no solo la etiqueta del tipo de instancia.
- [ ] `terraform destroy` al terminar cada sesión.

## Cierre

Con esto ya tienes la mitad que el emulador no te daba: una nube real que detecta y te avisa. En las siguientes notas lo ponemos a prueba —qué pasa si alguien consigue ejecutar comandos en esa EC2— y hacemos las cuentas de cuánto cuesta tenerlo.
