---
title: "Lo que un pentester siempre encuentra: identidad de mínimo privilegio en AWS"
description: Los hallazgos de IAM que más se repiten al auditar cuentas de AWS, cómo detectarlos con herramientas nativas y cómo llevarlos al mínimo privilegio.
date: 2026-12-01
cloud: aws
tags: [IAM, Mínimo privilegio, Pentesting, Access Analyzer]
talk: 2026-10-03-aws-community-day
---

En la nube, la identidad es el perímetro. Cuando reviso una cuenta de AWS, los hallazgos que
más impacto tienen casi nunca son exploits exóticos: son permisos. Un rol con más acceso del
que necesita, una política de confianza demasiado abierta o una llave de acceso olvidada en
un pipeline bastan para pasar de "tengo una credencial cualquiera" a "soy administrador".

Estos son los patrones que aparecen una y otra vez, cómo detectarlos y cómo corregirlos.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. Los
> identificadores de cuenta son los de ejemplo de la documentación de AWS.

## 1. Comodines en acciones y recursos

El hallazgo más común. Políticas que se escribieron "para que funcione" y nunca se ajustaron:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:*", "Resource": "*" }
  ]
}
```

`s3:*` sobre `*` no solo permite leer y escribir objetos: también cambiar políticas de bucket,
desactivar el bloqueo de acceso público, suspender el versionado o borrar las versiones
anteriores de los objetos, en todos los buckets de la cuenta. Lo que la aplicación necesitaba
era bastante menos:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": "arn:aws:s3:::reportes-app-ejemplo/entrada/*"
    }
  ]
}
```

Acciones concretas, sobre el recurso concreto.

## 2. `iam:PassRole` sin restricciones

Es el camino de escalada favorito. `iam:PassRole` permite entregarle un rol a un servicio. Si
alguien puede crear una función Lambda (`lambda:CreateFunction`), pasarle **cualquier** rol e
invocarla (`lambda:InvokeFunction`, o un disparador que la ejecute), puede pasarle uno con
permisos de administrador y ejecutar código con esos permisos, aunque su propia identidad sea
limitada.

La corrección es acotar qué rol se puede pasar y a qué servicio:

```json
{
  "Effect": "Allow",
  "Action": "iam:PassRole",
  "Resource": "arn:aws:iam::123456789012:role/lambda-procesar-reportes",
  "Condition": {
    "StringEquals": { "iam:PassedToService": "lambda.amazonaws.com" }
  }
}
```

## 3. Políticas de confianza demasiado abiertas

La política de confianza de un rol decide **quién** puede asumirlo. Dos errores típicos:

- `"Principal": { "AWS": "*" }`: cualquier cuenta de AWS del mundo puede intentar asumir el rol.
- Roles para terceros (un proveedor de monitoreo, por ejemplo) sin `sts:ExternalId`, lo que
  abre la puerta al problema del *confused deputy*.

