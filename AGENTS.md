## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Notas del proyecto (blog personal)

- Blog personal de Joaquin Centurion sobre seguridad en la nube (AWS, GCP,
  Azure). Se publica en Cloudflare Pages
  (https://jkdevarg-github-io.pages.dev) en cada push a main; el flujo de
  GitHub Actions queda solo manual.
- Cargo en el sitio: "Cybersecurity Specialist & Solutions Architect".
- Sitio estático con CSP (`security.csp`): nada de `style="..."` en línea
  (el CSP lo bloquea; los colores por nube van en [data-cloud] desde
  BaseLayout). Prism en vez de Shiki por la misma razón.
- Astro fijado en ~7.3.5 porque el Node local es 22.22.3 (Astro 7.4 pide
  22.23.4+).
- Contenido: nunca datos reales de clientes ni de organizaciones donde trabaja
  el autor; IDs de ejemplo de la documentación oficial.
