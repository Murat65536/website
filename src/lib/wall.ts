import { getCollection, type CollectionEntry } from 'astro:content';

export const WALL_PAGE_SIZE = 20;

export type WallEntry = {
  number: number;
  date: Date;
  entry: CollectionEntry<'wall'>;
};

/**
 * Returns wall entries sorted newest-first by entry number.
 */
export async function getWallEntries(): Promise<WallEntry[]> {
  const entries = await getCollection('wall');
  const seen = new Set<number>();

  const parsed = entries.map((entry) => {
    if (!/^\d+$/.test(entry.id)) {
      throw new Error(
        `Invalid wall entry filename "${entry.id}". Expected a positive integer (e.g. 000001.md).`
      );
    }

    const number = Number.parseInt(entry.id, 10);
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new Error(
        `Invalid wall entry number "${entry.id}". Expected a positive integer (e.g. 000001.md).`
      );
    }

    if (seen.has(number)) {
      throw new Error(
        `Duplicate wall entry number #${number} (from "${entry.id}").`
      );
    }
    seen.add(number);

    return {
      number,
      date: entry.data.date,
      entry,
    };
  });

  return parsed.sort((a, b) => b.number - a.number);
}

export function formatWallDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

export function getWallPageHref(page: number): string {
  return page <= 1 ? '/wall' : `/wall/page/${page}`;
}

export function getTotalWallPages(totalEntries: number): number {
  return Math.max(1, Math.ceil(totalEntries / WALL_PAGE_SIZE));
}
