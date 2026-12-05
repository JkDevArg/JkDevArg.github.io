---
title: "VPC de referencia en AWS: tres capas, dos AZ y ninguna base de datos expuesta"
description: "VPC segura para una app de tres capas en dos AZ: rutas por capa, security groups encadenados, NACL, endpoints y Flow Logs, probada en laboratorio."
date: 2026-11-30
cloud: aws
tags: [VPC, Security Groups, Redes, Arquitectura, Flow Logs]
draft: false
---

Cuando reviso la red de una cuenta de AWS, casi nunca encuentro una arquitectura mala a propósito.
Encuentro una VPC por defecto que creció sin plan: todo en subredes públicas, un security group
con el puerto 22 abierto "mientras tanto" y una base de datos que llega a internet porque su
subred quedó asociada a la tabla de rutas equivocada.

En esta nota armo la VPC que uso como punto de partida para una aplicación de tres capas
(balanceador, aplicación y base de datos) en dos zonas de disponibilidad. Luego meto a propósito
los tres errores que más veo y muestro cómo los encuentro con la AWS CLI.

> Todo lo que sigue se prueba **solo en cuentas propias o con autorización por escrito**. El
> laboratorio corre en un emulador local; los identificadores son los que generó el emulador.

## Qué valida el laboratorio y qué no

