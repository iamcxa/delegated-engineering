import { constants } from 'node:fs';
import { cardReadCauses, type WaitingUnknown } from '../shared/bridge.ts';
import { lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { currentWatch, health, type WatcherEvent } from '../shared/recent.ts';
import { inProgress } from '../shared/page-merge.ts';
import type { Activity, Identity, WatchAction } from '../shared/activity.ts';

type Watch = {
  id?: unknown;
  created_at?: unknown;
  target?: unknown;
  host?: unknown;
  alert_to?: unknown;
  alert_to_host?: unknown;
  [key: string]: unknown;
};

const logLine = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) (.*)$/su;
const alertHeader = /^ALERT watch=(w-[a-f0-9]{6}) cond=([a-z-]+) -> (([^@\s]+)@(\S+)): /u;
const waitHeader = /^(WAIT|LOOK|UNWAIT) watch=(w-[a-f0-9]{6}) (?=id=([^\s]+)(?:\s|$))/u;
const actionHeader = /^(STOP|ACK|SEND-FAILED|RENEW) watch=(w-[a-f0-9]{6}) /u;

function parseTime(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().replace('.000Z', 'Z') === value
    ? time
    : NaN;
}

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

async function readWatch(stateDir: string, watchId: string): Promise<Watch | null> {
  try {
    const directory = join(stateDir, 'watches');
    if (!(await lstat(directory)).isDirectory()) return null;
    const raw = await readInput(join(directory, watchId + '.json'));
    const watch = JSON.parse(raw) as Watch | null;
    return watch?.id === watchId ? watch : null;
  } catch {
    // A missing, unreadable or malformed watch leaves only this row unresolved.
    return null;
  }
}

function identity(id: unknown, host: unknown): Identity | null {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(id)
    || typeof host !== 'string' || !/^\S+$/u.test(host)) return null;
  return { id, host };
}

export async function readActivity(stateDir: string): Promise<Activity[]> {
  if (!stateDir?.trim()) throw new Error('Watcher state directory is required');
  const lines = (await readInput(join(stateDir, 'alerts.log'))).split('\n');
  if (lines.at(-1) === '') lines.pop();

  const watches = new Map<string, Watch | null>();
  const events: Activity[] = [];
  for (const [id, raw] of lines.entries()) events.push(await hydrateActivity(stateDir, id, raw, watches));
  return events;
}

export function activityTime(raw: string): string | undefined {
  const time = logLine.exec(raw)?.[1];
  return Number.isFinite(parseTime(time)) ? time : undefined;
}

function watchState(watch: Watch) {
  const registrar = watch.alert_to === 'seat' ? null : identity(watch.alert_to, watch.alert_to_host);
  const reason = typeof watch.stop_reason === 'string' ? watch.stop_reason.trim() : '';
  const projection = currentWatch.safeParse({ ...watch, stop_reason: reason || undefined });
  const current = projection.success ? projection.data : undefined;
  return {
    subject: identity(watch.target, watch.host),
    registrar,
    currentWatch: current && { ...current, recipient: registrar, wait: current.status === 'active' ? current.wait : undefined },
  };
}

export async function readWatchState(stateDir: string, watchId: string) {
  const watch = await readWatch(stateDir, watchId);
  return watch ? watchState(watch) : null;
}

export async function activityAgents(stateDir: string, raw: string, watches: Map<string, Watch | null>): Promise<Identity[]> {
  const line = logLine.exec(raw);
  if (!line) return [];
  const message = line[2];
  const alert = alertHeader.exec(message);
  const other = waitHeader.exec(message) ?? actionHeader.exec(message);
  const watchId = alert?.[1] ?? other?.[2];
  if (!watchId) return [];
  if (!watches.has(watchId)) watches.set(watchId, await readWatch(stateDir, watchId));
  const watch = watches.get(watchId);
  if (!watch || !(parseTime(watch.created_at) <= parseTime(line[1]))) return [];
  const state = watchState(watch);
  return [state.subject, state.registrar].filter((value): value is Identity => value !== null);
}

