---
title: "Cloud Storage en GCP: acceso público, uniform bucket-level access y URLs firmadas"
description: "En GCS el acceso a un objeto no vive en el objeto, vive en IAM. Lo muestro con un emulador local que, justamente por eso, sirve todo abierto."
date: 2026-12-09
cloud: gcp
tags: [GCP, Cloud Storage, IAM, URLs firmadas, Almacenamiento]
draft: false
---

Levanté un emulador local de Google Cloud Storage, subí un objeto y lo descargué sin ninguna credencial. ¿GCS es inseguro? No. Lo que pasa es que **el control de acceso de GCS no vive en el objeto** —ni en un emulador de almacenamiento—, vive en **IAM**. Y esa es, para mí, la mejor forma de entender cómo se asegura el almacenamiento en Google Cloud: viendo dónde está de verdad la decisión de "quién puede".

Cierro con esta la serie de tres notas sobre acceso a almacenamiento de objetos —[URLs prefirmadas en S3](/blog/s3-urls-prefirmadas/) y [SAS en Azure Blob](/blog/azure-blob-sas/)— y es también la segunda de GCP, después de la de [IAM y cuentas de servicio](/blog/iam-minimo-privilegio-gcp/). El emulador aquí es **fake-gcs-server**, y a diferencia de los otros dos (Floci y Azurite), este **no aplica control de acceso**. Lejos de ser un problema, lo uso como lo que enseña: dónde sí vive la seguridad.

> Todo lo que sigue se prueba solo en cuentas propias o con autorización por escrito. Aquí es fake-gcs-server en local; las afirmaciones sobre el comportamiento real de GCS las apoyo en la documentación de Google.

## El emulador sirve todo

Subo `reporte.txt` a un bucket y lo pido sin credenciales, por dos rutas distintas:

![Dos GET anónimos a fake-gcs devuelven el contenido del objeto con 200](../../assets/blog/gcs-acceso-firmado/01-sirve-todo.png)
*Sin firma y sin credenciales, el objeto sale. fake-gcs no evalúa acceso: almacena y sirve. En GCS real, ese mismo `GET` daría `403` salvo que el bucket conceda acceso a `allUsers`.*

Esto no es un bug del emulador: es su naturaleza. Un emulador de **almacenamiento** reproduce la API de objetos, no IAM. Y como el acceso en GCS lo decide IAM, el emulador no tiene con qué decir que no. La pregunta correcta, entonces, es: en GCS real, **¿dónde** se decide ese "quién puede"?

## Dónde vive el acceso en GCS: ACL, IAM y UBLA

GCS arrastra **dos** sistemas de control de acceso que conviven:

- **ACLs**: permisos **por objeto** (y por bucket), estilo heredado. Cada objeto puede tener su propia lista, e incluso conceder acceso a `allUsers`.
- **IAM**: roles sobre el **bucket** y el **proyecto**, el modelo moderno y consistente con el resto de GCP.

Dos sistemas a la vez es una fuente clásica de errores: un objeto puede quedar público por una ACL suelta aunque el IAM del bucket esté cerrado. La solución se llama **uniform bucket-level access (UBLA)**: al activarlo, **se apagan las ACLs** y el acceso se decide en un solo lugar, IAM del bucket.

![Diagrama: sin UBLA conviven ACLs e IAM; con UBLA solo manda IAM. Hacer público es conceder a allUsers; Public Access Prevention lo impide](../../assets/blog/gcs-acceso-firmado/modelo-acceso.png)
*Sin UBLA hay dos lugares que revisar; con UBLA, uno solo. Es la configuración recomendada: más simple de auditar y sin ACLs olvidadas.*

## Hacer público (y la baranda que lo impide)

En GCS "hacer público" un bucket es muy concreto: **conceder a `allUsers` o `allAuthenticatedUsers`** un rol de lectura, normalmente `roles/storage.objectViewer`. `allUsers` significa cualquiera en Internet, sin autenticarse. Es el equivalente directo del `Principal: "*"` de S3 o del nivel de acceso `blob` de Azure.

La baranda es **Public Access Prevention**. Activada (`enforced`), el bucket **no puede** concederse a `allUsers`/`allAuthenticatedUsers`, por más que alguien lo intente —ni por IAM ni por ACL—. Es el `Block Public Access` de GCP, y conviene imponerla con una política de organización para que aplique a todos los buckets.

## URLs firmadas: acceso temporal

