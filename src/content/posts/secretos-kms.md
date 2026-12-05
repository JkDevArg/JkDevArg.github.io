---
title: "Secretos en AWS: Secrets Manager, KMS y la política que nadie revisa"
description: Leer un secreto no depende solo de GetSecretValue. Pruebo en laboratorio la llave KMS, su política y la política del secreto, salto por salto.
date: 2026-12-02
cloud: aws
tags: [Secrets Manager, KMS, IAM, Pentesting, CloudTrail]
draft: false
---

Cuando en una revisión pregunto "¿quién puede leer este secreto?", la respuesta casi siempre llega
con una lista de roles que tienen `secretsmanager:GetSecretValue`. Es la mitad de la respuesta. La
otra mitad está en la política de la llave KMS que cifra el secreto, y a veces hay una tercera: la
política de recurso del propio secreto. Las dos últimas son las que nadie revisa.

En esta nota las recorro en un laboratorio y separo lo que el emulador hizo de lo que hace AWS.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. El
> laboratorio corre en Floci 2.6, un emulador local de AWS (cuenta `000000000000`); el secreto y
> sus valores son ficticios.

## El laboratorio

Un contenedor de Floci solo para esta nota, escuchando en `127.0.0.1`, con la evaluación de IAM
(`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`) y la validación de firmas SigV4
(`FLOCI_AUTH_VALIDATE_SIGNATURES=true`). La AWS CLI apunta al emulador con `AWS_ENDPOINT_URL` y un
archivo de configuración vacío. Los actores:

- **app-pagos**: la aplicación. Solo tiene `secretsmanager:GetSecretValue` sobre su secreto.
- **analista**: tiene `kms:Decrypt` sobre `"Resource": "*"`, el tipo de permiso que aparece en
  roles de soporte, de CI o "de lectura".
- **lector-externo**: un usuario de una segunda cuenta, creada con AWS Organizations dentro del
  propio Floci.

## 1. Dos saltos, dos políticas

Secrets Manager no cifra el valor directamente con la llave KMS. Pide a KMS una clave de datos,
cifra el secreto con ella y guarda esa clave de datos cifrada. Cuando alguien llama a
`GetSecretValue`, Secrets Manager llama a `kms:Decrypt` **a nombre de quien hizo la petición** para
recuperar la clave de datos. Son dos autorizaciones distintas:

![Diagrama: la aplicación pide GetSecretValue; Secrets Manager evalúa la política IAM, la política de recurso del secreto y las SCP o RCP; luego pide kms:Decrypt a nombre del rol y KMS evalúa la política de la llave, kms:ViaService y el contexto de cifrado; abajo, los dos eventos de CloudTrail y el caso de la llave aws/secretsmanager](../../assets/blog/secretos-kms/flujo.png)

*El salto 1 lo decide Secrets Manager; el salto 2, KMS. Con la llave administrada
`aws/secretsmanager` el salto 2 no filtra a nadie de la cuenta: por eso una llave propia (CMK).*

En el laboratorio creé una CMK, un secreto cifrado con ella y miré la política que KMS le pone a
la llave cuando no le das una:

![Terminal: describe-key muestra una llave CUSTOMER habilitada; create-secret crea prod/pagos/db con esa llave; get-key-policy muestra una sola declaración, Enable IAM User Permissions, con el principal root de la cuenta y kms:* sobre todo](../../assets/blog/secretos-kms/01-llave-y-secreto.png)

*Una sola declaración: `"Enable IAM User Permissions"`, con el principal `root` de la cuenta y
`kms:*`. Es la que conviene leer con calma.*

## 2. GetSecretValue sin `kms:Decrypt`

app-pagos tiene permiso para leer su secreto y ningún permiso de KMS. En AWS, con el secreto
cifrado por una CMK, eso no basta: la documentación de Secrets Manager dice que, al usar la llave,
el servicio actúa a nombre del usuario, y lista `GetSecretValue` entre las operaciones que
requieren permisos de KMS. Nadie le concede `kms:Decrypt` a app-pagos (ni IAM ni la política de la
llave), así que la lectura falla.

