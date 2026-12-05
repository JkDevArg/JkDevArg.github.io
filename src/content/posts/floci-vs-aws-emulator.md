---
title: "Floci vs AWS Emulator: qué emulador local de AWS usar para tus pruebas"
description: Corrí la misma batería de 34 pruebas contra Floci y el AWS Emulator oficial, desde cero. Arranque, memoria, IAM y llaves falsas, y cuándo usar cada uno.
date: 2026-12-05
cloud: aws
tags: [AWS, Emuladores, IAM, Pruebas locales, DevSecOps]
draft: false
---

Los laboratorios de este blog corren sobre Floci, un emulador local de AWS de código abierto. El
11 de noviembre de 2026 AWS lanzó el suyo, AWS Emulator, gratuito y sin necesidad de cuenta. La
pregunta obvia era si me cambiaba. En vez de opinar, armé un laboratorio y les pasé a los dos la
misma batería de pruebas, borrando todo y empezando de cero para cada uno.

Adelanto: los dos sirven, pero no para lo mismo. La diferencia más grande no está en los
servicios que cubren, sino en lo que hacen **por defecto** con las credenciales y los permisos.

> Todo lo que sigue corre en mi máquina contra emuladores locales. **Ninguna llamada sale a una
> cuenta real de AWS.** Si lo repites, aísla la AWS CLI como explico abajo: basta un
> `AWS_ENDPOINT_URL` olvidado para que tus pruebas lleguen a una cuenta de verdad.

## Los dos contendientes

