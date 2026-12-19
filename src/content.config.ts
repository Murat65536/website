import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
  }),
});

const wall = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/wall' }),
  schema: z.object({
    date: z.coerce.date(),
  }),
});

export const collections = { blog, wall };