![Terminal: la política de app-pagos solo permite secretsmanager:GetSecretValue; como app-pagos, get-secret-value devuelve el secreto y kms decrypt directo recibe AccessDeniedException](../../assets/blog/secretos-kms/02-sin-kms-decrypt.png)

*Floci 2.6 devolvió el secreto. KMS, en cambio, sí le negó a app-pagos el `Decrypt` directo.*

Aquí el emulador se aparta de AWS, y lo documenta: Floci no revisa todavía los permisos de KMS de
un secreto cifrado con una CMK, y guarda los valores en claro. Este control no se valida en local.

La lectura correcta del resultado para AWS real: si el secreto usa `aws/secretsmanager`,
`GetSecretValue` sí basta, porque la política de esa llave deja usarla a cualquier principal de la
cuenta cuando la petición viene de Secrets Manager. La CMK es lo que convierte a KMS en un segundo
control.

## 3. "Enable IAM User Permissions": la política que nadie revisa

Esa declaración no le da la llave al usuario *root*. Le permite a la cuenta **delegar en IAM**:
cualquier identidad cuya política IAM permita `kms:Decrypt` sobre la llave, o sobre `"*"`, puede
usarla, aunque la política de la llave no la nombre. Sin esa declaración, dice la guía de KMS, las
políticas IAM que permiten acceso a la llave no tienen efecto (las que niegan, sí).

![Terminal: la política IAM de analista permite kms:Decrypt y kms:DescribeKey sobre asterisco; como analista, kms decrypt descifra el dato de prueba](../../assets/blog/secretos-kms/03-delegacion-iam.png)

*analista no aparece en la política de la llave y aun así descifra: le basta su política IAM con
`"Resource": "*"`.*

Ese es el hallazgo que busco en un pentest: con la delegación por defecto, el perímetro real de
cada CMK es "toda identidad de la cuenta con `kms:Decrypt` o `kms:*` sobre `*`". Y esas políticas
abundan.

### Una política de llave restrictiva

La alternativa es que la cuenta conserve la **administración** de la llave (para que no quede
inmanejable) y que el **uso** se conceda solo en la política de la llave, a quien corresponde y por
el camino que corresponde:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AdministracionSinUso",
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::123456789012:root" },
      "Action": ["kms:Describe*", "kms:Get*", "kms:List*", "kms:PutKeyPolicy", "kms:Enable*",
                 "kms:Disable*", "kms:TagResource", "kms:UntagResource",
                 "kms:ScheduleKeyDeletion", "kms:CancelKeyDeletion"],
      "Resource": "*"
    },
    {
      "Sid": "UsoSoloAppPagosViaSecretsManager",
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::123456789012:role/app-pagos" },
      "Action": "kms:Decrypt",
      "Resource": "*",
      "Condition": { "StringEquals": { "kms:ViaService": "secretsmanager.us-east-1.amazonaws.com" } }
    }
  ]
}
```

Dos detalles: dejé fuera `kms:CreateGrant`, porque un grant es otra forma de conceder uso, y
`kms:ViaService` hace que app-pagos pueda descifrar a través de Secrets Manager pero no llamando a
KMS directamente. KMS además rechaza, salvo que se fuerce, una política que deje a quien la aplica
sin poder volver a cambiarla.

![Terminal: con la política restrictiva, analista todavía descifra en Floci; con un Deny explícito para todos menos app-pagos, analista recibe AccessDeniedException, y app-pagos llamando directo a KMS también](../../assets/blog/secretos-kms/04-llave-restrictiva.png)

*Primera prueba: en AWS real analista recibiría `AccessDenied`; Floci 2.6 dejó que su política IAM
decidiera, una desviación que su documentación reconoce. El Deny explícito sí funcionó en ambos.*

Si no puedes quitar la delegación de inmediato, un `Deny` con `aws:PrincipalArn` en la política de
la llave corta el uso a todos menos a los roles previstos, y se comporta igual en el emulador y en
AWS. Pruébalo antes en una cuenta de pruebas: un Deny mal escrito en una llave también deja sin
servicio a quien sí la necesitaba.

## 4. La política de recurso del secreto: la puerta a otra cuenta

Para que una identidad de otra cuenta lea un secreto, AWS exige cuatro piezas: una política de
recurso en el secreto que la permita, que el secreto use una CMK (`aws/secretsmanager` no sirve
entre cuentas), una declaración en la política de esa llave para la otra cuenta y una política IAM
en la cuenta externa. La política del secreto se ve así:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "AWS": "arn:aws:iam::111122223333:role/ApplicationRole" },
    "Action": "secretsmanager:GetSecretValue",
    "Resource": "*"
  }]
}
```

