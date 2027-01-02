import { QueryClient } from '@tanstack/react-query';
import type { getPaseoClient, PluginHostSummary } from '@getpaseo/plugin/client';
import { allPages, buildRows, type Machine } from '../shared/build-rows.ts';

export function createReadingCache() {
  // Old readings belong to this Fleet installation, even while its screen has no observers.
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
}

type ReadQuery<T> = {
  data: T | undefined;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  isError: boolean;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
};

export function hostReading<T>(status: PluginHostSummary['status'], query: ReadQuery<T>, lastDisconnected = 0) {
  const canRead = status === 'online' && !query.isError;
  const fresh = query.isFetchedAfterMount && query.dataUpdatedAt > lastDisconnected;
  const current = canRead && fresh ? query.data : undefined;
  const lastFailure = Math.max(lastDisconnected, query.errorUpdatedAt);
  const failed = lastFailure > 0 && lastFailure >= query.dataUpdatedAt;
  const pending = status === 'online' && query.isFetching && current === undefined && !query.isError && !failed;
  return {
    current, pending, unavailable: current === undefined && (status !== 'online' || query.isError || failed),
    old: current === undefined ? query.data : undefined,
    readAt: query.dataUpdatedAt || null,
  };
}

export function unreadReading(reading: {
  machine: string; remote: boolean; unavailable: boolean; old: unknown; current?: { unread: string[] };
}) {
  if (reading.unavailable && (!reading.remote || reading.old === undefined)) return [reading.machine];
  return reading.current?.unread ?? [];
}

export async function readFarInventory(machine: Machine, client: Pick<ReturnType<typeof getPaseoClient>, 'workspaces' | 'agents'>) {
  const [workspaces, agents] = await Promise.all([
    allPages(cursor => client.workspaces.list({ includeBackground: true, page: { limit: 100, cursor } })),
    allPages(cursor => client.agents.list({
      includeBackground: true, filter: { includeInternal: true }, page: { limit: 100, cursor },
    })).catch(() => null),
  ]);
  return buildRows(machine, workspaces, agents);
}
