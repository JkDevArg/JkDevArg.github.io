---
title: "Lo que un pentester siempre encuentra en Google Cloud: IAM y cuentas de servicio"
description: Los hallazgos de IAM más comunes al auditar Google Cloud, desde roles básicos hasta llaves de cuentas de servicio, y cómo llevarlos al mínimo privilegio.
date: 2026-12-02
cloud: gcp
tags: [IAM, Mínimo privilegio, Pentesting, Cuentas de servicio]
---

En Google Cloud la identidad también es el perímetro, pero el modelo es distinto al de AWS.
Los permisos se asignan con **roles** a **principales** (usuarios, grupos, cuentas de
servicio) sobre un recurso, y se **heredan** hacia abajo: organización → carpetas →
proyectos → recursos. Y las cuentas de servicio son a la vez una identidad y un recurso al
que otros pueden tener permiso.

Esas dos ideas, herencia y cuentas de servicio, explican casi todos los hallazgos que se
repiten al revisar un entorno de GCP.

> Todo lo que sigue se prueba **solo en proyectos propios o con autorización por escrito**.
> Los identificadores son de ejemplo.

## 1. Roles básicos en todas partes

Google Cloud tiene tres roles **básicos** heredados de su primera versión: Owner, Editor y
Viewer. Son enormes. `roles/editor` permite crear, modificar y borrar casi cualquier recurso
del proyecto. Es el equivalente a dar `"Action": "*"` en AWS, y aparece asignado a personas,
a grupos completos y a cuentas de servicio de aplicaciones.

```json
{
  "bindings": [
    {
      "role": "roles/editor",
      "members": [
        "group:desarrollo@example.com",
        "serviceAccount:app-reportes@mi-proyecto.iam.gserviceaccount.com"
      ]
    }
  ]
}
```

La corrección es usar roles **predefinidos** acotados, y asignarlos sobre el recurso concreto
en lugar del proyecto entero. Si la aplicación solo lee objetos de un bucket:

```bash
gcloud storage buckets add-iam-policy-binding gs://reportes-app-ejemplo \
  --member="serviceAccount:app-reportes@mi-proyecto.iam.gserviceaccount.com" \
  --role="roles/storage.objectViewer"
```

## 2. La cuenta de servicio predeterminada de Compute Engine

Cada proyecto con Compute Engine tiene una cuenta de servicio predeterminada
(`NUMERO-DEL-PROYECTO-compute@developer.gserviceaccount.com`). En muchos proyectos, sobre todo
en organizaciones antiguas, recibió automáticamente el rol **Editor**, y las VMs la usan por
defecto.

Para un atacante significa esto: cualquier código que se ejecute en esa VM, o un SSRF que
alcance el servidor de metadatos, obtiene un token con permisos de Editor sobre todo el
proyecto:

```bash
curl -H "Metadata-Flavor: Google" \
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token"
```

La cabecera `Metadata-Flavor: Google` es obligatoria, lo que complica los SSRF más simples,
pero no los que permiten controlar cabeceras.

La corrección: una cuenta de servicio **propia por carga de trabajo**, con solo los roles que
necesita, y quitarle el rol Editor a la predeterminada. La política de organización
`iam.automaticIamGrantsForDefaultServiceAccounts` evita que vuelva a recibirlo en proyectos
nuevos.

## 3. Llaves de cuentas de servicio que no expiran

Las llaves JSON de una cuenta de servicio son el equivalente a las llaves de acceso de un
usuario IAM de AWS: por defecto no expiran. Aparecen en repositorios, en variables de un CI,
en laptops y en imágenes de contenedores.

Lo que funciona mejor:

- **Bloquear su creación** con la política de organización `iam.disableServiceAccountKeyCreation`.
- **Personas:** suplantar la cuenta de servicio en vez de descargar su llave:

```bash
gcloud storage ls gs://reportes-app-ejemplo \
  --impersonate-service-account=app-reportes@mi-proyecto.iam.gserviceaccount.com
```

- **Pipelines y otras nubes:** Workload Identity Federation. Con GitHub Actions, por ejemplo,
  el proveedor confía en los tokens de GitHub, pero solo de tu repositorio:

```bash
gcloud iam workload-identity-pools providers create-oidc github \
  --location="global" \
  --workload-identity-pool="ci" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='mi-org/mi-repo'"
```

## 4. Suplantación de cuentas de servicio a nivel de proyecto

Es el camino de escalada favorito en GCP, el equivalente al `iam:PassRole` de AWS. Dos
permisos deciden quién puede usar una cuenta de servicio:

- `iam.serviceAccounts.actAs` (rol **Service Account User**): asociar la cuenta de servicio a
  una VM, una función o un servicio de Cloud Run, y ejecutar código con sus permisos.
- `iam.serviceAccounts.getAccessToken` (rol **Service Account Token Creator**): obtener
  directamente un token de la cuenta de servicio.

El hallazgo típico es que esos roles están asignados **en el proyecto**. Entonces aplican a
**todas** las cuentas de servicio del proyecto, incluida la que tiene permisos de
administrador. Quien tenga uno de ellos puede convertirse en cualquiera.

