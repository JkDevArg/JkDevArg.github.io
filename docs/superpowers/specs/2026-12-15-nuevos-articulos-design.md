# Tres artículos nuevos (AWS, GCP, Azure) — diseño corto

Fecha: 2026-12-15 · Estado: aprobado por Joaquín ("Sí, arranca")

## Intención

Más artículos para usar en las charlas y capacitaciones con estudiantes de EducaD,
con demos reales de cómo se aplica la seguridad en la nube. Equilibrar el blog:
hoy hay 12 artículos de AWS y solo 2 de GCP y 2 de Azure.

## Objetivos

- Tres artículos en borrador (`draft: true`), uno por nube, cada uno con laboratorio local real.
- Mismo formato que los actuales: aviso de uso autorizado, laboratorio con capturas `.term`
  de salida verdadera, "Cómo lo reviso", "Lista para llevarte", "Cierre" y honestidad sobre
  lo que el emulador no reproduce.
- Ilustraciones en `ilustraciones/<slug>/` → `npm run render`; imagen OG con `npm run og`;
  `npm run build` sin errores.

## No objetivos

- No publicar, no hacer push, no tocar cuentas reales en la nube.
- No cambiar el sitio (componentes, estilos, configuración).

## Anti-objetivos (fracaso aunque "funcione")

- Salidas de terminal inventadas o retocadas.
- Datos reales (cuentas, ARNs, IPs, llaves, nombres de clientes, datos de estudiantes).
- Técnicas ofensivas sin el aviso de uso autorizado.

## Restricciones

- CSP: nada de `style="..."` en el contenido.
- IDs de ejemplo de la documentación (`123456789012`, `111122223333`).
- Descargar imágenes de Docker nuevas requiere permiso explícito del usuario.
- Node 22.22.3, Astro ~7.3.5 (no actualizar dependencias).

## Enfoques considerados

1. **Emuladores locales por nube (elegido).** Floci (AWS), Firebase Emulator Suite (GCP),
   lowkey-vault (Azure). Demos reproducibles en una laptop, sin tarjeta ni cuenta: ideal
   para que los estudiantes las repitan. Costo: lo que el emulador no implementa se explica
   con documentación oficial y se dice explícitamente.
2. **Cuentas reales personales.** Más fiel, pero exige credenciales y costos, y los
   estudiantes no pueden replicarlo fácil. Descartado.
3. **Notas solo de documentación.** Rápidas, pero sin demo para la charla. Descartado.

## Temas

1. **AWS — escalada de privilegios con `iam:PassRole`** (Floci con
   `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`). Usuario que puede crear Lambdas y pasar
   roles → ejecuta como admin. Corrección: `iam:PassedToService`, recurso acotado en
   `PassRole`, permission boundary. Si Floci no lo reproduce, variante con
   `iam:CreatePolicyVersion`. Continúa las dos charlas sobre permisos excesivos.
2. **GCP — reglas de Firestore en "modo prueba"** (Firebase Emulator Suite, que sí evalúa
   las reglas). Lectura/escritura anónima de toda la colección → reglas por `request.auth.uid`
   → comprobación de bloqueo. Cercano a los estudiantes que hacen apps.
3. **Azure — Key Vault: secretos fuera del código** (lowkey-vault, previa autorización para
   descargar la imagen). Versiones, soft-delete y purge protection en el emulador; RBAC,
   managed identities y Key Vault references con documentación de Microsoft.

## Decisiones tomadas por Claude (corregibles)

- Nivel: el usuario no indicó el nivel de los estudiantes. Se mantiene el tono actual y se
  agrega un recuadro corto "Antes de empezar" con 3–4 conceptos previos por artículo.
- Si un laboratorio no se comporta como se espera, se reporta al usuario y el artículo lo
  cuenta tal cual (o se cambia la variante).

## Queda para quien construye

- Guiones exactos de cada laboratorio, nombres de recursos, diseño de los diagramas,
  fechas de frontmatter y enlaces cruzados con artículos existentes.
