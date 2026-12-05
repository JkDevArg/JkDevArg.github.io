---
title: "S3 expuesto: cómo se filtra un bucket y las capas que lo evitan"
description: Una política con Principal "*" basta para filtrar un bucket. Lo reproduzco en laboratorio y reviso Block Public Access, URLs prefirmadas y HTTPS.
date: 2026-12-01
cloud: aws
tags: [S3, Block Public Access, Pentesting, Access Analyzer, Macie]
draft: false
---

Cuando encuentro un bucket de S3 abierto en una revisión, casi nunca es por un fallo de S3. Es
porque alguien escribió una política que dice "cualquiera", o porque quitó un bloqueo que le
estorbaba para que algo "funcione". Desde 2023 los buckets nuevos nacen cerrados, así que hoy la
filtración necesita que una persona tome dos o tres decisiones malas seguidas. Pasa igual.

En esta nota reproduzco esa cadena en un laboratorio y reviso, capa por capa, qué la detiene.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. El
> laboratorio corre en Floci 2.6, un emulador local de AWS (cuenta `000000000000`), y los datos del
> bucket son ficticios.

## El laboratorio

Un contenedor de Floci solo para esta nota, escuchando en `127.0.0.1`, con la evaluación de IAM
(`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`) y la validación de firmas SigV4
(`FLOCI_AUTH_VALIDATE_SIGNATURES=true`). Tuve que añadir una tercera variable,
`FLOCI_SERVICES_S3_ENFORCE_AUTH=true`, porque sin ella Floci no evalúa el acceso anónimo a S3; lo
explico al final. La AWS CLI apunta al emulador con `AWS_ENDPOINT_URL` y un archivo de
configuración vacío, para que ningún comando pueda llegar a una cuenta real.

El escenario: un bucket `exportes-app-ejemplo` con un CSV de clientes ficticios que una aplicación
exporta cada noche.

## 1. Lo que trae un bucket nuevo

Desde abril de 2023, S3 crea los buckets con las cuatro opciones de **Block Public Access (BPA)**
activas y con **Object Ownership** en *Bucket owner enforced*, es decir, con las ACLs desactivadas.
Floci reproduce ese punto de partida:

![Terminal: get-public-access-block muestra las cuatro opciones en true, Object Ownership es BucketOwnerEnforced, put-bucket-acl con public-read falla y un curl anónimo recibe 403](../../assets/blog/s3-expuesto/01-bucket-nuevo.png)

*Las cuatro opciones de BPA en `true`, `AccessControlListNotSupported` al intentar una ACL pública y
un 403 para el curl sin credenciales.*

Con las ACLs desactivadas, el acceso al bucket se decide solo con políticas. Las ACLs
heredadas (`public-read`, `authenticated-read`) dejan de existir como vector, salvo que alguien
cambie Object Ownership a *Object writer* o *Bucket owner preferred*.

## 2. Cómo se filtra: `Principal "*"` y un bloqueo que estorba

