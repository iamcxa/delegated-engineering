import { z } from 'zod';

export const cardEvent = z.object({
  id: z.string(),
  time: z.iso.datetime({ offset: true }),
  workflow: z.string(),
  card: z.string(),
  event: z.enum(['opened', 'stage', 'asked', 'answered', 'council-ruled', 'closed', 'removed', 'pass-ran']),
  from: z.string().optional(),
  to: z.string().optional(),
  returned: z.literal(true).optional(),
  gate: z.string().optional(),
  decision: z.string().optional(),
  verdict: z.string().optional(),
  choice: z.string().optional(),
  ref: z.string().optional(),
  detail: z.string().optional(),
});

export type CardEvent = z.infer<typeof cardEvent>;

export const councilCard = z.object({
  slug: z.string(),
  title: z.string().optional(),
  askedBy: z.string().optional(),
  status: z.string().optional(),
  removed: z.literal(true).optional(),
  verdict: z.string().optional(),
  choice: z.string().optional(),
  appliedTo: z.string().optional(),
  options: z.array(z.tuple([z.string(), z.string()])),
  steps: z.array(cardEvent),
});
