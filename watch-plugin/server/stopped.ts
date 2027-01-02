import { Officers } from './officers.ts';
import type { Work } from '../shared/work.ts';
import { background, type Senders } from './senders.ts';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { stopUpdates, type StopSnapshot, type Stopped } from '../shared/stops.ts';
import { ParentStops, type Seen, type TurnStatus } from './parent-stops.ts';
import type { Paseo } from './send-answer.ts';

type Agents = Paseo['agents'];
// What the records are read with of an agent. Paseo and other plugins write labels too, and often.
const named = ['seat', 'task', 'ticket', 'paseo.parent-agent-id'];
const asRead = ({ id, title, workspaceId, labels }: Seen) =>
  JSON.stringify([id, title, workspaceId, ...named.map(name => labels?.[name])]);
// A short text for a long one; two long ones with the same are met too seldom to matter for a read that comes anyway.
const short = (text: string) => {
  let sum = 0;
  for (let at = 0; at < text.length; at += 1) sum = (Math.imul(sum, 31) + text.charCodeAt(at)) | 0;
  return `${text.length} ${sum}`;
};

async function pages(api: Agents, first: Awaited<ReturnType<Agents['list']>>) {
  const list = new Map<string, Seen>(first.entries.map(({ agent }) => [agent.id, agent]));
  for (let { pageInfo } = first; pageInfo.hasMore && pageInfo.nextCursor; ) {
    const next = await api.list({ page: { limit: 200, cursor: pageInfo.nextCursor } });
    for (const { agent } of next.entries) list.set(agent.id, agent);
    pageInfo = next.pageInfo;
  }
  return list;
}

// One agent list for the host, including while no screen is open.
export function agentWatch() {
  const officers = new Officers();
  const parents = new ParentStops();
  const heard = new Set<() => void>();
  let found = new Map<string, Seen>();
  let snapshot: Omit<StopSnapshot, 'rows'> & { rows: ReturnType<ParentStops['read']> } = { rows: [], running: [] };
  let api: Agents;
  let ready = false;
  let readable = false;
  let closed = false;
  let release: (() => Promise<void>) | undefined;
  let reading: Set<string> | undefined;

  // The final check before a notice can see an archive before the subscription does.
  const archive = (agent: Seen) => {
    const seen = found.get(agent.id);
    if (!seen || Date.parse(seen.updatedAt) > Date.parse(agent.updatedAt)) return;
    found.set(agent.id, agent);
    reading?.add(agent.id);
  };
  const publish = (archived?: Seen) => {
    if (closed) return;
    if (archived) archive(archived);
    const all = [...found.values()].filter(row => !row.archivedAt);
    const rows = parents.read(found, api, publish, ready, readable ? officers : undefined);
    const running = all.filter(row => row.status === 'running').map(row => row.id);
    const stand = ready ? short(all.map(asRead).sort().join()) : undefined;
    const messages = Object.fromEntries(
      all.flatMap(row => (row.lastUserMessageAt ? [[row.id, row.lastUserMessageAt]] : [])),
    );
    const next = { rows, running, stand, ...(Object.keys(messages).length && { messages }) };
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
    snapshot = next;
    for (const tell of heard) tell();
  };

  const merge = (list: Map<string, Seen>, changes: Set<string>) => {
    for (const id of changes) {
      const agent = found.get(id);
      if (agent) list.set(id, agent);
      else list.delete(id);
    }
    found = list;
  };
  // An update received between pages is newer than the list.
  const read = async () => {
    if (reading || closed) return;
    const changes = new Set<string>();
    reading = changes;
    try {
      const page = { limit: 200 };
      const first = await api.list(release ? { page } : { page, subscribe: {} });
      const sub = first.subscription;
      if (sub) {
        if (closed) return await sub.release();
        release = () => sub.release();
      }
      const list = await pages(api, first);
      merge(list, changes);
      ready = true;
      readable = true;
      publish();
    } catch (error) {
      readable = false;
      publish();
      throw error;
    } finally {
      reading = undefined;
    }
  };
  return {
    scope(workspace: string, root: string) {
      if (officers.scope(workspace, root) && api) publish();
    },
    records(root: string, work?: Work) {
      officers.update(root, work);
      if (api) publish();
    },
    turn(id: string, status: TurnStatus, error?: string) {
      parents.turn(id, status, error);
      if (status === 'canceled') return;
      const row = found.get(id);
      if (status !== 'error' && row?.status === 'error') {
        found.set(id, { ...row, status });
        reading?.add(id);
      }
      publish();
    },
    permission(id: string, request: string, open: boolean) {
      parents.permission(id, request, open);
      publish();
    },
    parentOf: (id: string) => found.get(id)?.labels?.['paseo.parent-agent-id'],
    snapshot: () => snapshot,
    now: () => snapshot.rows,
    isRunning: (id: string) => snapshot.running.includes(id),
    stand: () => snapshot.stand,
    hear: (tell: () => void) => {
      heard.add(tell);
      return () => heard.delete(tell);
    },
    start: (agents: Agents) => {
      api = agents;
      const stop = agents.subscribe(change => {
        const id = change.kind === 'remove' ? change.agentId : change.agent.id;
        reading?.add(id);
        if (change.kind === 'remove') found.delete(id);
        else found.set(id, change.agent);
        publish();
      });
      const look = () => void read().catch(() => console.warn('The agents could not be read'));
      const timer = setInterval(look, 60_000);
      look();
      return () => {
        closed = true;
        stop();
        clearInterval(timer);
        parents.close();
        void release?.().catch(() => {});
      };
    },
  };
}