| | Floci 2.6.0 | AWS Emulator 1.0.1016 |
|---|---|---|
| Quién lo hace | Proyecto de código abierto | AWS |
| Licencia | MIT | CC0 1.0 (lo que está en `vendor/`, Apache 2.0) |
| Instalación | Imagen `floci/floci` lista en Docker Hub | Paquete RPM/DEB en Linux; en Windows y macOS, una imagen que construyes con el Dockerfile de la guía |
| Endpoint | `http://127.0.0.1:4566` | `https://127.0.0.1:9297`, con un certificado nuevo en cada arranque |
| Credenciales | Acepta cualquiera (`test`/`test`) | Genera llaves nuevas en cada arranque y exige firma SigV4 |
| Permisos IAM | No se evalúan por defecto; se activan con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true` | Algunos servicios evalúan políticas, "pero no de la misma forma que AWS" |
| Telemetría | Ninguna, según su sitio | Activa por defecto; se apaga con `EMULATOR_TELEMETRY=off` |
| Interfaz | Consola web opcional | Ninguna, solo API |

Sobre cobertura: Floci 2.6.0 arrancó con más de 130 servicios en su lista de habilitados. AWS
Emulator soporta las APIs de los servicios que tienen modelo en el repositorio público de modelos
de AWS, publica en cada versión una *fidelity score* por servicio y se actualiza varias veces al
día: en la página de versiones pasó de la 1.0.1000 a la 1.0.1046 en tres días.

## El laboratorio

![Diagrama del laboratorio: la AWS CLI en Windows apunta a Floci en el puerto 4566 y a AWS Emulator en el 9597, ambos en Docker y solo en 127.0.0.1](../../assets/blog/floci-vs-aws-emulator/laboratorio.png)

*Los mismos scripts contra tres configuraciones: Floci por defecto, Floci con IAM y AWS Emulator.*

Dos scripts hacen el trabajo. `arrancar.sh` levanta un emulador limpio y mide cuánto tarda en
responder, cuánta memoria usa en reposo y cuánto pesa la imagen. `pruebas.sh` corre 34 pruebas y
anota, para cada una, qué haría AWS real y qué hizo el emulador. Las corrí en orden y un emulador
a la vez: Floci, Floci con IAM y AWS Emulator.

Antes de cualquier `aws`, el script quita todo lo que podría llevar a una cuenta real:

```bash
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
export AWS_EC2_METADATA_DISABLED=true AWS_MAX_ATTEMPTS=1 AWS_PAGER=""
# Floci: perfiles apuntando a un archivo vacío
export AWS_ENDPOINT_URL=http://127.0.0.1:4566
export AWS_CONFIG_FILE=sin-perfiles.ini AWS_SHARED_CREDENTIALS_FILE=sin-perfiles.ini
# AWS Emulator: los archivos que él mismo genera, en una carpeta del laboratorio
export AWS_ENDPOINT_URL=https://127.0.0.1:9597
export AWS_CA_BUNDLE=datos/9597/ca.pem AWS_DISABLE_HOST_PREFIX_INJECTION=true
export AWS_CONFIG_FILE=datos/9597/config AWS_SHARED_CREDENTIALS_FILE=datos/9597/emulator_credentials
```

Tres detalles de Windows que me costaron tiempo:

- **El puerto.** Usé el 9597 y no el 9297 de la documentación: en la máquina del laboratorio,
  Hyper-V/WSL tenía reservado el rango 9014–9513 y Docker no podía publicar ese puerto. Lo revisas
  con `netsh interface ipv4 show excludedportrange protocol=tcp`. Esos rangos cambian al reiniciar,
  así que conviene fijar un puerto que quede fuera.
- **La carpeta.** La guía monta `%USERPROFILE%\.aws\emulator` en el contenedor. Yo monté una carpeta
  del laboratorio, para que el emulador no escribiera al lado de mis credenciales reales.
- **Git Bash.** Al llamar a `aws.exe`, Git Bash convierte en ruta de Windows toda variable que empiece
  con `/`. Una llave secreta creada con `iam create-access-key` que empezaba con `/` llegaba como
  `C:/Program Files/Git/...` y AWS Emulator respondía `SignatureDoesNotMatch`. Floci no valida
  firmas, así que ahí nunca se notó. Se arregla con
  `export MSYS2_ENV_CONV_EXCL="AWS_SECRET_ACCESS_KEY;AWS_ACCESS_KEY_ID;AWS_SESSION_TOKEN"`.
  Corregí el script y repetí la corrida completa desde cero.

## Arranque, memoria e imagen

![Tabla de arranque: segundos hasta responder, memoria en reposo y tamaño de imagen de Floci, Floci con IAM y AWS Emulator](../../assets/blog/floci-vs-aws-emulator/01-arranque.png)

*La memoria y el tamaño de la imagen fueron estables en todas las corridas. El tiempo de arranque, no.*

Floci es un binario nativo de Quarkus: en reposo usó unos 40 MiB y su imagen pesa 460 MB. AWS
Emulator usó unos 213 MiB, y la imagen que construí con el Dockerfile oficial (Amazon Linux 2023
más el RPM) ocupa 2,37 GB. La guía de AWS recomienda limitar el contenedor a 2 GiB con
`--memory=2g`.

No tomaría el arranque como diferencia. En esta corrida ambos tardaron unos 17 segundos en su
primer arranque y Floci con IAM, menos de 5. Ese mismo día, en corridas anteriores, Floci tardó
entre 4 y 18 segundos y AWS Emulator entre 3 y 17. Lo que pesa ahí es Docker, no el emulador.

## La diferencia de fondo: qué hacen por defecto

La primera prueba que hago con cualquier emulador es llamarlo con una llave que no existe:

![La misma llamada sts get-caller-identity con una llave inventada: Floci por defecto responde como root; Floci con IAM y AWS Emulator la rechazan con InvalidClientTokenId](../../assets/blog/floci-vs-aws-emulator/03-llave-inventada.png)

*Floci por defecto contesta como si fueras root. Los otros dos rechazan la llave igual que AWS.*

Floci, tal como viene, acepta cualquier credencial, y todas las llamadas se hacen como la cuenta
`000000000000` con ARN de root. Para desarrollar es cómodo porque no hay nada que configurar. Para
probar permisos es una trampa: **todo pasa**. AWS Emulator va en la dirección contraria. Por
defecto escucha solo en `127.0.0.1` (en Docker, publicas el puerto solo en `127.0.0.1`), genera
llaves nuevas en cada arranque y rechaza las peticiones sin firmar o firmadas con otra llave.

También cambia la identidad con la que trabajas, y eso sirve para comprobar a quién le hablas:

![sts get-caller-identity contra Floci devuelve el ARN de root; contra AWS Emulator devuelve user/emulator](../../assets/blog/floci-vs-aws-emulator/02-identidad.png)

*Si en vez de 000000000000 ves tu número de cuenta real, tus pruebas están saliendo a AWS.*

## IAM: el usuario que solo puede leer un bucket

El corazón de la batería es `dev-limitado`, un usuario con una sola política: `s3:GetObject` y
`s3:ListBucket` sobre `lab-publico`. Con esa política intenta leer el bucket secreto, el secreto
de Secrets Manager y la tabla de DynamoDB, crear otro usuario y darse `AdministratorAccess`.

![dev-limitado lee el bucket secreto y se adjunta AdministratorAccess en Floci por defecto; en AWS Emulator recibe AccessDenied](../../assets/blog/floci-vs-aws-emulator/04-dev-limitado.png)

*En Floci por defecto, el usuario "limitado" se hace administrador sin que nada lo detenga.*

Con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`, Floci deniega con el mismo formato de mensaje
que AWS ("because no identity-based policy allows..."). AWS Emulator también, e incluso imita el
mensaje de IAM que remite a `GetRequestAuthorizationDetails`. De las seis pruebas de esta sección
que debían fallar, los dos modos estrictos acertaron las seis; Floci por defecto no detuvo ninguna.

