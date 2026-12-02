# Blog de Joaquin Centurion

Seguridad en la nube (AWS, Google Cloud y Azure). Hecho con
[Astro](https://docs.astro.build) y publicado en Cloudflare Pages:
**https://jkdevarg-github-io.pages.dev/**

- Se publica solo: cada `git push` a `main` hace que Cloudflare Pages compile
  y suba el blog (Framework preset: Astro, build `npm run build`, salida
  `dist`, variable `NODE_VERSION=22`). El flujo de GitHub Actions del repo
  queda como alternativa manual para GitHub Pages.
- Sitio estático, sin rastreadores ni recursos de terceros (las fuentes se
  sirven desde el propio sitio) y con CSP en cada página.
- SEO: título, descripción, canonical, Open Graph, datos estructurados
  (`BlogPosting`, `Person`, migas de pan), `sitemap-index.xml`, `robots.txt` y
  RSS en `/rss.xml`.

## Uso

```bash
npm install          # la primera vez
npm run dev          # http://localhost:4321 (muestra también los borradores)
npm run build        # genera dist/ (lo mismo que hace GitHub)
npm run og           # imágenes para compartir de los artículos nuevos
```

## Escribir un artículo

Crea `src/content/posts/nombre-del-articulo.md`. El nombre del archivo es la
URL: `/blog/nombre-del-articulo/`.

```yaml
---
title: "Título del artículo"
description: Una o dos frases (~155 caracteres). Sale en Google y al compartir.
date: 2026-12-01
cloud: aws              # aws | gcp | azure | multicloud | general
tags: [IAM, Pentesting]
draft: true             # quítalo (o pon false) cuando esté listo
# updated: 2026-12-15   # si lo actualizas después
# talk: 2026-10-03-aws-community-day   # si amplía una charla
---

Texto en Markdown. Los títulos `##` y `###` arman el índice del artículo.

```json
{ "Version": "2012-10-17" }
```
```

Luego:

1. `npm run dev` y revísalo en http://localhost:4321.
2. Quita `draft: true`.
3. `npm run og` para crear su imagen para compartir.
4. `git add . && git commit -m "..." && git push`. En un par de minutos está publicado.

## Charlas

Una charla = un archivo en `src/content/talks/`. Cuando tengas las slides o el
video, añade `slides:` o `video:` con el enlace. Si un artículo la amplía, pon
`post:` con el nombre del artículo y `talk:` en el artículo.

## Configuración

Todo en `src/site.config.ts`: nombre, cargo, descripción, nubes y redes. Para
añadir tu LinkedIn, súmalo a `SOCIAL`.

## Pendiente

- **Node:** Astro está fijado en 7.3 porque tu Node es 22.22. Cuando actualices
  Node a 22.23.4 o superior, sube Astro con `npm i astro@latest`: la 7.4.7+
  corrige dos avisos de seguridad (no afectan a un sitio estático como este,
  pero conviene estar al día).
- **Dominio propio:** cuando compres uno, añádelo en Cloudflare Pages →
  Custom domains, y cambia `url` en `src/site.config.ts` y `WEB` en
  `scripts/og.mjs` (luego `npm run og -- --todas`).

## Buenas prácticas del contenido

- Nada de datos reales: IDs de cuenta, ARNs, IPs, llaves o nombres de recursos
  de clientes o de auditorías. Usa los valores de ejemplo de la documentación
  (`123456789012`, `111122223333`).
- Nada de configuraciones, capturas ni datos de las organizaciones donde
  trabajas. Los laboratorios, en cuentas propias.
- Las técnicas ofensivas, siempre con el aviso de uso autorizado.
