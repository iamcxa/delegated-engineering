import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { readProgress } from './server/progress.ts';
import { github } from './shared/github.ts';
import { inventory, machines, projects } from './shared/inventory.ts';
import { GitHubReader } from './server/github.ts';
import { allPages, buildRows, type Machine, type MachineRead } from './shared/build-rows.ts';

type Paseo = PluginHandlerContext['paseo'];
const unreadMachine = (machine: string): MachineRead => ({ rows: [], workspaces: [], unread: [machine], events: [] });

export async function readMachine(api: Paseo, machine: Machine, now = Date.now()): Promise<MachineRead> {
  const [workspaces, agents] = await Promise.allSettled([
    allPages(cursor => api.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
    allPages(cursor => api.agents.list({
      includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor },
    })),
  ]);
  if (workspaces.status === 'rejected') return unreadMachine(machine.machine);
  const open = new Set(workspaces.value.filter(ws => !ws.archivingAt).map(ws => ws.id));
  const progress = machine.remote ? undefined : await readProgress(open);
  return buildRows(machine, workspaces.value, agents.status === 'fulfilled' ? agents.value : null, progress, now);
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
