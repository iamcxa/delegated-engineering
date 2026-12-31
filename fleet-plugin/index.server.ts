import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { readProgress } from './server/progress.ts';
import { inventory, type Row } from './shared/inventory.ts';
import { isHis, permissionIsHis, standingOf } from './shared/standing.ts';

type Paseo = PluginHandlerContext['paseo'];
type Page<T> = { entries: readonly T[]; pageInfo?: { hasMore: boolean; nextCursor?: string | null } };
type Machine = Pick<Row, 'serverId' | 'machine' | 'remote'>;

async function allPages<T>(list: (cursor?: string) => Promise<Page<T>>) {
  const entries: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await list(cursor);
    entries.push(...page.entries);
    if (!page.pageInfo?.hasMore) break;
    cursor = page.pageInfo.nextCursor ?? undefined;
    if (!cursor || seen.has(cursor)) throw new Error('Invalid Paseo page cursor');
    seen.add(cursor);
  } while (cursor);
  return entries;
}

export async function readMachine(api: Paseo, machine: Machine, now = Date.now()): Promise<{ rows: Row[]; unread: string[] }> {
  const [workspaces, agents] = await Promise.allSettled([
    allPages(cursor => api.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
    allPages(cursor => api.agents.list({
      includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor },
    })),
  ]);
  if (workspaces.status === 'rejected') return { rows: [], unread: [machine.machine] };
  const open = new Map(workspaces.value.filter(ws => !ws.archivingAt).map(ws => [ws.id, ws]));
  const progress = machine.remote ? undefined : await readProgress(new Set(open.keys()));
  const unread = [];
  if (agents.status === 'rejected') unread.push(machine.machine + '的代理');
  if (progress?.unread) unread.push('這台機器的 Progress');

  const permits = new Map<string, { agentId: string; title: string | null; since: string | null }>();
  const errors = new Map<string, string>();
  if (agents.status === 'fulfilled') {
    const byId = new Map(agents.value.map(({ agent }) => [agent.id, agent]));
    for (const { agent } of agents.value) {
      if (!agent.workspaceId || !open.has(agent.workspaceId) || agent.archivedAt || agent.internal) continue;
      if (agent.lastError) {
        const current = errors.get(agent.workspaceId);
        if (!current || current < agent.updatedAt) errors.set(agent.workspaceId, agent.updatedAt);
      }
      if (agent.status === 'closed' || !agent.pendingPermissions?.length) continue;
      const parentId = agent.labels?.['paseo.parent-agent-id'];
      const parent = parentId ? byId.get(parentId) : undefined;
      const liveParent = parent && !parent.archivedAt && parent.status !== 'closed' ? parent.id : undefined;
      const since = (agent.attentionReason === 'permission' ? agent.attentionTimestamp : null) ?? agent.updatedAt;
      if (!permissionIsHis(liveParent, since, now)) continue;
      const current = permits.get(agent.workspaceId);
      if (current && (current.since ?? '') <= (since ?? '')) continue;
      permits.set(agent.workspaceId, { agentId: agent.id, title: agent.title, since });
    }
  }

  const rows: Row[] = [];
  for (const ws of open.values()) {
    const base = {
      ...machine, workspaceId: ws.id, workspace: ws.title || ws.name,
      project: ws.projectCustomName || ws.projectDisplayName || null,
    };
    const question = progress?.questions.get(ws.id);
    const permit = permits.get(ws.id);
    const errorTime = errors.get(ws.id);
    if (question && isHis(standingOf({ waits: true }, { reach: 'open' }))) {
      rows.push({ ...base, ...question, target: { kind: 'progress' } });
    } else if (permit) {
      rows.push({ ...base, title: permit.title, since: permit.since, target: { kind: 'permission', agentId: permit.agentId } });
    } else if (ws.status === 'failed' || errorTime) {
      const since = (ws.status === 'failed' ? ws.statusEnteredAt : null) ?? errorTime ?? null;
      rows.push({ ...base, title: null, since, target: { kind: 'stuck' } });
    }
  }
  return { rows, unread };
}

export default function contribute(server: PluginServerContext) {
  server.handle(inventory, async (_, { paseo }) => {
    const local = readMachine(paseo, { serverId: server.host.id, machine: '這台機器', remote: false });
    const connected = (async () => {
      const directory = await paseo.hosts.list().catch(() => null);
      if (!directory) return [{ rows: [], unread: ['機器清單'] }];
      const seen = new Set([server.host.id]);
      return Promise.all(directory.hosts.map(async host => {
        const machine = host.label || host.serverId || '未命名機器';
        if (host.status !== 'online' || !host.serverId) return { rows: [], unread: [machine] };
        if (seen.has(host.serverId)) return { rows: [], unread: [] };
        seen.add(host.serverId);
        try {
          const remote = await paseo.hosts.client(host.serverId);
          try {
            return await readMachine(remote, { serverId: host.serverId, machine, remote: true });
          } finally {
            await remote.dispose();
          }
        } catch {
          return { rows: [], unread: [machine] };
        }
      }));
    })();
    const [here, others] = await Promise.all([local, connected]);
    const results = [here, ...others];
    return { rows: results.flatMap(result => result.rows), unread: results.flatMap(result => result.unread) };
  });
  return () => {};
}