Para un tercero, la confianza debería quedar así:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::111122223333:root" },
      "Action": "sts:AssumeRole",
      "Condition": {
        "StringEquals": { "sts:ExternalId": "id-unico-entregado-al-proveedor" }
      }
    }
  ]
}
```

Dentro de tu propia organización, la condición `aws:PrincipalOrgID` limita la confianza a
cuentas de tu organización.

## 4. Llaves de acceso de larga duración

Usuarios IAM con llaves de acceso de hace años, llaves en variables de un CI, en un `.env`
subido por error o, en el peor caso, llaves de la cuenta *root*. Una llave de acceso no expira:
si se filtra, sirve hasta que alguien la desactive.

Lo que funciona mejor:

- **Personas:** IAM Identity Center con credenciales temporales en lugar de usuarios IAM.
- **Pipelines:** OIDC en lugar de llaves. Con GitHub Actions, por ejemplo, el rol confía en el
  proveedor de identidad de GitHub y solo para tu repositorio y rama:

```json
{
  "Effect": "Allow",
  "Principal": {
    "Federated": "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
  },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
    "StringLike": { "token.actions.githubusercontent.com:sub": "repo:mi-org/mi-repo:ref:refs/heads/main" }
  }
}
```

- **Lo que ya existe:** el informe de credenciales muestra la antigüedad y el último uso de cada llave.

## 5. Permisos que nadie usa

Roles de aplicaciones o de CI con `AdministratorAccess` "temporal" desde hace meses. El problema
no es solo el exceso: es que nadie sabe qué permisos se usan de verdad.

AWS ya tiene la respuesta en dos lugares:

- **Último acceso a servicios:** para cada identidad, qué servicios usó y cuándo.
- **IAM Access Analyzer:** el analizador de *acceso no usado* lista roles, llaves y permisos sin
  uso, y la generación de políticas propone una política a partir de la actividad real
  registrada en CloudTrail.

## 6. Sin barandas a nivel de cuenta u organización

Si un equipo puede crear roles y adjuntarles cualquier política, también puede crearse a sí
mismo un rol de administrador (`iam:CreateRole` + `iam:AttachRolePolicy`) o modificar una
política existente (`iam:CreatePolicyVersion`). Dos barandas evitan esa escalada:

- **Límites de permisos (*permission boundaries*):** se exige que todo rol creado lleve un límite,
  con la condición `iam:PermissionsBoundary` en el permiso de `iam:CreateRole`.
- **SCPs en AWS Organizations:** niegan acciones peligrosas en todas las cuentas, por ejemplo
  desactivar CloudTrail o salir de la organización.

## Cómo lo detecto

Con una credencial y autorización, lo primero es saber quién soy y qué hay:

```bash
# Quién soy
aws sts get-caller-identity

# Todo IAM en un archivo: usuarios, roles, grupos y políticas (requiere permisos de lectura de IAM)
aws iam get-account-authorization-details --output json > iam.json

# Informe de credenciales: antigüedad y último uso de contraseñas y llaves
aws iam generate-credential-report
aws iam get-credential-report --query Content --output text | base64 -d > credenciales.csv
```

Para el acceso no usado, un analizador de Access Analyzer a nivel de cuenta:

```bash
aws accessanalyzer create-analyzer \
  --analyzer-name acceso-no-usado \
  --type ACCOUNT_UNUSED_ACCESS \
  --configuration '{"unusedAccess": {"unusedAccessAge": 90}}'

aws accessanalyzer list-findings-v2 --analyzer-arn <ARN-del-analizador>
```

Y dos herramientas de código abierto que uso en casi todas las revisiones:

- **Prowler:** revisa cientos de controles de seguridad de la cuenta (`prowler aws --services iam`).
- **PMapper (Principal Mapper):** arma el grafo de quién puede convertirse en quién y encuentra
  caminos de escalada como el de `iam:PassRole`.

## Lista para llevarte

- [ ] Ninguna política con `"Action": "*"` o `servicio:*` sobre `"Resource": "*"` fuera de roles de administración controlados.
- [ ] `iam:PassRole` siempre acotado a roles concretos y con `iam:PassedToService`.
- [ ] Ninguna política de confianza con `"Principal": "*"`; terceros con `sts:ExternalId`.
- [ ] Cero llaves en la cuenta *root*; personas con Identity Center; pipelines con OIDC.
- [ ] Analizador de acceso no usado activo y revisado cada mes.
- [ ] Límites de permisos para quien crea roles y SCPs para lo que nunca debe ocurrir.

El mínimo privilegio no se consigue de una vez: se consigue midiendo qué se usa y recortando
lo demás, de forma periódica.

> ¿Trabajas con Google Cloud? Los mismos hallazgos, con sus nombres en GCP y una tabla de
> equivalencias: [Lo que un pentester siempre encuentra en Google Cloud](/blog/iam-minimo-privilegio-gcp/).
