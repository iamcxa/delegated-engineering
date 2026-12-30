import { useSyncExternalStore } from 'react';
import { useWorkspace, useWorkspaces, type PluginClientContext } from '@getpaseo/plugin/client';

type Agents = PluginClientContext['paseo']['agents'];
type Agent = Awaited<ReturnType<Agents['list']>>['entries'][number]['agent'];
// An agent that cannot go on until he goes to its conversation: it waits for his permission, or an error ended it.
// Paseo says no more than that, and since when.
export type Stopped = {
  id: string;
  workspaceId: string;
  name: string | null;
  why: 'permission' | 'error';
  since: string;
};
type Seen = Pick<
  Agent,
  'id' | 'workspaceId' | 'title' | 'status' | 'updatedAt' | 'archivedAt' | 'pendingPermissions' | 'labels'
>;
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

function asStopped(agent: Seen, before?: Stopped): Stopped | undefined {
  const why = agent.pendingPermissions.length ? 'permission' : agent.status === 'error' ? 'error' : undefined;
  if (!why || !agent.workspaceId || agent.archivedAt) return undefined;
  const since = before?.why === why ? before.since : agent.updatedAt;
  return { id: agent.id, workspaceId: agent.workspaceId, name: agent.title ?? null, why, since };
}

// What Paseo says of every agent, for as long as the plugin runs: it tells each change, and the whole list is read again
// now and then, because a change may be missed while the computer sleeps.
const again = 60_000;
export function agentWatch() {
  let now: Stopped[] = [];
  let running = new Set<string>();
  let there: Map<string, string> | undefined;
  const heard = new Set<() => void>();
  // What each read that is under way was told meanwhile; its pages may be older than that.
  const reading = new Set<Map<string, Seen | undefined>>();
  const put = (next: Stopped[]) => {
    if (JSON.stringify(next) === JSON.stringify(now)) return;
    now = next;
    for (const tell of heard) tell();
  };
  const stoppedOf = (agent: Seen) => {
    const row = asStopped(
      agent,
      now.find(({ id }) => id === agent.id),
    );
    return row ? [row] : [];
  };
  const isRunning = ({ status, archivedAt }: Seen) => status === 'running' && !archivedAt;
  const all = (agents: Seen[]) => {
    running = new Set(agents.filter(isRunning).map(({ id }) => id));
    there = new Map(agents.filter(({ archivedAt }) => !archivedAt).map(agent => [agent.id, asRead(agent)]));
    put(agents.flatMap(stoppedOf));
  };
  const one = (id: string, agent?: Seen) => {
    for (const told of reading) told.set(id, agent);
    if (agent && isRunning(agent)) running.add(id);
    else running.delete(id);
    if (agent && !agent.archivedAt) there?.set(id, asRead(agent));
    else there?.delete(id);
    const at = now.findIndex(row => row.id === id);
    const row = agent ? stoppedOf(agent) : [];
    put(at < 0 ? [...now, ...row] : [...now.slice(0, at), ...row, ...now.slice(at + 1)]);
  };
  const read = async (agents: Agents) => {
    const told = new Map<string, Seen | undefined>();
    reading.add(told);
    try {
      const first = await agents.list({ subscribe: {} });
      const found = new Map<string, Seen | undefined>(first.entries.map(({ agent }) => [agent.id, agent]));
      for (let { pageInfo } = first; pageInfo.hasMore && pageInfo.nextCursor; ) {
        const next = await agents.list({ page: { limit: 200, cursor: pageInfo.nextCursor } });
        for (const { agent } of next.entries) found.set(agent.id, agent);
        pageInfo = next.pageInfo;
      }
      for (const [id, agent] of told) found.set(id, agent);
      all([...found.values()].flatMap(agent => agent ?? []));
    } finally {
      reading.delete(told);
    }
  };
  return {
    now: () => now,
    isRunning: (id: string) => running.has(id),
    // How the open agents stand; undefined before Paseo listed them.
    stand: () => there && short([...there.values()].sort().join()),
    hear: (tell: () => void) => {
      heard.add(tell);
      return () => heard.delete(tell);
    },
    start: (agents: Agents) => {
      const stop = agents.subscribe(update =>
        update.kind === 'remove' ? one(update.agentId) : one(update.agent.id, update.agent),
      );
      const look = () => void read(agents).catch(error => console.warn('The agents could not be read', error));
      const timer = setInterval(look, again);
      look();
      return () => {
        stop();
        clearInterval(timer);
      };
    },
  };
}
export const watch = agentWatch();

// Those of the project of this workspace.
export function useStopped(workspaceId: string) {
  const rows = useSyncExternalStore(watch.hear, watch.now, watch.now);
  const project = useWorkspace(workspaceId, workspace => workspace.projectId);
  const near = new Set(useWorkspaces({ where: ({ projectId }) => projectId === project }).map(({ id }) => id));
  return rows.filter(row => near.has(row.workspaceId));
}