## IAM avanzado: donde suelen romperse los emuladores

La sección 6 de la batería prueba lo que un emulador sencillo no suele implementar: límites de
permisos (*permissions boundaries*), un `Deny` explícito sobre un `Allow s3:*`, la condición
`aws:SourceIp`, un `Deny` cuando `aws:MultiFactorAuthPresent` es falso y una política de bucket
que da acceso a un usuario sin política propia.

![Condiciones aws:SourceIp y aws:MultiFactorAuthPresent y un Deny explícito: AWS Emulator deniega las tres lecturas con el mensaje de AWS; Floci por defecto lee el objeto](../../assets/blog/floci-vs-aws-emulator/05-iam-avanzado.png)

*Fíjate en la diferencia entre "no identity-based policy allows" (el Allow condicionado no aplica) y "explicit deny".*

Floci con IAM y AWS Emulator acertaron las nueve. Floci por defecto falló cinco: todo lo que debía
denegarse se permitió.

Como la batería no los separaba, agregué dos sondeos fuera de ella. El primero: una política de
bucket con `Deny` de `s3:GetObject` para `"Principal": "*"`, y una lectura con las credenciales de
administrador de cada emulador. En AWS real, ese `Deny` alcanza también a las identidades de la
propia cuenta; tanto así que AWS documenta cómo recuperar el acceso borrando la política con el
usuario root.

![Política de bucket con Deny para todos: AWS Emulator deniega a su propia llave; Floci con IAM, como root, y Floci por defecto leen el objeto](../../assets/blog/floci-vs-aws-emulator/06-deny-bucket.png)

*AWS Emulator aplicó el Deny incluso a su propia llave. Floci dejó pasar a su root.*

Aquí aparecieron dos sorpresas. Floci con IAM dejó pasar a `test`/`test` porque esa credencial es
el root de la cuenta y, según su documentación, sin SCPs el root conserva un *bypass* histórico.
AWS Emulator, en cambio, aplicó el `Deny`, cuando su propia documentación dice que nunca deniega
una petición firmada con su llave y que no revisa las políticas de bucket. Para descartar algo
puntual, el 5 de diciembre reconstruí la imagen con la 1.0.1046 y repetí la batería y los sondeos:
otra vez 34 de 34, y otra vez el `Deny` aplicado, ahora con el mensaje completo de AWS (*with an
explicit deny in a resource-based policy*). Hace más de lo que AWS promete, pero no cuentes con
eso: lo que no está documentado puede cambiar en cualquier versión, y aquí salen varias por día.

