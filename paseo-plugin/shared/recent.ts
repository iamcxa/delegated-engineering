import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { scheduleResult } from './schedules.ts';
import { cardEvent } from './timeline.ts';
import { scopeRequest } from './scope.ts';

const identity = z.object({ host: z.string(), id: z.string() });
export const catalog = z.array(identity.extend({
  title: z.object({ en: z.string(), 'zh-Hant': z.string() }),
  labels: z.record(z.string(), z.string()),
}));

export const currentWatch = z.object({
  recipient: identity.nullable().optional(),
  status: z.enum(['active', 'stopped']).optional(),
  stop_reason: z.string().optional(),
  alert_on: z.array(z.string()).optional(),
  expire_at: z.iso.datetime({ offset: true }).nullish(),
  last_obs: z.string().nullish(),
  last_tick: z.iso.datetime({ offset: true }).nullish(),
  ctx_last: z.object({
    pct: z.number().nullish(),
    used: z.number().nullish(),
  }).nullish(),
  wait: z.object({
    id: z.string(),
    for: z.string().optional(),
    registered_at: z.iso.datetime({ offset: true }).optional(),
    box_until: z.iso.datetime({ offset: true }).optional(),
    next_look: z.iso.datetime({ offset: true }).optional(),
    looks: z.number().int().nonnegative().optional(),
  }).nullish(),
});

export type CurrentWatch = z.infer<typeof currentWatch>;

const event = z.object({
  id: z.union([z.number().int().nonnegative(), z.string()]),
  cardEvent: cardEvent.optional(),
  projectKey: z.string().optional(),
  raw: z.string(),
  message: z.string(),
  watchId: z.string().optional(),
  arrow: z.string().optional(),
  time: z.string().optional(),
  action: z.enum(['ALERT', 'WAIT', 'LOOK', 'UNWAIT', 'STOP', 'ACK', 'SEND-FAILED', 'RENEW', 'CHANNEL', 'JOURNAL']).optional(),
  condition: z.string().optional(),
  subject: identity.nullable(),
  registrar: identity.nullable(),
  recipient: identity.nullable(),
  currentWatch: currentWatch.optional(),
  waitId: z.string().optional(),
  inProgress: z.boolean().optional(),
  notice: z.object({
    slug: z.string(), stage: z.string().optional(), workflow: z.string().optional(),
    worktree: z.string().optional(), wakeAt: z.string().optional(),
  }).optional(),
  registrarSeat: z.literal(true).optional(),
});

export type WatcherEvent = z.infer<typeof event>;

export const health = z.object({
  state: z.enum(['complete', 'missing', 'unreadable']),
  finished: z.string().optional(),
  result: z.string().optional(),
  gap: z.object({ from: z.string(), to: z.string(), minutes: z.number() }).optional(),
});

const snapshot = z.object({ source: z.enum(['fixture', 'fixed', 'not-found']).optional(), expectedPath: z.string().optional(), events: z.array(event), catalog, incomplete: z.boolean(), health: health.optional(), schedules: scheduleResult.optional() });

export const activityPage = defineRpc({
  name: 'watcher.activity-page',
  input: z.strictObject({
    kind: z.enum(['newest', 'older', 'newer']),
    day: z.iso.date().optional(),
    scope: scopeRequest.optional(),
    generation: z.string().max(36).optional(),
    cursor: z.string().max(4096).optional(),
    oldest: z.string().max(4096).optional(),
    since: z.number().int().nonnegative().optional(),
    watchVersions: z.record(z.string().regex(/^w-[a-f0-9]{6}$/u), z.number().int().nonnegative()).optional(),
  }),
  output: snapshot.omit({ schedules: true }).extend({
    total: z.number().int().nonnegative(), generation: z.string(), replace: z.boolean(),
    days: z.array(z.object({ day: z.iso.date(), count: z.number().int().positive() })).optional(),
    timeZone: z.string().optional(),
    agents: z.array(identity).optional(),
    hasOlder: z.boolean().optional(), tail: z.string().optional(),
    seq: z.number().int().nonnegative(),
    watches: z.record(z.string(), z.object({
      subject: identity.nullable(), registrar: identity.nullable(), currentWatch: currentWatch.optional(), version: z.number().int().positive(),
    }).nullable()).optional(),
  }),
});

export const recent = defineRpc({
  name: 'watcher.recent',
  input: z.strictObject({ schedulesOnly: z.boolean().optional() }),
  output: snapshot,
});
