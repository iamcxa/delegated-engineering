import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { readProgress } from './server/progress.ts';
import { github, githubRepository } from './shared/github.ts';
import { inventory, machines, projects, type AnswerSummary, type Row, type Workspace } from './shared/inventory.ts';
import { isHis, permissionIsHis, standingOf } from './shared/standing.ts';
import { GitHubReader } from './server/github.ts';
import { inTimeline, type FleetEvent } from './shared/events.ts';

type Paseo = PluginHandlerContext['paseo'];
type Page<T> = { entries: readonly T[]; pageInfo?: { hasMore: boolean; nextCursor?: string | null } };
type Machine = Pick<Row, 'serverId' | 'machine' | 'remote'>;
type MachineRead = {
  rows: Row[]; workspaces: Workspace[]; unread: string[]; events: FleetEvent[];
  answers?: AnswerSummary | null; answersUnread?: boolean; progressUnread?: boolean;
};
const unreadMachine = (machine: string): MachineRead => ({ rows: [], workspaces: [], unread: [machine], events: [] });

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

export async function readMachine(api: Paseo, machine: Machine, now = Date.now()): Promise<MachineRead> {
  const [workspaces, agents] = await Promise.allSettled([
    allPages(cursor => api.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
    allPages(cursor => api.agents.list({
      includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor },
    })),
  ]);
  if (workspaces.status === 'rejected') return unreadMachine(machine.machine);
  const open = new Map(workspaces.value.filter(ws => !ws.archivingAt).map(ws => [ws.id, ws]));
  const progress = machine.remote ? undefined : await readProgress(new Set(open.keys()));
  const progressUnread = Boolean(progress?.unread) || (machine.remote && open.size > 0);
  const stateIncomplete = progressUnread || agents.status === 'rejected';
  const unread = [];
  if (agents.status === 'rejected') unread.push(machine.machine + '的代理');
  if (progress?.unread) unread.push('這台機器的 Progress');

  const permits = new Map<string, { agentId: string; title: string | null; since: string | null }>();
  const errors = new Map<string, { since: string | null; reason: string }>();
  const eventClock = new Date(now);
  const events: FleetEvent[] = [];
  const location = (workspace: NonNullable<ReturnType<typeof open.get>>) => ({
    workspaceId: workspace.id, serverId: machine.serverId,
    project: workspace.projectCustomName || workspace.projectDisplayName || undefined,
    workspace: workspace.title || workspace.name,
    machine: machine.remote ? machine.machine : undefined,
  });
  for (const { workspaceId, ...event } of progress?.events ?? []) {
    const workspace = open.get(workspaceId);
    if (workspace) events.push({ ...event, ...location(workspace) });
  }
  if (agents.status === 'fulfilled') {
    const byId = new Map(agents.value.map(({ agent }) => [agent.id, agent]));
    for (const { agent } of agents.value) {
      if (!agent.workspaceId || agent.archivedAt || agent.internal) continue;
      const workspace = open.get(agent.workspaceId);
      if (!workspace) continue;
      const parentId = agent.labels?.['paseo.parent-agent-id'];
      const at = agent.attentionTimestamp;
      if (!parentId && agent.status !== 'closed' && agent.attentionReason === 'finished' && at && inTimeline(at, eventClock)) {
        events.push({ ...location(workspace), id: machine.serverId + '/' + agent.id + '/' + at,
          at, title: agent.title || (workspace.title || workspace.name), kind: 'finished', unread: agent.requiresAttention });
      }
      if (agent.lastError) {
        const updated = Date.parse(agent.updatedAt);
        const current = errors.get(agent.workspaceId);
        const firstLine = agent.lastError.split(/\r\n?|\n/, 1)[0].trim();
        const reason = firstLine ? '代理停在錯誤：' + firstLine : '代理停在錯誤';
        // Viewing clears attention while leaving the errored agent's updatedAt intact.
        if (Number.isFinite(updated) && updated <= now) {
          if (!current?.since || updated > Date.parse(current.since)) errors.set(agent.workspaceId, { since: agent.updatedAt, reason });
        } else if (current === undefined) {
          errors.set(agent.workspaceId, { since: null, reason });
        }
      }
      if (agent.status === 'closed' || !agent.pendingPermissions?.length) continue;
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
  const spaces: Workspace[] = [];
  for (const ws of open.values()) {
    const base = {
      ...machine, workspaceId: ws.id, workspace: ws.title || ws.name,
      project: ws.projectCustomName || ws.projectDisplayName || null,
    };
    const question = progress?.questions.get(ws.id);
    const permit = permits.get(ws.id);
    const error = errors.get(ws.id);
    const setupFailed = ws.setupStatus === 'failed';
    let state: Workspace['state'];
    if (question && isHis(standingOf({ waits: true }, { reach: 'open' }))) {
      state = 'waiting';
      rows.push({ ...base, ...question, target: { kind: 'progress' } });
    } else if (permit) {
      state = 'waiting';
      rows.push({ ...base, title: permit.title, since: permit.since, target: { kind: 'permission', agentId: permit.agentId } });
    } else if (setupFailed || error || ws.status === 'failed') {
      state = 'stuck';
      rows.push({ ...base, title: null, since: setupFailed ? null : error?.since ?? null,
        target: { kind: 'stuck', reason: setupFailed ? '工作區建立失敗' : error?.reason ?? null } });
    } else {
      state = stateIncomplete ? null : ['running', 'waiting', 'needs_input'].includes(ws.status) ? 'running' : 'parked';
    }
    const checkoutRemote = ws.project?.checkout.remoteUrl;
    const runtimeRemote = ws.gitRuntime?.remoteUrl;
    const remote = runtimeRemote ?? checkoutRemote;
    spaces.push({ ...base, state, projectId: ws.projectId, repository: githubRepository(remote),
      repositoryUnread: ws.projectKind === 'git' && runtimeRemote === undefined && checkoutRemote === undefined,
      stateIncomplete: state !== 'waiting' && stateIncomplete });
  }
  return { rows, workspaces: spaces, unread, events, answers: progress?.answers, answersUnread: progress?.unread, progressUnread };
}

async function readMachines(paseo: Paseo, localId: string) {
  const hosts = new Map<string, Machine>();
  const labels = new Map<string, string>();
  const unread: string[] = [];
  const directory = await paseo.hosts.list().catch(() => null);
  if (!directory) return { hosts: [], unread: ['機器清單'], labels };
  for (const host of directory.hosts) {
    const machine = host.label || host.serverId || '未命名機器';
    if (host.serverId === localId) continue;
    if (host.serverId) labels.set(host.serverId, machine);
    if (host.status === 'online' && host.serverId) {
      hosts.set(host.serverId, { serverId: host.serverId, machine, remote: true });
    } else unread.push(machine);
  }
  return { hosts: [...hosts.values()], unread, labels };
}

async function acrossMachines<T>(paseo: Paseo, localId: string, read: (api: Paseo, machine: Machine) => Promise<T>,
  unread: (machine: string) => T, scope: 'all' | 'local' | 'connected' = 'all', serverId?: string) {
  const local = scope === 'connected' ? [] : [
    read(paseo, { serverId: localId, machine: '這台機器', remote: false }).catch(() => unread('這台機器')),
  ];
  if (scope === 'local') return Promise.all(local);
  const connected = (async () => {
    const directory = await readMachines(paseo, localId);
    const hosts = serverId ? directory.hosts.filter(host => host.serverId === serverId) : directory.hosts;
    if (serverId && !hosts.length) return [unread(directory.labels.get(serverId) ?? serverId)];
    const reads = await Promise.all(hosts.map(async host => {
      try {
        const remote = await paseo.hosts.client(host.serverId);
        try {
          return await read(remote, host);
        } finally {
          await remote.dispose();
        }
      } catch {
        return unread(host.machine);
      }
    }));
    return serverId ? reads : [...reads, ...directory.unread.map(unread)];
  })();
  const [here, others] = await Promise.all([Promise.all(local), connected]);
  return [...here, ...others];
}

export default function contribute(server: PluginServerContext) {
  const githubReader = new GitHubReader();
  server.handle(github, ({ repository, force }) => githubReader.get(repository, force));
  server.handle(machines, async (_, { paseo }) => {
    const { hosts, unread } = await readMachines(paseo, server.host.id);
    return { hosts, unread };
  });
  server.handle(inventory, async ({ scope, serverId }, { paseo }) => {
    const results = await acrossMachines(paseo, server.host.id, readMachine, unreadMachine, scope, serverId);
    return {
      rows: results.flatMap(result => result.rows),
      workspaces: results.flatMap(result => result.workspaces),
      unread: results.flatMap(result => result.unread),
      answers: results[0]?.answers ?? null,
      answersUnread: results[0]?.answersUnread ?? true,
      progressUnread: results.some(result => result.progressUnread),
      events: results.flatMap(result => result.events),
    };
  });
  server.handle(projects, async ({ scope, serverId }, { paseo }) => {
    const results = await acrossMachines(paseo, server.host.id, async (api, host) => ({
      projects: (await api.projects.list()).projects.map(project => ({
        serverId: host.serverId, projectId: project.projectId,
        name: project.projectCustomName || project.projectDisplayName, git: project.projectKind === 'git',
      })),
      unread: [] as string[],
    }), machine => ({ projects: [], unread: [machine] }), scope, serverId);
    return { projects: results.flatMap(result => result.projects), unread: results.flatMap(result => result.unread) };
  });
  return () => {};
}
