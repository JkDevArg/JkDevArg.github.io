---
title: "URLs prefirmadas de S3: acceso temporal sin abrir el bucket (y sus trampas)"
description: "Una URL prefirmada no abre el bucket: es una credencial temporal que hereda los permisos de quien la firma. Lo pruebo en laboratorio contra Floci."
date: 2026-12-07
cloud: aws
tags: [S3, URLs prefirmadas, Pentesting, Mínimo privilegio, CloudTrail]
draft: false
---

Cada vez que una app deja descargar una factura, mostrar una foto de perfil privada o subir un archivo "directo al bucket", casi siempre hay detrás una **URL prefirmada** de S3. Y casi siempre aparece el mismo malentendido: que es una forma segura de "abrir" un archivo. No lo es. Una URL prefirmada es una **credencial al portador con fecha de caducidad**. Quien la tiene, entra; no porque el bucket sea público, sino porque la URL lleva dentro la firma de alguien que sí tenía permiso.

En esta nota reproduzco en laboratorio qué hace exactamente una URL prefirmada, qué pasa cuando se manipula, cuándo caduca y —lo más importante— por qué **no amplía permisos**: solo alcanza lo que alcanza quien la firmó. El laboratorio corre sobre [Floci](/blog/floci-vs-aws-emulator/), un emulador local de AWS, con validación de firmas activada, así que las denegaciones que verás son reales.

> Todo lo que sigue se prueba solo en cuentas propias o con autorización por escrito. Aquí es un emulador local en mi máquina, con la cuenta ficticia `000000000000`.

## El bucket está cerrado

Arranco como debe estar: un bucket privado, con los cuatro interruptores de Block Public Access en `true` y dos objetos dentro, `informe.txt` y `secreto.txt`. Un `GET` anónimo no entra.

![El bucket tiene Block Public Access activo y un GET anónimo devuelve AccessDenied](../../assets/blog/s3-urls-prefirmadas/01-bucket-privado.png)
*El bucket está cerrado a cal y canto. Como en la nota de [S3 expuesto](/blog/s3-expuesto/), esta es la base sana: sin acceso anónimo.*

Nada nuevo todavía. La pregunta es: ¿cómo dejo que alguien **sin credenciales de AWS** lea `informe.txt` durante un rato, sin tocar la política del bucket?

## La URL prefirmada: acceso temporal sin tocar la política

La respuesta es `aws s3 presign`. Genera una URL normal con unos parámetros extra en la query: el algoritmo de firma, la credencial del firmante, la fecha, el plazo de validez y una firma `SigV4` calculada localmente. No hay ninguna llamada al servidor para generarla: es matemática con la llave secreta del firmante.

![aws s3 presign genera una URL con firma SigV4 y curl anónimo descarga el objeto](../../assets/blog/s3-urls-prefirmadas/02-presign-funciona.png)
*La URL lleva `X-Amz-Signature`, `X-Amz-Expires` y la credencial del firmante. Un `curl` sin credenciales descarga el contenido: el acceso viaja dentro del enlace.*

El bucket sigue privado. No cambié ni una política. El acceso no vino de abrir el bucket, vino de **firmar** una petición concreta: este objeto, este método, durante este plazo.

## No se puede manipular

Esa firma cubre la petición entera: el objeto, el método y los parámetros. Si cambio cualquier cosa, la firma deja de cuadrar. Tomo la URL válida de `informe.txt` y, sin refirmar, le cambio el objeto a `secreto.txt`:

![Cambiar el objeto de la URL sin refirmar devuelve SignatureDoesNotMatch](../../assets/blog/s3-urls-prefirmadas/03-manipulada.png)
*`SignatureDoesNotMatch`. No puedo reutilizar una firma de un objeto para pedir otro. La URL sirve para lo que se firmó, y para nada más.*

Esto es clave para entender por qué el siguiente punto funciona como funciona: la firma ata la URL a una petición exacta.

## Caduca

El parámetro `X-Amz-Expires` fija el plazo en segundos. Firmo una URL válida **un segundo**, espero tres y la uso:

![Una URL con expiración de 1 segundo, usada después, devuelve Request has expired](../../assets/blog/s3-urls-prefirmadas/04-expira.png)
*`Request has expired`. Floci respeta la caducidad igual que AWS. El plazo no es decorativo: es la diferencia entre un enlace que vive minutos y uno que anda suelto por un chat durante semanas.*

El valor por defecto de la CLI es una hora; el máximo con SigV4 es siete días. Mi consejo de siempre: **el plazo más corto que haga el trabajo**. Una descarga que el usuario hace ahora no necesita una URL válida un día entero.

## Hereda los permisos del firmante, no los amplía

Aquí está el punto que más confusión genera. Una URL prefirmada **no concede permisos nuevos**: ejecuta la petición *como si la hiciera el firmante*. Si el firmante solo puede leer `informe.txt`, la URL solo sirve para `informe.txt`, aunque yo firme a mano una para `secreto.txt`.

