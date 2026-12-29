---
title: "Cuánto cuesta de verdad un laboratorio de seguridad en AWS (y cómo saberlo sin pagar por mirar)"
description: "Centavos por sesión si lo apagas, dólares si lo olvidas: cómo calcular el costo por hora, la trampa del free tier y cómo ver tu gasto sin pagar por mirar."
date: 2026-12-30
cloud: aws
tags: [AWS, FinOps, Costos, Billing, Laboratorio, GuardDuty]
draft: true
---

Cuando monté [mi primer laboratorio de detección en AWS](/blog/lab-deteccion-aws-real/) me hicieron la pregunta obvia: «¿si lo levanto me cuesta 3 dólares?». La respuesta corta es **no**: AWS cobra **por hora encendida**, y un laboratorio que levantas, usas y destruyes cuesta **centavos por sesión**. La respuesta larga tiene una trampa que me pilló a mí: creer que tenía free tier cuando no lo tenía.

> Precios aproximados de `us-west-2` a diciembre de 2026, solo como orden de magnitud. AWS cambia precios y condiciones: confírmalos en la página de precios de cada servicio. Todo en una cuenta personal; IDs de documentación en las capturas.

## La idea clave: se paga por hora, no por mes

Los precios suelen publicarse «al mes», y eso confunde. Casi todo lo que usa un laboratorio se cobra **por hora (o por segundo) mientras existe**. Si lo destruyes, deja de contar.

| Componente | Encendido | Sesión de 3 h | Olvidado un mes |
|---|---|---|---|
| EC2 `t3.micro` (si **no** tienes free tier) | ~0,0104 USD/h | ~0,03 USD | ~7,6 USD |
| IP pública IPv4 | ~0,005 USD/h | ~0,015 USD | ~3,6 USD |
| Disco EBS gp3 de 8 GB | ~0,0009 USD/h | ~0,003 USD | ~0,64 USD |
| GuardDuty (primeros 30 días) | 0 | 0 | 0 |
| GuardDuty Runtime Monitoring (después del trial, 2 vCPU) | ~0,004 USD/h | ~0,01 USD | ~3 USD |
| EventBridge (eventos de servicios AWS), SNS (≤1 000 correos) | 0 | 0 | 0 |
| **Orden de magnitud** | | **~0,05 USD** | **~15 USD** |

La diferencia entre la columna del medio y la de la derecha no es técnica: es **acordarte de destruirlo**.

```bash
terraform apply    # al empezar
terraform destroy  # al terminar, siempre
```

## Tres letras pequeñas que conviene conocer

- **El trial de GuardDuty cuenta desde la primera vez que lo activas en esa región, y no se reinicia** porque lo destruyas y lo vuelvas a crear. Pasados los 30 días, cada sesión paga su parte.
- **Runtime Monitoring se cobra por vCPU**, no por instancia. Una `t3.micro` tiene 2 vCPU.
- **La IPv4 pública se cobra aparte** desde 2024, esté o no la instancia haciendo algo.

## La trampa: «elegible para free tier» no es «gratis para ti»

Antes de aplicar comprobé qué tipos de instancia son elegibles para el free tier y elegí `t3.micro`. Pero esa marca es **del tipo de instancia**, no de tu cuenta. Lo que importa es si **tu cuenta** tiene free tier, y eso se pregunta aparte:

```bash
aws freetier get-account-plan-state --region us-east-1 --profile lab
aws freetier get-free-tier-usage   --region us-east-1 --profile lab
```

![Salida de get-account-plan-state: plan PAID, activo, con 0 USD de créditos restantes; y get-free-tier-usage devuelve una lista vacía](../../assets/blog/cuanto-cuesta-lab-aws/01-plan-cuenta.png)
*Plan de pago, sin créditos y sin uso de free tier: en esta cuenta la EC2 se cobra desde la primera hora.*

En mi caso: **plan de pago, 0 USD de créditos y ningún uso de free tier**. La EC2 «elegible» se cobraba igual. No es grave —son centavos por hora—, pero es justo el tipo de suposición que convierte un laboratorio olvidado en una factura. Las cuentas nuevas tienen un plan con créditos y las antiguas tenían 12 meses de free tier; **míralo en tu cuenta antes de hacer cuentas**. En la consola está en **Billing and Cost Management → Free Tier**.

## Cómo consultar tu gasto (sin pagar por mirar)

Hay varias formas de saber cuánto llevas gastado. No todas son gratis.

### 1. AWS Budgets: lo que ya tienes configurado

Si seguiste la [guía de AWS Budgets](/blog/aws-budgets-guia/), tu presupuesto ya calcula el gasto real y el proyectado del mes. Puedes leerlo desde la terminal:

```bash
aws budgets describe-budget --profile lab \
  --account-id 123456789012 --budget-name lab-mensual-5usd \
  --query "Budget.{limite:BudgetLimit.Amount,real:CalculatedSpend.ActualSpend.Amount,proyectado:CalculatedSpend.ForecastedSpend.Amount,actualizado:LastUpdatedTime}"
```

