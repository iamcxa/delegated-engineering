import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { fleetEvent } from './events.ts';
export { dayKey, daysThrough } from './github-day.ts';

const slug = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i;
export const repositoryId = z.string().max(180).regex(slug)
  .refine(value => value === value.trim() && !value.endsWith('/.') && !value.endsWith('/..'));

export function githubRepository(remote: string | null | undefined) {
  if (!remote) return null;
  const path = /^(?:git@github\.com:|(?:https?|git|ssh):\/\/(?:git@)?github\.com\/)([^?#]+)$/i.exec(remote.trim())?.[1];
  const name = path?.replace(/\/$/, '').replace(/\.git$/i, '');
  return name && repositoryId.safeParse(name).success ? name.toLowerCase() : null;
}

const series = z.array(z.number().int().nonnegative()).length(14).nullable();
const tally = z.number().int().nonnegative().nullable();
const metrics = z.object({
  repository: z.string(),
  readAt: z.string().nullable(),
  days: z.array(z.string()).length(14),
  merges: series,
  lastMerge: z.string().nullable(),
  lastMergeUnread: z.boolean(),
  releases: series,
  issues: series,
  openedPRs: series,
  releaseBotIssues: tally,
  openPRs: z.object({ total: z.number(), draft: z.number(), older: z.number() }).nullable(),
  failedRuns: tally,
  events: z.array(fleetEvent),
});

export type Metrics = z.infer<typeof metrics>;
export const githubRefreshMs = 15 * 60_000;
export const github = defineRpc({
  name: 'fleet.github',
  // The daemon's gh account is not scoped to a workspace reader's Paseo session.
  permissions: 'daemon.manage',
  input: z.object({ repository: repositoryId, force: z.boolean().optional() }),
  output: metrics,
});

export const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);
export const average7 = (numbers: number[]) => (sum(numbers.slice(-7)) / 7).toFixed(1).replace(/\.0$/, '');
