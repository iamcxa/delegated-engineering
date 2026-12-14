import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { cardEvent } from './timeline.ts';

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
export type CouncilCard = z.infer<typeof councilCard>;

export const councilCards = defineRpc({
  name: 'council.cards',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200), all: z.boolean().optional() }),
  output: z.object({
    state: z.enum(['found', 'not-adopted', 'no-workspace']),
    cards: z.array(councilCard.extend({ projectKey: z.string() })),
    unreadable: z.number().int().nonnegative(),
    failed: z.array(z.string()),
  }),
});
