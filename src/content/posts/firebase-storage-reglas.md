---
title: "Reglas de Firebase Storage: el bucket de archivos de tu app, abierto a cualquiera"
description: "Los archivos de tus usuarios en Firebase Storage se protegen con reglas, no con login. Lo reproduzco con el emulador y cierro el bucket por usuario."
date: 2026-12-17
cloud: gcp
tags: [GCP, Firebase, Storage, Security Rules, Autenticación]
draft: true
---

En la [nota de Firestore](/blog/firestore-reglas-modo-prueba/) vimos cómo el "modo prueba" deja tu base de datos abierta a Internet. Firebase tiene un gemelo para **archivos** —avatares, PDFs, lo que suben tus usuarios— que casi nadie mira con el mismo cuidado: **Firebase Storage**. Y comparte el mismo motor de reglas, con el mismo riesgo y una trampa extra que engaña hasta a quien "ya puso seguridad".

Esta nota es, otra vez, para quien está haciendo sus primeras apps: el bucket de archivos es tan fácil de dejar abierto como la base de datos, y una foto de perfil mal protegida puede ser el DNI escaneado de otra persona. Como el emulador de Firebase **sí evalúa las reglas de Storage**, la demo es real: subimos un archivo sin sesión, leemos el de otro usuario, y luego cerramos el bucket bien.

> Todo lo que sigue se prueba solo en proyectos propios o con autorización por escrito. Aquí es el emulador de Firebase en local, con el proyecto `demo-lab` (el prefijo `demo-` evita cualquier conexión a la nube real).

> **Antes de empezar.** Tres ideas para seguir la nota: **Firebase Storage** guarda archivos sobre Google Cloud Storage, pero el acceso desde apps lo deciden sus propias **Security Rules** (un archivo `storage.rules`, aparte del de Firestore); esas reglas se evalúan *en el servidor* en cada subida o descarga; y **`request.auth`** es quién pide: `null` si nadie inició sesión, o el `uid` del usuario autenticado. Los archivos viven en rutas (`usuarios/{uid}/perfil.txt`) que las reglas pueden mirar.

![Tres modos de reglas de Storage: abiertas dejan entrar a todos; 'cualquier sesión' deja que cualquiera lea la carpeta de otro; por usuario solo deja al dueño](../../assets/blog/firebase-storage-reglas/reglas.png)

*La misma petición pasa o se bloquea según la regla. Fíjate en la fila del medio: "pedir login" deja que cualquier usuario lea la carpeta de otro.*

## Modo prueba: cualquiera sube y baja

El peor caso, el que se copia de un tutorial para "probar rápido": `allow read, write: if true`. Es, literalmente, "deja a quien sea". Sin iniciar sesión, con un `curl` a la API REST del emulador, subo un archivo y lo descargo:

![Con reglas abiertas, un cliente anónimo sube un archivo (200) y lo descarga (200)](../../assets/blog/firebase-storage-reglas/01-modo-prueba.png)

*Sin token, con solo la URL del proyecto: `200` al subir y `200` al descargar. Cualquiera puede llenar tu bucket de basura, o bajarse todo lo que haya.*

## "Basta con iniciar sesión": el engaño más común

Aquí está la trampa propia de Storage. Mucha gente "arregla" lo anterior exigiendo sesión: `allow read, write: if request.auth != null`. Suena bien —"solo usuarios autenticados"— pero lee con cuidado lo que dice: **cualquiera que haya iniciado sesión puede leer y escribir cualquier archivo**, incluidos los de los demás. En una app con registro abierto, el atacante solo tiene que crearse una cuenta.

Lo pruebo con dos usuarios reales del emulador de Auth, Ana y Beto. Beto lee —y hasta pisa— el archivo de Ana:

![Con 'if request.auth != null': el anónimo recibe 403, pero Beto lee el archivo de Ana (200) y lo sobrescribe (200)](../../assets/blog/firebase-storage-reglas/02-cualquier-sesion.png)

*El anónimo rebota con `403`, sí. Pero Beto, otra sesión cualquiera, lee el archivo de Ana y lo sobrescribe. "Requiere login" no protege a un usuario de los demás: solo echa a los que no tienen cuenta.*

