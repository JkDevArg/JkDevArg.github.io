# Tres artículos nuevos (AWS, GCP, Azure) — plan de implementación

> **Para agentes:** ejecutar tarea por tarea (superpowers:executing-plans). Pasos con `- [ ]`.

**Goal:** tres artículos en borrador, uno por nube, cada uno con laboratorio local real.

**Architecture:** cada artículo = un Markdown en `src/content/posts/<slug>.md` + capturas
`.term` (salida real) y diagramas `.html` en `ilustraciones/<slug>/`, convertidos a PNG con
`npm run render -- <slug>`. Los guiones de laboratorio viven fuera del repo (scratchpad), como
en los artículos anteriores.

**Tech Stack:** Astro 7.3.5, Floci (Docker), AWS CLI 2, Firebase CLI 13.15 + Java,
lowkey-vault (Docker), Node 22.

**Spec:** `docs/superpowers/specs/2026-12-15-nuevos-articulos-design.md`

## Global Constraints

- `draft: true` en los tres; no publicar ni hacer push.
- Salidas de terminal reales, copiadas tal cual; sin datos reales; IDs de ejemplo.
- Sin `style="..."` en el Markdown (CSP).
- Aviso de uso autorizado en cada artículo; recuadro "Antes de empezar" con 3–4 conceptos.
- Descargas (jar del emulador de Firestore, imagen de lowkey-vault) solo con permiso.

## Review Focus

1. Captura que no coincide con lo que dice el texto (p. ej. el texto dice 403 y la captura 200).
2. El emulador no aplica un control y el artículo lo presenta como comportamiento real.
3. Enlaces internos a slugs que no existen (`/blog/<slug>/`).
4. Imagen referenciada en el Markdown sin PNG generado → `npm run build` falla.
5. Frontmatter que no pasa el esquema Zod (`cloud`, `tags`, `date`).

---

### Task 1: AWS — escalada de privilegios con `iam:PassRole`

**Files:** Create `src/content/posts/aws-escalada-passrole.md`, `ilustraciones/aws-escalada-passrole/*.term|*.html`

- [ ] Floci limpio con `FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`, solo en 127.0.0.1.
- [ ] Usuario `dev-lambda` con `lambda:CreateFunction`, `lambda:InvokeFunction`, `iam:PassRole` sobre `*`;
      rol `rol-admin-lab` con `AdministratorAccess` confiable por Lambda.
- [ ] Verificar: `dev-lambda` sin permisos de IAM directos → `AccessDenied` al crear usuario.
- [ ] Verificar: Lambda con `rol-admin-lab` crea un usuario/llave → la escalada ocurre.
- [ ] Corrección: `PassRole` acotado al ARN del rol de la app + `iam:PassedToService` → `AccessDenied` al pasar `rol-admin-lab`.
- [ ] Si Floci no reproduce un paso: variante `iam:CreatePolicyVersion` y anotarlo en el artículo.
- [ ] Capturas `.term`, diagrama del camino de escalada, artículo, `npm run render -- aws-escalada-passrole`.

### Task 2: GCP — reglas de Firestore en "modo prueba"

**Files:** Create `src/content/posts/firestore-reglas-modo-prueba.md`, `ilustraciones/firestore-reglas-modo-prueba/*`

- [ ] Proyecto demo `demo-lab` (prefijo `demo-` = sin conexión a la nube), emulador de Firestore.
- [ ] Reglas abiertas (`allow read, write: if true`) → lectura y escritura anónimas por REST: 200.
- [ ] Reglas "modo prueba" con fecha vencida → denegado (muestra que la "seguridad" era un reloj).
- [ ] Reglas por `request.auth.uid` → anónimo 403, dueño 200, otro usuario 403.
- [ ] Capturas, diagrama, artículo, render.

### Task 3: Azure — Key Vault: secretos fuera del código

**Files:** Create `src/content/posts/azure-key-vault-secretos.md`, `ilustraciones/azure-key-vault-secretos/*`

- [ ] lowkey-vault `7.4.38` solo en 127.0.0.1.
- [ ] Crear secreto, versiones, leer versión anterior.
- [ ] Borrado con soft-delete → recuperar; purga con y sin purge protection (según lo que el emulador soporte).
- [ ] Documentar lo que no emula (RBAC, managed identities, Key Vault references) con fuentes de Microsoft.
- [ ] Capturas, diagrama, artículo, render.

### Task 4: Imágenes OG, build y revisión

- [ ] `npm run og` → `public/og/<slug>.jpg` para los tres.
- [ ] `npm run build` sin errores.
- [ ] Revisar los tres artículos en `npm run dev` (los borradores se ven en dev).
