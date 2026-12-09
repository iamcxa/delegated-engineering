import { constants } from 'node:fs';
import { cardReadCauses, type WaitingUnknown } from '../shared/bridge.ts';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { health } from '../shared/recent.ts';

async function readInput(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile()) throw Object.assign(new Error('Watcher input is not a regular file'), { code: info.isDirectory() ? 'EISDIR' : 'EINVAL' });
    return await file.readFile('utf8');
  } finally {
    await file.close();
  }
}

export type Notice = { id: string; kind: string; queuedAt: string; root?: string; notifiedAt?: string };

export async function readNotices(stateDir: string): Promise<Notice[]> {
  let contents: string;
  try {
    contents = await readInput(join(stateDir, 'service-notices.jsonl'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const notices = new Map<string, Notice>();
  const notified = new Map<string, string>();
  for (const raw of contents.split('\n')) {
    let row: Record<string, unknown>;
    try {
      row = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (row?.source !== 'watcher' || typeof row.id !== 'string' || typeof row.time !== 'string') continue;
    const id = row.id.toLowerCase();
    if (row.status === 'logged' && typeof row.kind === 'string') {
      const str = (key: string) => typeof row[key] === 'string' ? row[key] as string : undefined;
      if (!notices.has(id)) notices.set(id, { id, kind: row.kind, queuedAt: str('queued_at') ?? row.time, root: str('root') });
    } else if (row.status === 'notified' && !notified.has(id)) notified.set(id, row.time);
  }
  return [...notices.values()].map(notice => ({ ...notice, notifiedAt: notified.get(notice.id) }));
}

const decisionFile = z.object({
  decided_at: z.string(),
  projects: z.array(z.object({ root: z.string(), listed: z.boolean(), error: z.string().optional() })),
  cards: z.array(z.object({
    root: z.string(), workflow: z.string(), slug: z.string(), state: z.enum(['waiting', 'malformed', 'none', 'unreadable']),
    reason: z.string().optional(), until: z.string().optional(), cause: z.enum(cardReadCauses).optional(),
    problem: z.object({ cause: z.enum(['noUntil', 'noTime', 'unparseable', 'impossibleDate', 'multiline', 'notString']), value: z.string() }).optional(),
  })),
});
export type WaitingRecord = z.infer<typeof decisionFile>['cards'][number];

// The health check calls the watcher overdue after 8 minutes, which is two of its intervals.
export const waitingDecisionMaxAgeMs = 8 * 60_000;

export async function readWaitingDecisions(stateDir: string, now: number): Promise<{ cards: WaitingRecord[]; projects: { root: string; listed: boolean; error?: string }[] } | { failed: WaitingUnknown['cause'] }> {
  let contents: string;
  try {
    contents = await readInput(join(stateDir, 'waiting-decisions.json'));
  } catch (error) {
    return { failed: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'notWritten' : 'unreadableFile' };
  }
  let parsed: z.infer<typeof decisionFile>;
  try {
    parsed = decisionFile.parse(JSON.parse(contents));
  } catch {
    return { failed: 'unreadableFile' };
  }
  const at = Date.parse(parsed.decided_at);
  if (Number.isNaN(at) || now - at > waitingDecisionMaxAgeMs) return { failed: 'stale' };
  return { cards: parsed.cards, projects: parsed.projects };
}

export function waitingUnknownFor(read: Awaited<ReturnType<typeof readWaitingDecisions>>, roots: Map<string, string>, root: string): WaitingUnknown | undefined {
  if ('failed' in read) return { cause: read.failed };
  const entry = read.projects.find(project => roots.get(project.root) === root);
  if (entry?.listed) return undefined;
  if (!entry) return { cause: 'absent' };
  return entry.error ? { cause: 'notListed', detail: entry.error } : { cause: 'notListed' };
}

export async function readHealth(stateDir: string, now = Date.now()): Promise<z.infer<typeof health>> {
  let state: z.infer<typeof health> = { state: 'unreadable' };
  try {
    const value: unknown = JSON.parse(await readInput(join(stateDir, 'heartbeat.json')));
    const parsed = z.object({ finished: z.iso.datetime({ offset: true }), result: z.string().refine(value => value.trim().length > 0) }).safeParse(value);
    if (parsed.success && Date.parse(parsed.data.finished) <= now) {
      state = { state: 'complete', ...parsed.data };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') state = { state: 'missing' };
  }
  try {
    const value: unknown = JSON.parse(await readInput(join(stateDir, 'gap.json')));
    const parsed = z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }),
      minutes: z.number().int().nonnegative() }).safeParse(value);
    if (parsed.success) {
      const { from, to, minutes } = parsed.data;
      const start = Date.parse(from), end = Date.parse(to);
      if (start <= end && end <= now && Math.floor((end - start) / 60000) === minutes) state.gap = parsed.data;
    }
  } catch { /* Optional historical gap is absent when unreadable. */ }
  return state;
}
