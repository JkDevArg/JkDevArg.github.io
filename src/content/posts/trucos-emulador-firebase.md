---
title: "5 trucos del emulador de Firebase que te ahorran horas"
description: "Sembrar datos, resetear entre demos, saltar las reglas para preparar el escenario, crear usuarios sin correos reales y probar tus reglas en automático."
date: 2026-12-19
cloud: gcp
tags: [GCP, Firebase, Firestore, Emuladores, Laboratorio]
draft: true
---

El emulador de Firebase no es solo "Firestore apagado de Internet". Trae una caja de herramientas pensada justo para lo que hacemos en un lab: montar un escenario, romperlo, dejarlo como estaba y repetir. Aquí van cinco trucos que uso en cada demo y que casi nadie descubre al principio.

Todos parten del lab que armamos en [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/): el emulador corriendo con el proyecto `demo-lab`.

> Todo corre en local, sobre el proyecto `demo-lab` (el prefijo `demo-` evita cualquier conexión a Firebase real). Las técnicas se practican solo en proyectos propios o con autorización.

## 1. Siembra y conserva datos entre sesiones

Por defecto, cada vez que apagas el emulador pierdes todo. Para una clase eso es un fastidio: no quieres recrear usuarios y documentos en vivo. La solución son dos banderas.

Exporta el estado actual a una carpeta:

```bash
firebase emulators:export ./semilla --project demo-lab
```

Y la próxima vez, arranca desde esa semilla y vuelve a guardar al salir:

```bash
firebase emulators:start --project demo-lab --import=./semilla --export-on-exit
```

> 📸 **Captura `01-import-export`** — corre el `export` con datos ya cargados y luego el `start --import`, y guarda la salida (el aviso de *Importing data* al arrancar) en `ilustraciones/trucos-emulador-firebase/01-import-export.term`. Reemplaza esta línea por la imagen (`../../assets/blog/trucos-emulador-firebase/01-import-export.png`) con un pie como: *El escenario de la clase queda guardado; el emulador lo carga al arrancar.*

Ahora tu demo arranca siempre igual, con los datos exactos que preparaste. Versiona esa carpeta `semilla/` junto al repo del lab y cualquiera reproduce tu escenario.

## 2. Resetea todo entre demos, sin reiniciar

Cuando una demo termina y la siguiente necesita la base limpia, no hace falta apagar nada. El emulador expone endpoints de administración que **solo existen en local** para vaciar los datos:

```bash
# Borra TODOS los documentos de Firestore
curl -X DELETE 'http://127.0.0.1:8080/emulator/v1/projects/demo-lab/databases/(default)/documents'

# Borra TODAS las cuentas del emulador de Auth
curl -X DELETE 'http://127.0.0.1:9099/emulator/v1/projects/demo-lab/accounts'
```

> 📸 **Captura `02-reset`** — con datos cargados, corre los dos `DELETE` y una lectura antes/después para mostrar la base vacía. Guárdalo en `ilustraciones/trucos-emulador-firebase/02-reset.term`. Reemplaza esta línea por la imagen (`../../assets/blog/trucos-emulador-firebase/02-reset.png`) con un pie como: *Un comando y la base queda como recién creada: ideal entre dos demos.*

Átalo a un alias o a un botón de tu script y tendrás un "reset" instantáneo entre ejercicios.

## 3. Salta las reglas para preparar el escenario

Aquí está el truco que más tiempo ahorra. Si tus reglas están **cerradas** (como deben estar), no puedes sembrar datos con un `curl` normal: las reglas te bloquean. Pero el emulador de Firestore reconoce un token de administrador especial, `owner`, que **ignora las reglas**, igual que lo haría el Admin SDK en servidor:

```bash
curl -X POST \
  -H 'Authorization: Bearer owner' \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/usuarios?documentId=ana' \
  -H 'Content-Type: application/json' \
  -d '{"fields":{"nombre":{"stringValue":"Ana"}}}'
```

