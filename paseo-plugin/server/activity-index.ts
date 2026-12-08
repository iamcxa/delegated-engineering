import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { activityDayKey } from '../shared/day-key.ts';
import { compareEvents, rowKey } from '../shared/event-order.ts';
import type { WatcherEvent } from '../shared/recent.ts';
import type { Identity } from '../shared/activity.ts';
import { noMembers, scopeFilter, scopeKey, type Members, type ScopeRequest } from '../shared/scope.ts';
import type { Membership } from './membership.ts';
import { activityAgents, activityTime, hydrateActivity, parseNotice, readWatchState } from './reader.ts';

const names = ['alerts.log', 'service-notices.jsonl'] as const;
const pageSize = 50;
type CardPosition = { seq: number; id: string; time?: string; derived: WatcherEvent };
type Position = { seq: number; id: string | number; time?: string; file: number; offset: number; length: number; agents: string[] };
type FileState = {
  fileId: string; size: number; partial: Buffer; offset: number; line: number;
  incomplete: boolean; rows: Position[]; notices: Map<string, string>;
};
type Request = { kind: 'newest' | 'older' | 'newer'; day?: string; scope?: ScopeRequest; generation?: string; cursor?: string; oldest?: string; since?: number; watchVersions?: Record<string, number> };
type ReadObserver = (file: string, offset: number, bytes: number, phase: 'index' | 'hydrate') => void;

async function readRange(handle: FileHandle, offset: number, length: number) {
  const bytes = Buffer.alloc(length);
  for (let done = 0; done < length;) {
    const { bytesRead } = await handle.read(bytes, done, length - done, offset + done);
    if (!bytesRead) throw new Error('Watcher history changed while reading');
    done += bytesRead;
  }
  return bytes;
}

export class ActivityIndex {
  private files: (FileState | null)[] = [null, null];
  private generation = randomUUID();
  private seq = 0;
  private watchSeq = 0;
  private seen = new Map<string, { json: string; version: number }>();
  private cardSequence = new Map<string, { seq: number; seen: number }>();
  private ordered: Position[] = [];
  private identities = new Map<string, Identity>();
  private byDay = new Map<string, Position[]>();
  private timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  private dayOf = activityDayKey(this.timeZone);
  private queue: Promise<unknown> = Promise.resolve();

  private directory: string;
  private observe?: ReadObserver;

  constructor(directory: string, observe?: ReadObserver) {
    this.directory = directory;
    this.observe = observe;
  }

  read(request: Request, membership?: () => Membership, cards?: () => Promise<{ events: WatcherEvent[]; incomplete: boolean }>) {
    const turn = this.queue.then(() => this.page(request, membership, cards));
    this.queue = turn.catch(() => {});
    return turn;
  }

  private async sync(file: number, handle: FileHandle, fresh: Map<Position, string>, lookups: Parameters<typeof activityAgents>[2]) {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Watcher input is not a regular file');
    const fileId = stat.dev + ':' + stat.ino;
    const previous = this.files[file];
    const reset = !previous || previous.fileId !== fileId || stat.size < previous.size;
    if (!reset && stat.size === previous.size) return { reset, changed: false };
    const start = reset ? 0 : previous.size;
    const current: FileState = reset
      ? { fileId, size: 0, offset: 0, partial: Buffer.alloc(0), line: 0, rows: [], incomplete: false, notices: new Map() }
      : { ...previous, rows: [...previous.rows], notices: new Map(previous.notices) };
    for (let position = start; position < stat.size;) {
      const length = Math.min(stat.size - position, 64 * 1024);
      const data = await readRange(handle, position, length);
      this.observe?.(names[file], position, length, 'index');
      const chunk = current.partial.length ? Buffer.concat([current.partial, data]) : data;
      let at = 0;
      for (let newline = chunk.indexOf(10, at); newline !== -1; newline = chunk.indexOf(10, at)) {
        const offset = current.offset + at;
        const length = newline - at;
        const raw = chunk.toString('utf8', at, newline);
        let id: number | string = current.line++;
        let time = activityTime(raw);
        at = newline + 1;
        if (file === 1) {
          const parsed = parseNotice(raw);
          if (parsed === 'invalid') { current.incomplete = true; continue; }
          if (!parsed) continue;
          id = parsed.id;
          time = parsed.time;
          const digest = createHash('sha256').update(parsed.raw).digest('hex');
          const earlier = current.notices.get(id);
          if (earlier) {
            if (earlier !== digest) current.incomplete = true;
            continue;
          }
          current.notices.set(id, digest);
        }
        const agents = file === 0 ? await activityAgents(this.directory, raw, lookups) : [];
        for (const agent of agents) this.identities.set(scopeKey(agent), agent);
        const row = { seq: ++this.seq, id, time, file, offset, length, agents: [...new Set(agents.map(scopeKey))] };
        current.rows.push(row);
        if (!reset) fresh.set(row, raw);
      }
      current.offset += at;
      current.partial = chunk.subarray(at);
      position += length;
    }
    current.size = stat.size;
    this.files[file] = current;
    return { reset, changed: true };
  }

  private async members(scope: ScopeRequest | undefined, membership: (() => Membership) | undefined): Promise<Members> {
    if (!scope || 'pending' in scope || (scope.choice === 'all' && scope.archived)) return noMembers;
    if (!membership) throw new Error('Scope needs agent membership');
    const own = [...this.identities.values()].filter(identity => scope.self.includes(identity.host)).map(identity => identity.id);
    return membership().read(own, scope.choice === 'repo' ? scope.projectId : undefined);
  }

