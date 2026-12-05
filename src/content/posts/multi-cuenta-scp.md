---
title: "Una sola cuenta de AWS es un riesgo: arquitectura multi-cuenta con Organizations y SCPs"
description: Por qué separar cargas en varias cuentas de AWS y cómo poner barandas con SCPs, probado en laboratorio. CloudTrail, regiones y la cuenta de administración.
date: 2026-11-29
cloud: aws
tags: [Organizations, SCP, Multi-cuenta, CloudTrail, Arquitectura]
draft: false
---

Cuando reviso un entorno de AWS donde todo vive en una sola cuenta (producción, pruebas, el CI,
los registros), el hallazgo más grave casi nunca es una política mal escrita: es la arquitectura.
Una credencial de administrador en esa cuenta lo controla todo, incluido CloudTrail, que es justo
lo que necesitaría para investigar después qué pasó.

En esta nota explico por qué separar en varias cuentas y cómo ponerles barandas con *service
control policies* (SCPs), con un laboratorio que muestra qué se bloquea, qué no y dónde están las
trampas.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. El
> laboratorio corre en un emulador local; los identificadores son los que generó el emulador o los
> de ejemplo de la documentación de AWS.

## Por qué más de una cuenta

La cuenta es el límite de aislamiento más claro que tienes en AWS: los permisos de IAM, las cuotas
y la facturación se quedan dentro de ella salvo que tú abras el paso. Separar cuentas te da tres
cosas que una sola cuenta no puede dar:

- **Radio de impacto acotado.** Si se filtra una llave de la cuenta de pruebas, el atacante está en
  la cuenta de pruebas, no en producción.
- **Entornos con reglas distintas.** Producción puede quedar limitada a una región y a servicios
  aprobados; un sandbox puede ser más libre, pero sin acceso a datos reales.