> 📸 **Captura `03-admin-bypass`** — con reglas cerradas (`if false`), muestra un `curl` normal rebotando con `403` y el mismo `curl` con `Authorization: Bearer owner` escribiendo con `200`. Guárdalo en `ilustraciones/trucos-emulador-firebase/03-admin-bypass.term`. Reemplaza esta línea por la imagen (`../../assets/blog/trucos-emulador-firebase/03-admin-bypass.png`) con un pie como: *El cliente anónimo no entra; el token `owner` siembra el dato como administrador, sin tocar las reglas.*

Así preparas el estado inicial (los documentos "víctima") con las reglas ya puestas, y luego atacas con un cliente normal. Es la diferencia entre montar el escenario *con* seguridad y tener que abrir todo para cargar datos.

## 4. Crea usuarios y tokens sin correos ni SMS reales

Para probar reglas por usuario necesitas identidades, pero no quieres mandar correos de verificación ni códigos SMS. El emulador de Auth te da usuarios reales —con su `uid` y su token— contra un endpoint local, y la clave de API es cualquier cosa porque no valida nada:

```bash
curl -X POST \
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=lab' \
  -H 'Content-Type: application/json' \
  -d '{"email":"ana@demo.test","password":"lab12345","returnSecureToken":true}'
```

> 📸 **Captura `04-usuario-auth`** — corre el `signUp` y guarda la respuesta (con `localId` y `idToken`) en `ilustraciones/trucos-emulador-firebase/04-usuario-auth.term`. Reemplaza esta línea por la imagen (`../../assets/blog/trucos-emulador-firebase/04-usuario-auth.png`) con un pie como: *Un usuario de prueba con su token, sin enviar un solo correo.*

Ese `idToken` es el que usas como `Authorization: Bearer <idToken>` para probar que "la dueña entra a su documento y no al de otro", justo como en [Firestore en modo prueba](/blog/firestore-reglas-modo-prueba/). También puedes crearlos a mano desde la UI del emulador en `127.0.0.1:4000`.

## 5. Prueba tus reglas en automático

La prueba manual con `curl` está bien para una demo, pero tus reglas merecen tests como cualquier otro código. La librería oficial `@firebase/rules-unit-testing` levanta un contexto por usuario y afirma qué debe pasar y qué debe fallar:

```javascript
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-lab',
  firestore: { rules: readFileSync('firestore.rules', 'utf8') },
});

const ana  = env.authenticatedContext('ana');
const otro = env.authenticatedContext('otro');

// Ana sí puede leer su propio documento
await assertSucceeds(ana.firestore().doc('usuarios/ana').get());
// Otro usuario NO puede leer el documento de Ana
await assertFails(otro.firestore().doc('usuarios/ana').get());
```

Se corre dentro del emulador con `firebase emulators:exec`, que lo levanta, ejecuta tus pruebas y lo apaga:

```bash
firebase emulators:exec --project demo-lab "node pruebas.mjs"
```

> 📸 **Captura `05-tests-reglas`** — corre el `emulators:exec` y guarda la salida con las pruebas en verde (y una en rojo a propósito para mostrar el fallo) en `ilustraciones/trucos-emulador-firebase/05-tests-reglas.term`. Reemplaza esta línea por la imagen (`../../assets/blog/trucos-emulador-firebase/05-tests-reglas.png`) con un pie como: *"Este usuario sí, este no", como prueba automática: las reglas dejan de ser un archivo que nadie verifica.*

Mete eso en tu CI y cada cambio de reglas se prueba solo. Las reglas dejan de ser el archivo que todos tocan y nadie valida.

## Lista para llevarte

- [ ] Datos de la demo guardados con `emulators:export` y cargados con `--import`.
- [ ] Un "reset" por REST a mano para limpiar entre ejercicios.
- [ ] Escenario sembrado con el token `owner`, **con las reglas ya cerradas**.
- [ ] Usuarios de prueba creados en el emulador de Auth, sin correos reales.
- [ ] Reglas con **tests automáticos** (`@firebase/rules-unit-testing`) en el CI.

## Cierre

El emulador de Firebase está hecho para este ciclo: preparar, romper, limpiar, repetir. Con estos cinco trucos tu lab deja de ser frágil —ya no recreas todo a mano— y tus reglas pasan de "espero que estén bien" a "las probé". En el siguiente tip cruzamos al lado de AWS: cómo preparar Floci para una demo de seguridad que diga la verdad.
