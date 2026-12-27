---
title: "Feliz Navidad: cuatro regalos de seguridad para tu multicloud"
description: "Una pausa navideña: los cuatro regalos de seguridad que puedes darle hoy a tu multicloud —AWS, Google Cloud y Azure— y agradecerte el año que viene."
date: 2026-12-25
cloud: multicloud
tags: [Multi-cloud, Buenas prácticas, Fin de año]
---

Hoy no rompemos nada. Es Navidad, y toca una pausa.

Si llevas el año leyendo estas notas —reproduciendo abusos en Floci, cerrando reglas en el emulador de Firebase, revisando identidades con más permisos de los que deberían— te mereces un respiro. Así que esta va distinta: sin laboratorio, sin `AccessDenied`, sin capturas de terminal.

Solo cuatro regalos. Y el mejor regalo de seguridad es el que te haces a ti mismo —o a quien herede tu cuenta en enero—. Son cuatro prácticas que cruzan AWS, Google Cloud y Azure por igual: hazlas hoy y arrancas el año durmiendo mejor.

## Regalo 1: adiós a las llaves de larga vida

La llave de acceso que creaste "solo para esta prueba" hace ocho meses sigue viva, en algún `.env`, en algún pipeline. Las credenciales estáticas son el regalo que se roba solo.

El cambio es el mismo en las tres nubes: **federación con OIDC** en vez de llaves. Tu CI asume un rol de corta duración (AWS), se hace pasar por una service account (Google Cloud) o usa una credencial federada (Azure), y nadie guarda un secreto permanente. Lo conté a detalle en [CI/CD sin llaves](/blog/cicd-sin-llaves-oidc/).

## Regalo 2: menos permisos bajo el árbol

En algún lado tienes una política con `"Action": "*"` o un rol de Editor que repartiste "por rapidez". Hoy es buen día para recortar uno.

No hace falta la perfección: elige **una** identidad con más permisos de los que usa y bájale un escalón. El principio es idéntico en AWS, Google Cloud y Azure —dar solo lo que la tarea necesita— y lo tienes paso a paso para [AWS](/blog/iam-minimo-privilegio-aws/) y [Google Cloud](/blog/iam-minimo-privilegio-gcp/).

## Regalo 3: cierra lo que quedó abierto

El bucket que marcaste "público solo un rato", el contenedor de Blob sin candado, el objeto de Storage que compartiste con un enlace. Lo público por accidente no avisa; solo aparece en el reporte de otra persona.

Dale una vuelta a tu almacenamiento en las tres nubes y cierra lo que no tenga que estar abierto. Si necesitas compartir un archivo, hazlo con una [URL prefirmada](/blog/s3-urls-prefirmadas/) o un [enlace firmado](/blog/gcs-acceso-firmado/), no abriendo el bucket entero. (Y si quieres recordar cómo se ve uno expuesto, ahí está [S3 al descubierto](/blog/s3-expuesto/).)

## Regalo 4: enciende las luces

De nada sirve la mejor cerradura si nadie mira la puerta. Antes de cerrar el año, confirma que el registro está encendido: **CloudTrail** en AWS, **Cloud Audit Logs** en Google Cloud, y **Azure Monitor** con los registros de actividad en Azure.

No tienes que leerlos hoy. Solo asegúrate de que, si algo pasa en enero, quede escrito.

## Y eso es todo por hoy

Cuatro regalos, cero comandos. La nube seguirá ahí mañana, con sus roles de más y sus buckets abiertos, y volveremos al laboratorio a romperlos y cerrarlos como siempre.

Por ahora, gracias por leer todo el año. **Feliz Navidad** —en AWS, en Google Cloud y en Azure—. Que el único que entre sin permiso a tu cuenta sea Papá Noel. 🎄
