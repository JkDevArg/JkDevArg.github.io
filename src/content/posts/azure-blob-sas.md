---
title: "Azure Blob Storage: acceso anónimo, SAS y la connection string que lo abre todo"
description: "Las tres formas de dar acceso a un blob en Azure —público, SAS y account key— probadas en laboratorio con Azurite, y por qué la connection string es la peligrosa."
date: 2026-12-08
cloud: azure
tags: [Azure, Blob Storage, SAS, Mínimo privilegio, Almacenamiento]
draft: false
---

En AWS el almacenamiento de objetos es S3; en Azure es **Blob Storage**. Y como en S3, casi todas las filtraciones de blobs no vienen de un ataque sofisticado, sino de una de tres decisiones mal tomadas: dejar un contenedor con acceso público, repartir un SAS demasiado amplio, o —la más cara— meter la *connection string* en el código. Esas tres son también las tres formas legítimas de dar acceso a un blob, así que vale la pena entender qué abre cada una.

Esta es la primera nota del blog sobre Azure, y la monto como monto las de AWS: con un laboratorio real. Aquí el emulador es **Azurite**, el emulador oficial de Azure Storage, corriendo en mi máquina. Las denegaciones y los `200` que verás son de verdad.

> Todo lo que sigue se prueba solo en cuentas propias o con autorización por escrito. Aquí es Azurite en local, con la cuenta de desarrollo `devstoreaccount1`.

## El contenedor privado

El punto de partida sano: un contenedor `informes` con un blob `q4.txt` dentro, sin acceso público. Una petición anónima no entra.

![Un GET anónimo a un contenedor privado devuelve 403 AuthorizationFailure](../../assets/blog/azure-blob-sas/01-anonimo-denegado.png)
*403. Sin firma y sin credenciales, Azure Storage no autentica la petición y la rechaza. Así debe estar por defecto.*

## Acceso público: el interruptor que no querías

Cada contenedor tiene un **nivel de acceso público**. En `None` (por defecto) nadie entra sin autenticarse. Pero existe el nivel `blob`, que deja leer anónimamente **cualquier blob** del contenedor por su URL. Es el equivalente de un bucket de S3 con `Principal: "*"`: un interruptor que, activado, pone el contenido en Internet.

![Con el nivel de acceso público en blob, el mismo GET anónimo devuelve 200 y el contenido](../../assets/blog/azure-blob-sas/02-publico-abierto.png)
*El mismo `curl` anónimo de antes, ahora con `200` y el contenido. Nada cambió en la URL: cambió el interruptor del contenedor.*

Por eso Azure te deja cerrar esto de raíz: con `allowBlobPublicAccess=false` **a nivel de cuenta**, ningún contenedor puede activar acceso anónimo, por más que alguien lo intente. Ponlo explícito; no dependas del valor por defecto, que ha cambiado con el tiempo y conviene no dar por supuesto.

## SAS: acceso acotado y firmado

¿Y si quiero dar acceso a `q4.txt` a alguien sin credenciales de Azure, pero sin abrir el contenedor a Internet? Para eso está el **SAS** (*Shared Access Signature*): una firma, calculada con la llave de la cuenta, que autoriza una petición concreta. En el SAS defines **qué** (lectura, escritura, borrado…), **sobre qué** (este blob, este contenedor) y **hasta cuándo**.

![Con un SAS de lectura el GET devuelve 200; sin el SAS, 403](../../assets/blog/azure-blob-sas/03-sas-lectura.png)
*Con el SAS en la query, `200` y el contenido. Sin el SAS, el mismo blob da `403`. El acceso vive en el token, no en el contenedor.*

Es el mismo concepto que las [URLs prefirmadas de S3](/blog/s3-urls-prefirmadas/): una credencial al portador, acotada y temporal. Y como allá, lo importante es lo acotada que esté.

## Un SAS de lectura no escribe

El permiso va dentro de la firma. Un SAS que firmé con permiso de solo lectura no sirve para escribir, aunque el que lo tenga intente un `PUT`:

![Un PUT con un SAS de solo lectura devuelve 403 AuthorizationPermissionMismatch](../../assets/blog/azure-blob-sas/04-sas-no-escribe.png)
*`AuthorizationPermissionMismatch`. El SAS trae `r` (lectura), no `w`. Da exactamente lo que se firmó, ni un permiso más.*

La lección práctica: firma cada SAS con el permiso mínimo. Si el que lo recibe solo tiene que descargar, no le des un token con escritura "por si acaso".

## Y caduca

El SAS lleva una expiración firmada. Genero uno válido dos segundos, espero cuatro y lo uso:

