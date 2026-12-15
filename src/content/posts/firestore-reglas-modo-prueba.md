---
title: "Firestore en modo prueba: la base de datos que dejaste abierta a Internet"
description: "El 'modo prueba' de Firestore abre tu base a cualquiera por 30 días. Lo reproduzco con el emulador de Firebase y lo cierro con reglas por usuario."
date: 2026-12-14
cloud: gcp
tags: [GCP, Firebase, Firestore, Security Rules, Autenticación]
draft: true
---

Si has hecho una app con Firebase, conoces el momento: creas la base de datos, Firestore te ofrece **"empezar en modo prueba"**, le das clic para salir del paso, y sigues programando. Lo que quizá no viste es la letra pequeña: el modo prueba deja tu base **abierta a cualquiera en Internet durante 30 días**. Y como el reloj corre callado, muchas apps llegan a producción con esas reglas intactas —o con el plazo extendido "para que no moleste"—.

Esta nota es para los estudiantes que están haciendo sus primeras apps, porque es el error que más les va a tocar de cerca. Y lo bueno es que el emulador de Firebase **sí evalúa las reglas de seguridad**, así que la demo es real: vamos a abrir una base, entrar sin iniciar sesión, y luego cerrarla bien.

> Todo lo que sigue se prueba solo en proyectos propios o con autorización por escrito. Aquí es el emulador de Firebase en local, con el proyecto `demo-lab` (el prefijo `demo-` evita cualquier conexión a la nube real).

> **Antes de empezar.** Tres ideas para seguir la nota: **Firestore** es la base de datos de documentos de Firebase/Google Cloud; las **Security Rules** son un archivo (`firestore.rules`) que decide quién puede leer o escribir cada documento, y se evalúan *en el servidor* en cada petición; y **`request.auth`** es quién hace la petición: vale `null` si nadie inició sesión, o trae el `uid` del usuario autenticado.

## Dónde vive el acceso en Firestore

A diferencia de un bucket de almacenamiento —donde el acceso lo decide [IAM](/blog/gcs-acceso-firmado/)—, en Firestore el acceso lo deciden **las Security Rules**. Es código declarativo que corre en cada lectura y escritura, antes de tocar los datos. El cliente (una app web, un móvil, o un simple `curl`) no puede saltárselas: se evalúan del lado del servidor.

![Comparación de tres modos de reglas: abiertas dejan entrar a todos; modo prueba vencido bloquea a todos; por usuario deja entrar solo al dueño](../../assets/blog/firestore-reglas-modo-prueba/reglas.png)

*La misma petición pasa o se bloquea según qué reglas estén puestas. El cliente es el mismo; lo que cambia es la regla.*

## Reglas abiertas: cualquiera entra

Empecemos por el peor caso, el que a veces se copia de un tutorial: `allow read, write: if true`. Significa literalmente "deja leer y escribir a quien sea". Sin iniciar sesión, con un simple `curl` a la API REST, escribo y leo un documento:

![Un cliente anónimo escribe y lee un documento con reglas abiertas, HTTP 200 en ambos casos](../../assets/blog/firestore-reglas-modo-prueba/01-abierto.png)

*Sin token, sin autenticación, `200` en escritura y en lectura. Cualquiera con la URL de tu proyecto puede volcar tu base entera o reescribirla. Esto es lo que significa, en la práctica, una base "abierta".*

El modo prueba de Firebase es exactamente esto, con una venda: añade una condición de fecha.

## Modo prueba: una fecha, no una defensa

Cuando eliges "modo prueba", Firebase no pone `if true`; pone algo así:

```javascript
allow read, write: if request.time < timestamp.date(2026, 1, 8);
```

Parece seguridad, pero no lo es: es un **plazo**. Hasta esa fecha, abierto a todos; después, cerrado a todos. No distingue usuarios, no protege datos; solo cuenta los días. El problema es doble: mientras el plazo no vence, tu base está tan abierta como con `if true`; y cuando vence, tu app se rompe para todo el mundo —incluidos tus usuarios legítimos—, lo que empuja a muchos a "arreglarlo" extendiendo la fecha en vez de poner reglas de verdad.

Con el plazo ya vencido, el mismo cliente que antes entraba ahora recibe un portazo:

![Con el modo prueba vencido, lectura y escritura anónimas devuelven 403 PERMISSION_DENIED](../../assets/blog/firestore-reglas-modo-prueba/02-modo-prueba-vencido.png)

