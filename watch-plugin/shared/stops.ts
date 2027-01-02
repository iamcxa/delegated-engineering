import { defineSubscription } from '@getpaseo/plugin';
import { z } from 'zod';

export const noticeDelay = 3 * 60_000;

const stopped = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string().nullable(),
  why: z.enum(['permission', 'error']),
  since: z.string(),
  detail: z.string().optional(),
  command: z.string().optional(),
  parent: z
    .object({
      id: z.string().optional(),
      name: z.string().nullable(),
      failed: z.boolean(),
      officer: z.literal(true).optional(),
      waiting: z.enum(['pending', 'notified']).optional(),
      uncertain: z.boolean().optional(),
      detail: z.string().optional(),
      command: z.string().optional(),
    })
    .optional(),
});
export type Stopped = z.infer<typeof stopped>;
const snapshot = z.object({
  messages: z.record(z.string(), z.string()).optional(),
  rows: z.array(stopped),
  running: z.array(z.string()),
  stand: z.string().optional(),
});
export type StopSnapshot = z.infer<typeof snapshot>;
export const stopUpdates = defineSubscription({ name: 'work.stops', input: z.null(), event: snapshot });