Lo pruebo. Creo un usuario `app-lectora` con una política mínima —solo `s3:GetObject` sobre `informe.txt`— y firmo con sus llaves dos URLs: una para `informe.txt` y otra para `secreto.txt`.

![La URL de app-lectora lee informe.txt pero sobre secreto.txt devuelve AccessDenied por falta de política](../../assets/blog/s3-urls-prefirmadas/05-hereda-permisos.png)
*La firma de `secreto.txt` es válida (no la manipulé), pero al usarla S3 evalúa la identidad del firmante: `app-lectora` no tiene política que permita `s3:GetObject` sobre ese objeto, y la denega.*

Esto cambia cómo hay que pensar el riesgo. La pregunta no es "¿puedo firmar esta URL?" —firmar siempre se puede, es cálculo local—, sino "¿**qué** puede hacer la identidad con la que firmo?". Si tu backend firma URLs con un rol que tiene `s3:GetObject` sobre `*`, una sola de esas URLs filtrada, combinada con un atacante que adivine nombres de objetos, alcanza todo el bucket. Firma con [una identidad de mínimo privilegio](/blog/iam-minimo-privilegio-aws/), acotada al objeto o al prefijo que de verdad toca.

## Una URL de PUT escribe

El método también va dentro de la firma. Una URL de `GET` descarga; una de `PUT` **sube**. La CLI solo prefirma `GET`, así que para una de escritura uso el SDK (como haría una app real) y luego la uso con `curl -X PUT`, sin credenciales:

![Una URL prefirmada de PUT permite que un cliente anónimo suba un archivo al bucket](../../assets/blog/s3-urls-prefirmadas/06-presign-put.png)
*`http 200`: el archivo quedó en el bucket, subido por alguien sin credenciales de AWS. Una URL de carga mal acotada es una puerta de escritura abierta por el tiempo que dure.*

Las URLs de carga son útiles y comunes (subir desde el navegador sin pasar el archivo por tu servidor), pero exigen más cuidado: plazo corto, y del lado del firmante, condiciones sobre tamaño y tipo de contenido para que no te suban cualquier cosa.

## Cómo lo reviso

- **CloudTrail no distingue la URL, distingue al firmante.** Una descarga con URL prefirmada aparece en CloudTrail como un `GetObject` hecho por la **identidad que firmó**, no por un anónimo. Si ves `GetObject` de un rol de frontend a horas raras o sobre objetos que no corresponden, el enlace se salió de su carril.
- **S3 Server Access Logging / CloudTrail data events** te dan el detalle por objeto. Actívalos en buckets que sirven contenido por URLs prefirmadas.
- **Audita quién firma.** Busca roles y usuarios con `s3:GetObject`/`s3:PutObject` amplios que estén detrás de un generador de URLs. Ese es el permiso que realmente viaja en cada enlace.
- **Plazos.** Revisa el `ExpiresIn` en el código. Un valor de días para una descarga interactiva es una señal de alerta.
- **HTTPS.** Sirve siempre las URLs por TLS; una política de bucket con `aws:SecureTransport` ayuda a cerrar el `http` plano (ojo: eso Floci no lo evalúa, lo detallo en la nota de [S3 expuesto](/blog/s3-expuesto/)).

## Lista para llevarte

- [ ] Firma las URLs con una identidad de **mínimo privilegio**, acotada al objeto o prefijo, no con un rol con `s3:*`.
- [ ] Usa el **plazo más corto** que sirva (`ExpiresIn`); nada de días para descargas de ahora.
- [ ] Trata la URL como un **secreto**: no la metas en logs, analytics ni URLs que queden en historiales.
- [ ] Para cargas (`PUT`/POST), añade condiciones de **tamaño y tipo**; no dejes el método abierto.
- [ ] Mantén el bucket **privado** (Block Public Access): la URL prefirmada no necesita que abras nada.
- [ ] Vigila en **CloudTrail** los `GetObject`/`PutObject` de la identidad firmante, no de "un anónimo".

## Cierre

Una URL prefirmada no es un agujero ni una mala práctica: es la forma correcta de dar acceso temporal sin abrir el bucket. El error está en tratarla como un enlace inocente. Es una credencial: con un portador, un alcance y un reloj. Acota los tres —quién firma, a qué, por cuánto tiempo— y tendrás acceso temporal sin sorpresas.

En el laboratorio, Floci se portó igual que AWS en lo que importa: validó la firma, respetó la caducidad y evaluó la identidad del firmante antes de entregar el objeto. El único matiz fue de herramientas, no de S3: el SDK, por defecto, me firmaba la URL de `PUT` con el esquema antiguo `SigV2`; tuve que pedir `s3v4` explícito para que la validación de firmas la aceptara.