*`403 PERMISSION_DENIED`, y el emulador hasta dice qué regla falló (`false for 'get' @ L6`). Útil para depurar; pero fíjate: bloquea a todos, no solo a los intrusos. "Cerrado para todos" no es lo mismo que "seguro".*

## Reglas por usuario: la identidad y la ruta deciden

La forma correcta no mira el reloj: mira **quién** pide y **qué** documento. El patrón más común es "cada usuario solo toca su propio documento":

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /usuarios/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

La regla dice: solo si hay sesión (`request.auth != null`) y el `uid` de quien pide coincide con el `uid` del documento. Lo pruebo con tres peticiones: un anónimo, la dueña (con su token real, emitido por el emulador de Auth), y la dueña intentando leer el documento de otro:

![Tres pruebas: anónimo 403, la dueña con token entra a su doc (200), la dueña a otro doc 403](../../assets/blog/firestore-reglas-modo-prueba/03-por-usuario.png)

*El anónimo no entra. La dueña entra a **su** documento. Y la misma dueña, con su token válido, **no** puede leer el de otro usuario. El acceso ya no es "todo o nada": es por identidad.*

Ese es el salto mental que vale la pena para la charla: pasar de "¿está abierta o cerrada?" a "¿quién puede tocar qué?". Las reglas son un lenguaje pequeño pero expresivo; con `request.auth`, la ruta del documento y los datos (`resource.data`), puedes modelar casi cualquier política.

## Cómo lo reviso

- **Busca `if true` y condiciones de fecha.** En `firestore.rules`, cualquier `allow ... if true` o `if request.time < timestamp.date(...)` es una alarma. Son modo prueba disfrazado.
- **Niega por defecto.** Empieza con todo cerrado y abre documento por documento. Lo que no tenga una regla que lo permita, queda denegado.
- **Prueba las reglas, no solo la app.** El emulador y `@firebase/rules-unit-testing` te dejan escribir pruebas automáticas de "este usuario sí, este no". Que las reglas tengan tests, como el código.
- **No confíes en el cliente.** Ocultar un botón en la app no protege nada: la API REST sigue ahí. La defensa son las reglas, siempre del lado del servidor.
- **Revisa también Storage.** Firebase Storage tiene su propio archivo de reglas con el mismo riesgo de modo prueba. Míralo con la misma lupa.
- **En Google Cloud "de verdad".** Si usas Firestore vía Google Cloud sin Firebase, el acceso lo gobierna [IAM](/blog/iam-minimo-privilegio-gcp/); las Security Rules son la capa de Firebase para clientes no confiables (apps, móviles).

## Lista para llevarte

- [ ] Cero `allow read, write: if true` en producción.
- [ ] Nada de reglas basadas en **fecha** (`request.time < ...`): no son seguridad.
- [ ] Reglas que miran **`request.auth`** y la **ruta/datos** del documento.
- [ ] **Niega por defecto** y abre lo mínimo, documento por documento.
- [ ] **Pruebas automáticas** de las reglas con el emulador.
- [ ] Las reglas de **Storage** revisadas con el mismo criterio.

## Cierre

El "modo prueba" de Firestore no es malicioso: es una comodidad para arrancar rápido. El peligro es olvidar que es temporal y abierto, y que esos 30 días corren mientras tú programas otra cosa. La corrección no es complicada —reglas que miran quién pide y qué documento— y, como vimos, se puede escribir y probar en local antes de publicar nada.

Para la charla, la secuencia que mejor funciona es esta: entrar a la base con un `curl` sin contraseña ("esto es tu base en modo prueba"), y luego, con las reglas por usuario, ver cómo el mismo `curl` rebota con `403`. Nada convence más a alguien que hace apps que ver su propia base abierta a un comando de una línea.

Sobre el laboratorio: el emulador de Firebase fue fiel en lo esencial —evaluó las reglas en cada petición, distinguió anónimo de autenticado, aplicó la condición de fecha y respetó la coincidencia de `uid`—. Lo que no reproduce es el ecosistema alrededor (cuotas, App Check, reglas de Storage en producción, IAM del proyecto), que se valida en la consola de Firebase y en la documentación de Google. Como siempre: el emulador prueba la lógica de las reglas; el resto, en la nube.
