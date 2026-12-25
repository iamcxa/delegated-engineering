import { z } from 'zod';
const instant = z.string().nullish();
export const run = z.strictObject({
  id: z.string().optional(),
  scheduledFor: instant,
  startedAt: instant,
  endedAt: instant,
  status: z.enum(['succeeded', 'failed', 'running']),
});
export const schedule = z.strictObject({
  id: z.string().min(1),
  name: z.string().nullish(),
  prompt: z.string(),
  target: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('agent'), agentId: z.string().min(1) }),
    z.strictObject({
      type: z.literal('new-agent'),
      config: z.strictObject({ provider: z.string().optional() }).optional(),
    }),
  ]),
  cadence: z
    .strictObject({
      type: z.string().min(1),
      expression: z.string().optional(),
      timezone: z.string().optional(),
      everyMs: z.number().positive().optional(),
    })
    .refine(value => (value.type === 'cron' ? Boolean(value.expression?.trim()) : Boolean(value.everyMs))),
  status: z.enum(['active', 'paused', 'completed']),
  nextRunAt: instant,
  lastRunAt: instant,
  maxRuns: z.number().int().positive().nullish(),
  runs: z.array(z.unknown()),
});
export const scheduleResult = z.strictObject({
  state: z.enum(['complete', 'missing', 'unreadable']),
  source: z.enum(['configured', 'default']),
  zone: z.string(),
  incomplete: z.boolean(),
  items: z.array(schedule.omit({ runs: true }).extend({ runs: z.array(run), incompleteRuns: z.boolean() })),
});
export type ScheduleResult = z.infer<typeof scheduleResult>;
export type Schedule = ScheduleResult['items'][number];
