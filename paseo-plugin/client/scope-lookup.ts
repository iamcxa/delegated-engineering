import { useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getPaseoClient, useHosts } from '@getpaseo/plugin/client';
import type { Identity } from '../shared/recent';
import { classifyAgent, lookupRef, type Lookup } from './scope';

type WorkspaceInfo = { projectId: string; name: string; project: string };

/**
 * Each agent's workspace and archived state by the exact-ID read the 開啟 button uses, and the panel host's
 * workspace list for projects. A failed read is `failed` and is read again on `retry`; an agent the host
 * does not know is `unknown`, a positive answer that is kept.
 */
export function useScopeLookups({
  hostId,
  workspaceId,
  identities,
}: {
  hostId: string;
  workspaceId: string;
  identities: readonly Identity[] | undefined;
}) {
  const hosts = useHosts();
  const cache = useRef(new Map<string, Lookup>());
  const settled = useRef(false);
  const targets = useMemo(() => {
    const seen = new Map<string, { ref: string; serverId: string; id: string }>();
    for (const identity of identities ?? []) {
      const target = lookupRef(identity, hostId, hosts);
      if (target) seen.set(target.ref, { ...target, id: identity.id });
    }
    return [...seen.values()].sort((a, b) => a.ref.localeCompare(b.ref));
  }, [identities, hostId, hosts]);
  const agents = useQuery({
    queryKey: ['watcher-scope-agents', hostId, targets.map(target => target.ref).join('\n')],
    queryFn: async () => {
      await Promise.all(
        targets
          .filter(target => {
            const known = cache.current.get(target.ref);
            return !known || known.state === 'failed';
          })
          .map(async target => {
            try {
              const agent = (await getPaseoClient(target.serverId).agents.ref(target.id).refresh())?.agent;
              cache.current.set(target.ref, classifyAgent(target.id, agent));
            } catch {
              cache.current.set(target.ref, { state: 'failed' });
            }
          }),
      );
      return new Map(cache.current);
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    placeholderData: previous => previous,
  });
  const workspaces = useQuery({
    queryKey: ['watcher-scope-workspaces', hostId],
    queryFn: async () => {
      const found = new Map<string, WorkspaceInfo>();
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const result = await getPaseoClient(hostId).workspaces.list({
          page: { limit: 200, cursor },
          includeBackground: true,
        });
        for (const entry of result.entries)
          found.set(entry.id, {
            projectId: entry.projectId,
            name: entry.title?.trim() || entry.name,
            project: entry.projectDisplayName,
          });
        cursor = result.pageInfo.nextCursor ?? undefined;
        if (!result.pageInfo.hasMore || !cursor) break;
      }
      return found;
    },
    retry: false,
    staleTime: 60_000,
    gcTime: 0,
  });
  // Ready once the agents the page named have been read; agents that appear later wait without hiding the list.
  if (identities && agents.data && !agents.isPlaceholderData) settled.current = true;
  const own = workspaces.data?.get(workspaceId);
  return {
    lookups: agents.data,
    ready: settled.current,
    projectOf: (id: string) => workspaces.data?.get(id)?.projectId,
    own,
    repoReady: Boolean(own?.projectId),
    retry: () => {
      void agents.refetch({ cancelRefetch: false });
      void workspaces.refetch({ cancelRefetch: false });
    },
  };
}
