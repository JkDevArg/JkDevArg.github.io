---
title: "Floci para enseñar seguridad: que la demo no mienta"
description: "Por defecto, Floci te deja hacer todo y la demo 'prueba' que tu control funciona cuando no. Cómo montar una demo honesta: una que pueda fallar."
date: 2026-12-20
cloud: aws
tags: [AWS, Floci, Emuladores, Docencia, IAM]
draft: true
---

Floci es cómodo para enseñar seguridad en la nube: liviano, gratis, se levanta en segundos. Pero tiene una trampa para el que da la clase. **Por defecto, Floci te deja hacer todo.** Acepta cualquier credencial y te trata como `root`, así que si demuestras que "tu política bloquea al intruso" sin configurarlo bien, la demo saldrá bien… aunque la política no sirva. Y no hay peor lección de seguridad que una que "funciona" por accidente.

La regla es simple: **una demo de seguridad tiene que poder fallar.** Si en tu lab nada puede ser denegado, no estás enseñando control de acceso; estás enseñando el camino feliz. Aquí va cómo preparar Floci para que la denegación sea real —y la demo, honesta—. Por qué pasa esto, con mediciones, lo tienes en [Floci vs AWS Emulator](/blog/floci-vs-aws-emulator/); esta nota es la receta para el aula.

> Todo corre en local contra Floci (`http://127.0.0.1:4566`, cuenta `000000000000`). Las técnicas ofensivas se muestran solo con fines didácticos, en recursos propios. Parte del lab de [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/).

## 1. Enciende la evaluación de IAM (o todo pasa)

Es el ajuste que lo decide todo. Sin él, Floci no mira las políticas: toda llamada se ejecuta como `root` y ningún `Deny` tiene efecto.

```bash
docker run --rm -d --name floci \
  -p 127.0.0.1:4566:4566 \
  -e FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true \
  floci/floci:latest

docker logs floci 2>&1 | grep 'IAM:'   # IAM: policy enforcement enabled
```

Si el log no dice `enabled`, apaga y vuelve a levantarlo con la variable: cualquier demo de permisos que hagas sin esto es decorado.

## 2. Nunca demuestres con el root `test`/`test`

Aun con IAM encendido, el root de la cuenta conserva un *bypass*: `test`/`test` se salta las denegaciones. Si haces la demo con esa credencial, vuelves al punto de partida. Crea un **usuario IAM limitado** y demuestra con él —el clásico "usuario que solo debería leer un bucket"—:

```bash
aws iam create-user --user-name dev-limitado

aws iam put-user-policy --user-name dev-limitado --policy-name solo-lectura \
  --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
  "Action":["s3:GetObject","s3:ListBucket"],
  "Resource":["arn:aws:s3:::lab-publico","arn:aws:s3:::lab-publico/*"]}]}'

aws iam create-access-key --user-name dev-limitado
```

Guarda esa llave y úsala en una sesión aparte (otras variables `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`) para hacer el papel del atacante.

## 3. Verifica a quién le hablas antes de cada demo

Dos segundos que evitan papelones: confirma que estás en el emulador y con la identidad correcta, no con el root por error.

```bash
aws sts get-caller-identity --query '[Account,Arn]' --output text
```

> 📸 **Captura `01-identidad-usuario`** — con las credenciales de `dev-limitado` cargadas, corre el `get-caller-identity` y guarda la salida en `ilustraciones/floci-demo-que-no-miente/01-identidad-usuario.term`. Reemplaza esta línea por la imagen (`../../assets/blog/floci-demo-que-no-miente/01-identidad-usuario.png`) con un pie como: *Cuenta `000000000000` y el ARN del usuario limitado, no el de root: la demo va a probar lo que dices que prueba.*

## 4. La prueba que convence: el mismo ataque, con y sin IAM

Aquí está el momento que vale la clase. Con las credenciales de `dev-limitado`, intenta escalar: darte `AdministratorAccess`. Hazlo **dos veces**, para que se vea la diferencia.

