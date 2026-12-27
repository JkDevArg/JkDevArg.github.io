---
title: "Practica STS en local: roles temporales sin tocar la nube"
description: "Las credenciales de larga vida son el problema; STS da credenciales que caducan. Practica assume-role y roles temporales en Floci antes de llevarlo a producción."
date: 2026-12-21
cloud: aws
tags: [AWS, STS, IAM, Floci, Emuladores]
draft: true
---

Si hay una costumbre que concentra riesgo en AWS, es la **llave de acceso de larga vida**: la creaste una vez, vive en un `.env`, y sigue válida meses después. La alternativa es pedir credenciales que **caducan solas** —minutos u horas— cada vez que las necesitas. Esa es la función de STS, y puedes practicarla entera en tu lab antes de tocar una cuenta real.

Esta nota es parte de la serie sobre emuladores; parte del lab de [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/), con Floci corriendo y la CLI aislada.

> Todo corre en local contra Floci (`http://127.0.0.1:4566`, cuenta `000000000000`), con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`. Las técnicas se practican solo en recursos propios o con autorización.

> **Antes de empezar.** **STS** (Security Token Service) emite **credenciales temporales**. La operación central es **`assume-role`**: pides asumir un rol y, si su *trust policy* te deja, recibes una llave efímera (`AccessKeyId`, `SecretAccessKey` y un `SessionToken`) que caduca. A partir de ahí actúas con los permisos del rol, no con los tuyos.

## 1. Crea un rol asumible

Un rol tiene dos políticas: la de **confianza** (quién puede asumirlo) y la de **permisos** (qué puede hacer una vez asumido). Creamos uno que solo lee S3, y que confía en la cuenta del lab:

```bash
aws iam create-role --role-name lab-lectura \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
  "Principal":{"AWS":"arn:aws:iam::000000000000:root"},"Action":"sts:AssumeRole"}]}'

aws iam put-role-policy --role-name lab-lectura --policy-name solo-lectura-s3 \
  --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
  "Action":["s3:GetObject","s3:ListBucket"],"Resource":"*"}]}'
```

## 2. Asúmelo y recibe credenciales que caducan

```bash
aws sts assume-role \
  --role-arn arn:aws:iam::000000000000:role/lab-lectura \
  --role-session-name demo
```

> 📸 **Captura `01-assume-role`** — corre el `assume-role` y guarda la respuesta (el bloque `Credentials` con `AccessKeyId`, `SecretAccessKey`, `SessionToken` y `Expiration`) en `ilustraciones/sts-en-local/01-assume-role.term`. Reemplaza esta línea por la imagen (`../../assets/blog/sts-en-local/01-assume-role.png`) con un pie como: *STS devuelve una llave temporal con fecha de caducidad. No hay nada que guardar a largo plazo.*

Fíjate en `Expiration`: esa credencial muere sola. Cárgala en el entorno para usarla:

```bash
export AWS_ACCESS_KEY_ID=<AccessKeyId>
export AWS_SECRET_ACCESS_KEY=<SecretAccessKey>
export AWS_SESSION_TOKEN=<SessionToken>
```

## 3. Comprueba con quién actúas ahora

```bash
aws sts get-caller-identity --query 'Arn' --output text
```

> 📸 **Captura `02-identidad-asumida`** — corre el `get-caller-identity` ya con las credenciales temporales cargadas y guarda la salida en `ilustraciones/sts-en-local/02-identidad-asumida.term`. Reemplaza esta línea por la imagen (`../../assets/blog/sts-en-local/02-identidad-asumida.png`) con un pie como: *El ARN cambia a `assumed-role/lab-lectura/demo`: el nombre de sesión (`demo`) queda escrito, útil para auditar quién asumió qué.*

El ARN pasa a `arn:aws:iam::000000000000:assumed-role/lab-lectura/demo`. Ese `demo` es el `role-session-name`: en una cuenta real, es lo que te deja rastrear en CloudTrail quién hizo cada cosa con el rol.

## 4. Los límites del rol se aplican

Con IAM encendido, las credenciales temporales traen **solo** los permisos del rol. Leer un bucket funciona; cualquier cosa fuera de la política rebota:

```bash
aws s3 ls                                   # permitido: s3:ListBucket
aws iam create-user --user-name intruso     # fuera de la política
```

> 📸 **Captura `03-limites-del-rol`** — con las credenciales temporales, corre el `s3 ls` (funciona) y el `iam create-user` (debe fallar) y guarda ambas salidas en `ilustraciones/sts-en-local/03-limites-del-rol.term`. Reemplaza esta línea por la imagen (`../../assets/blog/sts-en-local/03-limites-del-rol.png`) con un pie como: *La sesión asumida solo puede lo que el rol permite: lista S3, pero no crea usuarios. `AccessDenied` donde debe.*

Para volver a tu identidad original, limpia las variables: `unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN`.

## Lo que el emulador no garantiza

El emulador es perfecto para entender el **mecanismo** —pedir, caducar, actuar con los permisos del rol—, pero no cuentes con él para la parte fina de la *trust policy*. Las condiciones que de verdad protegen un rol —un **`ExternalId`** contra el [confused deputy](/blog/aws-confused-deputy/), `aws:MultiFactorAuthPresent`, `aws:SourceIp`, o la federación **OIDC** de [CI/CD sin llaves](/blog/cicd-sin-llaves-oidc/)— pueden no evaluarse igual que en AWS. Esas se escriben mirando la documentación y se validan en una cuenta sandbox real.

## Lista para llevarte

- [ ] Prefiere **credenciales temporales** (STS) sobre llaves de larga vida.
- [ ] Un rol tiene **dos** políticas: confianza (quién) y permisos (qué).
- [ ] Usa un **`role-session-name`** con significado: queda en los registros.
- [ ] Verifica con `get-caller-identity` que asumiste el rol correcto.
- [ ] Con IAM activo, confirma que lo que está **fuera** del rol recibe `AccessDenied`.
- [ ] Las condiciones de la *trust policy* (ExternalId, MFA, OIDC) se validan en la nube real.

## Cierre

STS convierte "tengo una llave para siempre" en "pido una llave que caduca cuando la necesito". El emulador te deja practicar ese reflejo —crear el rol, asumirlo, ver cómo mueren las credenciales— cuantas veces quieras y sin riesgo. En el siguiente tip llenamos el lab de datos: cómo sembrar información realista sin filtrar nada real.