¿Y cómo doy acceso a un objeto a alguien sin credenciales de GCP, sin hacerlo público? Con una **URL firmada**. Una cuenta de servicio firma —con su llave privada— una petición concreta, y el que recibe la URL la usa durante el plazo firmado. Genero una V4:

![Una URL firmada V4 con X-Goog-Algorithm GOOG4-RSA-SHA256, credencial de la cuenta de servicio, expiración y firma](../../assets/blog/gcs-acceso-firmado/02-url-firmada.png)
*`GOOG4-RSA-SHA256`: el algoritmo de firma. La credencial es la cuenta de servicio que firma, no el cliente. Es el mismo patrón que las [URLs prefirmadas de S3](/blog/s3-urls-prefirmadas/) y los [SAS de Azure](/blog/azure-blob-sas/): una credencial al portador, acotada y temporal.*

El acceso lo concede quien **firma** (su cuenta de servicio y sus permisos), no el bucket. Por eso las mismas reglas de siempre: firma con una cuenta de servicio de mínimo privilegio y con la caducidad más corta que sirva (el máximo en V4 es siete días; casi nunca lo necesitas). Honestidad del laboratorio: fake-gcs **no valida** esta firma —serviría igual sin ella—; en GCS real, la firma y el plazo sí se comprueban.

## Lo que el emulador no hace

Para que quede claro dónde está el límite, intento en el emulador justo lo que decide el acceso en GCS real:

![Activar UBLA se ignora (queda en False) y la API de IAM del bucket devuelve 404](../../assets/blog/gcs-acceso-firmado/03-no-emula-acceso.png)
*fake-gcs acepta la llamada para activar UBLA pero no la aplica, y la API de IAM del bucket ni existe (`404`). Lo que decide la seguridad de GCS es exactamente lo que el emulador no trae.*

De aquí sale la lección más útil de la nota: **no pruebes el control de acceso del almacenamiento en un emulador de almacenamiento**. Un bucket que "funciona en local" no te dice nada sobre quién puede leerlo en producción, porque esa decisión es de IAM. Lo mismo vale, en menor grado, para Floci y Azurite: sirven para muchísimo, pero el perímetro real —IAM, políticas de organización, redes— se valida en la nube y con la documentación.

## Cómo lo reviso

- **UBLA activado** en todos los buckets: `gcloud storage buckets describe gs://BUCKET` y revisa `uniformBucketLevelAccess`. Impónlo con política de organización.
- **Nada público por accidente:** busca bindings con `allUsers`/`allAuthenticatedUsers` en el IAM de los buckets; con UBLA no hay además ACLs sueltas que revisar.
- **Public Access Prevention en `enforced`**, idealmente heredada de la organización.
- **URLs firmadas:** audita qué cuenta de servicio firma y con qué permisos, y acorta los plazos; una llave de cuenta de servicio filtrada firma URLs para todo lo que esa cuenta alcance.
- **Registro:** activa los *Data Access audit logs* de Cloud Storage (no vienen por defecto) para ver lecturas y escrituras por identidad.
- **Perímetro:** para datos sensibles, **VPC Service Controls** limita desde dónde se puede acceder, más allá de IAM.

## Lista para llevarte

- [ ] **UBLA activado** en todos los buckets; ACLs fuera de juego.
- [ ] **Public Access Prevention** en `enforced`, heredada de la organización.
- [ ] Cero `allUsers`/`allAuthenticatedUsers` salvo que el contenido sea deliberadamente público.
- [ ] URLs firmadas con cuenta de servicio de **mínimo privilegio** y **plazo corto**.
- [ ] **Data Access logs** activos en los buckets que importan.
- [ ] No confundas "funciona en el emulador" con "el acceso está bien": eso se valida en IAM.

## Cierre

Las tres nubes resuelven lo mismo de formas parecidas: acceso público como interruptor peligroso, acceso temporal firmado para compartir sin abrir, y una llave o identidad poderosa que hay que cuidar. La diferencia de GCS es dónde pone la decisión: en **IAM del bucket**, no en el objeto. Si activas UBLA, cierras el acceso público con Public Access Prevention y firmas con cuentas de servicio acotadas, tienes el control en un solo sitio y fácil de auditar.

Y el emulador, con su límite y todo, dejó la mejor enseñanza de la serie: cuando un almacén te sirve todo sin preguntar, es que la seguridad estaba en otra capa. En GCS, esa capa es IAM.