  private async page(request: Request, membership: (() => Membership) | undefined, cards: Parameters<ActivityIndex['read']>[2]) {
    const handles: (FileHandle | null)[] = [null, null];
    const fresh = new Map<Position, string>();
    const lookups: Parameters<typeof activityAgents>[2] = new Map();
    let reset = false;
    let changed = false;
    let incomplete = false;
    try {
      for (const [file, name] of names.entries()) {
        try {
          const handle = await open(join(this.directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          handles[file] = handle;
          const synced = await this.sync(file, handle, fresh, lookups);
          reset ||= synced.reset;
          changed ||= synced.changed;
        } catch (error) {
          const missingOptional = file === 1 && (error as NodeJS.ErrnoException).code === 'ENOENT';
          incomplete ||= !missingOptional;
          if (this.files[file]) {
            this.files[file] = null;
            reset = changed = true;
          }
        }
      }
      if (reset) this.generation = randomUUID();
      if (changed) {
        this.ordered = this.files.flatMap(file => file?.rows ?? []).sort(compareEvents);
        this.byDay = new Map();
        for (const row of this.ordered) {
          const day = this.dayOf(row.time);
          if (!day) continue;
          const bucket = this.byDay.get(day);
          if (bucket) bucket.push(row); else this.byDay.set(day, [row]);
        }
      }
      const [members, derived] = await Promise.all([this.members(request.scope, membership), cards?.()]);
      const inScope = scopeFilter(request.scope, members);
      const cardRows: CardPosition[] = [];
      const now = Date.now();
      const batch = new Set<string>();
      for (const event of derived?.events ?? []) {
        if (typeof event.id !== 'string' || !event.cardEvent) continue;
        const old = this.cardSequence.get(event.id);
        if (batch.has(event.id)) continue;
        batch.add(event.id);
        const seq = old?.seq ?? ++this.seq;
        this.cardSequence.set(event.id, { seq, seen: now });
        cardRows.push({ id: event.id, time: event.time, seq, derived: event });
      }
      for (const [key, old] of this.cardSequence) if (old.seen < now - 300_000) this.cardSequence.delete(key);
      if (!this.files[0] && !this.ordered.length && !cardRows.length) throw new Error('Watcher history is unavailable');
      incomplete ||= derived?.incomplete ?? false;
      const visible = [
        ...(request.day === undefined ? this.ordered : this.byDay.get(request.day) ?? []).filter(row => inScope(row.agents)),
        ...cardRows.filter(row => !request.day || this.dayOf(row.time) === request.day),
      ].sort((a, b) => compareEvents('derived' in a ? a.derived : a, 'derived' in b ? b.derived : b));
      const total = visible.length;
      const counts = new Map([...this.byDay].map(([day, rows]) => [day, rows.filter(row => inScope(row.agents)).length]));
      for (const row of cardRows) {
        const day = this.dayOf(row.time);
        if (day) counts.set(day, (counts.get(day) ?? 0) + 1);
      }
      const days = [...counts].map(([day, count]) => ({ day, count }))
        .filter(entry => entry.count > 0).sort((a, b) => b.day.localeCompare(a.day));
      const agents = [...new Set(this.ordered.flatMap(row => row.agents))].flatMap(key => this.identities.get(key) ?? []);
      incomplete ||= this.files.some(file => !!file?.incomplete || !!file?.partial.length);
      const point = request.cursor === undefined ? -1 : visible.findIndex(row => rowKey('derived' in row ? row.derived : row) === request.cursor);
      const oldest = request.oldest === undefined ? total - 1 : visible.findIndex(row => rowKey('derived' in row ? row.derived : row) === request.oldest);
      const replace = request.kind === 'newest' || request.generation !== this.generation
        || (request.kind === 'older' && request.cursor !== undefined && point < 0)
        || (request.kind === 'newer' && (request.since === undefined || oldest < 0));
      const rows = replace ? visible.slice(0, pageSize)
        : request.kind === 'older' ? visible.slice(point + 1, point + 1 + pageSize)
          : visible.slice(0, oldest + 1).filter(row => row.seq > request.since!);
      const watches = new Map();
      const events = [];
      for (const row of rows) {
        if ('derived' in row) { events.push(row.derived); continue; }
        let raw = fresh.get(row);
        if (raw === undefined) {
          raw = (await readRange(handles[row.file]!, row.offset, row.length)).toString('utf8');
          this.observe?.(names[row.file], row.offset, row.length, 'hydrate');
        }
        if (typeof row.id === 'string') {
          const event = parseNotice(raw);
          if (!event || event === 'invalid' || event.id !== row.id) throw new Error('Indexed notice changed');
          events.push(event);
        } else {
          const event = await hydrateActivity(this.directory, row.id, raw, watches);
          events.push({ ...event, watchId: event.watchId ?? event.loggedWatchId });
        }
      }
      const last = rows.at(-1);
      const hasOlder = replace ? rows.length < total : request.kind === 'older'
        ? point + 1 + rows.length < total : request.oldest === undefined ? undefined : oldest + 1 < total;
      const states: Record<string, (Awaited<ReturnType<typeof readWatchState>> & { version: number }) | null> = {};
      if (!replace && request.kind === 'newer') {
        for (const [id, known] of Object.entries(request.watchVersions ?? {}).slice(0, 2000)) {
          const state = await readWatchState(this.directory, id);
          const json = JSON.stringify(state);
          let entry = this.seen.get(id);
          if (!entry || entry.json !== json) this.seen.set(id, entry = { json, version: ++this.watchSeq });
          if (entry.version !== known) states[id] = state && { ...state, version: entry.version };
        }
      }
      return { events, total, days, agents, timeZone: this.timeZone, generation: this.generation, replace, hasOlder, seq: this.seq, watches: states,
        tail: last ? rowKey('derived' in last ? last.derived : last) : undefined, incomplete };
    } finally {
      await Promise.all(handles.map(handle => handle?.close()));
    }
  }
}