Primero, contra un Floci **por defecto** (sin la variable), el ataque pasa:

```bash
aws iam attach-user-policy --user-name dev-limitado \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
```

> 📸 **Captura `02-sin-iam-pasa`** — corre el `attach-user-policy` contra Floci por defecto y guarda el resultado (sin error: el usuario limitado se hizo admin) en `ilustraciones/floci-demo-que-no-miente/02-sin-iam-pasa.term`. Reemplaza esta línea por la imagen (`../../assets/blog/floci-demo-que-no-miente/02-sin-iam-pasa.png`) con un pie como: *Sin IAM, el "usuario limitado" se da AdministratorAccess y nada lo detiene. La demo mentiría.*

Ahora, contra Floci con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`, el mismo comando choca:

```bash
aws iam attach-user-policy --user-name dev-limitado \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
# An error occurred (AccessDenied) ... because no identity-based policy allows the iam:AttachUserPolicy action
```

> 📸 **Captura `03-con-iam-denegado`** — corre el mismo `attach-user-policy` con IAM encendido y guarda el `AccessDenied` en `ilustraciones/floci-demo-que-no-miente/03-con-iam-denegado.term`. Reemplaza esta línea por la imagen (`../../assets/blog/floci-demo-que-no-miente/03-con-iam-denegado.png`) con un pie como: *Con IAM, la política limitada hace su trabajo: `AccessDenied` con el mismo mensaje que AWS. Esto sí es una demo.*

Esa pareja de capturas —"sin barandas pasa / con barandas se deniega"— es la que fija la idea. Es el patrón que uso en [Escalada por iam:PassRole](/blog/aws-escalada-passrole/) y en [S3 al descubierto](/blog/s3-expuesto/).

## 5. Cierra la puerta del lab y limpia al terminar

- **Publica solo en `127.0.0.1`.** El `-p 127.0.0.1:4566:4566` del comando no es un detalle: sin él, tu emulador escucha en toda la red.
- **Si usas la consola web de Floci, quita el `docker.sock`.** Esa consola monta `/var/run/docker.sock`, lo que le da control total de tu Docker. Para una demo no la necesitas.
- **Desecha el lab.** Como corre con `--rm`, un `docker rm -f floci` borra todo. Si prefieres limpiar a mano:

```bash
aws iam detach-user-policy --user-name dev-limitado --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
aws iam delete-user-policy  --user-name dev-limitado --policy-name solo-lectura
aws iam delete-user --user-name dev-limitado
```

## Sé honesto sobre lo que Floci no prueba

Que tu demo salga bien en Floci no demuestra que tu control sirva en AWS. Floci no revisa, por ejemplo, las peticiones S3 **sin firmar**, y parte de su comportamiento no está documentado y cambia entre versiones. Dilo en clase: el emulador prueba la **lógica** de una política —que un `Deny` niega, que un `Allow` limitado no alcanza—; que esa política sea la correcta para producción se valida en una **cuenta sandbox real**, que es la única que evalúa permisos como AWS, porque es AWS.

## Lista para llevarte

- [ ] `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true` y el log lo confirma.
- [ ] Demo con un **usuario IAM limitado**, nunca con el root `test`/`test`.
- [ ] `sts get-caller-identity` revisado antes de cada corrida.
- [ ] La pareja "sin IAM pasa / con IAM se deniega" preparada: la demo puede fallar.
- [ ] Puerto solo en `127.0.0.1` y sin `docker.sock` si no usas la consola.
- [ ] En clase, dicho en voz alta: el control final se valida en una cuenta real.

## Cierre

Un emulador mal configurado es peor que no tener emulador: enseña una seguridad que no existe. Bien configurado, Floci es un pizarrón perfecto para mostrar lo que de verdad hace un `Deny`. La diferencia son cinco minutos de preparación —IAM encendido, un usuario limitado, la identidad verificada— y la honestidad de recordar, al cerrar, dónde se confirma la seguridad de verdad.
