import { QueryClient } from '@tanstack/react-query';
import type { PluginHostSummary } from '@getpaseo/plugin/client';

export function createReadingCache() {
  // Old readings belong to this Fleet installation, even while its screen has no observers.
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
}

type ReadQuery<T> = {
  data: T | undefined;
  dataUpdatedAt: number;
  isError: boolean;
  isFetchedAfterMount: boolean;
};

export function hostReading<T>(status: PluginHostSummary['status'], query: ReadQuery<T>, lastDisconnected = 0) {
  const canRead = status === 'online' && !query.isError;
  const fresh = query.isFetchedAfterMount && query.dataUpdatedAt > lastDisconnected;
  const current = canRead && fresh ? query.data : undefined;
  const pending = status === 'connecting' || (canRead && current === undefined);
  return {
    current, pending, unavailable: current === undefined && !pending,
    old: current === undefined ? query.data : undefined,
    readAt: query.dataUpdatedAt || null,
  };
}
