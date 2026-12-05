---
title: "Serverless seguro: API Gateway, Lambda y DynamoDB con mínimo privilegio"
description: Rol por función, permisos de invocación con --source-arn, Function URLs, secretos y logs en Lambda, probados en un laboratorio local.
date: 2026-12-03
cloud: aws
tags: [Lambda, API Gateway, DynamoDB, Mínimo privilegio, Serverless]
draft: false
---

Que no haya servidores no significa que no haya superficie de ataque. En una arquitectura con
API Gateway, Lambda y DynamoDB no hay sistema operativo que parchar, pero en cada despliegue se
deciden tres permisos: quién puede llamar a la API, quién puede invocar la función y qué puede
hacer la función con su rol. Cuando reviso cuentas, casi todos los hallazgos de serverless salen
de esas tres decisiones, más dos clásicos: secretos en variables de entorno y logs que guardan
lo que no deberían.

Armé todo en un laboratorio con [Floci](https://floci.io/floci/) 2.6, un emulador local de AWS,
con la aplicación de políticas IAM activada. Así muestro la salida real de cada paso y señalo
dónde el emulador se comporta distinto de AWS.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. Los
> datos son ficticios y la cuenta `000000000000` es la que usa Floci en sus salidas.

## La arquitectura que busco

![Diagrama: el cliente llama a API Gateway; la política de la función solo admite esa API; cada función tiene su propio rol con acciones concretas sobre DynamoDB, Secrets Manager y CloudWatch Logs](../../assets/blog/serverless-seguro/arquitectura.png)

*Cada flecha verde es una acción concreta sobre un recurso concreto. Abajo, los cinco patrones que rompen ese modelo.*

La API es la única puerta de entrada y tiene autorización, límites de tráfico y WAF. La función
solo acepta invocaciones de esa API. Cada función tiene su propio rol de ejecución, con las
acciones que usa y nada más. Los secretos viven en Secrets Manager y los logs no guardan
cabeceras ni tokens.

El laboratorio levanta Floci con IAM activado y el socket de Docker, porque Lambda corre en
contenedores reales con la imagen `public.ecr.aws/lambda/python:3.12`:

```bash
docker run -d --name lab-serverless-seguro -p 127.0.0.1:4575:4566 \
  -e FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true \
  -v /var/run/docker.sock:/var/run/docker.sock \
  floci/floci:latest
```

La función es un `handler` en Python de unas 50 líneas que, según el evento, hace `GetItem`, `Scan`
o `PutItem` sobre la tabla `pedidos` y devuelve con qué identidad lo hizo.

## 1. Un rol para todas las funciones

Es el hallazgo más repetido. El equipo crea un rol "para las Lambdas" al inicio del proyecto y
todas las funciones lo comparten:

```json
{
  "Effect": "Allow",
  "Action": ["dynamodb:*", "s3:*", "secretsmanager:*", "logs:*"],
  "Resource": "*"
}
```

Si alguien encuentra una inyección en cualquiera de esas funciones, hereda todo eso. La función
que solo debía consultar un pedido puede leer la tabla entera y modificarla:

![Terminal: con el rol compartido, la función lista los tres pedidos y escribe en la tabla](../../assets/blog/serverless-seguro/01-rol-compartido.png)

*Fíjate en `assumed-role/rol-lambdas-compartido/fn-consultar-pedido`: es la identidad con la que el código llama a DynamoDB.*

La corrección es un rol por función, con la acción que usa sobre el recurso que usa:

```json
{
  "Sid": "LeerUnPedido",
  "Effect": "Allow",
  "Action": "dynamodb:GetItem",
  "Resource": "arn:aws:dynamodb:us-east-1:000000000000:table/pedidos"
}
```

Más una segunda sentencia para escribir en su propio grupo de logs. Con ese rol, el mismo código
puede leer un pedido, pero ya no puede listar la tabla ni escribir en ella:

![Terminal: con el rol propio, GetItem funciona y Scan y PutItem devuelven AccessDeniedException](../../assets/blog/serverless-seguro/02-rol-por-funcion.png)

*La función no falla: captura el `AccessDeniedException` de DynamoDB y lo devuelve. Es lo que vería un atacante.*

Me interesaba saber si Floci aplica IAM a las llamadas que hace la función, no solo a las que
hago yo desde la CLI. Lo hace: su documentación indica que una función cuyo rol existe en Floci
recibe credenciales temporales de ese rol, y las llamadas salen como
`assumed-role/<rol>/<función>`, igual que en AWS. Una diferencia menor: el mensaje de Floci es
corto (`User is not authorized to perform: dynamodb:Scan`); en AWS incluye el ARN de la sesión,
el recurso y el motivo (`... on resource: arn:aws:dynamodb:...:table/pedidos because no
identity-based policy allows the dynamodb:Scan action`), según la [guía de
IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/troubleshoot_access-denied.html).

## 2. Function URLs con AuthType NONE

Una Function URL le da a la función su propio endpoint HTTPS. Es cómodo, pero se salta la API:
sin autorizador, sin WAF y sin los límites de la etapa. Con `AuthType NONE`, cualquiera en
internet puede llamarla.

En AWS no basta con crear la URL. Según la [documentación de
Lambda](https://docs.aws.amazon.com/lambda/latest/dg/urls-auth.html), desde octubre de 2025 la
política de la función necesita dos sentencias públicas: `lambda:InvokeFunctionUrl` con la
condición `lambda:FunctionUrlAuthType = NONE` y `lambda:InvokeFunction` con
`lambda:InvokedViaFunctionUrl = true`. La consola las agrega sola; desde la CLI o la
infraestructura como código hay que escribirlas. Por eso, cuando las veo en una revisión, sé que
alguien las puso a propósito:

![Terminal: create-function-url-config con AuthType NONE, las dos sentencias con Principal asterisco y un curl sin credenciales que devuelve el pedido](../../assets/blog/serverless-seguro/03-function-url-none.png)

*Un `curl` sin firma ni token devuelve el pedido 2. Esa es la definición de una función pública.*

La alternativa es `AuthType AWS_IAM`: cada solicitud debe ir firmada con SigV4 y quien llama
necesita permisos de invocación. Aquí **Floci se aparta de AWS**: en la versión 2.6 la URL siguió
respondiendo a una llamada sin firmar, con `AWS_IAM` y sin ninguna sentencia en la política.

![Terminal: Floci 2.6 responde HTTP 200 a una llamada sin firmar aunque la Function URL tenga AuthType AWS_IAM](../../assets/blog/serverless-seguro/04-function-url-aws-iam.png)

*El emulador sirve para ver la configuración, no para validar este control. En AWS esa llamada no llega a la función.*

Mi recomendación: si la función ya está detrás de API Gateway, no necesita Function URL. Si la
necesita, que sea `AWS_IAM`.

## 3. Quién puede invocar la función

La política basada en recursos de la función decide quién la invoca. `lambda add-permission`
agrega sentencias, y el error típico es darle permiso a un servicio sin decir desde dónde:

```bash
aws lambda add-permission --function-name fn-consultar-pedido --statement-id apigw \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com
```

La [referencia de AddPermission](https://docs.aws.amazon.com/lambda/latest/api/API_AddPermission.html)
lo advierte: si das acceso a un principal de servicio sin `SourceArn` o `SourceAccount`, otras
cuentas podrían configurar recursos de ese servicio que invoquen tu función. Es el problema del
*confused deputy*. En el laboratorio creé dos APIs que apuntan a la misma función: `api-pedidos`
y `api-de-otro-equipo`.

![Terminal: sin condición ambas APIs reciben HTTP 200; con source-arn y source-account solo api-pedidos recibe 200 y la otra recibe 500](../../assets/blog/serverless-seguro/05-source-arn.png)

*Con `--source-arn` acotado a la API, la etapa, el método y la ruta, la segunda API recibe `500`.*

Ese `500` con `{"message":"Internal server error"}` es lo mismo que responde API Gateway en AWS
cuando Lambda rechaza la invocación, según la [guía de
Lambda](https://docs.aws.amazon.com/lambda/latest/dg/services-apigateway-errors.html). Para S3,
además de `--source-arn` usa siempre `--source-account`: el ARN de un bucket no incluye la
cuenta y un nombre de bucket borrado puede volver a crearse en otra cuenta.

El caso extremo es `--principal '*'` sin condiciones. AWS lo acepta, y por eso existe el control
Lambda.1 de Security Hub. En Floci simulé un usuario de otra cuenta (`111122223333`) con permiso
para invocar funciones en su propia política:

![Terminal: un usuario de la cuenta 111122223333 recibe AccessDenied al invocar la función; tras agregar Principal asterisco, la invoca y lee el pedido 3](../../assets/blog/serverless-seguro/06-principal-asterisco.png)

*Entre cuentas hacen falta las dos mitades: la política del que llama y la de la función. `Principal: "*"` regala la segunda.*

## 4. Secretos en variables de entorno

Lambda cifra las variables de entorno en reposo, pero eso no protege de quien lee la
configuración. Con la clave por defecto administrada por AWS no se necesita ningún permiso de KMS
para verlas, así que basta `lambda:GetFunctionConfiguration`, que está en casi cualquier política
de solo lectura ([guía de
Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars-encryption.html)):

![Terminal: el usuario lector, con solo permisos de lectura de Lambda, ve DB_PASSWORD en claro](../../assets/blog/serverless-seguro/07-secreto-en-variables.png)

*`lector` no tiene ningún permiso sobre secretos, y aun así tiene la contraseña.*

La corrección: el valor vive en Secrets Manager, la variable guarda solo su ARN y el rol de la
función puede leer **ese** secreto y ningún otro:

```json
{
  "Effect": "Allow",
  "Action": "secretsmanager:GetSecretValue",
  "Resource": "arn:aws:secretsmanager:us-east-1:000000000000:secret:pedidos/db-6LC6V9"
}
```

![Terminal: lector ve solo el ARN del secreto y recibe AccessDenied en GetSecretValue; la función sí lee el secreto](../../assets/blog/serverless-seguro/08-secreto-en-secrets-manager.png)

*Ahora leer la configuración no da la contraseña, y el secreto se puede rotar sin volver a desplegar.*

## 5. Logs que guardan lo que no deben

`print(event)` al inicio del handler es la herramienta de depuración más común. El evento de API
Gateway trae todas las cabeceras, incluida `Authorization`:

![Terminal: una llamada con cabecera Authorization y filter-log-events que encuentra el token Bearer en el grupo de logs de la función](../../assets/blog/serverless-seguro/09-logs-sensibles.png)

*El token de sesión del cliente queda en CloudWatch Logs, al alcance de quien pueda leer ese grupo.*

Registra solo los campos que necesitas (id de solicitud, ruta, resultado), define una retención y
agrega una [política de protección de
datos](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/mask-sensitive-log-data.html) al
grupo de logs: enmascara los tipos de datos que elijas en los eventos que llegan desde que la
creas, y solo quien tiene `logs:Unmask` los ve completos.

## Floci frente a AWS en este laboratorio

- **Igual:** la función recibe credenciales de su rol y IAM se aplica a sus llamadas; la
  condición `SourceArn` decide qué API invoca la función (y la que no puede recibe `500`); una
  sentencia con `Principal: "*"` abre la función a otra cuenta; `GetFunctionConfiguration`
  muestra las variables en claro; los `print` llegan a CloudWatch Logs.
- **Distinto:** Floci 2.6 no aplica `AuthType` en las Function URLs (ni `NONE` sin sus
  sentencias, ni `AWS_IAM`) y sus mensajes de `AccessDenied` son más cortos. Según su
  documentación, guarda las políticas de recurso de las APIs REST de API Gateway pero no las
  evalúa.

## Cómo lo detecto

Con una credencial de solo lectura y autorización, empiezo por el inventario:

```bash
# Funciones agrupadas por rol: un mismo rol en muchas funciones es la primera alerta
aws lambda list-functions --query 'Functions[].[Role,FunctionName]' --output text | sort

# Function URLs y su tipo de autenticación
for f in $(aws lambda list-functions --query 'Functions[].FunctionName' --output text); do
  aws lambda list-function-url-configs --function-name "$f" \
    --query 'FunctionUrlConfigs[].[FunctionArn,AuthType]' --output text
done

# Política de cada función: busca "Principal":"*" y servicios sin AWS:SourceArn ni AWS:SourceAccount
aws lambda get-policy --function-name fn-consultar-pedido --query Policy --output text

# Variables de entorno con nombres sospechosos
aws lambda get-function-configuration --function-name fn-consultar-pedido --query Environment.Variables
```

Y los servicios que lo hacen de forma continua:

- **Security Hub CSPM:** el control Lambda.1 (*Lambda function policies should prohibit public
  access*), que usa la regla de AWS Config `lambda-function-public-access-prohibited`. No hay un
  control específico para Function URLs con `AuthType NONE`.
- **IAM Access Analyzer:** el analizador de acceso externo revisa las políticas de recurso de
  funciones y capas de Lambda y reporta las que dan acceso fuera de tu cuenta u organización.
- **Prowler:** los checks `awslambda_function_url_public`,
  `awslambda_function_not_publicly_accessible` y `awslambda_function_no_secrets_in_variables`.

## Lista para llevarte

- [ ] Un rol de ejecución por función, con acciones concretas sobre ARNs concretos.
- [ ] Ninguna Function URL con `AuthType NONE` salvo un caso documentado y aprobado.
- [ ] Todo `add-permission` a un servicio lleva `--source-arn` y `--source-account`.
- [ ] Ninguna sentencia con `Principal: "*"` sin condiciones en la política de una función.
- [ ] Cero secretos en variables de entorno: Secrets Manager y permiso sobre ese secreto.
- [ ] Logs sin cabeceras ni tokens, con retención y política de protección de datos.
- [ ] Access Analyzer y el control Lambda.1 activos y revisados.

Serverless reduce lo que tienes que administrar, no lo que tienes que autorizar. Cada salto de
la arquitectura merece su propio permiso, escrito a la medida.

> Si quieres repasar los hallazgos de IAM en general, están en [Lo que un pentester siempre
> encuentra: identidad de mínimo privilegio en AWS](/blog/iam-minimo-privilegio-aws/).
