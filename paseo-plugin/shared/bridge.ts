import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const cardReadCauses = ['read', 'containment', 'size', 'parse', 'missing'] as const;
export const waitingProblemCauses = [
  'noUntil',
  'noTime',
  'unparseable',
  'impossibleDate',
  'multiline',
  'notString',
] as const;
const waitingUnknown = z.object({ cause: z.enum(cardReadCauses), detail: z.string().optional() });
export type WaitingUnknown = z.infer<typeof waitingUnknown>;

const agentRef = z.object({ id: z.string(), name: z.string().optional(), status: z.string().optional() });

export const bridgeCard = z.object({
  projectKey: z.string(),
  workflow: z.string(),
  slug: z.string(),
  title: z.string().optional(),
  stage: z.string().optional(),
  stageSince: z.iso.datetime({ offset: true }).optional(),
  quietMinutes: z.number().int().nonnegative().optional(),
  stalled: z.boolean().nullable(),
  waitingUnknown: waitingUnknown.optional(),
  waitingProblem: z.object({ cause: z.enum(waitingProblemCauses), value: z.string() }).optional(),
  worker: agentRef.optional(),
  firstOfficer: agentRef.optional(),
  pr: z.object({ number: z.number().int(), state: z.string().optional(), draft: z.boolean().optional() }).optional(),
  prMissing: z.string().optional(),
});
export type BridgeCard = z.infer<typeof bridgeCard>;

export const bridgeCards = defineRpc({
  name: 'bridge.cards',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200), all: z.boolean().optional() }),
  output: z.object({
    state: z.enum(['found', 'not-adopted', 'no-workspace']),
    cards: z.array(bridgeCard),
    unreadable: z.number().int().nonnegative(),
    quietMinutes: z.number().positive().nullable(),
    unreadableCards: z.array(z.object({ workflow: z.string(), slug: z.string(), reason: z.string() })),
    failed: z.array(z.string()),
    missing: z.object({
      agents: z.string().optional(),
      journal: z.string().optional(),
      waiting: waitingUnknown.optional(),
    }),
  }),
});
