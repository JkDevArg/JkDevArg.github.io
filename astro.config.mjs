// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { readdirSync, readFileSync } from 'node:fs';
import { SITE } from './src/site.config';

// Nubes con al menos un articulo publicado. Las categorias vacias se generan
// con noindex y no deben ir al sitemap (Search Console lo marca como error).
const cloudsWithPosts = new Set(
  readdirSync('src/content/posts')
    .filter((f) => f.endsWith('.md'))
    .map((f) => readFileSync(`src/content/posts/${f}`, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '')
    .filter((fm) => !/^draft:\s*true\s*$/m.test(fm))
    .map((fm) => fm.match(/^cloud:\s*(\S+)/m)?.[1]),
);

export default defineConfig({
  site: SITE.url,
  // Cada pagina sale como carpeta/index.html y las URL acaban en "/": es lo
  // que GitHub Pages sirve sin configuracion y evita duplicados en Google.
  trailingSlash: 'always',
  // inlineStylesheets: el CSS va dentro del HTML; el navegador pinta sin
  // esperar otra descarga.
  build: { format: 'directory', inlineStylesheets: 'always' },

  integrations: [
    sitemap({
      filter: (page) => {
        const cloud = page.match(/\/categoria\/([^/]+)\//)?.[1];
        return !cloud || cloudsWithPosts.has(cloud);
      },
    }),
  ],

  // Fuentes servidas desde el propio sitio: ningun tercero (Google Fonts) se
  // entera de quien lee el blog.
  fonts: [
    {
      provider: fontProviders.npm({ remote: false }),
      name: 'Inter Variable',
      cssVariable: '--font-sans',
      weights: ['300 800'],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['system-ui', 'sans-serif'],
      // El respaldo "optimizado" que calcula Astro sale mal para esta fuente
      // variable (size-adjust: 134%) y el texto saltaba al cargar Inter.
      optimizedFallbacks: false,
      options: { package: '@fontsource-variable/inter' },
    },
    {
      provider: fontProviders.npm({ remote: false }),
      name: 'JetBrains Mono Variable',
      cssVariable: '--font-mono',
      weights: ['400 700'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-monospace', 'monospace'],
      options: { package: '@fontsource-variable/jetbrains-mono' },
    },
  ],

  // Content-Security-Policy con hashes: GitHub Pages no deja poner cabeceras,
  // asi que va como <meta> en cada pagina.
  security: { csp: true },

  // Prism y no Shiki: Shiki colorea con style="..." en linea y el CSP lo
  // bloquea. Los colores de Prism estan en src/styles/prose.css.
  markdown: { syntaxHighlight: 'prism' },
});
