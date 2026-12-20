import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { CLOUD_KEYS } from './site.config';

// Un articulo = un archivo .md en src/content/posts/. El nombre del archivo es
// la URL: iam-minimo-privilegio.md -> /blog/iam-minimo-privilegio/
const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      // Una o dos frases. Sale en la lista, en Google y al compartir (~155 caracteres).
      description: z.string().max(200),
      date: z.coerce.date(),
      updated: z.coerce.date().optional(),
      cloud: z.enum(CLOUD_KEYS as [string, ...string[]]),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(false), // true = solo se ve en `npm run dev`
      cover: image().optional(),
      talk: z.string().optional(), // id de una charla en src/content/talks/
    }),
});

// Una charla = un archivo .md en src/content/talks/.
const talks = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/talks' }),
  schema: z.object({
    title: z.string(),
    event: z.string(),
    date: z.coerce.date(),
    location: z.string().optional(),
    eventUrl: z.url().optional(),
    slides: z.url().optional(),
    video: z.url().optional(),
    post: z.string().optional(), // id del articulo que amplia la charla
    summary: z.string().optional(),
  }),
});

// Un video = un archivo .md en src/content/videos/. Pensado para videos de
// YouTube; el cuerpo del .md son las notas (comandos, enlaces, pasos).
const videos = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/videos' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string().max(200).optional(),
      date: z.coerce.date(),
      youtube: z.string(), // URL (youtu.be/ID, watch?v=ID) o el ID de 11 caracteres
      duration: z.string().optional(), // "12:34"
      cloud: z.enum(CLOUD_KEYS as [string, ...string[]]).optional(),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(false), // true = solo se ve en `npm run dev`
      cover: image().optional(), // miniatura propia; si falta, se usa un marcador
      post: z.string().optional(), // id de un articulo relacionado
    }),
});

export const collections = { posts, talks, videos };
