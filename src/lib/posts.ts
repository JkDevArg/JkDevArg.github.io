import { getCollection, type CollectionEntry } from 'astro:content';
import { CLOUDS, type CloudKey } from '../site.config';

export type Post = CollectionEntry<'posts'>;
export type Talk = CollectionEntry<'talks'>;
export type Video = CollectionEntry<'videos'>;

const visible = ({ data }: { data: { draft?: boolean } }) => import.meta.env.DEV || !data.draft;

/** Articulos publicados, del mas reciente al mas antiguo. Los borradores solo en dev. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', visible);
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export async function getTalks(): Promise<Talk[]> {
  const talks = await getCollection('talks');
  return talks.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** Videos publicados, del mas reciente al mas antiguo. Los borradores solo en dev. */
export async function getVideos(): Promise<Video[]> {
  const videos = await getCollection('videos', visible);
  return videos.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

// Acepta una URL de YouTube (youtu.be/ID, watch?v=ID, embed/ID, shorts/ID,
// live/ID) o un ID de 11 caracteres y devuelve el ID.
export const youtubeId = (s: string) => {
  const m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/) ?? s.match(/^([\w-]{11})$/);
  return m ? m[1] : s;
};
export const youtubeWatch = (s: string) => `https://www.youtube.com/watch?v=${youtubeId(s)}`;

export const postUrl = (p: Post) => `/blog/${p.id}/`;
export const cloudOf = (p: Post) => CLOUDS[p.data.cloud as CloudKey];

/** "ciberseguridad en AWS" -> "ciberseguridad-en-aws" (sin tildes, para la URL). */
export const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const tagUrl = (tag: string) => `/tags/${slugify(tag)}/`;

/** Minutos de lectura (~220 palabras por minuto, sin contar bloques de codigo). */
export function readingTime(body = '') {
  const text = body.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`\[\]()-]/g, ' ');
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

// Las fechas del .md se guardan como medianoche UTC: se formatean en UTC para
// que el 3 de octubre no se convierta en el 2.
export const formatDate = (d: Date, month: 'long' | 'short' = 'long') =>
  d.toLocaleDateString('es-PE', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' });

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