export async function hydrateActivity(stateDir: string, id: number, raw: string, watches = new Map<string, Watch | null>()): Promise<Activity> {
  const event: Activity = { id, raw, message: raw, subject: null, registrar: null, recipient: null, waitingOn: null };

  const line = logLine.exec(raw);
  if (!line) return event;
  const [, time, message] = line;
  const eventTime = parseTime(time);
  if (!Number.isFinite(eventTime)) return event;
  event.time = time;
  event.message = message;
  if (/^CHANNEL-(?:WAKE|FAILED|DROPPED|SEND-FAILED|REFUSED|ERROR|SKIP|STATE-RESET)\b/u.test(message)) {
    event.action = 'CHANNEL';
    return event;
  }

  const alert = alertHeader.exec(message);
  const wait = waitHeader.exec(message);
  const action = actionHeader.exec(message);
  const header = alert ?? wait ?? action;
  if (!header) return event;
  event.message = message.slice(header[0].length);
  const watchId = alert?.[1] ?? wait?.[2] ?? action![2];
  const kind = (alert ? 'ALERT' : (wait ?? action)![1]) as WatchAction;
  event.action = kind;
  if (kind === 'UNWAIT') event.loggedWatchId = watchId;
  else event.watchId = watchId;
  if (alert) {
    event.condition = alert[2];
    event.arrow = alert[3];
  }

  if (!watches.has(watchId)) watches.set(watchId, await readWatch(stateDir, watchId));
  const watch = watches.get(watchId);
  if (!watch || !(parseTime(watch.created_at) <= eventTime)) return event;
  const state = watchState(watch);
  const configured = state.registrar;
  event.subject = state.subject;
  event.registrar = configured;
  if (watch.alert_to === 'seat') event.registrarSeat = true;
  if (kind === 'WAIT') event.waitId = wait?.[3];
  if (state.currentWatch) {
    event.currentWatch = state.currentWatch;
    if (state.currentWatch.status === 'active' && kind === 'WAIT') {
      event.inProgress = inProgress(state.currentWatch, event.waitId, eventTime);
    }
  }

  if (!configured) return event;
  if (kind === 'WAIT') {
    event.recipient = { ...configured, source: 'configured' };
  } else if (alert && event.condition !== 'end-notice'
    && alert[4] === configured.id.slice(0, 8) && alert[5] === configured.host) {
    event.recipient = { ...configured, source: 'logged-and-configured' };
  }
  return event;
}

const journalTime = z.iso.datetime({ offset: true });
const journalRow = z.object({
  source: z.literal('watcher'),
  id: z.string().regex(/^[0-9a-f]{32}$/iu).transform((id) => id.toLowerCase()),
  status: z.string(),
}).passthrough();
const loggedNotice = z.object({
  kind: z.string().min(1),
  message: z.string(),
  recipient: z.string().min(1),
  recipient_host: z.string().min(1),
  time: journalTime.optional(),
  queued_at: journalTime.optional(),
  slug: z.string().optional(),
  stage: z.string().optional(),
  workflow: z.string().optional(),
  worktree: z.string().optional(),
  wake_at: journalTime.optional(),
});

export function parseNotice(raw: string): (WatcherEvent & { id: string }) | 'invalid' | null {
  if (!raw.trim()) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (value && typeof value === 'object' && 'source' in value && value.source !== 'watcher') return null;
  const candidate = journalRow.safeParse(value);
  if (!candidate.success) {
    return 'invalid';
  }
  const row = candidate.data;
  if (row.status !== 'logged') return null;
  const notice = loggedNotice.safeParse(row);
  if (!notice.success || !(notice.data.time ?? notice.data.queued_at)) {
    return 'invalid';
  }
  const { kind, time, queued_at, message, recipient, recipient_host, slug, stage, workflow, worktree, wake_at } = notice.data;
  return {
    id: row.id, action: 'JOURNAL', condition: kind, time: time ?? queued_at, message,
    raw: JSON.stringify({ source: row.source, id: row.id, status: row.status, ...notice.data }),
    subject: null, registrar: null, recipient: identity(recipient, recipient_host),
    ...(slug ? { notice: { slug, stage, workflow, worktree, wakeAt: wake_at } } : {}),
  };
}