Los dos errores que encuentro: `"Principal": "*"` y conceder `secretsmanager:PutResourcePolicy` en
la política de recurso, que AWS advierte que permite a otras cuentas reescribir la política y
escalar. Antes de aplicar una, se valida:

![Terminal: validate-resource-policy con Principal asterisco devuelve PolicyValidationPassed false por REFLEXIVE_PRINCIPAL_CHECK; con un rol de la cuenta 111122223333 devuelve true; put-resource-policy con --block-public-policy rechaza la política pública con PublicPolicyException](../../assets/blog/secretos-kms/05-politica-recurso.png)

*`--block-public-policy` en cada `put-resource-policy`: la política pública no entra.*

En AWS, `ValidateResourcePolicy` pasa la política por Zelkova, revisa la sintaxis y verifica que no
deje fuera a quien la aplica. Floci solo busca comodines en el principal: un "aprobado" en local
vale menos que en AWS.

Luego probé el acceso desde la segunda cuenta:

![Terminal: lector-externo, de la segunda cuenta, lee el secreto por ARN sin que exista política de recurso; después de aplicar un Deny explícito para esa cuenta, lo vuelve a leer](../../assets/blog/secretos-kms/06-cuenta-externa.png)

*En AWS real fallan las dos lecturas. En Floci 2.6 la política de recurso del secreto no se aplicó:
ni sin ella ni con un Deny explícito.*

Esto no lo explica la documentación de Floci, que incluye las políticas de secretos entre las que
evalúa. En el mismo laboratorio, un Deny de recurso tampoco frenó a app-pagos ni un Allow de
recurso habilitó a analista. Conclusión práctica: el acceso entre cuentas a secretos se valida en
AWS, nunca en este emulador.

## 5. El anti-patrón: secretos en variables de entorno y en el código

Antes de discutir políticas, el hallazgo más frecuente sigue siendo que el secreto no está en
Secrets Manager:

- **Variables de entorno de Lambda.** Lambda las cifra en reposo, pero con su llave por defecto
  basta poder leer la configuración de la función (`lambda:GetFunctionConfiguration`) para verlas.
  AWS recomienda Secrets Manager en su lugar para credenciales de bases de datos.
- **Definiciones de tareas de ECS** con la contraseña en `environment`: cualquiera con
  `ecs:DescribeTaskDefinition` la lee, en todas las revisiones de la definición. La forma correcta
  es `secrets` con `valueFrom` apuntando al ARN del secreto.
- **El código y su historial.** Un `.env` que se subió una vez sigue en Git aunque se borre. Lo
  reviso con gitleaks o trufflehog en todo el historial, no solo en la rama actual.

La aplicación debe pedir el secreto en tiempo de ejecución con su rol, guardarlo en caché y nunca
escribirlo en logs.

### Rotación

Rotar acota cuánto sirve un secreto filtrado. Secrets Manager tiene dos formas: la **rotación
administrada**, para secretos que gestiona otro servicio, sin Lambda; y la **rotación con una
función Lambda**, que se ejecuta en cuatro pasos (`create_secret`, `set_secret`, `test_secret` y
`finish_secret`) moviendo las etiquetas `AWSPENDING`, `AWSCURRENT` y `AWSPREVIOUS`. Para bases de
datos, la estrategia de usuarios alternos evita cortar conexiones durante el cambio.

No lo llevé al laboratorio: Floci 2.6 solo rota con una Lambda (o secretos de Redshift), y un
`rotate-secret` sin función responde `InvalidRequestException`, el mismo error que documenta AWS.