- **Seguridad y registros fuera del alcance de quien opera.** La [AWS Security Reference
  Architecture](https://docs.aws.amazon.com/prescriptive-guidance/latest/security-reference-architecture/architecture.html)
  (AWS SRA) propone una *Security OU* con una *Security Tooling account* (donde viven las
  herramientas de seguridad) y una *Log Archive account* (donde se guardan los registros), además
  de la *Org Management account*, que solo administra la organización.

Con AWS Organizations agrupas esas cuentas en unidades organizativas (OUs) y les aplicas SCPs: el
techo de permisos que ninguna identidad de la cuenta puede superar.

## El laboratorio

Uso [Floci](https://floci.io/floci/) 2.6 con dos opciones encendidas:
`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true` (evalúa las políticas de IAM) y
`FLOCI_SERVICES_ORGANIZATIONS_SCP_ENFORCEMENT_ENABLED=true` (evalúa las SCPs). La credencial de
prueba de Floci actúa como la cuenta de administración `000000000000`. Creo la organización, tres
OUs y cuatro cuentas miembro:

![Terminal: create-organization, enable-policy-type, tres create-organizational-unit, create-account de app-prod y la lista de cuentas de cada OU](../../assets/blog/multi-cuenta-scp/01-organizacion.png)

*Las SCPs no aplican hasta activar el tipo SERVICE_CONTROL_POLICY en la raíz; cada cuenta se mueve luego a su OU.*

Un detalle: en Floci `create-account` responde `SUCCEEDED` al instante. En AWS real la creación
es asíncrona y se consulta con `describe-create-account-status`. Como en AWS, cada cuenta creada
así trae el rol `OrganizationAccountAccessRole` con `AdministratorAccess`, que confía en la cuenta
de administración.

Dentro de `app-prod` creo un rol `admin-app` con `AdministratorAccess` para el equipo de la
aplicación y un *trail* de CloudTrail en `sa-east-1`. La estructura completa queda así:

![Diagrama: cuenta de administración, raíz con barandas-base, OU Seguridad con seguridad-herramientas y archivo-registros, OU Produccion con app-prod y OU Sandbox con sandbox-dev, ambas con regiones-aprobadas](../../assets/blog/multi-cuenta-scp/estructura.png)

*barandas-base se hereda a todas las cuentas miembro; regiones-aprobadas solo a Produccion y Sandbox.*

## El problema: sin barandas, el administrador lo puede todo

Lo primero que hace un atacante con permisos de administrador es borrar sus huellas. Sin SCPs, el
equipo de la aplicación (o quien robe su sesión) apaga CloudTrail sin que nada lo frene:

![Terminal: admin-app consulta el trail, ejecuta stop-logging y el trail queda en IsLogging false](../../assets/blog/multi-cuenta-scp/02-sin-barandas.png)

*stop-logging no devuelve nada porque funcionó: el trail pasa de true a false.*

Lo mismo con `organizations:LeaveOrganization`: una cuenta que sale de la organización deja atrás
las SCPs y los controles centrales. No lo probé sin baranda porque la cuenta se habría ido de
verdad.

## Barandas con SCPs

Una SCP no concede permisos: recorta lo que IAM permitiría. Según la [documentación de
SCPs](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html),
aplica a usuarios y roles de las cuentas miembro, **incluido su usuario root**, pero no a la cuenta
de administración ni a los roles vinculados a servicios. La primera versión de mi SCP base:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "NoSalirDeLaOrganizacion",
      "Effect": "Deny",
      "Action": "organizations:LeaveOrganization",
      "Resource": "*"
    },
    {
      "Sid": "ProtegerCloudTrail",
      "Effect": "Deny",
      "Action": [
        "cloudtrail:StopLogging",
        "cloudtrail:DeleteTrail",
        "cloudtrail:UpdateTrail",
        "cloudtrail:PutEventSelectors"
      ],
      "Resource": "*",
      "Condition": {
        "ArnNotLike": { "aws:PrincipalARN": "arn:aws:iam::*:role/OrganizationAccountAccessRole" }
      }
    }
  ]
}
```

La excepción sigue el patrón de los [ejemplos oficiales de
AWS](https://github.com/aws-samples/service-control-policy-examples), que dejan pasar a un rol
privilegiado (aquí, el rol con el que el equipo de plataforma administra las cuentas). La adjunto
a la raíz:

![Terminal: create-policy de barandas-base, attach-policy a la raíz y list-policies-for-target de la raíz y de app-prod](../../assets/blog/multi-cuenta-scp/03-scp-raiz.png)

*app-prod solo muestra FullAWSAccess porque barandas-base está en la raíz y llega por herencia.*

`FullAWSAccess` viene adjunta por defecto en cada nivel. Una acción tiene que estar permitida en
cada nivel (raíz, OU y cuenta) y no estar denegada en ninguno. Ahora `admin-app` repite lo de antes:

![Terminal: admin-app tiene AdministratorAccess pero stop-logging, delete-trail y leave-organization devuelven AccessDeniedException; el root de app-prod tampoco puede salir de la organización](../../assets/blog/multi-cuenta-scp/04-miembro-denegado.png)

*Mismo rol y mismos permisos de IAM que en la captura anterior: lo único que cambió es la SCP.*

Ni el usuario root de la cuenta miembro se salva. En Floci, el root de una cuenta se representa
con una llave igual al ID de la cuenta. En AWS real, además, la [gestión centralizada del acceso
root](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_root-user.html#id_root-user-access-management)
permite quitarle las credenciales al root de las cuentas miembro.

Dos detalles. El mensaje de Floci para CloudTrail y Organizations es genérico (`User is not
authorized to perform`); en AWS real, la mayoría de servicios [agrega la causa](https://docs.aws.amazon.com/IAM/latest/UserGuide/troubleshoot_access-denied.html#access-denied-error-examples):
*with an explicit deny in a service control policy*, como el de S3 que verás abajo. Y el ejemplo oficial de CloudTrail de AWS también niega
`CreateTrail` y limita la regla a un trail concreto; su README propone como alternativa un
*organization trail*, que las cuentas miembro no pueden borrar ni apagar.

## Restringir regiones sin romper lo global

Un caso clásico: la empresa decide que todo corra en São Paulo (`sa-east-1`). La SCP obvia niega
todo cuando `aws:RequestedRegion` no es `sa-east-1`. El problema es que los servicios globales no
viven en tu región: la [documentación de
IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_condition-keys.html#condition-keys-requestedregion)
explica que las llamadas a IAM siempre se hacen a `us-east-1`, y lo mismo ocurre con otros
servicios globales como Organizations, Route 53 o CloudFront. Por eso el ejemplo oficial usa `NotAction` con la lista de lo
que no se debe tocar:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenegarFueraDeRegionesAprobadas",
      "Effect": "Deny",
      "NotAction": [
        "a4b:*", "acm:*", "aws-marketplace-management:*", "aws-marketplace:*", "aws-portal:*",
        "budgets:*", "ce:*", "chime:*", "cloudfront:*", "config:*", "cur:*", "directconnect:*",
        "ec2:DescribeRegions", "ec2:DescribeTransitGateways", "ec2:DescribeVpnGateways",
        "fms:*", "globalaccelerator:*", "health:*", "iam:*", "importexport:*", "kms:*",
        "mobileanalytics:*", "networkmanager:*", "organizations:*", "pricing:*",
        "route53:*", "route53domains:*", "route53-recovery-cluster:*",
        "route53-recovery-control-config:*", "route53-recovery-readiness:*",
        "s3:GetAccountPublic*", "s3:ListAllMyBuckets", "s3:ListMultiRegionAccessPoints",
        "s3:PutAccountPublic*", "shield:*", "sts:*", "support:*", "trustedadvisor:*",
        "waf-regional:*", "waf:*", "wafv2:*", "wellarchitected:*"
      ],
      "Resource": "*",
      "Condition": { "StringNotEquals": { "aws:RequestedRegion": ["sa-east-1"] } }
    }
  ]
}
```

