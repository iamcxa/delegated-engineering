import { useEffect, useRef } from 'react';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import { getPaseoClient, useHosts, useRpc } from '@getpaseo/plugin/client';
import { allPages, buildRows, type Machine } from '../shared/build-rows.ts';
import { inventory, projects } from '../shared/inventory.ts';
import { hostReading } from './reading-state.ts';

const interval = 30_000;
const hostTimeout = 5_000;
const readOptions = { retry: false, refetchOnMount: 'always' } as const;

async function withinHostTimeout<T>(read: () => Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Host read timed out')), hostTimeout); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function useInventory(host: string, cache: QueryClient) {
  const directory = useHosts();
  const readInventory = useRpc(inventory);
  const readProjects = useRpc(projects);
  const localMachine = { serverId: host, machine: '這台機器', remote: false };
  const others = [...new Map(directory.filter(item => item.serverId !== host)
    .map(item => [item.serverId, item])).values()];
  const local = useQuery({
    queryKey: ['inventory', host, 'local'],
    queryFn: async () => {
      const result = await readInventory({ scope: 'local' });
      if (result.unread.includes(localMachine.machine)) throw new Error('Local workspace read failed');
      return result;
    },
    refetchInterval: interval, ...readOptions,
  }, cache);
  const localCatalog = useQuery({
    queryKey: ['projects', host, 'local'],
    queryFn: () => readProjects({ scope: 'local' }), refetchInterval: 120_000, ...readOptions,
  }, cache);
  const lastDisconnected = useRef(new Map<string, number>());
  const seenHosts = useRef(new Set<string>());
  const localPending = hostReading('online', local).pending;
  useEffect(() => {
    const now = Date.now();
    const present = new Set(directory.map(item => item.serverId));
    for (const id of seenHosts.current) {
      if (!present.has(id)) lastDisconnected.current.set(id, now);
    }
    for (const item of directory) {
      if (item.status !== 'online') lastDisconnected.current.set(item.serverId, now);
    }
    seenHosts.current = present;
  }, [directory]);
  const remotes = useQueries({ queries: others.map(item => ({
    queryKey: ['inventory', item.serverId, 'far'],
    enabled: !localPending && item.status === 'online',
    queryFn: ({ signal }: { signal: AbortSignal }) => withinHostTimeout(async () => {
      const client = getPaseoClient(item.serverId);
      const [workspaces, agents] = await Promise.all([
        allPages(cursor => client.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
        allPages(cursor => client.agents.list({ includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor } })),
      ]);
      if (signal.aborted) throw new Error('Host read cancelled');
      return buildRows({ serverId: item.serverId, machine: item.label, remote: true }, workspaces, agents);
    }),
    refetchInterval: interval, ...readOptions,
  })) }, cache);
  const catalogs = useQueries({ queries: others.map(item => ({
    queryKey: ['projects', item.serverId, 'far'],
    enabled: !localPending && item.status === 'online',
    queryFn: ({ signal }: { signal: AbortSignal }) => withinHostTimeout(async () => {
      const { projects } = await getPaseoClient(item.serverId).projects.list();
      if (signal.aborted) throw new Error('Project read cancelled');
      return { projects: projects.map(project => ({
        serverId: item.serverId, projectId: project.projectId,
        name: project.projectCustomName || project.projectDisplayName, git: project.projectKind === 'git',
      })), unread: [] as string[] };
    }),
    refetchInterval: 120_000, ...readOptions,
  })) }, cache);
  const sources = [
    { machine: localMachine, status: 'online' as const, query: local, catalog: localCatalog },
    ...others.map((item, index) => ({
      machine: { serverId: item.serverId, machine: item.label, remote: true } satisfies Machine,
      status: item.status, query: remotes[index], catalog: catalogs[index],
    })),
  ];
  const readings = sources.map(({ machine, status, query, catalog }) => {
    const disconnectedAt = machine.remote ? lastDisconnected.current.get(machine.serverId) : undefined;
    const reading = hostReading(status, query, disconnectedAt);
    const projectReading = hostReading(status, catalog, disconnectedAt);
    return {
      ...machine, ...reading,
      projectsPending: status === 'online' && !reading.unavailable && projectReading.pending,
      projectsUnread: reading.current ? catalog.isError ? [machine.machine] : projectReading.current?.unread ?? [] : [],
      projects: (reading.current ? projectReading.current : projectReading.old ?? projectReading.current)?.projects ?? [],
    };
  });
  const remotePending = readings.some(read => read.remote && (read.pending || read.projectsPending));
  return {
    readings,
    data: readings.flatMap(read => read.current ?? []),
    unread: readings.flatMap(read => read.current?.unread ?? []),
    projectsUnread: readings.flatMap(read => read.projectsUnread),
    remotePending,
    remoteReadsPending: remotePending,
    local: readings[0].current,
    localError: local.isError,
    pending: readings.some(read => read.pending),
    projectsPending: readings.some(read => read.projectsPending),
    projects: readings.flatMap(read => read.current || read.old ? read.projects : []),
    localPending,
    refresh: () => {
      void local.refetch({ cancelRefetch: false });
      void localCatalog.refetch({ cancelRefetch: false });
      others.forEach((item, index) => {
        if (item.status !== 'online') return;
        void remotes[index].refetch({ cancelRefetch: false });
        void catalogs[index].refetch({ cancelRefetch: false });
      });
    },
  };
}
