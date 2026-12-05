---
title: "CI/CD sin llaves: GitHub Actions a AWS con OIDC, probado en laboratorio"
description: Cambio las llaves de AWS guardadas en GitHub por tokens OIDC. Pruebo qué acepta y qué rechaza STS, y los dos errores de confianza más comunes.
date: 2026-12-04
cloud: aws
tags: [IAM, STS, OIDC, GitHub Actions, CI/CD]
draft: false
---

En casi todas las revisiones de pipelines que hago aparece el mismo par de secretos:
`AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY`, guardados en el repositorio hace años, de un
usuario IAM que nadie se atreve a borrar y con más permisos de los que el despliegue necesita.
Esa llave no vence. Si se filtra en un log, en un fork o desde un runner comprometido, sirve hasta
que alguien la revoque a mano.

La alternativa existe hace tiempo: que el job de GitHub Actions pida un **token OIDC firmado** y
lo cambie en STS por credenciales temporales. No hay nada guardado que robar. Pero el control
deja de estar en el secreto y pasa a estar en la **política de confianza del rol**, y ahí es
donde veo los errores.

En esta nota armo el flujo completo en un laboratorio y pruebo qué tokens acepta STS, cuáles
rechaza y qué configuraciones dejan pasar a quien no debería.

> El laboratorio corre en Floci 2.6, un emulador local de AWS (cuenta `000000000000`), con un
> emisor OIDC simulado en mi máquina. Los nombres de organización, repositorio y bucket son
> ficticios. Ninguna prueba toca GitHub ni una cuenta real de AWS.

## Cómo funciona

![Diagrama: el job pide un token al emisor OIDC de GitHub, lo envía a STS, STS verifica firma, audiencia y política de confianza, y devuelve credenciales temporales con las que el job despliega en S3](../../assets/blog/cicd-sin-llaves-oidc/flujo.png)
*Seis pasos. Los tres controles de STS (firma, audiencia y política de confianza) son los que se prueban en el resto de la nota.*

1. El job declara `permissions: id-token: write` y pide un token al emisor de GitHub
   (`token.actions.githubusercontent.com`).
2. GitHub entrega un JWT firmado con datos del contexto: repositorio, rama, environment, evento.
3. El job llama a `sts:AssumeRoleWithWebIdentity` con ese JWT y el ARN del rol.
4. STS descarga las llaves públicas del emisor y verifica la firma y la vigencia.
5. Si el token es válido y cumple la política de confianza del rol, STS devuelve credenciales
   temporales.
6. El job despliega con esas credenciales, limitado a lo que permite el rol.

## El laboratorio

Un contenedor de Floci solo para esta nota, con la evaluación de IAM activa
(`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`). En lugar de GitHub, un servidor pequeño en
`127.0.0.1` hace de emisor: publica `/.well-known/openid-configuration` y sus llaves (JWKS), y
un script en Node firma tokens con la misma forma que los de GitHub Actions. Así puedo fabricar
el token de un pull request, de otra rama, de otro repositorio o uno vencido, cosa que con GitHub
real no podría hacer a voluntad.

La AWS CLI apunta al emulador con `AWS_ENDPOINT_URL` y un archivo de configuración vacío, para
que ningún comando pueda llegar a una cuenta real.

## 1. Proveedor y rol

Primero se registra el proveedor OIDC de GitHub en la cuenta, con `sts.amazonaws.com` como
audiencia. Después, un rol cuya política de confianza solo acepta tokens del environment
`produccion` del repositorio `mi-org/mi-app`:

```json
{
  "Effect": "Allow",
  "Principal": {
    "Federated": "arn:aws:iam::000000000000:oidc-provider/token.actions.githubusercontent.com"
  },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "repo:mi-org/mi-app:environment:produccion"
    }
  }
}
```

![Terminal: create-open-id-connect-provider, create-role gha-desplegar-prod y la condición de la política de confianza con aud y sub](../../assets/blog/cicd-sin-llaves-oidc/01-proveedor-y-rol.png)
*El rol solo tiene una política en línea: `s3:PutObject` y `s3:ListBucket` sobre el bucket del sitio.*

Uso `StringEquals`, no `StringLike`. Si el `sub` no tiene comodines, no hay forma de que coincida
con algo que no escribí.

## 2. El token

Esto es lo que GitHub le entregaría a un job que corre en el environment `produccion`:

![Terminal: el JWT decodificado con alg RS256, kid, y los claims sub, aud, ref, repository, environment, event_name, job_workflow_ref, iss y exp](../../assets/blog/cicd-sin-llaves-oidc/02-token.png)
*El `sub` resume el contexto. Con environment, toma la forma `repo:ORG/REPO:environment:NOMBRE`.*

