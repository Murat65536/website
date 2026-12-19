import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getWallEntries } from '../../lib/wall';

export async function GET(context: APIContext) {
  const entries = await getWallEntries();

  return rss({
    title: 'Murat Bayraktar – Wall',
    description: 'Short notes and thoughts',
    site: context.site!,
    items: entries.map((item) => ({
      title: `#${item.number}`,
      pubDate: item.date,
      link: `/wall/${item.number}/`,
      ...(item.entry.rendered?.html ? { content: item.entry.rendered.html } : {}),
    })),
  });
}
