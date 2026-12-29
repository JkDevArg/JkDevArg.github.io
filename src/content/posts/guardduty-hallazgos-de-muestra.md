---
title: "Pedí 3 hallazgos de prueba a GuardDuty y me llegaron 382 correos"
description: "create-sample-findings prueba tus alertas de GuardDuty... y puede llenar tu buzón. Qué pasó, cómo filtrarlo en EventBridge y el hallazgo real que apareció."
date: 2026-12-31
cloud: aws
tags: [AWS, GuardDuty, EventBridge, Detección, Blue Team, Lecciones]
draft: true
---

Con [el laboratorio de detección](/blog/lab-deteccion-aws-real/) ya montado —GuardDuty, una regla de EventBridge y un tema SNS que manda correos—, faltaba lo último: **probar que la alerta de verdad llega**. GuardDuty tiene un comando pensado justo para eso, que genera hallazgos de ejemplo sin atacar nada. Le pedí tres. Me llegaron **382 correos en un minuto**.

> Cuenta personal de laboratorio. Las capturas son de la ejecución real, resumidas, con IDs de documentación y algunos comandos pasados de PowerShell a bash. Los hallazgos de muestra son inofensivos: no tocan ningún recurso.

## La prueba que parecía segura

`create-sample-findings` crea hallazgos marcados como **de muestra** (`"sample": true`), con recursos ficticios, para que veas en la consola y en tus alertas cómo luce cada tipo. Para no llenar el buzón, le pasé solo tres tipos:

```bash
aws guardduty create-sample-findings --profile lab --region us-west-2 \
  --detector-id <id-del-detector> \
  --finding-types "UnauthorizedAccess:EC2/SSHBruteForce" \
                  "CryptoCurrency:EC2/BitcoinTool.B!DNS" \
                  "UnauthorizedAccess:IAMUser/InstanceCredentialExfiltration.OutsideAWS"
```

El comando terminó sin error. Quince segundos después, la cuenta tenía **479 hallazgos**.

![Conteo tras el comando: 479 hallazgos, todos creados en el mismo segundo, de 242 tipos distintos](../../assets/blog/guardduty-hallazgos-de-muestra/01-479.png)
*Pedí 3 tipos; GuardDuty creó uno (o más) de cada uno de sus 242 tipos.*

Todos se crearon en el mismo segundo y todos llevaban `"sample": true`: no era un ataque, era el comando. Pero el filtro de tipos **no se respetó**. No tengo una explicación confirmada de por qué; lo que sí sé es lo que pasó después.

## Por qué llegaron todos al correo

Mi regla de EventBridge era la del ejemplo más común:

```json
{
  "source": ["aws.guardduty"],
  "detail-type": ["GuardDuty Finding"]
}
```

Es decir, **todo hallazgo, de cualquier severidad, sea real o de muestra**. EventBridge entregó cada uno a SNS, y SNS los convirtió en correos.

![Métricas de SNS: casi 380 notificaciones entregadas en un solo minuto, cero fallos](../../assets/blog/guardduty-hallazgos-de-muestra/02-sns.png)
*La tubería funcionaba perfecto. Ese era el problema.*

Para cuando desactivé la regla (`aws events disable-rule`), prácticamente todo había salido. Dejo la lección de urgencias por si te pasa: **desactivar la regla corta el envío al instante y es reversible** con `enable-rule`; es mejor que borrar el tema o la suscripción.

## La corrección: filtrar en EventBridge

La regla que debí poner desde el principio deja fuera dos cosas: los hallazgos de muestra y los de severidad baja.

```json
{
  "source": ["aws.guardduty"],
  "detail-type": ["GuardDuty Finding"],
  "detail": {
    "severity": [{ "numeric": [">=", 4] }],
    "service": {
      "additionalInfo": {
        "sample": [{ "exists": false }]
      }
    }
  }
}
```

- `severity >= 4` deja pasar lo **medio y alto** (GuardDuty usa 1–3,9 baja, 4–6,9 media, 7 o más alta). Lo bajo lo miras en la consola, no en el correo.
- `sample` con `exists: false` deja fuera todo lo que lleve la marca de muestra.

Antes de aplicarla, se puede probar **sin generar nada**, con eventos simulados y `test-event-pattern`:

```bash
aws events test-event-pattern --event-pattern file://patron.json --event file://evento.json
```

![test-event-pattern con cuatro eventos simulados: pasan los reales de severidad 8 y se descartan el de muestra y el de severidad 2](../../assets/blog/guardduty-hallazgos-de-muestra/03-test-pattern.png)
*La lógica del filtro, probada con cuatro eventos de ejemplo. Gratis y sin correos.*

Una advertencia honesta: probé la lógica con eventos simulados, pero **no con un evento de muestra real**, así que la ruta exacta del campo `sample` en el evento de EventBridge está pendiente de confirmar. Si después de aplicar el filtro te sigue llegando algún correo `[SAMPLE]`, ese es el sitio a revisar.

## Limpiar la consola: archivar, no borrar

Con 479 hallazgos de muestra, los reales quedan enterrados. GuardDuty no permite borrar hallazgos, pero sí **archivarlos** (se pueden desarchivar). `archive-findings` acepta hasta 50 identificadores por llamada, así que hay que ir por lotes. Archivé **solo** los que tenían `"sample": true`.

Y al terminar, quedó **uno** activo que no era de muestra:

![El único hallazgo activo tras archivar: Policy:IAMUser/RootCredentialUsage, severidad 2, la API GetFindingsStatistics invocada con credenciales root, 30 veces](../../assets/blog/guardduty-hallazgos-de-muestra/04-root.png)
*El primer hallazgo real del laboratorio: alguien usando la cuenta root.*

`Policy:IAMUser/RootCredentialUsage`: la API `GetFindingsStatistics` había sido invocada **con credenciales root**, 30 veces. Esa API es la que usa la consola de GuardDuty para dibujar sus contadores. Traducido: **era yo**, mirando la consola con el usuario root mientras limpiaba. GuardDuty no tiene forma de saber que era yo, y hace bien en marcarlo.

Dos lecciones gratis en una:

1. **No uses root para el día a día**, tampoco en tu laboratorio. Un usuario IAM (o IAM Identity Center) para la consola, y root solo para facturación, con MFA.
2. Con el filtro de severidad ≥ 4, **este hallazgo (severidad 2) ya no te llega por correo**. Es una decisión consciente: si quieres enterarte del uso de root, crea una regla aparte solo para ese tipo.

## Lista para llevarte

- [ ] Filtra la regla de EventBridge **desde el primer día**: sin muestras y con severidad mínima.
- [ ] Prueba el patrón con `test-event-pattern` antes de generar hallazgos.
- [ ] Si generas muestras, revisa **cuántos hallazgos se crearon** antes de dar la prueba por buena.
- [ ] Ten a mano `aws events disable-rule` para cortar una avalancha (y `enable-rule` para volver).
- [ ] Archiva las muestras por lotes de 50, **solo** las que tengan `sample: true`.
- [ ] Si quieres enterarte del uso de root, regla específica para ese tipo de hallazgo.

## Cierre

La prueba salió bien en lo importante: la tubería de GuardDuty a mi correo funcionaba de punta a punta. Solo que lo demostró 382 veces. Filtrar antes de probar habría costado cinco líneas de JSON; no hacerlo, una noche borrando correos. Y de regalo, el laboratorio me pilló usando root.