![Salida de describe-budget: límite 5, gasto real 0, proyectado null y la hora de la última actualización](../../assets/blog/cuanto-cuesta-lab-aws/02-budget.png)
*Gasto real del mes contra el límite. `proyectado: null` es normal en una cuenta sin historial.*

A diferencia de Cost Explorer, no encontré un cargo por solicitud para esta consulta; revísalo igual en la página de precios de Budgets. Ten en cuenta dos cosas: **se actualiza varias veces al día, no al instante**, y es el gasto de **toda la cuenta**, no solo del laboratorio.

### 2. Cost Explorer: la consola es gratis, la API no

La consola de **Cost Explorer** es gratuita y es el mejor sitio para ver el gasto por servicio y por día. Su **API**, en cambio, cuesta **0,01 USD por solicitud**, y cada página de resultados cuenta como una solicitud. Un script que la consulta cada minuto son unos 14 USD al mes solo por preguntar.

Si la usas, que sea a propósito y con la consulta acotada:

```bash
aws ce get-cost-and-usage --profile lab --region us-east-1 \
  --time-period Start=2026-12-01,End=2026-12-31 \
  --granularity MONTHLY --metrics UnblendedCost \
  --group-by Type=DIMENSION,Key=SERVICE
```

Una llamada, un centavo, el gasto del mes por servicio.

### 3. Etiquetas de costo: que el laboratorio tenga nombre en la factura

Para separar «lo del laboratorio» del resto de la cuenta, etiqueta todo. En Terraform basta con `default_tags` en el proveedor:

```hcl
provider "aws" {
  default_tags {
    tags = {
      Proyecto = "lab-deteccion-aws"
      Entorno  = "lab"
    }
  }
}
```

Luego, en **Billing → Cost allocation tags**, **activa** la etiqueta `Proyecto`. Dos detalles: tarda hasta 24 horas en aparecer y **no es retroactiva**, así que conviene activarla antes de la primera sesión. A partir de ahí, Cost Explorer filtra por `Proyecto = lab-deteccion-aws` y ves exactamente lo que cuesta el laboratorio.

### 4. Un script de bolsillo, solo con llamadas gratuitas

Para mirar el gasto al terminar cada sesión, sin tocar la API de Cost Explorer:

```bash
#!/usr/bin/env bash
# costo-lab.sh: gasto del mes, plan de la cuenta y qué sigue encendido.
set -euo pipefail
P="--profile lab"
CUENTA=$(aws sts get-caller-identity $P --query Account --output text)

echo "== Presupuestos (gasto real / proyectado del mes)"
aws budgets describe-budgets $P --account-id "$CUENTA" \
  --query "Budgets[].[BudgetName,BudgetLimit.Amount,CalculatedSpend.ActualSpend.Amount,CalculatedSpend.ForecastedSpend.Amount]" \
  --output table

echo "== Plan de la cuenta y créditos"
aws freetier get-account-plan-state $P --region us-east-1 \
  --query "[accountPlanType,accountPlanRemainingCredits.amount]" --output text

echo "== ¿Sigue algo del laboratorio encendido?"
aws ec2 describe-instances $P --region us-west-2 \
  --filters Name=tag:Proyecto,Values=lab-deteccion-aws Name=instance-state-name,Values=running \
  --query "Reservations[].Instances[].[InstanceId,InstanceType,LaunchTime]" --output table
```

![Salida de costo-lab.sh: los dos presupuestos con gasto real 0, plan PAID sin créditos y una instancia t3.micro todavía encendida](../../assets/blog/cuanto-cuesta-lab-aws/03-script.png)
*Al terminar la sesión: el gasto aún no se refleja, pero la EC2 sigue encendida. Toca `terraform destroy`.*

La última sección es la más útil: el gasto llega con horas de retraso, pero **una instancia encendida la ves al momento**.

## Lista para llevarte

- [ ] Haz la cuenta **por hora**, no por mes: sesión corta y `destroy` = centavos.
- [ ] Comprueba el free tier de **tu cuenta** (`get-account-plan-state`), no solo la etiqueta del tipo de instancia.
- [ ] Recuerda que el trial de GuardDuty **no se reinicia** al destruir y recrear.
- [ ] Mira el gasto con Budgets o con la consola de Cost Explorer; usa su API con moderación (0,01 USD por llamada).
- [ ] Etiqueta todo con `default_tags` y **activa** la etiqueta de costo antes de empezar.
- [ ] Al terminar, revisa que no quede nada encendido.

## Cierre

Un laboratorio de seguridad en AWS no es caro; lo caro es **olvidarlo**. Con un presupuesto que avisa, etiquetas que separan el gasto y la costumbre de destruir al terminar, practicar en la nube real cuesta menos que un café al mes. Y si algo se escapa, te enteras por un correo, no por la factura.