La política que veo una y otra vez, normalmente escrita para "compartir un archivo con un
proveedor":

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "LecturaPublica",
    "Effect": "Allow",
    "Principal": "*",
    "Action": "s3:GetObject",
    "Resource": "arn:aws:s3:::exportes-app-ejemplo/*"
  }]
}
```

`BlockPublicPolicy` la rechaza. Y aquí está el punto de quiebre: el error dice *Access Denied* y la
solución más rápida que encuentra quien tiene prisa es borrar el bloqueo del bucket.

![Terminal: put-bucket-policy falla con AccessDenied; tras delete-public-access-block la misma política entra, get-bucket-policy-status devuelve IsPublic true y get-object con --no-sign-request descarga el CSV](../../assets/blog/s3-expuesto/02-politica-publica.png)

*Dos comandos separan un bucket privado de uno público. `IsPublic: true` y la descarga con
`--no-sign-request`, sin ninguna credencial.*

¿Qué cuenta como "público"? S3 asume que la política es pública y busca una razón para que no lo
sea: que conceda acceso solo a valores fijos de un principal o de claves como `aws:SourceVpce`,
`aws:SourceVpc`, `aws:PrincipalOrgID`, `aws:SourceAccount` o `aws:SourceIp`. Un rango de
`aws:SourceIp` más amplio que `/8` en IPv4 sigue contando como público. Y basta una sola
declaración pública para que toda la política se considere pública.

## 3. Block Public Access: dos frenos distintos

Las cuatro opciones se parecen, pero hacen cosas diferentes y conviene separarlas:

- **`BlockPublicPolicy` y `BlockPublicAcls`** frenan la *escritura*: rechazan un `PutBucketPolicy`
  o una ACL que darían acceso público. No tocan lo que ya está guardado.
- **`RestrictPublicBuckets` e `IgnorePublicAcls`** frenan el *acceso*: aunque la política pública
  siga ahí, S3 solo deja pasar a principales de servicios de AWS y a usuarios autorizados de la
  cuenta dueña, e ignora las ACLs públicas.

Lo comprobé volviendo a activar el bloqueo en dos pasos:

![Terminal: con BlockPublicPolicy en true y RestrictPublicBuckets en false el anónimo sigue recibiendo 200; con RestrictPublicBuckets en true recibe 403](../../assets/blog/s3-expuesto/03-bpa-bucket.png)

*Activar `BlockPublicPolicy` sobre un bucket ya expuesto no cambia nada: sigue el 200. Lo que corta
el acceso es `RestrictPublicBuckets`.*

Esta es la confusión más cara que encuentro: equipos que "activaron BPA" solo para nuevas políticas
y creen que eso cerró los buckets que ya estaban abiertos.

### El nivel de cuenta manda

BPA existe a nivel de bucket, de cuenta y, con AWS Organizations, de organización. S3 aplica la
combinación más restrictiva. AWS recomienda activarlo a nivel de cuenta por una razón concreta:
quien puede cambiar la política de un bucket podría darse permiso para desactivar el BPA de ese
bucket, pero no el de la cuenta.

En AWS real se hace así:

```bash
aws s3control put-public-access-block \
  --account-id 123456789012 \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

En el laboratorio, la CLI antepone el ID de cuenta al host del endpoint
(`000000000000.127.0.0.1`) y la llamada no llega. Hice la misma petición a la API de S3 Control
firmándola con `curl --aws-sigv4`:

![Terminal: sin BPA de bucket el anónimo recibe 200; tras el PUT del BPA de cuenta recibe 403; luego se borra la política pública y get-bucket-policy-status responde NoSuchBucketPolicy](../../assets/blog/s3-expuesto/04-bpa-cuenta.png)

*El bucket ya no tiene BPA propio y aun así el anónimo pasa de 200 a 403: manda el de la cuenta.
Al final, la corrección de fondo: borrar la declaración pública.*

El orden completo, para un GET anónimo, queda así:

![Diagrama: un GET anónimo atraviesa tres capas, Block Public Access, Deny explícito y concesión a asterisco; cualquiera puede devolver 403 y solo si las tres lo permiten el objeto se entrega con 200](../../assets/blog/s3-expuesto/capas.png)

*Primero BPA (organización, cuenta y bucket), luego cualquier Deny explícito, y al final tiene que
haber algo que conceda a `"*"`. Las ACLs no participan con Bucket owner enforced.*

## 4. URLs prefirmadas: compartir sin abrir el bucket

Si el objetivo era entregarle un archivo a un proveedor, la herramienta correcta es una URL
prefirmada. No convierte nada en público: la petición viaja firmada con la credencial de quien
generó la URL, y S3 la evalúa con los permisos de ese principal.

![Terminal: aws s3 presign con 10 segundos; la URL desglosada muestra X-Amz-Expires=10; curl dentro del plazo devuelve el CSV y 200; tras 12 segundos devuelve Request has expired y 403; una URL de una hora devuelve 403 después de quitarle la política al firmante](../../assets/blog/s3-expuesto/05-url-prefirmada.png)