Uso [Floci](https://floci.io/floci/) 2.6, que emula el **plano de control** de EC2 y VPC: guarda
subredes, rutas, security groups, NACLs y endpoints, y responde a los `describe-*` como lo haría
AWS. Lo que no hace es mover paquetes. Su [documentación de
EC2](https://floci.io/floci/services/ec2/) lo dice claro: las reglas de los security groups no se
aplican como firewall y las NACLs tampoco. Así que el laboratorio valida la **configuración**.
Cuando digo que algo bloquea tráfico, me apoyo en la documentación de AWS que cito al final, no
en el emulador. Igual alcanza: casi todos los hallazgos de red que reporto se ven sin enviar un paquete.

## La topología

Una VPC `10.20.0.0/16` con tres capas, cada una con una subred por AZ:

- **Pública** (`10.20.0.0/24`, `10.20.1.0/24`): solo el balanceador (ALB) y los NAT Gateways.
- **Aplicación** (`10.20.10.0/24`, `10.20.11.0/24`): las instancias o contenedores de la app.
- **Datos** (`10.20.20.0/24`, `10.20.21.0/24`): la base de datos.

![Diagrama: VPC 10.20.0.0/16 con dos zonas de disponibilidad, subredes pública, de aplicación y de datos en cada una, IGW, un NAT por AZ y las tablas de rutas de cada capa](../../assets/blog/vpc-referencia/arquitectura.png)

*Cada capa tiene su propia tabla de rutas; la de datos solo conoce la ruta local de la VPC.*

Las rutas son lo que hace que una subred sea pública o privada. La tabla de la capa pública manda
`0.0.0.0/0` al Internet Gateway. Cada subred de aplicación tiene su propia tabla, que sale por el
NAT de **su misma AZ**: la [documentación de NAT
Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html) advierte que si
varias AZ comparten un NAT y esa AZ cae, las demás se quedan sin salida. La tabla de datos no tiene
ruta por defecto: ni IGW ni NAT.

![Terminal: describe-subnets con las seis subredes y MapPublicIpOnLaunch en False, describe-nat-gateways con nat-a y nat-b, y describe-route-tables con las rutas de cada tabla](../../assets/blog/vpc-referencia/01-topologia.png)

*rt-datos solo tiene 10.20.0.0/16 -> local. Las IP de los NAT salen del rango de documentación 203.0.113.0/24.*

Ojo con la **tabla principal**: se aplica a toda subred que nadie asoció a mano, según la
[documentación de tablas de rutas](https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html).
Si tiene ruta al IGW, cualquier subred nueva nace pública. La dejo solo con la ruta local.

## Security groups encadenados por referencia

El patrón es el que AWS usa en su propia [documentación de
reglas](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html): el ALB acepta
443 desde internet, la app acepta 8080 **desde el security group del ALB** y la base de datos
acepta 5432 **desde el security group de la app**. Ninguna regla interna usa un CIDR.

![Diagrama: Internet hacia sg-alb por 443, sg-alb hacia sg-app por 8080, sg-app hacia sg-bd por 5432; comparación entre una regla por CIDR y una por referencia; NACL de datos debajo](../../assets/blog/vpc-referencia/cadena-sg.png)

*Con una regla por CIDR entra cualquier cosa con IP en la subred de app; con la referencia, solo lo que lleve sg-app.*

¿Por qué no `5432 desde 10.20.10.0/23`? Porque deja entrar a cualquier recurso con IP en las
subredes de app: un bastión, un runner de CI, una Lambda en la VPC. Además, a `sg-alb`
y a `sg-bd` les quito la regla de salida "todo" que AWS crea por defecto. El ALB solo habla con la
app y la base de datos no inicia conexiones.

![Terminal: authorize-security-group-ingress de sg-bd con --source-group sg-app, y describe-security-groups con la entrada y la salida de los tres grupos](../../assets/blog/vpc-referencia/02-sg-cadena.png)

*La cuarta columna de la entrada es un ID de security group, no un rango de IPs, salvo en el ALB.*

En el laboratorio dejé la salida de `sg-app` por defecto; en producción la limito a 5432 hacia
`sg-bd` y 443 hacia los endpoints. También dejo sin reglas el security group `default` de la VPC,
para que nadie lo use por descuido (Security Hub lo revisa con el control EC2.2).

## La NACL como segunda línea

Los security groups tienen estado; las NACLs no. La [documentación de
NACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html) lo explica: si una
NACL permite la entrada, la respuesta necesita su propia regla de salida. Además se evalúan por
número, de menor a mayor, y se detienen en la primera coincidencia.

Para la capa de datos creo `nacl-datos`: entrada 5432 solo desde las dos subredes de app, salida a
puertos efímeros hacia ellas y nada más. Uso 1024-65535 porque la guía de [NACLs
personalizadas](https://docs.aws.amazon.com/vpc/latest/userguide/custom-network-acl.html) recuerda
que el rango efímero depende del cliente: Linux, ELB, NAT o Lambda usan rangos distintos.

![Terminal: describe-network-acls con las reglas 100 y 110 de entrada y salida y la regla de denegación final, replace-network-acl-association para las dos subredes de datos](../../assets/blog/vpc-referencia/03-nacl-datos.png)

*La regla 32767 es el asterisco de la consola: lo que no coincide con nada se deniega.*

¿Duplica al security group? En la capa de datos vale la pena: si alguien abre `sg-bd` a
`0.0.0.0/0` por error, la NACL todavía limita quién llega.

## Endpoints y Flow Logs

La app necesita S3 y Secrets Manager. Sin endpoints, ese tráfico sale por el NAT. Con ellos se
queda en la red de AWS y, más importante para mí, lo puedo controlar con una política:

- **Endpoint de gateway para S3**, asociado a las tablas de app, con una política que solo permite
  el bucket de la aplicación. Si alguien con credenciales robadas intenta copiar datos a su propio
  bucket desde esas subredes, la política del endpoint no lo deja pasar. Es el ejemplo que da AWS
  en la [guía de endpoints para
  S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html). Ojo: el *prefix
  list* es de una sola región, así que un bucket en otra región se alcanza por el NAT y no pasa
  por el endpoint.
- **Endpoint de interfaz para Secrets Manager**, con su propio security group (443 desde
  `sg-app`) y *private DNS*. Según la [documentación de
  PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html),
  el *private DNS* exige que la VPC tenga activados `enableDnsSupport` y `enableDnsHostnames`; el
  segundo viene apagado en las VPC que no son por defecto.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SoloBucketsDeLaApp",
      "Effect": "Allow",
      "Principal": "*",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:ListBucket"],
      "Resource": [
        "arn:aws:s3:::app-tres-capas-archivos",
        "arn:aws:s3:::app-tres-capas-archivos/*"
      ]
    }
  ]
}
```

La política del endpoint no reemplaza a IAM ni a la política del bucket: es una capa más. Del lado
del bucket, la condición `aws:SourceVpce` obliga a que el acceso llegue por ese endpoint.

Los **VPC Flow Logs** van a CloudWatch Logs para toda la VPC, con tráfico `ALL`. La [API
CreateFlowLogs](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_CreateFlowLogs.html)
exige un rol de entrega cuando el destino es CloudWatch Logs. A la política de confianza de ese rol
le agrego `aws:SourceAccount` y `aws:SourceArn`, como [recomienda
AWS](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs-iam-role.html) contra el
*confused deputy*.

![Terminal: create-vpc-endpoint de gateway para S3 y de interfaz para Secrets Manager, rutas de rt-app-a sin la ruta del prefix list, create-flow-logs y describe-flow-logs en estado ACTIVE](../../assets/blog/vpc-referencia/04-endpoints-flowlogs.png)

*El endpoint guarda las dos tablas asociadas, pero en Floci la tabla no recibe la ruta al prefix list.*

En AWS, al asociar una tabla a un endpoint de gateway, se agrega sola una ruta con destino el
*prefix list* de S3 y objetivo el endpoint; la [documentación de endpoints de
gateway](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html) lo muestra en
la sección de rutas. Floci 2.6 registra la asociación, pero no crea esa ruta. El flow log queda
`ACTIVE`, aunque el grupo de logs nunca recibe registros: no hay tráfico que registrar.

## Los tres errores que más encuentro

Ahora rompo la VPC a propósito, como la encuentro en la vida real:

1. Un security group `sg-soporte` con 22 y 3389 abiertos a `0.0.0.0/0`, "temporal".
2. La subred `datos-b` asociada a la tabla pública (con ruta al IGW).
3. `MapPublicIpOnLaunch` activado en `app-a`: todo lo que se lance ahí recibe IP pública.

Los busco con tres consultas que funcionan igual en cualquier cuenta:

![Terminal: tres consultas que encuentran sg-soporte con 22 y 3389 abiertos, la subred datos-b asociada a una tabla con ruta al IGW y app-a con IP pública al lanzar](../../assets/blog/vpc-referencia/05-deteccion.png)

*La segunda consulta tiene dos pasos: qué subredes salen por el IGW y cuáles de ellas llevan la etiqueta Capa=datos.*

¿Por qué `--query` y no solo `--filters`? Por dos razones. La primera es de AWS: el ejemplo oficial
de [describe-security-groups](https://docs.aws.amazon.com/cli/latest/reference/ec2/describe-security-groups.html)
advierte que, con varios filtros `ip-permission.*`, el grupo coincide aunque cada condición se
cumpla en una regla distinta. Un grupo con 22 abierto a tu oficina y 80 abierto a internet sale como
"22 abierto a internet". `describe-security-group-rules` con `--query` evalúa regla por regla. La
segunda es del emulador: en Floci 2.6 esos filtros, igual que `route.gateway-id` y
`map-public-ip-on-launch`, se ignoraron y devolvieron todos los recursos. Los filtros por `vpc-id`
y por etiqueta sí funcionaron.

La segunda consulta también muestra `(principal)` si la tabla principal tuviera ruta al IGW: ese
caso afecta a todas las subredes sin asociación explícita.

La corrección y la nueva pasada:

![Terminal: delete-security-group de sg-soporte, datos-b vuelve a rt-datos, app-a sin IP pública, y las tres consultas ya no devuelven hallazgos](../../assets/blog/vpc-referencia/06-correccion.png)

*Solo quedan las dos subredes públicas con ruta al IGW, que es lo esperado.*

Para mover `datos-b` usé `disassociate-route-table` y `associate-route-table`. En AWS lo normal es
`replace-route-table-association`, que lo hace en un paso, pero Floci 2.6 responde
`UnsupportedOperation`.

## Dónde Floci 2.6 no se comportó como AWS

El registro del laboratorio (`lab.log`) muestra además que Floci aceptó tres cosas que la
documentación de AWS no contempla:

- Una regla de `sg-bd` que referencia un security group de **otra VPC** sin peering. AWS solo lo
  permite en la misma VPC, con peering o con transit gateway.
- Un flow log a CloudWatch Logs **sin** `--deliver-logs-permission-arn`, que la API marca como
  obligatorio para ese destino.
- Un endpoint de interfaz con *private DNS* en una VPC con `enableDnsHostnames` en `false`.

Además, después de revocar la salida por defecto de `sg-alb` y `sg-bd`,
`describe-security-group-rules` seguía mostrándola, mientras `describe-security-groups` ya no. Por
eso la captura de los security groups usa `describe-security-groups`. Ninguna cambia el diseño, pero
confirma la regla: el emulador sirve para practicar; la palabra final la tiene AWS.

## Cómo lo detecto

Las tres consultas de arriba me sirven en cualquier revisión. En una cuenta real sumo:

- **Security Hub**, con los controles EC2.2 (security group por defecto), EC2.6 (Flow Logs), EC2.13
  y EC2.14 (22 y 3389 abiertos), EC2.15 (IP pública automática en subredes) y EC2.21 (NACLs con 22
  o 3389 abiertos). La lista está en la [referencia de controles de
  EC2](https://docs.aws.amazon.com/securityhub/latest/userguide/ec2-controls.html).
- **Reachability Analyzer**, que analiza la configuración y dice si dos recursos se alcanzan y qué
  componente lo impide. Es la forma de confirmar en AWS lo que en Floci no puedo probar.
- **Los propios Flow Logs**: el tráfico rechazado (`REJECT`) hacia la capa de datos es lo primero
  que miro.

```bash
# VPCs sin Flow Logs: lo que aparece en la segunda lista y no en la primera
aws ec2 describe-flow-logs --query 'FlowLogs[].ResourceId' --output text
aws ec2 describe-vpcs --query 'Vpcs[].VpcId' --output text