El segundo sondeo: listar el bucket privado sin firmar la petición.

![list-objects-v2 con --no-sign-request: Floci con IAM devuelve secreto.txt; AWS Emulator responde AccessDenied](../../assets/blog/floci-vs-aws-emulator/07-sin-firma.png)

*Con IAM activado, Floci igual sirve S3 a quien no firma.*

Floci lo documenta: con IAM activado rechaza las llamadas de gestión sin firma, pero no revisa
las peticiones REST sin firmar, "incluida una llamada S3 sin firmar". Para un laboratorio de
buckets expuestos, ese detalle cambia el resultado.

## Los resultados, juntos

![Tabla de resultados por sección: Floci por defecto 22 de 34, Floci con IAM 34 de 34, AWS Emulator 34 de 34; en los sondeos extra solo AWS Emulator denegó](../../assets/blog/floci-vs-aws-emulator/resultados.png)

*Ninguno respondió NotImplemented en esta batería. Los sondeos extra son los que separan a Floci con IAM de AWS Emulator.*

La misma tabla, sacada directamente de los TSV de la corrida:

![Salida de resumen.sh con los conteos OK, FALLA y NO SOPORTADO por emulador y sección](../../assets/blog/floci-vs-aws-emulator/08-resumen.png)

*Los servicios básicos y los comandos de la nota de IAM funcionaron igual en los tres.*

## La consola web de Floci

Una ventaja práctica de Floci es su consola web: un contenedor aparte que muestra los recursos que
creaste. Sirve para enseñar o para depurar sin escribir comandos. Estas capturas son de una
sesión anterior del mismo laboratorio.

![Consola web de Floci: inicio con servicios activos y recursos por servicio](../../assets/blog/floci-vs-aws-emulator/floci-consola-inicio.png)

*La consola se conecta al runtime de Floci y resume servicios activos y recursos.*

![Consola web de Floci en Identity: el usuario dev-limitado con su ARN en la cuenta 000000000000](../../assets/blog/floci-vs-aws-emulator/floci-identity.png)

*El usuario de prueba de la batería, visto desde la consola.*

![Consola web de Floci en Storage: los buckets lab-publico y lab-secreto en us-east-1](../../assets/blog/floci-vs-aws-emulator/floci-storage.png)

*Los dos buckets de la batería, con su región y fecha de creación.*

![Consola web de Floci en DynamoDB: la tabla lab-tabla en estado ACTIVE](../../assets/blog/floci-vs-aws-emulator/floci-dynamodb.png)

*La tabla que la batería espera hasta verla ACTIVE antes de escribir.*

Esa comodidad tiene un precio: para levantar la consola, Floci monta `/var/run/docker.sock`, y eso
le da control total sobre tu Docker. Si no usas la consola, quita ese volumen.

## Cómo verifico a qué le estoy hablando

Antes de correr cualquier prueba, en cualquier pipeline:

```bash
# Debe mostrar 000000000000; si ves tu cuenta, estás en AWS real
aws sts get-caller-identity --query '[Account,Arn]' --output text

# Floci: el log de arranque dice si IAM está activo
docker logs <contenedor-floci> 2>&1 | grep 'IAM:'

# AWS Emulator: salud y aviso de telemetría
curl --cacert datos/9597/ca.pem https://127.0.0.1:9597/__admin/health
docker logs <contenedor-aws-emulator> 2>&1 | grep -i telemetry
```

En mi corrida, el log de Floci decía `IAM: policy enforcement enabled` y el de AWS Emulator,
`telemetry: disabled (via EMULATOR_TELEMETRY=off)`.

## Cuándo uso cada uno