*Dentro del plazo, 200. Vencida, `Request has expired`. Y una URL de una hora muere en cuanto el
firmante pierde `s3:GetObject`.*

Lo que hay que tener presente:

- **Es un token al portador.** Quien tenga la URL la usa, desde donde sea, hasta que venza.
- **Vence por tres caminos:** el `X-Amz-Expires` (máximo 7 días con SigV4 y la CLI o los SDKs), la
  expiración de la credencial temporal que la firmó, o la revocación de la llave o del permiso del
  firmante. En el laboratorio, una URL con `--expires-in 700000` fue rechazada con
  `X-Amz-Expires must be between 1 and 604800 seconds`.
- **Firma con roles, no con usuarios IAM.** Una sesión de rol limita la vida real de la URL y, con
  los eventos de datos de S3 activos en CloudTrail, deja un `userIdentity` que identifica a quien firmó.
- **Ponle techo desde la política del bucket** con `s3:signatureAge` si no confías en que las
  aplicaciones usen plazos cortos.

## 5. Solo HTTPS: `aws:SecureTransport`

Toda política de bucket debería negar el tráfico sin TLS. Es la declaración que exige la regla de
AWS Config `s3-bucket-ssl-requests-only`:

```json
{
  "Sid": "SoloHTTPS",
  "Effect": "Deny",
  "Principal": "*",
  "Action": "s3:*",
  "Resource": ["arn:aws:s3:::exportes-app-ejemplo", "arn:aws:s3:::exportes-app-ejemplo/*"],
  "Condition": { "Bool": { "aws:SecureTransport": "false" } }
}
```

En AWS, `aws:SecureTransport` siempre está en el contexto de la petición: vale `true` o `false`.
Una petición por `http://` lo pone en `false`, el Deny aplica y la respuesta es 403. Contra el
endpoint `http://` de Floci pasó otra cosa:

![Terminal: con la política SoloHTTPS aplicada, app-reportes descarga el objeto por http sin error; con una política de diagnóstico que niega cuando la clave aws:SecureTransport no existe, la misma descarga recibe AccessDenied por un deny explícito](../../assets/blog/s3-expuesto/06-secure-transport.png)

*Floci 2.6 dejó pasar la petición por http. La política de diagnóstico (`Null` sobre la clave)
muestra por qué: Floci no llena `aws:SecureTransport`, así que la condición `Bool` nunca coincide.*

La lección no es sobre el emulador: este control hay que validarlo en una cuenta de pruebas real,
no en local. Y si tienes AWS Organizations, una RCP (*resource control policy*) puede imponer la
misma condición a todos los buckets de las cuentas miembro, sin depender de que cada equipo la
copie.

## Cómo lo detecto

Primero el inventario, con lectura de S3 y de S3 Control:

```bash
# BPA de la cuenta (si nunca se configuró: NoSuchPublicAccessBlockConfiguration)
aws s3control get-public-access-block --account-id 123456789012

# Bucket por bucket: BPA, si la política es pública y si las ACLs siguen activas
for b in $(aws s3api list-buckets --query 'Buckets[].Name' --output text); do
  echo "== $b"
  aws s3api get-public-access-block --bucket "$b" --query PublicAccessBlockConfiguration
  aws s3api get-bucket-policy-status --bucket "$b" --query PolicyStatus.IsPublic
  aws s3api get-bucket-ownership-controls --bucket "$b" \
    --query 'OwnershipControls.Rules[0].ObjectOwnership'
done
```

Los errores `NoSuchPublicAccessBlockConfiguration` o `NoSuchBucketPolicy` también son respuesta:
bucket sin bloqueo propio o sin política.

Después, los servicios que lo vigilan de forma continua:

