import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { scopeRequest } from './recent.ts';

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
  input: scopeRequest,
  output: ledger,
});