La lista es la del [ejemplo de AWS](https://github.com/aws-samples/service-control-policy-examples/blob/main/Region-controls/Deny-access-to-AWS-based-on-the-requested-AWS-region.json),
que además exceptúa un rol privilegiado y advierte que puede no incluir los servicios globales más
nuevos. En el laboratorio comparo las dos versiones en la OU Produccion:

![Terminal: con regiones-ingenua, SQS en sa-east-1 funciona pero iam list-roles falla; con regiones-aprobadas IAM funciona, SQS en us-east-1 y S3 en eu-west-1 se niegan](../../assets/blog/multi-cuenta-scp/05-regiones.png)

*Fíjate en la línea marcada como diferencia de Floci: allí IAM firmado para sa-east-1 pasa.*

Floci toma la región de la firma de la petición, así que si firmas IAM para `sa-east-1` la SCP
ingenua no lo detiene. En AWS real eso no ocurre: IAM se atiende en `us-east-1`, y la SCP ingenua te
deja sin IAM. Si tu lista de regiones incluye `us-east-1` el problema se esconde, pero el
`NotAction` sigue siendo la forma correcta. A la OU Seguridad no le pongo esta SCP: sus
herramientas tienen que poder vigilar todas las regiones, también las que no usas.

## La cuenta de administración no tiene barandas

`barandas-base` está en la raíz, y la cuenta de administración cuelga de esa raíz. Aun así:

![Terminal: el rol admin-gestion de la cuenta 000000000000 ve barandas-base en la raíz y apaga su propio trail sin error](../../assets/blog/multi-cuenta-scp/06-gestion-exenta.png)

*La misma acción que la SCP niega en app-prod pasa sin problema en la cuenta de administración.*

Es el comportamiento que documenta AWS: las SCPs no afectan a usuarios ni roles de la cuenta de
administración. Por eso esa cuenta no debe tener cargas, ni gente trabajando a diario, ni llaves de
larga duración. Las herramientas de seguridad se administran desde la cuenta de Security Tooling
como administrador delegado, y ahí sí aplican las SCPs.

## La trampa que busco como pentester: excepciones sin proteger

La excepción de `barandas-base` depende del **nombre** del rol. Si `admin-app` puede modificar la
política de confianza de `OrganizationAccountAccessRole` (y con `AdministratorAccess` puede),
se hace confiar por ese rol, lo asume y la baranda deja de existir para él:

![Terminal: admin-app cambia la confianza de OrganizationAccountAccessRole, lo asume, apaga CloudTrail; tras barandas-base v2 el mismo cambio se deniega](../../assets/blog/multi-cuenta-scp/07-excepcion-puerta.png)

*Antes de aplicar la corrección devolví la confianza original del rol y volví a encender el trail.*

La corrección es otra regla en la misma SCP que proteja al rol exceptuado:

```json
{
  "Sid": "ProtegerRolExceptuado",
  "Effect": "Deny",
  "Action": [
    "iam:AttachRolePolicy", "iam:CreateRole", "iam:DeleteRole",
    "iam:DeleteRolePermissionsBoundary", "iam:DeleteRolePolicy", "iam:DetachRolePolicy",
    "iam:PutRolePermissionsBoundary", "iam:PutRolePolicy",
    "iam:UpdateAssumeRolePolicy", "iam:UpdateRole"
  ],
  "Resource": "arn:aws:iam::*:role/OrganizationAccountAccessRole",
  "Condition": {
    "ArnNotLike": { "aws:PrincipalARN": "arn:aws:iam::*:role/OrganizationAccountAccessRole" }
  }
}
```

Toda excepción por ARN es una puerta: o la proteges, o alguien la va a usar.

## Cómo lo detecto

Desde la cuenta de administración (o con permisos de lectura de Organizations):

```bash
# SCPs existentes, dónde están adjuntas y qué dicen
aws organizations list-policies --filter SERVICE_CONTROL_POLICY
aws organizations list-targets-for-policy --policy-id p-xxxxxxxx
aws organizations list-policies-for-target --target-id ou-xxxx-xxxxxxxx --filter SERVICE_CONTROL_POLICY
aws organizations describe-policy --policy-id p-xxxxxxxx --query Policy.Content --output text

# Qué servicios dejan pasar las SCPs en el camino hasta una cuenta
aws iam generate-organizations-access-report --entity-path o-xxxxxxxxxx/r-xxxx/ou-xxxx-xxxxxxxx/123456789012
aws iam get-organizations-access-report --job-id <JobId>

# Intentos de apagar CloudTrail (historial de eventos de 90 días de la región indicada)
aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=StopLogging
```

Desde una cuenta miembro, `aws organizations describe-organization` me dice si la cuenta está en
una organización y cuál es la cuenta de administración. Prowler tiene controles para esto, como
`organizations_account_part_of_organizations` y `organizations_scp_check_deny_regions`.

## Lista para llevarte

- [ ] La cuenta de administración no tiene cargas ni accesos de uso diario.
- [ ] OUs separadas al menos para seguridad, producción y sandbox, con cuentas de Security Tooling y Log Archive.
- [ ] Una SCP en la raíz niega `organizations:LeaveOrganization` y los cambios a CloudTrail (o usas un *organization trail*).
- [ ] La restricción de regiones usa `NotAction` para los servicios globales y se probó antes en una OU de prueba.
- [ ] Cada excepción por ARN de rol tiene otra regla que impide crear o modificar ese rol.
- [ ] Revisas quién puede asumir `OrganizationAccountAccessRole` desde la cuenta de administración.

Separar cuentas reduce el daño; las SCPs evitan que el daño incluya borrar las pruebas. Pero cada
excepción que agregas es una pregunta que un pentester va a hacer.
