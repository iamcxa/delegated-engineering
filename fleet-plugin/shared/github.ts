import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const slug = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i;

export function githubRepository(remote: string | null | undefined) {
  if (!remote) return null;
  const path = /^(?:git@github\.com:|(?:https?|git|ssh):\/\/(?:git@)?github\.com\/)([^?#]+)$/i.exec(remote.trim())?.[1];
  const name = path?.replace(/\/$/, '').replace(/\.git$/i, '');
  return name && slug.test(name) && !name.endsWith('/.') && !name.endsWith('/..') ? name.toLowerCase() : null;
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
});

export type Metrics = z.infer<typeof metrics>;
export const github = defineRpc({
  name: 'fleet.github',
  // The daemon's gh account is not scoped to a workspace reader's Paseo session.
  permissions: 'daemon.manage',
  input: z.object({ repository: z.string().max(180).regex(slug)
    .refine(value => !value.endsWith('/.') && !value.endsWith('/..')) }),
  output: metrics,
});

export function dayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function daysThrough(today: Date, length: number) {
  return Array.from({ length }, (_, index) =>
    dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + index - length + 1)));
}

export const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);
export const average7 = (numbers: number[]) => (sum(numbers.slice(-7)) / 7).toFixed(1).replace(/\.0$/, '');
