---
title: "Monta tu laboratorio de nube en 15 minutos"
description: "Un lab local con Floci (AWS) y el emulador de Firebase (GCP) para practicar ataques y defensas sin tocar la nube real ni pagar un centavo."
date: 2026-12-18
cloud: multicloud
tags: [Emuladores, Floci, Firebase, Laboratorio, DevSecOps]
draft: true
---

Casi todas las notas de este blog terminan con una demo: un bucket que se abre, un usuario que se escala, una base que entra sin contraseña. Y casi siempre me preguntan lo mismo: *"¿dónde practico esto sin romper nada ni gastar?"*. La respuesta es un **laboratorio local**: dos emuladores que corren en tu máquina, imitan a AWS y a Google Cloud, y no tocan ninguna cuenta real.

Esta nota abre una pequeña serie de tips sobre emuladores. Es la base: en quince minutos dejas listo el lab que usan los demás. Nada de tarjetas de crédito, nada de miedo a dejar algo encendido.

> Todo lo que sigue corre **solo en tu máquina**, contra emuladores locales. Ninguna llamada sale a AWS ni a Google Cloud de verdad. Aun así, las técnicas ofensivas se practican únicamente en recursos propios o con autorización por escrito.

> **Antes de empezar.** **Floci** es un emulador local de AWS de código abierto: levanta un contenedor que responde como la API de AWS en `http://127.0.0.1:4566`. El **emulador de Firebase** hace lo mismo con Firestore, Authentication y Storage de Google Cloud, y —lo importante para nosotros— **sí evalúa las reglas de seguridad**. Los dos son gratis y desechables: los enciendes, rompes cosas y los borras.

## Lo que necesitas

Cinco herramientas. Confirma que las tienes antes de seguir:

```bash
docker --version      # contenedores: aquí corre Floci
aws --version         # AWS CLI v2: le habla a Floci
node --version        # Node 18+: base de las herramientas de Firebase
firebase --version    # Firebase CLI: levanta el emulador (npm i -g firebase-tools)
java -version         # Java 17+: el emulador de Firestore y Storage lo necesita
```

Si falta alguna: Docker Desktop desde su web, la AWS CLI v2 desde la de AWS, Node desde nodejs.org, la Firebase CLI con `npm install -g firebase-tools`, y cualquier JDK reciente (Temurin, Zulu) para Java.

## Parte 1 — Floci (AWS) en marcha

Un solo comando levanta Floci. Fíjate en dos detalles que no son opcionales en un lab de seguridad:

```bash
docker run --rm -d --name floci \
  -p 127.0.0.1:4566:4566 \
  -e FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true \
  floci/floci:latest
```

- **`-p 127.0.0.1:4566:4566`** publica el puerto **solo en tu máquina**, no en toda la red. Sin el `127.0.0.1:`, cualquiera en tu Wi‑Fi podría hablarle a tu emulador.
- **`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`** enciende la evaluación de permisos IAM. Floci, por defecto, **acepta cualquier cosa y te trata como root**: cómodo para programar, inútil para probar seguridad, porque *todo pasa*. Con esta variable, un `AccessDenied` significa algo.

Que el log confirme que IAM está activo:

```bash
docker logs floci 2>&1 | grep 'IAM:'
# IAM: policy enforcement enabled
```

### Aísla la CLI antes de nada

Este es el paso que más cuesta y el que más salva. La AWS CLI usa tus perfiles y variables de entorno; basta un `AWS_PROFILE` olvidado para que tu "prueba" salga a una cuenta real. Antes de cualquier `aws`, aísla la sesión:

```bash
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_SESSION_TOKEN
export AWS_ENDPOINT_URL=http://127.0.0.1:4566
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_DEFAULT_REGION=us-east-1
export AWS_EC2_METADATA_DISABLED=true AWS_MAX_ATTEMPTS=1 AWS_PAGER=""
```

Ahora la pregunta de oro, la que hago siempre antes de correr nada: **¿a quién le estoy hablando?**

```bash
aws sts get-caller-identity --query '[Account,Arn]' --output text
```

> 📸 **Captura `01-identidad`** — corre el `get-caller-identity` de arriba y guarda la salida en `ilustraciones/lab-nube-15-minutos/01-identidad.term`. Debe mostrar `000000000000` y `arn:aws:iam::000000000000:root`. Reemplaza esta línea por la imagen (`../../assets/blog/lab-nube-15-minutos/01-identidad.png`) con un pie como: *Si en vez de `000000000000` ves tu número de cuenta real, estás hablándole a AWS: detente.*

Esa cuenta `000000000000` es la señal de que estás dentro del emulador. Si ahí aparece tu número de cuenta real, tus comandos están saliendo a AWS de verdad: corta y revisa el aislamiento.

> **En Windows (Git Bash).** Si más adelante creas llaves IAM que empiezan con `/`, Git Bash las convierte en rutas y rompen la firma. Evítalo con `export MSYS2_ENV_CONV_EXCL="AWS_SECRET_ACCESS_KEY;AWS_ACCESS_KEY_ID;AWS_SESSION_TOKEN"`.