El formato del `sub` depende del contexto del job:

| Contexto del job | `sub` |
|---|---|
| Job con `environment` | `repo:mi-org/mi-app:environment:produccion` |
| Push a una rama | `repo:mi-org/mi-app:ref:refs/heads/main` |
| Pull request | `repo:mi-org/mi-app:pull_request` |
| Tag | `repo:mi-org/mi-app:ref:refs/tags/v1.0.0` |

Ojo con un cambio reciente. Según la documentación de GitHub, los repositorios **creados después
del 15 de julio de 2026** usan por defecto un `sub` inmutable que incluye los IDs numéricos del
dueño y del repositorio: `repo:mi-org@123456/mi-app@456789:ref:refs/heads/main`. Así, si alguien
borra una organización y otra persona registra el mismo nombre, no hereda la confianza. Los
repositorios anteriores conservan el formato antiguo. Antes de escribir la condición, conviene
revisar qué `sub` emite de verdad tu repositorio.

## 3. Credenciales sin llaves

El runner no tiene ninguna llave de AWS configurada. Solo el token:

![Terminal: aws configure list sin access_key ni secret_key, y assume-role-with-web-identity devuelve credenciales ASIA con vencimiento, SubjectFromWebIdentityToken y Audience](../../assets/blog/cicd-sin-llaves-oidc/03-credenciales-temporales.png)
*Las llaves empiezan con `ASIA` (temporales) y traen fecha de vencimiento. STS devuelve también el `sub` y la audiencia con que se aceptó el token.*

Con esas credenciales el job puede subir el sitio y nada más:

![Terminal: get-caller-identity muestra el assumed-role, s3 cp sube index.html al bucket y iam list-users es denegado](../../assets/blog/cicd-sin-llaves-oidc/04-permisos-del-rol.png)
*La política de confianza decide quién entra. La política de permisos decide qué puede hacer adentro. Son dos controles distintos.*

## 4. Mismo repositorio, otro contexto

Lo que me interesa probar es qué pasa con tokens legítimos, firmados por el emisor correcto, pero
de otro contexto. Primero, un job del mismo repositorio en la rama `main` pero sin environment.
Después, un pull request:

![Terminal: dos assume-role-with-web-identity con sub de rama main y de pull_request, ambos AccessDenied](../../assets/blog/cicd-sin-llaves-oidc/05-sub-denegado.png)
*Ambos tokens son válidos, pero el `sub` no coincide. STS niega.*

Esto importa más de lo que parece. Cualquiera que pueda abrir un pull request puede hacer que un
workflow corra con su código. Si el rol de producción aceptara el `sub` de `pull_request`, ese
código podría desplegar. Atar el rol a un **environment** suma otra capa: en GitHub, el
environment puede exigir aprobación de revisores y limitar qué ramas lo usan.

## 5. Dos errores de confianza que sí dejan pasar

### Comodín en el `sub`

Es la configuración que más encuentro, porque es la que aparece en muchos tutoriales para "que
funcione en todos los repos":

```json
"StringLike": { "token.actions.githubusercontent.com:sub": "repo:mi-org/*" }
```

Probé con un token de pull request de **otro repositorio** de la misma organización
(`mi-org/repo-de-pruebas`):

