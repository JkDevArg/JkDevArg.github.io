import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { cloudOf, getPosts, postUrl } from '../lib/posts';
import { SITE } from '../site.config';

export async function GET(context: APIContext) {
  const posts = await getPosts();
  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site!,
    customData: `<language>${SITE.lang}</language>`,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: postUrl(p),
      categories: [cloudOf(p).label, ...p.data.tags],
    })),
  });
}
