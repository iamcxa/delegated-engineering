import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

// Only the workflow editor's stage marks consume this read.
export const bridgeCards = defineRpc({
  name: 'bridge.cards',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200) }),
  output: z.object({
    cards: z.array(
      z.object({
        workflow: z.string(),
        slug: z.string(),
        title: z.string().optional(),
        stage: z.string().optional(),
        stalled: z.boolean().nullable(),
      }),
    ),
  }),
});
