import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { z } from 'zod';
import { inTimeline, type FleetEvent } from '../shared/events.ts';
import { dayKey, daysThrough, githubRefreshMs, repositoryId, type Metrics } from '../shared/github.ts';

type List = (args: string[]) => Promise<unknown>;
const limit = 1000;
const repositoryInfo = z.object({ nameWithOwner: z.string().min(1) });
const stamp = z.iso.datetime({ offset: true });
const merge = z.object({ number: z.number(), title: z.string(), mergedAt: stamp });
const release = z.object({ name: z.string().nullable(), tagName: z.string(), publishedAt: stamp });
const issue = z.object({ number: z.number(), title: z.string(), createdAt: stamp, author: z.object({ login: z.string() }).nullable() });
const openPR = z.object({ createdAt: stamp, isDraft: z.boolean() });
const createdPR = z.object({ createdAt: stamp });
const run = z.object({ createdAt: stamp });

function runList(args: string[]) {
  return new Promise<unknown>((resolve, reject) => {
    execFile('gh', args, {
      cwd: homedir(), timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1' },
    }, (error, stdout) => {
      if (error) return reject(error);
      try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
    });
  });
}

async function list<T>(read: List, repository: string, resource: string, schema: z.ZodType<T>, fields: string, filters: string[] = []) {
  try {
    const result = z.array(schema).parse(await read([
      resource, 'list', '--repo', 'github.com/' + repository,
      '--limit', String(limit), '--json', fields, ...filters,
    ]));
    // A list at the GitHub search cap cannot establish the count.
    return result.length < limit ? result : null;
  } catch {
    return null;
  }
}

function counts(days: string[], stamps: string[] | null) {
  if (!stamps) return null;
  const values = new Map<string, number>();
  for (const stamp of stamps) {
    const day = dayKey(new Date(stamp));
    values.set(day, (values.get(day) ?? 0) + 1);
  }
  return days.map(day => values.get(day) ?? 0);
}

function latest(stamps: string[]) {
  return stamps.reduce<string | null>((last, next) => !last || Date.parse(next) > Date.parse(last) ? next : last, null);
}

const isReleaseBot = (login?: string) => /^(?:app\/)?release-?(?:please|drafter|bot)(?:\[bot\])?$/i.test(login ?? '');

export async function readMetrics(repository: string, now: Date, read: List): Promise<Metrics> {
  const padded = daysThrough(now, 15);
  const days = padded.slice(1);
  // GitHub search can return an empty success for a repository this account cannot read.
  try {
    repositoryInfo.parse(await read(['repo', 'view', 'github.com/' + repository, '--json', 'nameWithOwner']));
  } catch {
    return { repository, readAt: null, days, merges: null, lastMerge: null, lastMergeUnread: true,
      releases: null, issues: null, openedPRs: null, releaseBotIssues: null, openPRs: null, failedRuns: null, events: [] };
  }
  const start = days[0];
  // GitHub date filters are UTC. Pad the query, then count days in the daemon's time zone.
  const before = '>=' + padded[0];
  const since7 = days.slice(-7)[0];
  const [merged, releases, issues, open, failures, opened] = await Promise.all([
    list(read, repository, 'pr', merge, 'number,title,mergedAt', ['--state', 'merged', '--search', 'merged:' + before]),
    list(read, repository, 'release', release, 'name,tagName,publishedAt', ['--exclude-drafts']),
    list(read, repository, 'issue', issue, 'number,title,createdAt,author', ['--state', 'all', '--search', 'created:' + before]),
    list(read, repository, 'pr', openPR, 'createdAt,isDraft', ['--state', 'open']),
    list(read, repository, 'run', run, 'createdAt', ['--status', 'failure', '--created', '>=' + padded[7]]),
    list(read, repository, 'pr', createdPR, 'createdAt', ['--state', 'all', '--search', 'created:' + before]),
  ]);
  const past = merged?.length === 0
    ? await list(read, repository, 'pr', z.object({ mergedAt: stamp }), 'mergedAt', ['--state', 'merged'])
    : merged;
  const olderThan = now.getTime() - 7 * 86_400_000;
  const events: FleetEvent[] = [
    ...(merged ?? []).map(pr => ({
      kind: 'merge' as const, id: repository + '/pr/' + pr.number,
      ref: '#' + pr.number, title: pr.title, at: pr.mergedAt,
    })),
    ...(issues ?? []).map(item => ({
      kind: 'issue' as const, id: repository + '/issue/' + item.number,
      ref: '#' + item.number, title: item.title, at: item.createdAt, releaseBot: isReleaseBot(item.author?.login),
    })),
    ...(releases ?? []).map(item => ({
      kind: 'release' as const, id: repository + '/release/' + item.tagName,
      title: item.name && item.name !== item.tagName ? item.name + ' · ' + item.tagName : item.tagName, at: item.publishedAt,
    })),
  ];
  return {
    repository, readAt: now.toISOString(), days,
    merges: counts(days, merged?.map(pr => pr.mergedAt) ?? null),
    lastMerge: past ? latest(past.map(pr => pr.mergedAt)) : null,
    lastMergeUnread: past === null,
    releases: counts(days, releases?.map(item => item.publishedAt) ?? null),
    issues: counts(days, issues?.map(item => item.createdAt) ?? null),
    openedPRs: counts(days, opened?.map(item => item.createdAt) ?? null),
    releaseBotIssues: issues?.filter(item => dayKey(new Date(item.createdAt)) >= start && isReleaseBot(item.author?.login)).length ?? null,
    openPRs: open && { total: open.length, draft: open.filter(pr => pr.isDraft).length,
      older: open.filter(pr => Date.parse(pr.createdAt) < olderThan).length },
    failedRuns: failures?.filter(item => dayKey(new Date(item.createdAt)) >= since7).length ?? null,
    events: events.filter(event => inTimeline(event.at, now)),
  };
}

export class GitHubReader {
  private cache = new Map<string, { until: number; pending: Promise<Metrics> }>();
  private read: List;
  private clock: () => Date;

  constructor(read: List = runList, clock: () => Date = () => new Date()) {
    this.read = read;
    this.clock = clock;
  }

  get(repository: string, force = false) {
    repositoryId.parse(repository);
    const now = this.clock();
    const existing = this.cache.get(repository);
    if (existing && (existing.until === Infinity || (!force && existing.until > now.getTime()))) return existing.pending;
    for (const [name, entry] of this.cache) if (entry.until <= now.getTime()) this.cache.delete(name);
    const entry = { until: Infinity, pending: readMetrics(repository, now, this.read) };
    this.cache.set(repository, entry);
    entry.pending = entry.pending.finally(() => { entry.until = this.clock().getTime() + githubRefreshMs; });
    return entry.pending;
  }
}
