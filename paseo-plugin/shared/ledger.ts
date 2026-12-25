import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const ledger = z.object({
  rows: z.array(
    z.object({
      projectKey: z.string(),
      workflow: z.string(),
      slug: z.string(),
      completed: z.string(),
      goal: z.string(),
      seat: z.string().optional(),
      pr: z.string().optional(),
      verdict: z.string().optional(),
    }),
  ),
  noSeat: z.number().int().nonnegative(),
  failed: z.array(z.string()),
});
export type Ledger = z.infer<typeof ledger>;

export const fleetLedger = defineRpc({
  name: 'fleet.ledger',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200), all: z.boolean().optional() }),
  output: ledger,
});