## Reglas por usuario: la identidad y la ruta deciden

La forma correcta mira **quién** pide y **qué** ruta toca. El patrón es "cada quien, solo dentro de su carpeta":

```javascript
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /usuarios/{uid}/{archivo=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

La regla exige sesión **y** que el `uid` de quien pide coincida con el `uid` de la carpeta. Cuatro pruebas: anónimo, la dueña, otro usuario, y la dueña de nuevo:

![Con reglas por usuario: anónimo 403, Ana escribe en su carpeta 200, Beto lee la de Ana 403, Ana lee la suya 200](../../assets/blog/firebase-storage-reglas/03-por-usuario.png)

*El anónimo no entra. Ana escribe en **su** carpeta. Beto, con su token válido, **no** puede leer la de Ana. Y Ana lee lo suyo sin problema. El acceso dejó de ser "todo o nada": es por identidad y por ruta.*

Una nota de honestidad sobre el laboratorio: el emulador descargó su propio *runtime* de reglas de Storage (`cloud-storage-rules-runtime`) y las evaluó en cada petición. Autentiqué con el `idToken` real que emite el emulador de Auth (cabecera `Authorization: Bearer ...`), y las reglas distinguieron anónimo, dueño y tercero exactamente como corresponde. La lógica de las reglas es demostrable en local, no solo "según la documentación".

## Cómo lo reviso

- **`if true` en `storage.rules`.** El modo prueba de los archivos. Alarma inmediata en producción.
- **`if request.auth != null` a secas.** El engaño de esta nota: deja que cualquier usuario toque los archivos de todos. Casi nunca es lo que quieres.
- **La ruta debe atar al dueño.** Usa `request.auth.uid` contra el `{uid}` de la ruta (o contra metadatos del archivo). Sin esa atadura, "autenticado" no significa "autorizado".
- **Valida el archivo, no solo quién sube.** En Storage puedes exigir tipo y tamaño: `request.resource.contentType.matches('image/.*')` y `request.resource.size < 5 * 1024 * 1024`. Evita que suban un ejecutable disfrazado de avatar.
- **No confíes en el cliente.** Ocultar el botón de subida no protege nada: la API REST sigue ahí. La defensa son las reglas, del lado del servidor.
- **Revisa Firestore también.** Tienen archivos de reglas distintos; cerrar uno no cierra el otro. Mira ambos con [la misma lupa](/blog/firestore-reglas-modo-prueba/).

## Lista para llevarte

- [ ] Cero `allow read, write: if true` en `storage.rules` de producción.
- [ ] Nada de `if request.auth != null` a secas para archivos de usuario.
- [ ] La regla ata `request.auth.uid` a la **ruta** (o a los metadatos) del archivo.
- [ ] **Niega por defecto** y abre carpeta por carpeta.
- [ ] Valida **tipo y tamaño** del archivo en la regla.
- [ ] Firestore **y** Storage revisados por separado.

## Cierre

Firebase Storage hereda lo bueno y lo malo de Firestore: reglas potentes del lado del servidor, pero fáciles de dejar abiertas al arrancar. Lo específico de los archivos es la trampa del medio —"con que inicien sesión basta"—, que da una falsa sensación de seguridad mientras deja a cada usuario husmeando en las carpetas de los demás. La corrección es la misma idea de siempre: la identidad y la ruta deciden, no el reloj ni el mero hecho de tener cuenta.

Para la charla, la secuencia que mejor entra es la fila del medio: iniciar sesión como un usuario cualquiera y bajarse el archivo "privado" de otro con un `curl`. Ver que "requiere login" no era seguridad convence más que cualquier explicación de las reglas.

Sobre el laboratorio: el emulador de Firebase fue fiel en lo esencial —cargó su runtime de reglas de Storage, las evaluó en cada subida y descarga, y distinguió anónimo, dueño y tercero con el `uid` real del token—. Lo que no reproduce es el entorno alrededor (App Check, cuotas, el IAM del proyecto, el CDN de descargas en producción), que se valida en la consola de Firebase y en la documentación de Google. Como siempre: el emulador prueba la lógica de las reglas; el resto, en la nube.
