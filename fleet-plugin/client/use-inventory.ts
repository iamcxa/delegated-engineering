import { useQueries, useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { inventory, machines, projects } from '../shared/inventory.ts';

export function useInventory(host: string) {
  const readInventory = useRpc(inventory);
  const readMachines = useRpc(machines);
  const readProjects = useRpc(projects);
  const directory = useQuery({
    queryKey: ['fleet', 'machines', host], queryFn: () => readMachines({}), refetchInterval: 30_000, retry: false,
  });
  const sources = [{ serverId: host, machine: '這台機器' }, ...(directory.data?.hosts ?? [])];
  const scopeOf = (serverId: string) => serverId === host
    ? { scope: 'local' as const } : { scope: 'connected' as const, serverId };
  const inventories = useQueries({ queries: sources.map(({ serverId }) => ({
    queryKey: ['fleet', 'inventory', host, serverId], queryFn: () => readInventory(scopeOf(serverId)),
    refetchInterval: 30_000, retry: false,
  })) });
  const catalogs = useQueries({ queries: sources.map(({ serverId }) => ({
    queryKey: ['fleet', 'projects', host, serverId], queryFn: () => readProjects(scopeOf(serverId)),
    refetchInterval: 120_000, retry: false,
  })) });
  const local = inventories[0];
  const shown = local.isPending ? [local] : inventories;
  const data = shown.flatMap(query => query.data ?? []);
  const unread = [
    ...(directory.data?.unread ?? []), ...(directory.isError ? ['機器清單'] : []),
    ...shown.flatMap((query, i) => query.isError ? [sources[i].machine] : query.data?.unread ?? []),
  ];
  const projectsUnread = catalogs.flatMap((query, i) => query.isError ? [sources[i].machine] : query.data?.unread ?? []);
  const remotePending = directory.isPending || inventories.slice(1).some(query => query.isPending);

  return {
    data, unread, projectsUnread, remotePending, local: local.data, localError: local.isError,
    remoteReadsPending: inventories.slice(1).some(query => query.isPending) || catalogs.slice(1).some(query => query.isPending),
    pending: local.isPending || remotePending,
    projectsPending: catalogs.some(query => query.isPending),
    projects: catalogs.flatMap(query => query.data?.projects ?? []),
    localPending: local.isPending,
    refresh: () => {
      void directory.refetch({ cancelRefetch: false });
      for (const query of [...inventories, ...catalogs]) void query.refetch({ cancelRefetch: false });
    },
  };
}
