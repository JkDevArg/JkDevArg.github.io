---
title: "El 'confused deputy' en AWS: por qué el rol de tu proveedor necesita un ExternalId"
description: "Le das a un proveedor SaaS un rol en tu cuenta y, sin ExternalId, otro de sus clientes puede colarse. Lo reproduzco con Floci y lo cierro con la condición."
date: 2026-12-16
cloud: aws
tags: [IAM, STS, AssumeRole, Confused deputy, Terceros]
draft: true
---

Casi todas las herramientas SaaS que conectas a tu cuenta —monitoreo, backups, control de costos, un escáner de postura (CSPM)— te piden lo mismo: "créame un rol que yo pueda asumir". Es el patrón correcto, mucho mejor que entregarles una llave de acceso que nunca caduca. Pero ese rol trae una decisión escondida en su *política de confianza*: **quién** puede ponérselo. Y una omisión diminuta ahí convierte el rol en una puerta para el atacante de otra persona.

El problema tiene nombre propio desde los años ochenta: el **_confused deputy_**, el "diputado confundido". Un componente con muchos permisos (el proveedor) es engañado por un tercero para que use esos permisos en su nombre. En AWS la cura es una sola palabra en el trust: **`ExternalId`**. Aquí reproduzco el abuso de principio a fin en un laboratorio local y lo cierro con esa condición.

> Todo lo que sigue se prueba solo en cuentas propias o con autorización por escrito. Aquí es [Floci](/blog/floci-vs-aws-emulator/) en local, con IAM activado y la cuenta ficticia `000000000000`. Ningún recurso real está en juego.

> **Antes de empezar.** Cuatro ideas para seguir la nota: la **política de confianza** (*trust policy*) de un rol dice quién puede asumirlo; **`sts:AssumeRole`** es la acción de "ponerse" el rol y recibir credenciales temporales; el **_confused deputy_** es cuando alguien con mucho poder (el proveedor) actúa por encargo de un tercero que no debería poder darle órdenes sobre ti; y el **`ExternalId`** es un identificador que *tú* configuras en el proveedor y que el proveedor debe enviar al asumir: ata cada petición a un cliente concreto.

![El confused deputy: un atacante que es cliente del mismo proveedor lo dirige hacia tu rol; abajo, la baranda del ExternalId](../../assets/blog/aws-confused-deputy/deputy.png)

*El recorrido de un vistazo: el proveedor asume roles por encargo, y sin ExternalId no puede distinguir quién se lo pide. Abajo lo vemos paso a paso.*

## El montaje

Contratas a "Observa", un SaaS que lee un bucket de tu cuenta para vigilarlo. Observa no usa tus llaves: opera con su propia identidad y **asume un rol** que tú creas. En el laboratorio, Observa es el usuario `proveedor-observa` (el diputado), y el rol que asumirá es `rol-lectura-observa`.

