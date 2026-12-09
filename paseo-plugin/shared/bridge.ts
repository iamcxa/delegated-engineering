import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { cardEvent } from './timeline.ts';

export const watchesBefore = '2026-12-09';

export const cardReadCauses = ['read', 'containment', 'size', 'parse', 'missing'] as const;
export const waitingUnknownCauses = ['notWritten', 'stale', 'unreadableFile', 'noFolder', 'notListed', 'absent', 'noDecision', ...cardReadCauses] as const;
export type WaitingUnknownCause = typeof waitingUnknownCauses[number];
const waitingUnknown = z.object({ cause: z.enum(waitingUnknownCauses), detail: z.string().optional() });
export type WaitingUnknown = z.infer<typeof waitingUnknown>;

const agentRef = z.object({ id: z.string(), name: z.string().optional(), status: z.string().optional() });

export const bridgeCard = z.object({
  projectKey: z.string(),
  workflow: z.string(),
  slug: z.string(),
  title: z.string().optional(),
  stage: z.string().optional(),
  stageSince: z.iso.datetime({ offset: true }).optional(),
  updated: z.iso.datetime({ offset: true }).optional(),
  quietMinutes: z.number().int().nonnegative().optional(),
  stalled: z.boolean(),
  dispatched: z.boolean(),
  idleOfficer: z.boolean(),
  waiting: z.object({ reason: z.string(), until: z.iso.datetime({ offset: true }) }).optional(),
  waitingUnknown: waitingUnknown.optional(),
  waitingProblem: z.object({ cause: z.enum(['noUntil', 'noTime', 'unparseable', 'impossibleDate', 'multiline', 'notString']), value: z.string() }).optional(),
  undelivered: z.number().int().nonnegative(),
  steps: z.array(cardEvent),
  worker: agentRef.optional(),
  firstOfficer: agentRef.optional(),
  pr: z.object({ number: z.number().int(), state: z.string().optional(), draft: z.boolean().optional() }).optional(),
  notices: z.array(z.object({
    id: z.string(),
    queuedAt: z.string(),
    notifiedAt: z.string().optional(),
    acknowledgedAt: z.string().optional(),
    actedAt: z.string().optional(),
    actedHow: z.string().optional(),
  })),
  missing: z.object({
    stage: z.string().optional(),
    stageSince: z.string().optional(),
    worker: z.string().optional(),
    firstOfficer: z.string().optional(),
    pr: z.string().optional(),
  }),
});
export type BridgeCard = z.infer<typeof bridgeCard>;

export const bridgeNumbers = z.object({
  stalled: z.number().int().nonnegative(),
  undelivered: z.number().int().nonnegative(),
  idleFirstOfficers: z.number().int().nonnegative(),
  deliveredToday: z.number().int().nonnegative(),
});
export type BridgeNumbers = z.infer<typeof bridgeNumbers>;

export const oldWatch = z.object({
  id: z.string(),
  createdAt: z.string().optional(),
  targetName: z.string().optional(),
  registrar: z.string().optional(),
  stopReason: z.string().optional(),
});

export const bridgeCards = defineRpc({
  name: 'bridge.cards',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200), all: z.boolean().optional() }),
  output: z.object({
    state: z.enum(['found', 'not-adopted', 'no-workspace']),
    cards: z.array(bridgeCard),
    unreadable: z.number().int().nonnegative(),
    numbers: bridgeNumbers,
    quietMinutes: z.number().positive(),
    unclassified: z.array(z.object({ workflow: z.string(), slug: z.string(), title: z.string().optional(), reason: z.string() })),
    unreadableCards: z.array(z.object({ workflow: z.string(), slug: z.string(), reason: z.string() })),
    idleOfficers: z.array(agentRef),
    orphanNotices: z.array(z.object({ id: z.string(), slug: z.string().optional(), workflow: z.string().optional(), stage: z.string().optional(),
      queuedAt: z.string(), notifiedAt: z.string().optional() })),
    unrootedNotices: z.array(z.object({ id: z.string(), kind: z.string(), queuedAt: z.string(), reason: z.string() })),
    missing: z.object({ agents: z.string().optional(), journal: z.string().optional(), waiting: waitingUnknown.optional() }),
    oldWatches: z.object({ before: z.string(), count: z.number().int().nonnegative(), rows: z.array(oldWatch) }),
  }),
});
