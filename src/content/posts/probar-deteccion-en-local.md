---
title: "Prueba tu detección en local (aunque el emulador no te dé CloudTrail)"
description: "El emulador no genera registros de auditoría de verdad, pero la parte que es tuya —la regla de detección— sí se puede probar en local contra eventos de ejemplo."
date: 2026-12-23
cloud: multicloud
tags: [Detección, CloudTrail, Logs, Emuladores, Blue Team]
---

En los tips anteriores montamos el lab, lo poblamos y hasta reprodujimos una escalada. Queda la pregunta del lado defensivo: **si alguien hace eso en tu cuenta de verdad, ¿tu alerta salta?** Y aquí hay que ser honesto: un emulador **no** te da esa respuesta. Floci y el emulador de Firebase imitan las APIs, pero no generan CloudTrail ni Cloud Audit Logs fieles. Lo bueno es que la detección tiene dos mitades —el **registro**, que pone la nube, y la **regla**, que pones tú— y la segunda sí se prueba en local.

Parte de la serie sobre emuladores y del lab de [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/).

> Todo corre en local. Los eventos de abajo son **ejemplos** con el formato de un registro real, con la cuenta de documentación `123456789012`; no son capturas de un sistema real. Las técnicas se practican solo en recursos propios o con autorización.

## Lo que el emulador sí y no te da

- **No te da:** un CloudTrail fiel. Si esperas que el emulador emita el evento exacto que verías en AWS, te vas a frustrar; parte de ese comportamiento ni siquiera está emulado.
- **Sí te da:** la *acción*. Cuando reproduces la escalada de [Floci para enseñar seguridad](/blog/floci-demo-que-no-miente/), el `docker logs floci` te muestra que la llamada ocurrió. Suficiente para entender **qué** evento tendrías que detectar.

Con eso claro, la estrategia es sencilla: toma el **evento** que esa acción generaría en la nube y pruébalo contra tu **regla**, sin depender de que el emulador lo produzca.

## 1. El evento, en un archivo

Este es el aspecto (simplificado) de un registro de CloudTrail cuando un usuario se adjunta `AdministratorAccess` —la escalada que ya reprodujiste—. Guárdalo como `eventos.ndjson`, un evento por línea:

```json
{"eventSource":"iam.amazonaws.com","eventName":"AttachUserPolicy","recipientAccountId":"123456789012","userIdentity":{"arn":"arn:aws:iam::123456789012:user/dev-limitado"},"requestParameters":{"userName":"dev-limitado","policyArn":"arn:aws:iam::aws:policy/AdministratorAccess"}}
{"eventSource":"s3.amazonaws.com","eventName":"GetObject","recipientAccountId":"123456789012","userIdentity":{"arn":"arn:aws:iam::123456789012:user/dev-limitado"},"requestParameters":{"bucketName":"lab-publico"}}
```

La primera línea es la peligrosa; la segunda es actividad normal. Una buena regla tiene que **marcar la primera y dejar pasar la segunda**.

## 2. La regla que lo cerca

No necesitas una plataforma para empezar: un script de Node de diez líneas basta para probar la lógica. Esta regla lee el archivo línea por línea y marca cualquier `AttachUserPolicy` cuyo permiso sea administrador. Guárdalo como `detectar.mjs`:

```javascript
import { readFileSync } from 'node:fs';

const [, , archivo] = process.argv;
for (const linea of readFileSync(archivo, 'utf8').split('\n').filter(Boolean)) {
  const e = JSON.parse(linea);
  if (e.eventName === 'AttachUserPolicy' &&
      e.requestParameters?.policyArn?.includes('AdministratorAccess')) {
    console.log(JSON.stringify({ alerta: 'Escalada de privilegios', quien: e.userIdentity.arn }));
  }
}
```

Y córrelo contra el archivo de eventos:

```bash
node detectar.mjs eventos.ndjson
```

![Salida de node detectar.mjs: una sola alerta de Escalada de privilegios por la línea de AttachUserPolicy](../../assets/blog/probar-deteccion-en-local/01-regla-dispara.png)

*La regla marca la escalada y ignora la lectura normal. La lógica funciona, y lo probaste sin tocar la nube.*

Que marque el caso malo es la mitad; la otra mitad es que **no** marque el bueno. Esa línea de `GetObject` no debe producir nada: si tu regla también la marcara, tendrías ruido y alertas que nadie mira.

## 3. La misma idea en Google Cloud

Del lado de GCP el registro se llama Cloud Audit Logs, pero el método es idéntico. Un ejemplo de alguien que se da `roles/owner`:

```json
{"protoPayload":{"serviceName":"cloudresourcemanager.googleapis.com","methodName":"SetIamPolicy","authenticationInfo":{"principalEmail":"dev@example.test"},"request":{"policy":{"bindings":[{"role":"roles/owner","members":["user:intruso@example.test"]}]}}}}
```

El `detectar-gcp.mjs` cambia solo los campos que mira; el principio es el mismo:

```javascript
import { readFileSync } from 'node:fs';

const [, , archivo] = process.argv;
for (const linea of readFileSync(archivo, 'utf8').split('\n').filter(Boolean)) {
  const e = JSON.parse(linea);
  const p = e.protoPayload;
  const roles = p?.request?.policy?.bindings?.map((b) => b.role) ?? [];
  if (p?.methodName === 'SetIamPolicy' && roles.includes('roles/owner')) {
    console.log(JSON.stringify({ alerta: 'Concesión de owner', quien: p.authenticationInfo.principalEmail }));
  }
}
```

```bash
node detectar-gcp.mjs auditlog.ndjson
```

![Salida de node detectar-gcp.mjs: una alerta de Concesión de owner para el principal dev@example.test](../../assets/blog/probar-deteccion-en-local/02-gcp-owner.png)

*Mismo patrón, otra nube: el registro cambia de forma, la regla sigue el mismo principio.*

## De la prueba local a producción

Cuando la lógica ya funciona, la escribes en el formato de tu plataforma. En **Sigma**, que luego se traduce a tu SIEM, la misma regla de AWS es:

```yaml
title: Escalada por AttachUserPolicy con AdministratorAccess
logsource: { product: aws, service: cloudtrail }
detection:
  sel:
    eventName: AttachUserPolicy
    requestParameters.policyArn|contains: 'AdministratorAccess'
  condition: sel
```

## Lo que esto prueba, y lo que no

Probar la regla en local te asegura que **tu lógica** distingue lo malo de lo normal: eso ya es mucho, y lo repites gratis cuantas veces quieras. Lo que **no** demuestra es el camino completo —que la nube emita el evento, que llegue al SIEM, que la alerta dispare a tiempo y a alguien—. Ese extremo a extremo se valida en una cuenta sandbox real, generando el evento de verdad. El emulador prepara el escenario; el pipeline se confirma donde corre.

## Lista para llevarte

- [ ] Clara la división: el **registro** lo pone la nube, la **regla** la pruebas tú.
- [ ] Un archivo de eventos de ejemplo con un caso **malo** y uno **bueno**.
- [ ] La regla marca el malo **y** deja pasar el bueno (sin falsos positivos).
- [ ] La lógica, luego, escrita en formato de producción (Sigma → SIEM).
- [ ] El pipeline de punta a punta, validado en una cuenta real.

## Cierre

"No tengo CloudTrail en el emulador" no es excusa para no probar tu detección: la parte que más fallas —la regla— es justo la que sí puedes ejercitar en local, con un archivo de texto y unas líneas de código. Para cerrar la serie, en el siguiente tip juntamos todo y armamos un mini-reto de seguridad en el lab, listo para tu clase.
