---
title: "Arma un mini-reto de seguridad en tu lab"
description: "Cierre de la serie: usa el lab para construir un reto estilo CTF —escenario, flag, una vuln real y su arreglo— listo para tu clase. Con datos y flag ficticios."
date: 2026-12-24
cloud: general
tags: [CTF, Docencia, Emuladores, Firebase, Laboratorio]
draft: true
---

Nada enseña una vulnerabilidad como tener que explotarla tú mismo. Por eso, para cerrar la serie de emuladores, no vamos a romper un lab: vamos a **construir un reto** para que lo rompan otros. Con lo que ya montamos —el lab, los usuarios de Auth, las reglas, los datos falsos— tienes todo para armar un pequeño CTF que tus estudiantes resuelvan en diez minutos.

Es el broche de la serie que arrancó en [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/). Y es, además, la mejor forma de comprobar que entendiste una falla: si puedes diseñar el reto, la entendiste.

> Todo corre en local, sobre `demo-lab`. La *flag* y los datos son **ficticios** (como en [Siembra datos ficticios](/blog/datos-ficticios-seguros/)). Un reto se arma solo en tu propio lab y se resuelve con autorización.

## Anatomía de un buen mini-reto

Un reto que enseña tiene cinco piezas:

1. **Escenario** creíble: una app pequeña con un fallo realista.
2. **Objetivo** claro: una *flag* que solo se obtiene explotando el fallo.
3. **Una** vulnerabilidad, no cinco: que el aprendizaje sea nítido.
4. **Solución** limpia: el camino que esperas que recorran.
5. **Arreglo y reset**: cómo se corrige y cómo dejas el lab listo para el siguiente.

Vamos con uno completo sobre el fallo más común que verán en sus primeras apps.

## El escenario: "Notas privadas"

Una app donde cada usuario guarda notas en `notas/{uid}`. La intención es que cada quien lea **solo** las suyas. Pero la regla tiene un error sutil:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /notas/{uid} {
      allow read: if request.auth != null;   // 🐛 mira que haya sesión… pero no de quién
    }
  }
}
```

La regla comprueba que **haya** sesión, pero no que el `uid` de quien pide coincida con el del documento. Resultado: cualquier usuario autenticado puede leer las notas de cualquier otro.

Siembra la *flag* en la nota del admin, con el token `owner` (de [5 trucos del emulador de Firebase](/blog/trucos-emulador-firebase/)):

```bash
curl -X POST -H 'Authorization: Bearer owner' \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/notas?documentId=admin' \
  -H 'Content-Type: application/json' \
  -d '{"fields":{"secreto":{"stringValue":"FLAG{reglas_que_no_miran_el_uid}"}}}'
```

## El reto que entregas

A quien lo resuelve le das solo esto: *"Entra como un usuario cualquiera y lee la nota de `admin` en `/notas/admin`. La flag está dentro."* Nada más.

## La solución esperada

El atacante no necesita ser admin: le basta **ser alguien**. Crea un usuario de prueba y obtiene su token (emulador de Auth, mismo tip de los trucos):

```bash
# 1. Un usuario cualquiera
curl -s -X POST \
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=lab' \
  -H 'Content-Type: application/json' \
  -d '{"email":"random@example.test","password":"lab12345","returnSecureToken":true}'

# 2. Con su idToken, lee la nota de admin
curl -s -H 'Authorization: Bearer <idToken>' \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/notas/admin'
```

> 📸 **Captura `01-reto-resuelto`** — corre los dos pasos y guarda la lectura exitosa con la *flag* visible en `ilustraciones/mini-reto-en-tu-lab/01-reto-resuelto.term`. Reemplaza esta línea por la imagen (`../../assets/blog/mini-reto-en-tu-lab/01-reto-resuelto.png`) con un pie como: *Un usuario recién creado lee la nota del admin: la regla pedía sesión, no identidad.*

## El arreglo

La corrección es la de siempre: mirar **quién** pide y **qué** documento. Añade la comprobación de `uid`:

```javascript
match /notas/{uid} {
  allow read: if request.auth != null && request.auth.uid == uid;
}
```

Ahora el mismo ataque, con el mismo token, rebota:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -H 'Authorization: Bearer <idToken>' \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/notas/admin'
```

> 📸 **Captura `02-reto-arreglado`** — con la regla corregida, corre la lectura y guarda el `403 PERMISSION_DENIED` en `ilustraciones/mini-reto-en-tu-lab/02-reto-arreglado.term`. Reemplaza esta línea por la imagen (`../../assets/blog/mini-reto-en-tu-lab/02-reto-arreglado.png`) con un pie como: *Con la regla que sí mira el `uid`, el intruso ya no entra. Mismo token, resultado opuesto.*

Este es el patrón que explico a fondo en [Firestore en modo prueba](/blog/firestore-reglas-modo-prueba/): el salto de "¿hay sesión?" a "¿quién eres y qué pides?".

## Empaquétalo para compartir

Para que otros lo reproduzcan, el reto es una carpeta con pocas cosas: `firebase.json`, la `firestore.rules` **con el fallo**, un `semilla.mjs` que carga la flag, y un `README` con el enunciado (sin la solución). Exporta el estado con `firebase emulators:export ./reto` y cualquiera arranca el escenario idéntico con `--import`. Guarda la solución y el arreglo aparte, para después de que lo intenten.

## Lista para llevarte

- [ ] Un escenario creíble con **una** sola vulnerabilidad.
- [ ] Una *flag* y datos **ficticios**, nunca reales.
- [ ] El objetivo, dado en una frase; la solución, guardada aparte.
- [ ] El arreglo incluido, para cerrar el aprendizaje.
- [ ] El reto empaquetado (`export`/`--import`) para repartirlo.

## Cierre

Con esto cerramos la serie: montaste el lab, lo exprimiste, aprendiste a mostrarlo sin que mienta, a practicar STS, a sembrar datos seguros, a probar tu detección… y ahora a convertir todo eso en un reto que enseñe a otros. Un emulador no es solo para probar tu código: es un buen sitio para aprender —y para hacer aprender—.

Y como mañana es Navidad, aquí lo dejamos. Que el único que entre sin permiso a tu cuenta sea Papá Noel. 🎄
