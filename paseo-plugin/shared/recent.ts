import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { scheduleResult } from './schedules.ts';

const identity = z.object({ host: z.string(), id: z.string() });
export type Identity = z.infer<typeof identity>;
export const catalog = z.array(
  identity.extend({
    title: z.object({ en: z.string(), 'zh-Hant': z.string() }),
    labels: z.record(z.string(), z.string()),
  }),
);

export const scopeRequest = z.strictObject({ workspaceId: z.string().min(1).max(200), all: z.boolean().optional() });

export const health = z.object({
  state: z.enum(['complete', 'missing', 'unreadable']),
  finished: z.string().optional(),
  result: z.string().optional(),
  gap: z.object({ from: z.string(), to: z.string(), minutes: z.number() }).optional(),
});

export const recent = defineRpc({
  name: 'watcher.recent',
  input: z.strictObject({ schedules: z.boolean().optional() }),
  output: z.object({
    source: z.enum(['fixture', 'fixed', 'not-found']),
    expectedPath: z.string().optional(),
    catalog,
    health: health.optional(),
    schedules: scheduleResult.optional(),
    failed: z.array(z.string()).optional(),
  }),
});