**Floci, con IAM activado**, cuando quiero un laboratorio rápido y liviano: ejercicios de
políticas de identidad, demos en charlas, pruebas de integración en CI donde importa que el
contenedor pese poco, o cuando necesito la consola web. Siempre con
`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true` y con un usuario IAM de prueba, nunca con el root
`test`/`test`. El modo por defecto, solo para prototipar.

**AWS Emulator**, cuando lo que pruebo es mi código frente al comportamiento de las APIs:
validaciones, errores exactos, flujos entre servicios. Lo mantiene AWS, publica qué tan fiel es
cada servicio y viene seguro de fábrica (firma obligatoria y llaves por ejecución). Eso sí: decide
qué hacer con la telemetría, reserva memoria y fija la versión en CI, porque cambia todos los días.

**Ninguno, sino una cuenta sandbox real**, cuando lo que pruebo es un control de seguridad:
políticas IAM que van a producción, límites de permisos, SCPs, políticas de clave de KMS,
políticas de bucket, acceso entre cuentas, CloudTrail o alertas. Que dos emuladores acertaran mis
34 pruebas no demuestra que tus políticas estén bien: demuestra que acertaron **esas** 34. Los
sondeos extra lo dejan claro, y AWS lo dice sin rodeos sobre su propio emulador. Una cuenta aislada
en tu organización, con presupuesto y SCPs que limiten regiones y servicios, cuesta poco y es la
única que evalúa permisos como AWS, porque es AWS.

## Lista para llevarte

- [ ] Nunca pruebes permisos con Floci en su modo por defecto: activa `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED`.
- [ ] En Floci, prueba con usuarios IAM, no con el root `test`/`test`, y no confíes en él para S3 sin firma.
- [ ] Aísla la CLI en cada script: sin perfiles, `AWS_ENDPOINT_URL` explícito, `AWS_EC2_METADATA_DISABLED=true`.
- [ ] Verifica con `sts get-caller-identity` que la cuenta es `000000000000` antes de correr nada.
- [ ] Publica los puertos del emulador solo en `127.0.0.1`.
- [ ] Con AWS Emulator, decide sobre la telemetría (`EMULATOR_TELEMETRY=off`) y fija la versión que usas en CI.
- [ ] En Windows, revisa los puertos reservados por Hyper-V y excluye las llaves de la conversión de rutas de Git Bash.
- [ ] Toda política IAM, SCP o política de bucket que vaya a producción se valida en una cuenta sandbox real.

Un emulador te ahorra tiempo y dinero mientras desarrollas. La seguridad se confirma donde corre de
verdad: en AWS.

## Fuentes

- AWS, [What is AWS Emulator?](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html) (limitaciones: no evalúa políticas IAM como AWS).
- AWS, [Security in AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/security.html) (no usarlo para probar seguridad; no deniega su propia llave ni revisa políticas de bucket).
- AWS, [Telemetry in AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/telemetry.html).
- AWS, [AWS Emulator command reference](https://docs.aws.amazon.com/emulator/latest/userguide/cli-reference.html) y [Pointing your AWS SDK at AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/point-sdk-to-emulator.html).
- AWS, [Getting started with Docker](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html) y [Setting up AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/setting-up.html) (licencia).
- AWS, [Fidelity in AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html) y [versiones en GitHub](https://github.com/aws/aws-emulator/releases).
- AWS News Blog, [Test your applications against AWS locally with AWS Emulator](https://aws.amazon.com/blogs/aws/test-your-applications-against-aws-locally-with-aws-emulator/) y [AWS Weekly Roundup del 16 de noviembre de 2026](https://aws.amazon.com/blogs/aws/aws-weekly-roundup-aws-nitro-sandboxes-aws-emulator-and-more-november-16-2026/).
- AWS Knowledge Center, [recuperar el acceso a un bucket cuya política lo niega a todos](https://repost.aws/knowledge-center/s3-accidentally-denied-access).
- Floci, [documentación oficial](https://floci.io/floci/) (licencia MIT, sin telemetría) y [IAM: modo de enforcement, bypass del root y peticiones sin firmar](https://floci.io/floci/services/iam/).