La corrección es asignarlos sobre la cuenta de servicio concreta:

```bash
gcloud iam service-accounts add-iam-policy-binding \
  app-reportes@mi-proyecto.iam.gserviceaccount.com \
  --member="user:dev@example.com" \
  --role="roles/iam.serviceAccountUser"
```

Otros permisos que permiten escalar y conviene vigilar en roles personalizados:
`iam.serviceAccountKeys.create` (crear una llave para otra cuenta de servicio) y
`resourcemanager.projects.setIamPolicy` (darse a sí mismo cualquier rol).

## 5. `allUsers` y `allAuthenticatedUsers`

Dos principales especiales que hacen público un recurso:

- `allUsers`: cualquier persona en internet, sin iniciar sesión.
- `allAuthenticatedUsers`: cualquier persona con **cualquier** cuenta de Google, no solo las de
  tu organización. Es un error frecuente pensar que significa "usuarios de mi empresa".

Aparecen en buckets de Cloud Storage, datasets de BigQuery, funciones y servicios de Cloud
Run. A veces es intencional (una API pública), pero hay que poder justificarlo uno por uno.

Las barandas: `storage.publicAccessPrevention` para buckets e `iam.allowedPolicyMemberDomains`
para que solo se puedan asignar roles a identidades de tus dominios.

## 6. Permisos heredados y permisos que nadie usa

Por la herencia, un rol asignado en una carpeta o en la organización vale en todos los
proyectos de abajo. Es habitual encontrar un Editor en una carpeta que nadie recuerda,
y al revisar solo la política de cada proyecto, no se ve.

Para lo que sí se ve pero sobra, Google Cloud tiene el **Recomendador de IAM**: compara los
permisos de cada principal con lo que usó en los últimos 90 días y propone un rol más chico
o quitar el que no se usa.

Y para lo que nunca debe ocurrir, independientemente de los roles: **políticas de denegación
de IAM** (*deny policies*) y **políticas de organización**.

## Cómo lo detecto

Con una credencial y autorización, lo primero es saber quién soy y qué puedo ver:

```bash
# Quién soy y en qué proyecto
gcloud auth list
gcloud config list

# Política de IAM del proyecto (y de la carpeta u organización, si hay permisos)
gcloud projects get-iam-policy mi-proyecto --format=json
gcloud organizations get-iam-policy ORG_ID --format=json

# Cuentas de servicio y sus llaves creadas por usuarios
gcloud iam service-accounts list --project=mi-proyecto
gcloud iam service-accounts keys list \
  --iam-account=app-reportes@mi-proyecto.iam.gserviceaccount.com --managed-by=user
```

Cloud Asset Inventory busca en todas las políticas de la organización de una vez, herencia
incluida:

```bash
# Recursos públicos
gcloud asset search-all-iam-policies --scope=organizations/ORG_ID --query="policy:allUsers"

# Dónde está asignado Editor
gcloud asset search-all-iam-policies --scope=organizations/ORG_ID --query="policy:roles/editor"

# Qué puede hacer realmente una identidad, sumando todo lo heredado
gcloud asset analyze-iam-policy --organization=ORG_ID --identity="user:dev@example.com"

# Recomendaciones de mínimo privilegio basadas en el uso real
gcloud recommender recommendations list --project=mi-proyecto \
  --location=global --recommender=google.iam.policy.Recommender
```

Y de herramientas de código abierto: **Prowler** (`prowler gcp`) y **ScoutSuite** revisan los
controles de seguridad del proyecto, incluido IAM.

## AWS y Google Cloud, lado a lado

Si vienes del [artículo de AWS](/blog/iam-minimo-privilegio-aws/), esta es la equivalencia
aproximada:

| En AWS | En Google Cloud |
| --- | --- |
| Políticas con `"Action": "*"` | Roles básicos (Owner, Editor) |
| `iam:PassRole` | `iam.serviceAccounts.actAs` |
| Llaves de acceso de usuarios IAM | Llaves JSON de cuentas de servicio |
| Metadatos de EC2 (IMDS) | Servidor de metadatos de Compute Engine |
| OIDC para el CI | Workload Identity Federation |
| Acceso no usado de Access Analyzer | Recomendador de IAM |
| SCPs de AWS Organizations | Políticas de denegación de IAM y políticas de organización |

## Lista para llevarte

- [ ] Ningún rol básico (Owner, Editor) en cuentas de servicio de aplicaciones; en personas, solo con justificación.
- [ ] Una cuenta de servicio propia por carga de trabajo; la predeterminada de Compute Engine, sin Editor.
- [ ] Creación de llaves bloqueada; personas con suplantación y pipelines con Workload Identity Federation.
- [ ] Service Account User y Token Creator asignados sobre cada cuenta de servicio, nunca en el proyecto.
- [ ] Cero `allUsers` y `allAuthenticatedUsers` sin una razón documentada.
- [ ] Recomendador de IAM revisado cada mes y roles heredados de carpetas y organización auditados.

Igual que en AWS, el mínimo privilegio no se logra de una vez: se mide qué se usa, se recorta
lo demás y se repite.
