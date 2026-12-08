import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const councilCard = z.object({
  slug: z.string(),
  title: z.string().optional(),
  decided: z.string().optional(),
  askedBy: z.string().optional(),
  verdict: z.enum(['ruled', 'his', 'unavailable']),
  choice: z.string().optional(),
  choiceText: z.string().optional(),
  appliedTo: z.string().optional(),
});
export type CouncilCard = z.infer<typeof councilCard>;

export const councilCards = defineRpc({
  name: 'council.cards',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200) }),
  output: z.object({
    state: z.enum(['found', 'not-adopted', 'no-workspace']),
    cards: z.array(councilCard),
    unreadable: z.number().int().nonnegative(),
  }),
});