Una última prueba de que todo responde: crea un bucket y lístalo.

```bash
aws s3 mb s3://lab-publico
aws s3 ls
```

> 📸 **Captura `02-primer-bucket`** — corre los dos comandos de arriba y guarda la salida en `ilustraciones/lab-nube-15-minutos/02-primer-bucket.term`. Reemplaza esta línea por la imagen (`../../assets/blog/lab-nube-15-minutos/02-primer-bucket.png`) con un pie como: *Floci responde: el bucket se crea y aparece en la lista. El lab de AWS está vivo.*

## Parte 2 — El emulador de Firebase (GCP) en marcha

Para el lado de Google Cloud, crea una carpeta nueva y tres archivos. Primero `firebase.json`, que dice qué emuladores levantar:

```json
{
  "emulators": {
    "auth":      { "port": 9099 },
    "firestore": { "port": 8080 },
    "storage":   { "port": 9199 },
    "ui":        { "enabled": true }
  },
  "firestore": { "rules": "firestore.rules" },
  "storage":   { "rules": "storage.rules" }
}
```

> **Puertos ocupados.** Si ya usas el `8080` (es común), cámbialo aquí por otro libre; el emulador no se pelea con tus otros servicios si le das un puerto propio.

Las reglas arrancan **cerradas** —negar por defecto es el buen hábito—. En `firestore.rules`:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} { allow read, write: if true; } // ⚠️ abierto solo para la prueba de humo
  }
}
```

Y un `storage.rules` equivalente:

```javascript
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} { allow read, write: if true; } // ⚠️ abierto solo para la prueba de humo
  }
}
```

Dejo las reglas en `if true` **a propósito**, solo para comprobar que el emulador arranca. Es justo el "modo prueba" peligroso del que hablo en [Firestore en modo prueba](/blog/firestore-reglas-modo-prueba/) y [reglas de Firebase Storage](/blog/firebase-storage-reglas/): ahí las cerramos como se debe.

Ahora levanta todo. El prefijo `demo-` en el proyecto es tu red de seguridad: con él, el emulador **nunca** se conecta a un proyecto real de Firebase.

```bash
firebase emulators:start --project demo-lab
```

> 📸 **Captura `03-emulador-arranca`** — corre el comando y guarda la tabla de arranque (los emuladores y sus puertos, más la URL de la UI) en `ilustraciones/lab-nube-15-minutos/03-emulador-arranca.term`. Reemplaza esta línea por la imagen (`../../assets/blog/lab-nube-15-minutos/03-emulador-arranca.png`) con un pie como: *Auth, Firestore y Storage arriba, y la consola del emulador en `127.0.0.1:4000`.*

La **UI del emulador** queda en `http://127.0.0.1:4000`: ahí ves los datos, los usuarios y los archivos sin escribir un comando. Para confirmar que la base responde, escribe un documento sin salir de tu máquina:

```bash
curl -X POST \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/notas?documentId=n1' \
  -H 'Content-Type: application/json' \
  -d '{"fields":{"texto":{"stringValue":"hola lab"}}}'
```

> 📸 **Captura `04-primer-documento`** — corre el `curl` y guarda la respuesta (`HTTP 200` con el documento creado) en `ilustraciones/lab-nube-15-minutos/04-primer-documento.term`. Reemplaza esta línea por la imagen (`../../assets/blog/lab-nube-15-minutos/04-primer-documento.png`) con un pie como: *El emulador de Firebase guarda el documento. El lab de GCP está vivo.*

## Apaga todo cuando termines

Un lab desechable no deja nada encendido:

```bash
docker rm -f floci       # apaga y borra Floci
# En la terminal del emulador de Firebase: Ctrl-C
```

Floci corre con `--rm`, así que no deja rastro al borrarlo. El emulador de Firebase se cierra con `Ctrl-C`; si quieres conservar los datos entre sesiones, se exportan —pero eso es tema del siguiente tip—.

## Lista para llevarte

- [ ] Docker, AWS CLI v2, Node, Firebase CLI y Java instalados.
- [ ] Floci con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true` y publicado **solo** en `127.0.0.1`.
- [ ] CLI aislada: `AWS_ENDPOINT_URL` explícito, sin perfiles, metadata desactivada.
- [ ] `sts get-caller-identity` muestra `000000000000` **antes** de correr nada.
- [ ] Firebase con un proyecto `demo-` (nunca uno real) y la UI en `127.0.0.1:4000`.
- [ ] Reglas de Firestore y Storage revisadas (aquí las abrí solo para la prueba de humo).
- [ ] Todo apagado al terminar.

## Cierre

Quince minutos y tienes dos nubes de mentira sobre las que practicar las de verdad. En los siguientes tips de la serie exprimimos este lab: trucos del emulador de Firebase para sembrar y revisar datos, y cómo preparar Floci para una demo en clase que no te mienta. Si dudas cuál emulador de AWS usar y por qué, lo comparo a fondo en [Floci vs AWS Emulator](/blog/floci-vs-aws-emulator/).

El lab te ahorra tiempo y sustos mientras aprendes. La seguridad de verdad, como siempre, se confirma donde corre de verdad: en la nube.