![Un SAS vencido devuelve 403 al usarlo pasado su plazo](../../assets/blog/azure-blob-sas/05-sas-expira.png)
*Pasado el plazo, `403`. La caducidad es parte de la firma: no se puede "estirar" sin volver a firmar con la llave. Por eso el plazo corto es tu amigo.*

## La connection string lo abre todo

Llegamos a la peligrosa. La *connection string* de una cuenta de almacenamiento incluye el **account key**: la llave maestra. Quien la tiene no tiene un acceso acotado: tiene **la cuenta entera**. Puede listar contenedores, leer cualquier blob, borrarlos, y hasta firmar nuevos SAS.

![Con la connection string se listan contenedores, se lee el blob y se borra el contenedor](../../assets/blog/azure-blob-sas/06-connection-string.png)
*La misma cadena que suele acabar en un `appsettings.json`, una variable de entorno o —lo he visto— un repositorio. No se acota a un recurso ni caduca: hasta que rotes la llave, es acceso total.*

Aquí está el error más caro de Azure Storage: tratar la connection string como "config" en vez de como "la llave de todo". Un account key filtrado no es una fuga de un archivo; es una fuga de la cuenta.

La defensa moderna es no depender del account key:

- **Entra ID + RBAC.** Autoriza con identidades (usuarios, *managed identities*) y roles de Azure como `Storage Blob Data Reader`, en lugar de la llave compartida.
- **User delegation SAS.** Si necesitas un SAS, fírmalo con credenciales de Entra ID, no con el account key. Así el SAS está atado a una identidad y a sus permisos.
- **Desactiva la llave.** Con `allowSharedKeyAccess=false` la cuenta **rechaza** toda autenticación por account key. Ojo con el efecto: los *user delegation SAS* siguen funcionando, pero los SAS de servicio y de cuenta —y la connection string— dejan de autorizar. Pruébalo antes en una cuenta que no use Azure Files.

## Cómo lo reviso

- **Acceso público a nivel de cuenta.** Verifica `allowBlobPublicAccess=false` en la cuenta; con Azure Policy lo puedes imponer en toda la suscripción.
- **Contenedores públicos.** Lista los niveles de acceso de cada contenedor y marca cualquiera en `blob` o `container`.
- **Autenticación por llave.** Revisa `allowSharedKeyAccess` y planifica moverte a Entra ID; una llave que no se usa es una llave que no se filtra.
- **Connection strings en código.** Escanea repos y configuraciones; un account key en texto plano es incidente, no deuda técnica.
- **Registro.** Activa los *diagnostic settings* de la cuenta (logs de lectura/escritura/borrado) para ver quién accede a qué.
- **Microsoft Defender for Storage.** Da detección de accesos anómalos y de malware en las cargas, equivalente a lo que vimos con [GuardDuty en S3](/blog/antivirus-edr-nube/).

## Lista para llevarte

- [ ] `allowBlobPublicAccess=false` **explícito** a nivel de cuenta.
- [ ] Ningún contenedor en nivel de acceso `blob` o `container` salvo que de verdad sea contenido público.
- [ ] SAS siempre con **permiso mínimo**, **recurso acotado** y **plazo corto**.
- [ ] Prefiere **Entra ID + RBAC**; si usas SAS, que sea **user delegation SAS**.
- [ ] Cero **connection strings** en repos, logs o configuración en claro; trátalas como la llave de la cuenta.
- [ ] Evalúa `allowSharedKeyAccess=false` y **rota** las llaves con un plan.

## Cierre

Las tres formas de llegar a un blob no son buenas o malas por sí mismas: son distintos niveles de apertura. El acceso público abre todo o nada, sin plazo. El SAS acota y caduca. El account key no acota ni caduca, y por eso es el que hay que proteger como oro. Elige la más cerrada que haga el trabajo, y verás muy pocas sorpresas.

Sobre el laboratorio: Azurite se portó fiel en lo esencial. Aplicó el nivel de acceso público del contenedor, validó la firma del SAS, respetó el permiso (lectura ≠ escritura) y la caducidad. El matiz honesto es que sus mensajes de error son más genéricos que los de Azure real: agrupa "sin firma", "firma inválida" y "SAS vencido" bajo un mismo `AuthorizationFailure`, mientras que Azure distingue cada caso. Y lo que Azurite no emula —Entra ID + RBAC, `allowBlobPublicAccess`/`allowSharedKeyAccess` a nivel de cuenta, reglas de red— lo apoyo en la documentación de Microsoft, no en el emulador.
