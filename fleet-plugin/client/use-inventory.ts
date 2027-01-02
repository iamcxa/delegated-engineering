import { useEffect, useRef } from 'react';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import { getPaseoClient, useHosts, useRpc } from '@getpaseo/plugin/client';
import { allPages, buildRows, type Machine } from '../shared/build-rows.ts';
import { inventory, projects } from '../shared/inventory.ts';

const interval = 30_000;
const hostTimeout = 5_000;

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
    refetchInterval: interval, retry: false,
  }, cache);
  const localCatalog = useQuery({
    queryKey: ['projects', host, 'local'],
    queryFn: () => readProjects({ scope: 'local' }), refetchInterval: 120_000, retry: false,
  }, cache);
  const lastDisconnected = useRef(new Map<string, number>());
  useEffect(() => {
    for (const item of directory) {
      if (item.status !== 'online') lastDisconnected.current.set(item.serverId, Date.now());
    }
  }, [directory]);
  const remotes = useQueries({ queries: others.map(item => ({
    queryKey: ['inventory', item.serverId, 'far'],
    enabled: !local.isPending && item.status === 'online',
    queryFn: () => withinHostTimeout(async () => {
      const client = getPaseoClient(item.serverId);
      const [workspaces, agents] = await Promise.all([
        allPages(cursor => client.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
        allPages(cursor => client.agents.list({ includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor } })),
      ]);
      return buildRows({ serverId: item.serverId, machine: item.label, remote: true }, workspaces, agents);
    }),
    refetchInterval: interval, retry: false,
  })) }, cache);
  const catalogs = useQueries({ queries: others.map(item => ({
    queryKey: ['projects', item.serverId, 'far'],
    enabled: !local.isPending && item.status === 'online',
    queryFn: () => withinHostTimeout(async () => {
      const { projects } = await getPaseoClient(item.serverId).projects.list();
      return { projects: projects.map(project => ({
        serverId: item.serverId, projectId: project.projectId,
        name: project.projectCustomName || project.projectDisplayName, git: project.projectKind === 'git',
      })), unread: [] as string[] };
    }),
    refetchInterval: 120_000, retry: false,
  })) }, cache);
  const sources = [
    { machine: localMachine, online: true, query: local, catalog: localCatalog },
    ...others.map((item, index) => ({
      machine: { serverId: item.serverId, machine: item.label, remote: true } satisfies Machine,
      online: item.status === 'online', query: remotes[index], catalog: catalogs[index],
    })),
  ].filter(source => !local.isPending || !source.machine.remote);
  const readings = sources.map(({ machine, online, query, catalog }) => {
    const readAt = query.dataUpdatedAt || null;
    const waitingForReconnect = machine.remote && readAt !== null && readAt <= (lastDisconnected.current.get(machine.serverId) ?? 0);
    const current = online && !query.isError && !waitingForReconnect ? query.data : undefined;
    const pending = online && !query.isError && (!query.data || waitingForReconnect);
    return {
      ...machine, current, pending, readAt, unavailable: !current && !pending,
      old: current ? undefined : query.data,
      projectsPending: online && !catalog.isError && !catalog.data,
      projectsUnread: current ? catalog.isError ? [machine.machine] : catalog.data?.unread ?? [] : [],
      projects: catalog.data?.projects ?? [],
    };
  });
  const remotePending = readings.some(read => read.remote && (read.pending || read.projectsPending));
  return {
    readings,
    data: readings.flatMap(read => read.current ?? []),
    unread: readings.flatMap(read => read.unavailable ? [read.machine] : read.current?.unread ?? []),
    projectsUnread: readings.flatMap(read => read.projectsUnread),
    remotePending,
    remoteReadsPending: remotePending,
    local: readings[0].current,
    localError: local.isError,
    pending: readings.some(read => read.pending),
    projectsPending: readings.some(read => read.projectsPending),
    projects: readings.flatMap(read => read.current || read.old ? read.projects : []),
    localPending: local.isPending,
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
