import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const copy = z.string().trim().min(1);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const diagram = z.tuple([copy, copy, copy]);

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '{fr,en}/*.yaml' }),
  schema: z.strictObject({
    order: z.number().int().positive(),
    title: copy,
    category: z.enum(['client', 'hackathon', 'school', 'personal', 'product']),
    label: copy,
    summary: copy,
    role: copy.optional(),
    result: copy.optional(),
    details: copy.optional(),
    link: z.strictObject({ url: z.url({ protocol: /^https$/ }), label: copy }).optional(),
    poster: z.strictObject({
      background: hex,
      ink: hex,
      art: z.enum(['loon', 'pipeline', 'agents', 'sales', 'mcp', 'payfit', 'type']).default('type'),
      alt: copy.optional(),
      diagram: diagram.optional(),
      agents: z.tuple([copy, copy, copy, copy]).optional(),
    }).optional(),
    slides: z.array(copy).min(1).optional(),
    study: z.array(z.strictObject({
      heading: copy,
      paragraphs: z.array(copy).min(1),
      diagram: diagram.optional(),
    })).min(1).optional(),
  }),
});

export const collections = { projects };