La política de confianza, en su primera versión, dice lo más natural del mundo: "confía en el proveedor".

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::000000000000:user/proveedor-observa" },
      "Action": "sts:AssumeRole" }
  ]
}
```

![Setup: se crea el usuario proveedor-observa, el rol rol-lectura-observa con trust sin ExternalId, y las llaves del proveedor](../../assets/blog/aws-confused-deputy/01-montaje.png)

*El montaje como dueño de la cuenta: el proveedor, el rol que asumirá y sus credenciales. Hasta aquí, todo parece razonable.*

## El problema del diputado confundido

Aquí está la trampa. Observa no te sirve solo a ti: asume roles **de todos sus clientes** para operar. Su trabajo es, literalmente, "dame el ARN de un rol y lo asumo". Y tu trust solo comprueba una cosa: *¿quien pide asumir es el proveedor?* Sí. Adelante.

Ahora imagina a un atacante que **también es cliente de Observa**. Nada le impide pedirle a Observa: "oye, trabaja sobre la cuenta `000000000000`, rol `rol-lectura-observa`". Observa, obediente, asume *tu* rol —porque tu trust dice que confía en Observa— y le devuelve al atacante lo que ese rol puede ver. El proveedor fue el "diputado confundido": usó su poder por encargo de quien no debía.

En el laboratorio lo vemos con el proveedor asumiendo el rol sin que nada ate la petición a un cliente:

![Como el proveedor, un assume-role sin ExternalId entra sin problema](../../assets/blog/aws-confused-deputy/02-asume-sin-barandas.png)

*El proveedor asume el rol y entra. No hay ningún dato en la petición que diga "esto es para el cliente correcto": el rol confía en el proveedor y punto.*

El fallo no es del proveedor ni de AWS: es de la política de confianza, que confunde "es mi proveedor" con "es mi proveedor actuando para mí".

## La baranda: ExternalId

La corrección es añadir una condición al trust: exigir un **`sts:ExternalId`** —un valor único que *tú* generas y configuras en Observa para tu cuenta—. A partir de ahí, Observa debe enviar ese id cada vez que asuma tu rol.

```json
{
  "Effect": "Allow",
  "Principal": { "AWS": "arn:aws:iam::000000000000:user/proveedor-observa" },
  "Action": "sts:AssumeRole",
  "Condition": { "StringEquals": { "sts:ExternalId": "cliente-7f3a9c2e" } }
}
```

¿Por qué esto frena al atacante? Porque el atacante solo controla **su propia** configuración en Observa, no la tuya. Puede hacer que Observa envíe *su* ExternalId, nunca el tuyo. Y sin el tuyo, asumir tu rol es `AccessDenied`:

![Con el trust acotado: sin external-id deniega, con uno ajeno deniega, con el correcto entra](../../assets/blog/aws-confused-deputy/03-externalid.png)

*Los tres intentos del proveedor sobre el trust ya acotado: sin ExternalId, `AccessDenied`; con un id ajeno (lo que podría enviar un atacante), `AccessDenied`; con el id que solo tú configuraste, entra.*

Una nota de honestidad sobre el laboratorio: quise comprobar que Floci **evalúa de verdad** la condición `sts:ExternalId` y no solo mira al principal. Dejé el rol igual y probé los tres casos: denegó sin el id, denegó con un id equivocado y permitió con el correcto —exactamente como lo haría AWS—. Así que la baranda es demostrable en local, no solo "según la documentación".

## El ExternalId bien hecho

La condición no sirve de nada si el valor es adivinable. Dos reglas:

1. **Que lo genere el proveedor, único por cliente.** Si usas tu propio número de cuenta de AWS como ExternalId, no proteges nada: es público y previsible. Los buenos SaaS generan un ExternalId aleatorio por cada cliente precisamente para esto.
2. **No lo reutilices entre proveedores.** Cada integración, su propio id. Así un proveedor comprometido no te expone en los demás.

Y recuerda que esto aplica a **cualquier rol entre cuentas** (*cross-account*), no solo a SaaS: si el principal de confianza es una cuenta o un rol de un tercero, pregúntate si debería exigir ExternalId.

## Cómo lo reviso

- **Roles con principal de terceros.** Lista tus roles cuyo trust tenga un `Principal` de otra cuenta o de un proveedor. Son los candidatos.
- **¿Exigen ExternalId?** Para cada uno de esos roles, revisa si el trust tiene la condición `sts:ExternalId`. Si no, es un *confused deputy* en potencia.
- **ExternalId previsible.** Un ExternalId que sea tu número de cuenta, el nombre del proveedor o algo adivinable no cuenta como baranda.
- **Permisos del rol.** Aunque el trust esté bien, el rol debería tener **mínimo privilegio**: si lo asumen, que lo asumido sea lo justo (aquí, solo lectura del bucket).
- **Rastro.** Con **CloudTrail**, vigila eventos `AssumeRole` sobre tus roles de terceros: origen, `sourceIdentity` y frecuencia fuera de lo normal.
- **Barandas de organización.** Un **SCP** (lo vimos en [multi-cuenta](/blog/multi-cuenta-scp/)) puede exigir condiciones mínimas en los trust de roles sensibles.

## Lista para llevarte

- [ ] Todo rol asumible por un **tercero** exige `sts:ExternalId` en su trust.
- [ ] El ExternalId lo **genera el proveedor**, es único por cliente y no es adivinable.
- [ ] Nunca uses tu número de cuenta (ni nada público) como ExternalId.
- [ ] El rol de terceros tiene **mínimo privilegio**: solo lo que el proveedor necesita.
- [ ] **CloudTrail** activo y vigilando `AssumeRole` sobre esos roles.
- [ ] Revisa lo mismo en cualquier rol *cross-account*, no solo en SaaS.

## Cierre

El *confused deputy* es uno de esos fallos que no se ven en una revisión rápida porque **cada pieza parece correcta**: el proveedor hace su trabajo, el trust confía en el proveedor, AWS obedece. El problema vive en la frontera entre ellos, y por eso la baranda también es diminuta: una condición de cuatro palabras que ata cada petición a un cliente concreto.

Para la charla, la demo que mejor entra es la secuencia: primero el proveedor asumiendo el rol sin esfuerzo ("miren, cualquiera que dirija al proveedor entra"), y luego los tres intentos con el trust acotado, donde solo el `ExternalId` correcto pasa. Se entiende sin una sola diapositiva de teoría.

Sobre el laboratorio: Floci, con IAM activado, se portó fiel en lo que importa —evaluó la política de confianza y la condición `sts:ExternalId` como lo haría AWS, denegando y permitiendo exactamente donde corresponde—. Lo que no emula —CloudTrail de producción, el comportamiento real de cada proveedor SaaS, Access Analyzer— lo apoyo en la documentación de AWS, no en el emulador. Como siempre: el emulador prueba la mecánica; el perímetro se valida en la nube.
