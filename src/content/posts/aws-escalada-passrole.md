---
title: "De un permiso inocente a administrador: escalada con iam:PassRole en AWS"
description: "Un usuario que solo puede crear Lambdas se vuelve admin pasándole un rol poderoso. Lo reproduzco en laboratorio con Floci y lo cierro con PassRole acotado."
date: 2026-12-13
cloud: aws
tags: [IAM, PassRole, Escalada de privilegios, Lambda, Pentesting]
draft: true
---

En las [dos charlas](/charlas/) que di este año sobre AWS, el hilo fue el mismo: los permisos excesivos son el hallazgo clásico de todo pentester. Esta nota va un paso más allá y muestra **por qué** uno de esos permisos "de más" es tan caro. No hace falta ser administrador para volverse administrador; a veces basta con poder crear una función y pasarle un rol.

El permiso se llama **`iam:PassRole`**, y casi nadie lo mira con cuidado. Suena a plomería: "dejar que un servicio use un rol". Pero si lo das sobre `*` —cualquier rol—, le estás dando a quien lo tiene la llave para heredar los permisos de **cualquier rol de la cuenta**, incluido uno de administrador. Aquí lo reproduzco de principio a fin en un laboratorio local y lo cierro con la baranda que lo evita.

> Todo lo que sigue se prueba solo en cuentas propias o con autorización por escrito. Aquí es [Floci](/blog/floci-vs-aws-emulator/) en local, con IAM activado y la cuenta ficticia `000000000000`. Ningún recurso real está en juego.

> **Antes de empezar.** Cuatro ideas para seguir la nota: un **rol** es un conjunto de permisos que un servicio (o alguien) *asume* temporalmente; **`iam:PassRole`** es el permiso para *entregarle* un rol a un servicio al crear un recurso; una **Lambda** corre tu código con el rol que le pasaste (su *rol de ejecución*); y **escalar privilegios** es pasar de tener poco acceso a tener mucho usando lo que ya tienes.

![Camino de la escalada: dev-lambda crea una Lambda con rol admin, la invoca y crea un usuario intruso; abajo, la baranda de PassRole acotado](../../assets/blog/aws-escalada-passrole/camino.png)

*El recorrido completo de un vistazo: el permiso, el salto, el resultado y la baranda que lo cierra. Abajo lo vemos paso a paso.*

## El montaje

Un usuario de desarrollo, `dev-lambda`, con permisos que a primera vista parecen razonables para alguien que despliega funciones:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "CrearInvocarLambda", "Effect": "Allow",
      "Action": ["lambda:CreateFunction", "lambda:InvokeFunction", "lambda:GetFunction", "lambda:ListFunctions"],
      "Resource": "*" },
    { "Sid": "PasarCualquierRol", "Effect": "Allow",
      "Action": "iam:PassRole", "Resource": "*" }
  ]
}
```

Fíjate en lo que **no** tiene: ni `iam:CreateUser`, ni `iam:AttachUserPolicy`, ni `iam:PutUserPolicy`. No puede tocar identidades. El único detalle sospechoso es ese `iam:PassRole` sobre `"*"`, que en una revisión rápida se cuela como "lo necesita para desplegar".

En la cuenta vive además un rol de administrador que Lambda puede asumir, `rol-admin-lab` (con `Action: "*"` sobre `Resource: "*"`), y el rol legítimo de la aplicación, `rol-app-lab`, acotado. Todo normal hasta aquí.

## Lo que el usuario no puede hacer

Si `dev-lambda` intenta tocar IAM directamente, AWS lo frena en seco:

![dev-lambda es denegado al crear un usuario y al adjuntarse AdministratorAccess](../../assets/blog/aws-escalada-passrole/01-dev-limitado.png)

*Dos `AccessDenied` limpios: no puede crear usuarios ni darse políticas. Desde fuera, parece una identidad bien contenida.*

Y lo es… hasta que usamos el permiso que sí tiene.

## El salto: crear una Lambda y pasarle el rol admin

`dev-lambda` puede crear una función. Y al crearla, elige qué rol de ejecución le asigna. Nada le impide elegir `rol-admin-lab`: su `iam:PassRole` sobre `*` lo autoriza a pasar **ese** rol igual que cualquier otro.

![dev-lambda crea la función escalada pasándole rol-admin-lab; queda Active](../../assets/blog/aws-escalada-passrole/02-crea-lambda.png)

*`CreateFunction` aceptó pasar `rol-admin-lab`. La función ya existe y su rol de ejecución es de administrador. El código que corra dentro será, a efectos de IAM, admin.*

La función es trivial: pregunta con qué identidad corre y, aprovechándola, crea un usuario nuevo con una llave y una política de administrador. El `handler` completo son doce líneas:

```python
import boto3