- **IAM Access Analyzer para S3.** Necesita un analizador con la cuenta como zona de confianza en
  cada Región con buckets. Lista los buckets públicos o compartidos con otras cuentas, de dónde
  sale el acceso (política, ACL, punto de acceso) y permite bloquear todo con un clic o archivar el
  hallazgo si el acceso es intencional.

```bash
aws accessanalyzer create-analyzer --analyzer-name acceso-externo --type ACCOUNT
aws accessanalyzer list-findings-v2 --analyzer-arn <ARN-del-analizador> \
  --filter '{"resourceType": {"eq": ["AWS::S3::Bucket"]}}'
```

- **Amazon Macie.** Genera hallazgos de política como `Policy:IAMUser/S3BlockPublicAccessDisabled`,
  `Policy:IAMUser/S3BucketPublic` y `Policy:IAMUser/S3BucketSharedExternally`, solo para cambios
  posteriores a su activación. Su otro valor es responder la pregunta que llega después: qué había
  en el bucket (`SensitiveData:S3Object/Personal`, `.../Credentials`, `.../Financial`).
- **AWS Config**, con reglas administradas: `s3-account-level-public-access-blocks-periodic`,
  `s3-bucket-level-public-access-prohibited`, `s3-bucket-public-read-prohibited`,
  `s3-bucket-public-write-prohibited`, `s3-bucket-ssl-requests-only` y `s3-bucket-acl-prohibited`.
- **GuardDuty**, sobre eventos de gestión de CloudTrail: `Policy:S3/BucketBlockPublicAccessDisabled`,
  `Policy:S3/AccountBlockPublicAccessDisabled` y `Policy:S3/BucketAnonymousAccessGranted`.

## Lo que Floci no hace igual

El laboratorio sirve para entender el flujo, pero tiene diferencias que importan.

**Sin `FLOCI_SERVICES_S3_ENFORCE_AUTH`, el anónimo entra siempre.** Con solo la evaluación de IAM y
la validación de firmas, Floci no revisa las peticiones REST sin firma; su documentación lo dice:
una llamada sin firma a S3 llega igual al servicio. El resultado, con BPA activo y sin política:

![Terminal: con IAM y firmas activos pero sin S3_ENFORCE_AUTH, el bucket tiene las cuatro opciones de BPA en true y ninguna política, y aun así un curl anónimo descarga el CSV con 200](../../assets/blog/s3-expuesto/07-floci-sin-enforce-auth.png)

*En AWS real esta petición recibe 403. Si pruebas S3 en Floci, activa `FLOCI_SERVICES_S3_ENFORCE_AUTH`.*

Además, `aws:SecureTransport` no existe en el contexto de Floci (sección 5), el BPA a nivel de
organización no está modelado y `GetBucketAcl` devuelve la ACL guardada, mientras que AWS devuelve
la efectiva, ya filtrada por `IgnorePublicAcls`.

Todo lo demás coincidió con AWS: el BPA por defecto, el rechazo de la política pública, la
diferencia entre `BlockPublicPolicy` y `RestrictPublicBuckets`, la combinación con el nivel de
cuenta, las ACLs desactivadas y el vencimiento de las URLs prefirmadas.

## Lista para llevarte

- [ ] BPA con las cuatro opciones a nivel de cuenta (y de organización, si usas Organizations).
- [ ] Object Ownership en *Bucket owner enforced* en todos los buckets.
- [ ] Ninguna política con `"Principal": "*"` sin una condición que fije a quién se concede.
- [ ] Para compartir archivos: URLs prefirmadas cortas, firmadas por roles.
- [ ] Deny con `aws:SecureTransport` en cada política de bucket, o una RCP que lo imponga.
- [ ] Access Analyzer activo en cada Región y Macie revisando qué datos hay en los buckets.
- [ ] Alerta cuando alguien desactive BPA, sea en un bucket o en la cuenta.

Un bucket nuevo ya nace cerrado. El trabajo es asegurarse de que nadie pueda abrirlo con dos
comandos, y de enterarse en minutos si alguien lo logra.
