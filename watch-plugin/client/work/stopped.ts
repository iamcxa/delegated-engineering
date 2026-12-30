import { useSyncExternalStore } from 'react';
import { useWorkspace, useWorkspaces, type PluginClientContext } from '@getpaseo/plugin/client';

import { stopUpdates, type StopSnapshot } from '../../shared/stops.ts';
export type { Stopped } from '../../shared/stops.ts';

let current: StopSnapshot = { rows: [], running: [] };
const heard = new Set<() => void>();
export const watch = {
  now: () => current.rows,
  message: (id: string) => current.messages?.[id],
  isRunning: (id: string) => current.running.includes(id),
  stand: () => current.stand,
  hear: (tell: () => void) => {
    heard.add(tell);
    return () => heard.delete(tell);
  },
  start: (client: PluginClientContext) => {
    let retry: ReturnType<typeof setTimeout>;
    let closed = false;
    const listen = () => {
      const handle = client.subscribe(
        stopUpdates,
        null,
        next => {
          current = next;
          for (const tell of heard) tell();
        },
        {
          onClosed: () => {
            if (!closed)
              retry = setTimeout(() => {
                release = listen();
              }, 5000);
          },
        },
      );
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

// Those of the project of this workspace.
export function useStopped(workspaceId: string) {
  const rows = useSyncExternalStore(watch.hear, watch.now, watch.now);
  const project = useWorkspace(workspaceId, workspace => workspace.projectId);
  const near = new Set(useWorkspaces({ where: ({ projectId }) => projectId === project }).map(({ id }) => id));
  return rows.filter(row => near.has(row.workspaceId));
}