![Terminal: el rol gha-comodin-org acepta el token de pull_request de repo-de-pruebas; luego el rol gha-sin-aud acepta un token con audiencia https://github.com/mi-org y el rol de producción lo niega](../../assets/blog/cicd-sin-llaves-oidc/06-errores-de-confianza.png)
*Primer caso: el comodín acepta a cualquier repositorio de la organización y en cualquier contexto, pull requests incluidos.*

Con ese comodín, el rol queda tan protegido como el repositorio menos cuidado de la organización.
Un repositorio de pruebas con un colaborador externo, o uno donde cualquiera puede abrir pull
requests, alcanza para asumir el rol.

### Sin condición de `aud`

El segundo caso de la captura: un rol que solo verifica el `sub` y no la audiencia. STS exige que
la audiencia del token esté en la lista de *client IDs* del proveedor, así que mientras el
proveedor tenga registrada únicamente `sts.amazonaws.com`, cualquier otra audiencia se rechaza
antes de llegar al rol. Pero si alguien agrega otra audiencia al proveedor (por ejemplo
`https://github.com/mi-org`, que GitHub permite personalizar), los tokens emitidos para ese otro
destino también sirven para el rol sin `aud`. El rol de producción, que sí la verifica, los sigue
negando.

La regla que aplico: **siempre `aud` y `sub`, los dos con `StringEquals`**.

AWS ya cierra parte de esto. Según la guía de IAM, al crear o actualizar un rol que confía en el
proveedor de GitHub, IAM **rechaza la política** si no tiene una condición sobre
`token.actions.githubusercontent.com:sub`, o si su valor es solo un comodín o nulo. Pero
`repo:mi-org/*` pasa esa validación, porque no es solo un comodín.

## 6. Tokens falsos, sin firma o vencidos

Lo último es comprobar que STS no se deja engañar por el token en sí. Fabriqué cuatro: uno con el
mismo `sub` y `aud` pero firmado con otra llave, uno con un `kid` que el emisor no publica, uno
sin firma (`alg: none`) y uno vencido.

![Terminal: cuatro intentos rechazados con InvalidIdentityToken (firma inválida, llave no encontrada, sin firma) y ExpiredTokenException; el log del emisor muestra las descargas de openid-configuration y jwks](../../assets/blog/cicd-sin-llaves-oidc/07-firma-y-vigencia.png)
*Todos rechazados antes de evaluar el rol. El log del emisor confirma que el emulador descargó las llaves públicas para verificar.*

En AWS real pasa lo mismo: la confianza no depende de lo que diga el token, sino de que lo haya
firmado la llave del emisor registrado.

## Lo que el emulador no reproduce

Dos diferencias con AWS que encontré y que conviene saber antes de usar Floci para validar
políticas de confianza:

![Terminal: Floci crea un rol para GitHub sin condición de sub y niega un token cuando la política incluye job_workflow_ref](../../assets/blog/cicd-sin-llaves-oidc/08-diferencias-floci.png)
*Floci 2.6 acepta el rol sin `sub` y no evalúa `job_workflow_ref`.*

1. **Rol sin `sub`.** Floci lo crea sin quejarse. AWS lo rechaza al crearlo. Si el laboratorio
   dice que una política "funciona", no significa que AWS la vaya a aceptar.
2. **`job_workflow_ref`.** AWS documenta esta clave de condición para STS. Sirve para exigir que
   el token venga de un workflow concreto, por ejemplo uno reutilizable y revisado. Floci no la
   evalúa: niega aunque el valor coincida exactamente con el del token.

Para el flujo básico (firma, audiencia, `sub` exacto o con comodín) el comportamiento coincide con
lo que documenta AWS. Para lo demás, conviene probar en una cuenta sandbox.

## El workflow

Con el rol listo, el lado de GitHub es corto. Lo importante: el permiso `id-token: write` solo en
el job que lo necesita, y el environment declarado para que el `sub` coincida.

```yaml
name: desplegar
on:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  desplegar:
    runs-on: ubuntu-latest
    environment: produccion
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v7
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: arn:aws:iam::111122223333:role/gha-desplegar-prod
          aws-region: us-east-1
      - run: aws s3 sync ./dist s3://sitio-mi-app-prod --delete
```

En repositorios donde la cadena de suministro preocupa, fijo las actions por SHA de commit en
lugar de por tag. Un tag se puede mover; un SHA no.

## Lista de revisión

Lo que reviso cuando audito un rol que confía en GitHub:

- [ ] La condición tiene `aud` **y** `sub`, los dos con `StringEquals`.
- [ ] El `sub` nombra un repositorio concreto, nunca `repo:org/*` ni `*`.
- [ ] Los roles de producción están atados a un **environment** con revisores obligatorios, no a
      una rama ni a `pull_request`.
- [ ] El formato del `sub` coincide con lo que emite el repositorio (inmutable si se creó
      después del 15 de julio de 2026).
- [ ] La política de permisos del rol es mínima y se limita a los recursos del despliegue.
- [ ] Un rol distinto por repositorio y por entorno. Nada de un rol compartido "para CI".
- [ ] El proveedor OIDC solo tiene las audiencias que se usan.
- [ ] No quedan llaves de usuarios IAM en los secretos del repositorio ni de la organización.
- [ ] CloudTrail registra los `AssumeRoleWithWebIdentity`, y alguien revisa los `sub` que
      aparecen.

## Fuentes

- AWS, IAM User Guide: [Create a role for OpenID Connect federation](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html)
- AWS, Service Authorization Reference: [AWS Security Token Service (claves de condición)](https://docs.aws.amazon.com/service-authorization/latest/reference/list_sts.html)
- GitHub Docs: [Configuring OpenID Connect in Amazon Web Services](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
- GitHub Docs: [OpenID Connect reference](https://docs.github.com/en/actions/reference/security/oidc)
- GitHub Changelog: [Immutable subject claims for GitHub Actions OIDC tokens](https://github.blog/changelog/2026-04-23-immutable-subject-claims-for-github-actions-oidc-tokens)
