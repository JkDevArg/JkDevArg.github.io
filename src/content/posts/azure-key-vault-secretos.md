---
title: "Azure Key Vault: sacar los secretos del código y que nadie los destruya"
description: "Secretos fuera del appsettings.json: versiones, soft-delete y purge protection en Key Vault, probados en laboratorio con lowkey-vault. Y lo que no se emula."
date: 2026-12-15
cloud: azure
tags: [Azure, Key Vault, Secretos, Soft-delete, Managed Identity]
draft: true
---

En la nota de [Azure Blob](/blog/azure-blob-sas/) vimos que el error más caro era tratar la *connection string* como "config" y dejarla en el código. La respuesta a ese problema tiene nombre: **Azure Key Vault**. Es donde deberían vivir las contraseñas, las llaves y las cadenas de conexión, para que la aplicación las lea en tiempo de ejecución y nunca aparezcan en un `appsettings.json` ni en el repositorio.

Pero "mételo en Key Vault" es solo la mitad. La otra mitad es cómo se gestiona ese secreto: qué pasa cuando lo rotas, qué pasa cuando alguien lo borra —por error o con mala intención—, y cómo evitas que se pierda para siempre. Eso es lo que pruebo aquí en un laboratorio local.

> Todo lo que sigue se prueba solo en recursos propios o con autorización por escrito. Aquí el emulador es **lowkey-vault**, un proyecto de código abierto (no de Microsoft) que reproduce la API de Key Vault en `https://127.0.0.1:8443`. Los secretos son ficticios.

> **Antes de empezar.** Tres ideas para seguir la nota: un **secreto** en Key Vault es un valor (contraseña, llave, cadena) con nombre y **versiones**; **soft-delete** es una papelera: un secreto borrado queda recuperable un tiempo; y **purge protection** es un candado sobre esa papelera que impide el borrado permanente antes de que venza el plazo.

## El secreto, fuera del código

Lo primero es lo básico: guardar un secreto y leerlo. En producción, la aplicación lo lee con una **identidad administrada** (sin credencial en el código); en el laboratorio lo hago con `curl` contra el emulador.

![Crear un secreto con PUT y leerlo con GET, ambos HTTP 200](../../assets/blog/azure-key-vault-secretos/01-crear-leer.png)

*El secreto vive en el vault, con su `id` y su versión. La aplicación pide `clave-bd` y recibe el valor; el valor nunca estuvo en el repositorio.*

Hasta aquí es lo que todo el mundo hace. Lo interesante empieza cuando el secreto cambia o desaparece.

## Rotar no borra: la versión vieja sigue ahí

Rotar un secreto (cambiar su valor) **no** reemplaza el anterior: crea una **versión nueva** y conserva la vieja. Es útil —puedes volver atrás—, pero tiene una consecuencia de seguridad que mucha gente pasa por alto:

![Al actualizar el secreto hay dos versiones, y la versión 1 sigue devolviendo su valor antiguo](../../assets/blog/azure-key-vault-secretos/02-versiones.png)

*Dos versiones. Y la v1, por su `id`, **sigue devolviendo el valor viejo**. Rotar no invalida lo anterior.*

La lección para respuesta a incidentes: si una contraseña se filtró, **rotarla no basta**. La versión filtrada sigue siendo legible por quien tenga permiso de lectura, y —más importante— el sistema que la aceptaba probablemente la siga aceptando hasta que la cambies *allá*. Rotar en Key Vault es el paso uno; deshabilitar la versión comprometida y cambiar la credencial en el sistema de destino es lo que de verdad cierra la puerta.

## Soft-delete: borrar no es perder

¿Qué pasa si alguien borra el secreto? Con **soft-delete** activado (hoy es el comportamiento estándar en Azure), el secreto no desaparece: va a una papelera y queda recuperable durante un plazo.

![Tras borrar, el secreto vivo da 404 pero aparece en deletedsecrets, y se recupera con éxito](../../assets/blog/azure-key-vault-secretos/03-soft-delete.png)

*Borrado el secreto, la ruta "viva" da `404`, pero sigue en `deletedsecrets` con su fecha de purga programada. Un `recover` lo devuelve intacto.*

Esto convierte un borrado accidental —o un intento de sabotaje— en algo reversible. El atacante que borra tus secretos para tumbar la aplicación no los destruyó: los mandó a la papelera, y tú los recuperas.

## Purge protection: el candado que faltaba

Pero la papelera tiene una salida: **purgar** (borrado permanente). Si un atacante con permisos suficientes borra *y luego purga*, el secreto se pierde de verdad. Ahí entra **purge protection**: un candado que impide la purga antes de que venza el plazo de retención, incluso para un administrador.

Lo pruebo con dos vaults, misma operación:

![En un vault sin purge protection la purga devuelve 204 y el secreto se pierde; en uno con purge protection la purga es rechazada](../../assets/blog/azure-key-vault-secretos/04-purge-protection.png)

