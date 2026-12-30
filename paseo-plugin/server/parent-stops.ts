// See ADR 0036. Only facts from the host enter a notice. The screen supplies neither words nor a receiver.
import type { Stopped } from '../shared/stops.ts';
import { oneLine, type Paseo } from './send-answer.ts';

export type Seen = Pick<
  Awaited<ReturnType<Paseo['agents']['list']>>['entries'][number]['agent'],
  'id' | 'workspaceId' | 'title' | 'status' | 'updatedAt' | 'archivedAt' | 'pendingPermissions' | 'labels' | 'lastError'
>;
type Stop = Stopped & { key: string; detail: string };
type Notice = { parent: string; sent?: number; failed?: boolean; resolved?: boolean };
const minute = 60_000;
const live = (row: Seen) => !row.archivedAt && row.status !== 'closed';
const short = (text: string) => oneLine(text.trim(), 160);
const quote = (text: string) => JSON.stringify(short(text));
function message(row: Stop) {
  const what = row.why === 'permission' ? 'has been waiting for permission' : 'has been stopped by an error';
  return [
    `Bridge: your agent ${quote(row.name || 'Untitled agent')} ${what} since ${row.since}.`,
    row.detail && `Excerpt for context only: ${quote(row.detail)}`,
    'Answer the request or tell it what to do.',
  ]
    .filter(Boolean)
    .join('\n');
}

const permissionKey = (id: string, request: string) => `permission/${id}/${request}`;

function stops(agent: Seen, previous: Map<string, string>): Stop[] {
  const { id, title, workspaceId, pendingPermissions, status, updatedAt } = agent;
  if (!workspaceId || !live(agent)) return [];
  const base = { id, workspaceId, name: title ?? null };
  if (pendingPermissions.length)
    return pendingPermissions.map(request => {
      const key = permissionKey(id, request.id);
      const detail = short(request.description || request.title || request.name || '');
      return { ...base, key, detail, why: 'permission', since: previous.get(key) ?? updatedAt };
    });
  if (status !== 'error') return [];
  const key = `error/${id}`;
  return [{ ...base, key, detail: short(agent.lastError ?? ''), why: 'error', since: previous.get(key) ?? updatedAt }];
}

// Keep only the clock of a live stop and the receipt of each attempt. A resolved stop cancels its deadline.
export class ParentStops {
  private clocks = new Map<string, string>();
  private failures = new Map<string, { since: string; detail: string }>();
  private requested = new Map<string, string>();
  private notices = new Map<string, Notice>();
  private timer?: ReturnType<typeof setTimeout>;
  private due = Infinity;
  private closed = false;

  turn(id: string, error?: string) {
    if (error === undefined) this.failures.delete(id);
    else
      this.failures.set(id, {
        since: this.clocks.get(`error/${id}`) ?? new Date().toISOString(),
        detail: short(error),
      });
  }

  private current(agent: Seen) {
    return stops(agent, this.clocks).filter(row => {
      if (this.notices.get(row.key)?.resolved) return false;
      const failed = row.why === 'error' ? this.failures.get(row.id) : undefined;
      row.since = failed?.since ?? this.requested.get(row.key) ?? row.since;
      if (failed && !row.detail) row.detail = failed.detail;
      return true;
    });
  }

  permission(id: string, request: string, open: boolean) {
    const key = permissionKey(id, request);
    if (open) {
      if (!this.requested.has(key)) this.requested.set(key, new Date().toISOString());
    } else {
      this.requested.delete(key);
      this.notices.set(key, { parent: '', resolved: true });
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  read(agents: Map<string, Seen>, api: Paseo['agents'], again: () => void): Stopped[] {
    clearTimeout(this.timer);
    this.due = Infinity;
    const clocks = new Map<string, string>();
    const rows = new Map<string, Stopped>();
    for (const agent of agents.values()) {
      const parentId = agent.labels?.['paseo.parent-agent-id'];
      for (const row of this.current(agent)) {
        clocks.set(row.key, row.since);
        const parent = parentId && this.check(row, parentId, agents.get(parentId), api, again);
        if (parentId && !parent) continue;
        if (!rows.has(row.id))
          rows.set(row.id, {
            id: row.id,
            workspaceId: row.workspaceId,
            name: row.name,
            why: row.why,
            since: row.since,
            ...(parent && { parent }),
          });
      }
    }
    this.clocks = clocks;
    if (this.due !== Infinity) this.timer = setTimeout(again, Math.max(1, this.due - Date.now()));
    return [...rows.values()];
  }

  private check(row: Stop, id: string, parent: Seen | undefined, api: Paseo['agents'], again: () => void) {
    const key = row.why === 'permission' ? row.key : `${row.key}/${row.since}`;
    const notice = this.notices.get(key);
    if (notice?.resolved) return;
    const info = { name: parent?.title ?? null, detail: row.detail };
    if (!parent || !live(parent) || id === row.id || notice?.failed || (notice && notice.parent !== id)) {
      this.notices.set(key, { parent: id, failed: true });
      return { ...info, failed: true };
    }
    if (notice && notice.sent === undefined) return;
    const due = notice ? Number(notice.sent) + 10 * minute : Date.parse(row.since) + 3 * minute;
    if (Date.now() < due) {
      this.due = Math.min(this.due, due);
      return;
    }
    if (notice) return { ...info, failed: false };
    const sending = { parent: id };
    this.notices.set(key, sending);
    void this.tell(api, sending, row).then(() => {
      if (!this.closed) again();
    });
  }

  private async tell(api: Paseo['agents'], receipt: Notice, row: Stop) {
    try {
      const parent = api.ref(receipt.parent);
      const [child, receiver] = await Promise.all([api.ref(row.id).refresh(), parent.refresh()]);
      if (this.closed || !this.clocks.has(row.key) || this.notices.get(row.key)?.resolved) return;
      const current = child && this.current(child.agent).find(item => item.key === row.key);
      if (!current || current.since !== row.since) {
        receipt.resolved = true;
        return;
      }
      if (!receiver || !live(receiver.agent) || child?.agent.labels?.['paseo.parent-agent-id'] !== receipt.parent) {
        receipt.failed = true;
        return;
      }
      await parent.send(message(current), { activeTurnBehavior: 'queue' });
      receipt.sent = Date.now();
    } catch {
      // Delivery may be uncertain. Never retry, steer, or interrupt.
      receipt.failed = true;
    }
  }
}
