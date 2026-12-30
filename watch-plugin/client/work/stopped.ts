import { useSyncExternalStore } from 'react';
import { useWorkspace, useWorkspaces, type PluginClientContext } from '@getpaseo/plugin/client';

import { stopUpdates, type StopSnapshot } from '../../shared/stops.ts';
export type { Stopped } from '../../shared/stops.ts';

let current: StopSnapshot = { rows: [], running: [] };
// A turn can finish after publishing a reply but before Watch's next read of it.
const ended = new Map<string, number>();
const heard = new Set<() => void>();
function update(next: StopSnapshot) {
  const now = Date.now();
  for (const [id, time] of ended) if (now - time > 20000) ended.delete(id);
  const running = new Set(next.running);
  for (const id of current.running) if (!running.has(id)) ended.set(id, now);
  current = next;
  for (const tell of heard) tell();
}
export const watch = {
  now: () => current.rows,
  message: (id: string) => current.messages?.[id],
  isRunning: (id: string, since = Infinity) => current.running.includes(id) || (ended.get(id) ?? 0) >= since,
  stand: () => current.stand,
  hear: (tell: () => void) => {
    heard.add(tell);
    return () => heard.delete(tell);
  },
  start: (client: PluginClientContext) => {
    let retry: ReturnType<typeof setTimeout>;
    let closed = false;
    const listen = () => {
      const handle = client.subscribe(stopUpdates, null, update, {
        onClosed: () => {
          if (!closed)
            retry = setTimeout(() => {
              release = listen();
            }, 5000);
        },
      });
      void handle.ready.catch(() => {});
      return handle;
    };
    let release = listen();
    return () => {
      closed = true;
      clearTimeout(retry);
      release();
    };
  },
};

export function useProjectWorkspaces(workspaceId: string) {
  const project = useWorkspace(workspaceId, workspace => workspace.projectId);
  const peers = useWorkspaces({ where: ({ projectId }) => !!project && projectId === project });
  return new Set([workspaceId, ...peers.map(({ id }) => id)]);
}
export function useStopped(workspaceId: string) {
  const rows = useSyncExternalStore(watch.hear, watch.now, watch.now);
  const near = useProjectWorkspaces(workspaceId);
  return rows.filter(row => near.has(row.workspaceId));
}