export async function readJournal(stateDir: string): Promise<{ events: WatcherEvent[]; incomplete: boolean }> {
  if (!stateDir?.trim()) throw new Error('Watcher state directory is required');
  let contents: string;
  try {
    contents = await readInput(join(stateDir, 'service-notices.jsonl'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { events: [], incomplete: false };
    throw error;
  }

  const events = new Map<string, WatcherEvent>();
  let incomplete = false;
  for (const raw of contents.trimEnd().split('\n')) {
    const event = parseNotice(raw);
    if (event === 'invalid') { incomplete = true; continue; }
    if (!event) continue;
    const previous = events.get(event.id);
    if (!previous) events.set(event.id, event);
    else if (previous.raw !== event.raw) incomplete = true;
  }
  return { events: [...events.values()], incomplete };
}

export type Notice = {
  id: string; kind: string; queuedAt: string; slug?: string; stage?: string; workflow?: string; root?: string;
  notifiedAt?: string; acknowledgedAt?: string; actedAt?: string; actedHow?: string;
};

const zoned = (value: string) => {
  const found = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/iu.exec(value);
  if (!found) return false;
  const [year, month, day, hour, minute, second] = found.slice(1, 7).map(part => Number(part ?? 0)) as [number, number, number, number, number, number];
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
    && check.getUTCHours() === hour && check.getUTCMinutes() === minute && check.getUTCSeconds() === second;
};
const actedHow = new Set(['status', 'waiting', 'commit']);

export async function readNotices(stateDir: string): Promise<Notice[]> {
  let contents: string;
  try {
    contents = await readInput(join(stateDir, 'service-notices.jsonl'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const notices = new Map<string, Notice>();
  const later = new Map<string, { notified?: string; acknowledged?: string; acted?: string; how?: string }>();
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
      if (!notices.has(id)) notices.set(id, {
        id, kind: row.kind, queuedAt: str('queued_at') ?? row.time, slug: str('slug'), stage: str('stage'),
        workflow: str('workflow'), root: str('root'),
      });
    } else if (row.status === 'notified' || row.status === 'acknowledged' || row.status === 'acted') {
      const entry = later.get(id) ?? {};
      if (row.status === 'notified') entry.notified ??= row.time;
      else if (row.status === 'acted') {
        const slug = notices.get(id)?.slug;
        const valid = typeof row.how === 'string' && actedHow.has(row.how) && !!entry.notified && zoned(row.time) && zoned(entry.notified)
          && Date.parse(row.time) > Date.parse(entry.notified) && typeof row.slug === 'string' && row.slug === slug;
        if (valid && !entry.acted) { entry.acted = row.time; entry.how = row.how as string; }
      } else entry.acknowledged ??= row.time;
      later.set(id, entry);
    }
  }
  return [...notices.values()].map(notice => {
    const extra = later.get(notice.id);
    return { ...notice, notifiedAt: extra?.notified, acknowledgedAt: extra?.acknowledged, actedAt: extra?.acted, actedHow: extra?.how };
  });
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

export type OldWatch = { id: string; createdAt?: string; targetName?: string; registrar?: string; stopReason?: string };

export async function readOldWatches(stateDir: string, before: string): Promise<{ count: number; rows: OldWatch[] }> {
  let names: string[];
  try {
    names = (await readdir(join(stateDir, 'watches'))).filter(name => /^w-[a-f0-9]{6}\.json$/u.test(name));
  } catch {
    return { count: 0, rows: [] };
  }
  const rows: OldWatch[] = [];
  for (const name of names) {
    const watch = await readWatch(stateDir, name.slice(0, -5));
    if (!watch || typeof watch.created_at !== 'string' || watch.created_at.slice(0, 10) >= before) continue;
    const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
    rows.push({
      id: String(watch.id), createdAt: watch.created_at, targetName: text(watch.target_name),
      registrar: text(watch.alert_to), stopReason: text(watch.stop_reason),
    });
  }
  rows.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  return { count: rows.length, rows };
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
