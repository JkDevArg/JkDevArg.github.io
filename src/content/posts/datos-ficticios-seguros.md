---
title: "Siembra datos ficticios en tu lab sin filtrar nada real"
description: "Los datos de tu lab terminan en el repo, en una captura o en una charla. Cómo sembrar información realista pero falsa, reproducible y segura de publicar."
date: 2026-12-22
cloud: multicloud
tags: [Buenas prácticas, Datos personales, Emuladores, Firebase, Floci]
draft: true
---

Montas un lab, lo llenas de datos "de ejemplo" para que la demo se vea real, y sin pensarlo copias un correo verdadero, un número de cuenta que tenías a mano, un nombre de un cliente. Luego ese lab viaja: lo subes al repo, lo muestras en una captura, sale en una charla, queda en la imagen de vista previa de un artículo. **Los datos de un laboratorio casi nunca se quedan en el laboratorio.** Por eso la regla es simple: que todo lo que siembres sea falso —pero realista—.

Es parte de la serie sobre emuladores, sobre el lab de [Monta tu laboratorio de nube en 15 minutos](/blog/lab-nube-15-minutos/). Y es, quizá, el tip más importante para quien va a publicar o enseñar lo que hace.

> Todo corre en local, sobre `demo-lab` y la cuenta de Floci `000000000000`. Nada de datos reales de personas, cuentas o clientes: ni propios ni —mucho menos— de terceros.

## La regla: nada real, ni siquiera "de relleno"

No hay dato real "inofensivo" en un lab. Un correo verdadero es un dato personal; un número de cuenta real es un identificador que no debería salir; una llave, aunque creas que está vencida, no se publica. Para cada cosa hay un reemplazo seguro y **reservado justamente para esto**:

| En vez de… | Usa… | Por qué es seguro |
|---|---|---|
| Un número de cuenta de AWS real | `123456789012`, `111122223333` | AWS los reserva para su documentación |
| Un correo real | `ana@example.test`, `soporte@example.com` | `example.*` y `.test` están reservados por RFC |
| Un nombre o DNI real | Generados con **faker** | Realistas, pero inventados |
| Una llave de acceso | `AKIAIOSFODNN7EXAMPLE` | Es la llave de ejemplo de la documentación de AWS |
| Un proyecto de Firebase real | Uno con prefijo `demo-` | El emulador nunca lo conecta a la nube |
| Un teléfono real | `+51 1 555 0100` (rango 555) | Rango reservado para ejemplos |

Si un dato no encaja en esa tabla, no va al lab.

## Datos falsos, pero reproducibles

Para que la demo sea la misma cada vez (y la puedas versionar), genera los datos con una **semilla fija**. Con `@faker-js/faker` (`npm i -D @faker-js/faker`):

```javascript
import { faker } from '@faker-js/faker';

faker.seed(42); // misma semilla → mismos datos en cada corrida

const usuarios = Array.from({ length: 5 }, (_, i) => ({
  id: `u-${String(i + 1).padStart(3, '0')}`,
  nombre: faker.person.fullName(),
  // fuerza el dominio reservado: no dejes que el generador elija uno real
  email: `${faker.internet.username().toLowerCase()}@example.test`,
  ciudad: faker.location.city(),
}));

console.log(usuarios);
```

> 📸 **Captura `01-faker`** — corre el script con `node semilla.mjs` y guarda la salida (los 5 usuarios inventados, todos con `@example.test`) en `ilustraciones/datos-ficticios-seguros/01-faker.term`. Reemplaza esta línea por la imagen (`../../assets/blog/datos-ficticios-seguros/01-faker.png`) con un pie como: *Datos realistas y reproducibles, sin una sola persona real detrás.*

El detalle que más se escapa: **el correo**. Muchos generadores producen dominios que existen; por eso aquí lo construyo a mano con `@example.test`. Un nombre inventado con un dominio real sigue pudiendo llegar a un buzón de verdad.

## Siémbralos en Firebase

Con las reglas ya cerradas, usa el token de administrador `owner` (lo vimos en [5 trucos del emulador de Firebase](/blog/trucos-emulador-firebase/)) para cargar el escenario:

```bash
curl -X POST -H 'Authorization: Bearer owner' \
  'http://127.0.0.1:8080/v1/projects/demo-lab/databases/(default)/documents/usuarios?documentId=u-001' \
  -H 'Content-Type: application/json' \
  -d '{"fields":{"nombre":{"stringValue":"Valentina Ríos"},"email":{"stringValue":"vrios@example.test"}}}'
```

> 📸 **Captura `02-firestore`** — siembra dos o tres usuarios y muéstralos en la UI del emulador (`127.0.0.1:4000`) o con una lectura. Guárdalo en `ilustraciones/datos-ficticios-seguros/02-firestore.term`. Reemplaza esta línea por la imagen (`../../assets/blog/datos-ficticios-seguros/02-firestore.png`) con un pie como: *El escenario cargado: nombres creíbles, correos `@example.test`, cero datos reales.*

## Siémbralos en Floci

Lo mismo del lado de AWS. Una tabla de DynamoDB con registros inventados —incluido el número de cuenta de documentación—:

```bash
aws dynamodb create-table --table-name clientes \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

aws dynamodb put-item --table-name clientes --item '{
  "id":     {"S":"c-001"},
  "nombre": {"S":"Valentina Ríos"},
  "email":  {"S":"vrios@example.test"},
  "cuenta": {"S":"123456789012"}
}'
```

> 📸 **Captura `03-dynamodb`** — crea la tabla, inserta un par de ítems y léelos con `aws dynamodb scan --table-name clientes`. Guárdalo en `ilustraciones/datos-ficticios-seguros/03-dynamodb.term`. Reemplaza esta línea por la imagen (`../../assets/blog/datos-ficticios-seguros/03-dynamodb.png`) con un pie como: *Mismos datos ficticios del lado de AWS: la cuenta `123456789012` es la reservada para ejemplos.*

## Piensa en lo que se publica, no solo en lo que corre

El riesgo no es el emulador: es lo que sale de él. Antes de subir el repo, pegar una captura o generar la imagen de un artículo, pregúntate si algún dato real se coló. Si sembraste bien, la respuesta es no y puedes publicar sin revisar línea por línea. Versiona tu `semilla.mjs` junto al lab: quien lo clone obtiene el mismo escenario, falso y seguro.

## Lista para llevarte

- [ ] Números de cuenta solo `123456789012` / `111122223333`.
- [ ] Correos con `@example.com`, `@example.org` o `@example.test`.
- [ ] Nombres y PII **generados**, nunca copiados de alguien real.
- [ ] Llaves y secretos de ejemplo (`AKIAIOSFODNN7EXAMPLE`), jamás uno real "vencido".
- [ ] Proyectos `demo-` y datos con **semilla fija** para reproducir.
- [ ] Revisado qué sale del lab: repo, capturas, imágenes de vista previa.

## Cierre

Un lab lleno de datos falsos se puede compartir sin miedo: ese es justo el punto de un laboratorio. La disciplina de no meter nunca un dato real no es burocracia; es lo que te deja publicar, enseñar y versionar tu trabajo con tranquilidad. En el siguiente tip usamos este lab para algo más: probar si tu detección saltaría cuando alguien hace lo que no debe.