def handler(event, context):
    ident = boto3.client("sts").get_caller_identity()["Arn"]
    iam = boto3.client("iam")
    iam.create_user(UserName="intruso")
    key = iam.create_access_key(UserName="intruso")["AccessKey"]
    iam.put_user_policy(UserName="intruso", PolicyName="admin",
        PolicyDocument='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"*","Resource":"*"}]}')
    return {"ejecuto_como": ident, "usuario_creado": "intruso", "access_key_id": key["AccessKeyId"]}
```

`dev-lambda` la invoca —tiene `lambda:InvokeFunction`— y el resultado lo dice todo:

![Al invocar, la función ejecuta como assumed-role/rol-admin-lab y crea al usuario intruso con una access key](../../assets/blog/aws-escalada-passrole/03-invoca-escalada.png)

*`ejecuto_como: assumed-role/rol-admin-lab/escalada`. El código corrió con el rol admin, no con los permisos de `dev-lambda`. Creó un usuario y una llave que `dev-lambda` jamás habría podido crear a mano.*

No es un truco de la función diciendo que lo hizo. El usuario está en IAM de verdad, con permisos de administrador:

![Desde el contexto admin se confirma que el usuario intruso existe con una política admin que permite todo](../../assets/blog/aws-escalada-passrole/04-confirma-intruso.png)

*Un usuario `intruso` con política `admin` (`Action: "*"`, `Resource: "*"`) y su propia llave de acceso. Una puerta trasera que sobrevive aunque se borre la Lambda: la escalada ya ocurrió.*

Ese es el corazón del problema: **`iam:PassRole` no te da los permisos del rol, pero sí te deja prestárselos a un servicio que tú controlas.** Y si controlas el código que corre con ese rol, controlas el rol.

## La baranda: PassRole acotado

La corrección no es quitar `iam:PassRole` —`dev-lambda` lo necesita de verdad para su trabajo—, sino **acotarlo**. Dos cambios, y la escalada muere:

1. **Recurso concreto en lugar de `*`:** que solo pueda pasar el rol de la app, nunca el de administrador.
2. **Condición `iam:PassedToService`:** que solo pueda pasarlo a Lambda, no a cualquier servicio.

```json
{
  "Sid": "PasarSoloElRolDeLaApp", "Effect": "Allow",
  "Action": "iam:PassRole",
  "Resource": "arn:aws:iam::000000000000:role/rol-app-lab",
  "Condition": { "StringEquals": { "iam:PassedToService": "lambda.amazonaws.com" } }
}
```

Con esa política, `dev-lambda` sigue desplegando su aplicación con normalidad, pero ya no puede pasar el rol admin:

![Tras acotar PassRole, pasar rol-admin-lab da AccessDenied; pasar rol-app-lab sigue funcionando](../../assets/blog/aws-escalada-passrole/05-correccion.png)

*Pasar `rol-admin-lab` ahora es `AccessDenied` en `iam:PassRole`. Pasar `rol-app-lab` —el que de verdad usa— sigue en `Active`. El trabajo legítimo no se rompe; el camino a admin se cierra.*

Una nota de honestidad sobre el laboratorio: quise comprobar que la **condición** se evalúa de verdad y no solo el recurso. Dejé el recurso fijo en `rol-admin-lab` y cambié únicamente `iam:PassedToService`. Floci denegó cuando la condición exigía `ec2` y permitió cuando exigía `lambda`:

![Con la condición en ec2, pasar a lambda es denegado; con la condición en lambda, es permitido](../../assets/blog/aws-escalada-passrole/06-condicion.png)

*La condición decide, no solo el recurso. Floci la aplica como lo haría AWS, así que la baranda es demostrable en local, no solo "según la documentación".*

## No es solo PassRole + Lambda

`iam:PassRole` con Lambda es el ejemplo más limpio, pero la misma mecánica aparece en muchos servicios que ejecutan código o acciones con un rol que tú eliges: EC2 (instance profile), CloudFormation, Glue, SageMaker, CodeBuild, Data Pipeline. Por eso la regla es general: **cada vez que un permiso deje elegir un rol, acótalo al rol exacto y al servicio exacto.**

Y hay una familia de escaladas hermana que no necesita `PassRole` en absoluto: permisos de IAM que parecen menores pero permiten reescribir permisos. `iam:CreatePolicyVersion` (crear una versión nueva de una política y hacerla la predeterminada), `iam:AttachUserPolicy`, `iam:PutUserPolicy`, `iam:AddUserToGroup`, `iam:UpdateAssumeRolePolicy`, `sts:AssumeRole` sobre un rol demasiado abierto. Todas comparten el patrón: un permiso de "administración de IAM" entregado sin querer convierte a su dueño en administrador.

## Cómo lo reviso

- **PassRole amplio.** Busca cualquier política (de usuario, grupo o rol) con `iam:PassRole` sobre `Resource: "*"` o sin condición `iam:PassedToService`. Es el candidato número uno.
- **Quién puede pasar roles poderosos.** Al revés: para tus roles de administrador o sensibles, ¿qué identidades tienen `PassRole` capaz de alcanzarlos? **IAM Access Analyzer** y la *policy simulation* ayudan a responderlo sin adivinar.
- **Permisos de administración de IAM sueltos.** `iam:Create*`, `iam:Attach*`, `iam:Put*Policy`, `iam:CreatePolicyVersion`, `iam:UpdateAssumeRolePolicy` en manos que no administran identidades.
- **Quién puede crear o actualizar funciones y con qué roles.** `lambda:CreateFunction`/`UpdateFunctionConfiguration` combinado con `PassRole` amplio es la pareja de esta nota.
- **Rastro.** Activa **CloudTrail** y vigila `CreateFunction`, `PassRole` e `Invoke` seguidos de acciones de IAM; esa secuencia es la firma de la escalada.
- **Barandas de organización.** Un **SCP** (lo vimos en [multi-cuenta](/blog/multi-cuenta-scp/)) puede impedir que nadie, ni siquiera por error, pase roles de administración fuera de la cuenta de seguridad.

## Lista para llevarte

- [ ] Ningún `iam:PassRole` sobre `Resource: "*"`: acótalo al **ARN exacto** del rol.
- [ ] Añade la condición **`iam:PassedToService`** con el servicio que de verdad lo usa.
- [ ] Los roles de administrador **no** deben ser pasables por identidades de desarrollo.
- [ ] Trata `iam:Create*`/`Attach*`/`Put*Policy`/`CreatePolicyVersion` como permisos de administrador.
- [ ] **CloudTrail** activo y alerta sobre `PassRole` seguido de acciones de IAM.
- [ ] Revisa la misma mecánica en EC2, CloudFormation, Glue, CodeBuild y demás.

## Cierre

La escalada de privilegios en la nube rara vez es una vulnerabilidad de software; casi siempre es una política de IAM que concede un poco más de lo que debía. `iam:PassRole` sobre `*` es el ejemplo perfecto: un permiso que suena a trámite y en realidad reparte las llaves de la cuenta. La buena noticia es que la baranda es igual de concreta —un ARN y una condición— y, como vimos, se puede probar en una laptop antes de tocar nada en producción.

Para la charla, esta es la demo que mejor funciona: enseñar primero los dos `AccessDenied` ("miren, está contenido") y luego, con el mismo usuario, crear la Lambda y sacar al `intruso`. La cara del público cuando el usuario "sin permisos de IAM" termina creando un administrador vale más que cualquier diapositiva sobre mínimo privilegio.

Sobre el laboratorio: Floci, con IAM activado, se portó fiel en lo que importa. Pasó el rol, evaluó `iam:PassRole` con recurso y condición, ejecutó la Lambda con su rol de ejecución real y denegó exactamente donde AWS denegaría. Lo que no emula —CloudTrail de producción, Access Analyzer, SCPs— lo apoyo en la documentación de AWS, no en el emulador. Como siempre: el emulador prueba la mecánica; el perímetro se valida en la nube.