# Endpoints de gateway con la política por defecto (acceso total)
aws ec2 describe-vpc-endpoints --filters Name=vpc-endpoint-type,Values=Gateway \
  --query 'VpcEndpoints[].[VpcEndpointId,PolicyDocument]' --output text
```

## Lista para llevarte

- [ ] Subredes públicas, de aplicación y de datos en al menos dos AZ, cada una con su tabla de rutas.
- [ ] La tabla principal sin ruta al IGW; toda subred asociada de forma explícita.
- [ ] Un NAT Gateway por AZ y cada subred privada sale por el de su zona.
- [ ] La capa de datos sin ruta `0.0.0.0/0`.
- [ ] Security groups internos encadenados por referencia, sin CIDRs; el `default` sin reglas.
- [ ] NACL en la capa de datos con entrada solo desde la capa de aplicación.
- [ ] Endpoint de gateway para S3 con política restringida a tus buckets; endpoints de interfaz con *private DNS*.
- [ ] Flow Logs activos en todas las VPC, con rol de entrega protegido por `aws:SourceAccount`.
- [ ] Revisión periódica: 22/3389 abiertos, datos con ruta al IGW y `MapPublicIpOnLaunch` en subredes privadas.

Una VPC bien diseñada no evita que alguien cometa un error, pero hace que el error se note y que no
alcance a la base de datos.

## Fuentes

- Floci: [EC2 y VPC](https://floci.io/floci/services/ec2/) (APIs soportadas y limitaciones).
- AWS: [Reglas de security groups](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html).
- AWS: [Network ACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html) y [NACLs personalizadas y puertos efímeros](https://docs.aws.amazon.com/vpc/latest/userguide/custom-network-acl.html).
- AWS: [Conceptos de tablas de rutas](https://docs.aws.amazon.com/vpc/latest/userguide/RouteTables.html).
- AWS: [NAT Gateway, conceptos básicos](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html).
- AWS: [Endpoints de gateway](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html) y [endpoints de gateway para S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html).
- AWS: [Acceso a servicios con PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html) y [DNS en la VPC](https://docs.aws.amazon.com/vpc/latest/userguide/AmazonDNS-concepts.html).
- AWS: [API CreateFlowLogs](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_CreateFlowLogs.html) y [rol de IAM para Flow Logs](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs-iam-role.html).
- AWS CLI: [describe-security-groups](https://docs.aws.amazon.com/cli/latest/reference/ec2/describe-security-groups.html).
- AWS: [Controles de Security Hub para EC2](https://docs.aws.amazon.com/securityhub/latest/userguide/ec2-controls.html).