function publicRow({ detail, command, parent, ...row }: Stopped): Stopped {
  if (!parent) return row;
  const { detail: request, command: shell, ...rest } = parent;
  return { ...row, parent: rest };
}

async function mayRead(agents: Agents, id: string) {
  try {
    return !!(await agents.ref(id).refresh());
  } catch {
    return false;
  }
}

function subscribe(
  watch: ReturnType<typeof agentWatch>,
  agents: Agents,
  signal: AbortSignal,
  push: (value: StopSnapshot) => Promise<unknown>,
) {
  const checks = new Map<string, { allowed: boolean }>();
  const tell = () => {
    if (signal.aborted) return;
    const snapshot = watch.snapshot();
    const active = new Set<string>();
    const rows = snapshot.rows.map(({ key, ...row }) => {
      const stop = JSON.stringify([row.workspaceId, key, row.since]);
      active.add(stop);
      const known = checks.get(stop);
      if (known) return known.allowed ? row : publicRow(row);
      const check = { allowed: false };
      checks.set(stop, check);
      void mayRead(agents, row.id).then(allowed => {
        if (!allowed || checks.get(stop) !== check) return;
        check.allowed = true;
        tell();
      });
      return publicRow(row);
    });
    for (const key of checks.keys()) if (!active.has(key)) checks.delete(key);
    void push({ ...snapshot, rows }).catch(() => {});
  };
  const off = watch.hear(tell);
  signal.addEventListener('abort', off, { once: true });
  tell();
}

// Hooks supply the host session even without a connected client. Closing a pane removes only its listener.
export function watchStops(server: PluginServerContext, senders: Senders) {
  const watch = agentWatch();
  let stop: (() => void) | undefined;
  const start = (paseo: Paseo) => {
    stop ??= watch.start(background(server, paseo).agents);
  };
  const hooks = [
    server.addHook?.('agent.permission.before', async ({ agent, request }, { paseo }) => {
      watch.permission(agent.id, request.id, true);
      start(paseo);
    }),
    server.addHook?.('agent.permission.after', async ({ agent, requestId }) => {
      watch.permission(agent.id, requestId, false);
    }),
    server.addHook?.('agent.turn.before', async ({ agent }) => watch.turn(agent.id, 'running')),
    server.addHook?.('agent.turn.after', async ({ agent, outcome }, { paseo }) => {
      if (outcome.kind === 'failed') watch.turn(agent.id, 'error', outcome.error.message);
      if (outcome.kind === 'completed') watch.turn(agent.id, 'idle');
      if (outcome.kind === 'canceled') watch.turn(agent.id, 'canceled');
      start(paseo);
    }),
  ];
  server.handle(stopUpdates, (_, context) => {
    senders.listen(context);
    const { paseo, signal, push } = context;
    start(paseo);
    subscribe(watch, paseo.agents, signal, push);
  });
  return {
    parentOf: watch.parentOf,
    scope: watch.scope,
    records: watch.records,
    close() {
      for (const off of hooks) off?.();
      stop?.();
    },
  };
}