## Cómo lo detecto

Inventario de llaves y secretos, con permisos de lectura:

```bash
# Llaves propias y su política: ¿delegan en IAM con "Enable IAM User Permissions"?
for k in $(aws kms list-keys --query 'Keys[].KeyId' --output text); do
  [ "$(aws kms describe-key --key-id "$k" --query KeyMetadata.KeyManager --output text)" = CUSTOMER ] || continue
  echo "== $k"
  aws kms get-key-policy --key-id "$k" --policy-name default --query Policy --output text
done

# Secretos: KmsKeyId vacío significa aws/secretsmanager
aws secretsmanager list-secrets --query 'SecretList[].[Name,KmsKeyId,RotationEnabled]' --output table
aws secretsmanager get-resource-policy --secret-id prod/pagos/db
```

Con la lista de llaves que delegan, busco en IAM las políticas con `kms:Decrypt` o `kms:*` sobre
`"Resource": "*"`.

**CloudTrail** registra las dos mitades de cada lectura: `GetSecretValue` con origen
`secretsmanager.amazonaws.com` y un `Decrypt` con origen `kms.amazonaws.com`, `invokedBy`
`secretsmanager.amazonaws.com` y el `SecretARN` en el contexto de cifrado. Un `Decrypt` directo
sobre la llave de un secreto, sin `invokedBy`, merece una pregunta.

```bash
aws cloudtrail lookup-events \
  --lookup-attributes AttributeKey=EventName,AttributeValue=GetSecretValue --max-results 50
aws cloudtrail lookup-events \
  --lookup-attributes AttributeKey=EventSource,AttributeValue=kms.amazonaws.com --max-results 50
```

**IAM Access Analyzer** analiza tanto las llaves KMS (políticas y grants) como los secretos de
Secrets Manager, y genera un hallazgo cuando dan acceso a una entidad fuera de tu zona de
confianza. Antes de desplegar, `check-no-public-access` revisa una política suelta:

```bash
aws accessanalyzer list-findings-v2 --analyzer-arn <ARN-del-analizador> \
  --filter '{"resourceType": {"eq": ["AWS::SecretsManager::Secret", "AWS::KMS::Key"]}}'
aws accessanalyzer check-no-public-access \
  --policy-document file://politica-secreto.json --resource-type AWS::SecretsManager::Secret
```

**AWS Config**, con reglas administradas: `secretsmanager-using-cmk`,
`secretsmanager-rotation-enabled-check`, `secretsmanager-secret-unused` y
`kms-key-policy-no-public-access`.

## Lo que Floci no hace igual

| Prueba | Floci 2.6 | AWS |
| --- | --- | --- |
| `GetSecretValue` sin `kms:Decrypt` (CMK) | Devuelve el secreto | Falla: Secrets Manager descifra a nombre del usuario |
| Política IAM sin delegación en la llave | La política IAM decide | La llave debe permitirlo |
| Política de recurso del secreto | No se aplicó (ni Allow ni Deny) | Se evalúa; un Deny gana |
| `validate-resource-policy` | Solo comodines | Zelkova, sintaxis y bloqueo |

Coincidieron con AWS: la política por defecto de la llave, el Deny explícito en la política de la
llave, `kms:ViaService`, `PublicPolicyException` y el error de rotación sin Lambda.

## Lista para llevarte

- [ ] Secretos sensibles con CMK, no con `aws/secretsmanager`, si quieres que KMS sea un control.
- [ ] Revisar quién hereda cada llave por "Enable IAM User Permissions".
- [ ] Ninguna política IAM con `kms:Decrypt` o `kms:*` sobre `"Resource": "*"` fuera de administración.
- [ ] Uso de la llave con `kms:ViaService` y concedido en la política de la llave.
- [ ] `--block-public-policy` y `validate-resource-policy` en cada política de secreto.
- [ ] Ningún secreto en variables de entorno, definiciones de tareas o historial de Git.
- [ ] Rotación activa y Access Analyzer revisando llaves y secretos.

Un secreto está tan protegido como la política más permisiva de su cadena. Revisar solo IAM es
revisar un tercio.