*Sin purge protection (`Recoverable+Purgeable`), la purga pasa: `204`, y el secreto ya no está ni en la papelera. Con purge protection (`Recoverable`), la purga se **rechaza**. El mismo comando, resultado opuesto.*

![Diagrama del ciclo de vida: Activo con versiones, borrado a la papelera, recover de vuelta, y purge bloqueado por purge protection](../../assets/blog/azure-key-vault-secretos/secretos.png)

*El ciclo completo: el secreto va a la papelera al borrarse, `recover` lo devuelve, y `purge` —la única salida destructiva— queda bloqueada por purge protection.*

Un matiz honesto del laboratorio: Azure real rechaza la purga con un `403 Forbidden` y un mensaje claro ("purge is not permitted on this key vault"), mientras que lowkey-vault la rechaza con un `500` y una excepción interna. El efecto —no se puede purgar— es el correcto; el código y el mensaje, no idénticos. Es un recordatorio de para qué sirve y para qué no un emulador.

## Lo que el emulador no hace

lowkey-vault reproduce muy bien la **mecánica de los secretos** (versiones, soft-delete, recover, purge, purge protection), y por eso sirve para aprender el ciclo de vida. Lo que **no** emula es justamente la capa de *quién puede*:

- **Autenticación real (Entra ID).** El emulador acepta cualquier token; Azure exige un token de Entra ID válido. Aquí no se prueba quién tiene permiso, solo qué operaciones existen.
- **Autorización: RBAC o access policies.** En Azure real, para leer un secreto necesitas un rol como `Key Vault Secrets User` (modelo RBAC) o una access policy. El mínimo privilegio del vault se valida allá, no en el emulador.
- **Identidad administrada.** La forma recomendada de que la app lea secretos *sin credenciales* es una *managed identity*; es una pieza de Entra ID, fuera del alcance del emulador.
- **Key Vault references.** App Service y Functions pueden inyectar un secreto del vault como variable de entorno (`@Microsoft.KeyVault(...)`) sin que la app hable con el vault; eso también es de la plataforma.
- **Red.** *Private endpoints* y firewall del vault limitan desde dónde se accede; perímetro de nube, no de emulador.

Todo eso lo apoyo en la documentación de Microsoft, no en lowkey-vault.

## Cómo lo reviso

- **Secretos en código.** Escanea repos y configuraciones por contraseñas, llaves y connection strings en claro. Cada hallazgo es un secreto que debería estar en Key Vault. (Lo mismo que advertíamos en [Azure Blob](/blog/azure-blob-sas/).)
- **Soft-delete y purge protection activados.** En todos los vaults de producción. Soft-delete ya es estándar; **purge protection es opt-in**, así que revísalo explícitamente.
- **RBAC sobre access policies.** Prefiere el modelo RBAC y asigna roles mínimos (`Key Vault Secrets User` para leer, no `Contributor`).
- **Identidad administrada.** Que las apps lean secretos con managed identity, no con un *client secret* guardado… en otro lado.
- **Rotación con plan.** Rotar, deshabilitar la versión vieja y cambiar la credencial en el destino. Rotar solo en el vault no cierra una filtración.
- **Registro.** Activa los *diagnostic settings* del vault (logs de acceso a secretos) para ver quién leyó o borró qué. Equivale a lo que vimos con [Secrets Manager y CloudTrail en AWS](/blog/secretos-kms/).

## Lista para llevarte

- [ ] Cero secretos en repos, logs o `appsettings.json`: van a **Key Vault**.
- [ ] **Soft-delete** y **purge protection** activados en producción.
- [ ] Autorización por **RBAC** con roles mínimos; nada de `Contributor` para leer un secreto.
- [ ] La app lee con **identidad administrada**, sin credenciales en el código.
- [ ] Rotación con plan: rotar + **deshabilitar** la versión filtrada + cambiar en el destino.
- [ ] **Logs de acceso** del vault activados.

## Cierre

Key Vault resuelve el problema que dejamos abierto en la nota de Blob —los secretos en el código— pero solo si lo gestionas bien. Las tres piezas que vimos son la diferencia entre "guardé el secreto" y "protegí el secreto": versiones (y saber que la vieja sigue viva), soft-delete (borrar es reversible) y purge protection (ni un admin lo destruye antes de tiempo).

Para la charla, la demo que mejor cierra es la de los dos vaults: el mismo comando de purga, `204` en uno y rechazo en el otro. Deja clarísimo que purge protection no es un detalle de configuración, sino la diferencia entre recuperar un secreto borrado y perderlo para siempre.

Y sobre el emulador: lowkey-vault fue fiel en el ciclo de vida de los secretos, que es lo que quería enseñar, y honesto en sus límites —no emula Entra ID ni RBAC, y su mensaje de purga bloqueada difiere del de Azure—. Como en las otras nubes: el emulador prueba la mecánica; el *quién puede* se valida en la nube y con la documentación.
