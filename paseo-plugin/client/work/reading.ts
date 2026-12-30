import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { workRead, type Work } from '../../shared/work.ts';
import { watch } from './stopped.ts';

const every = 20_000;
export const holdsWork = ({ boards }: Work) =>
  boards.purposes.length + boards.tickets.length + boards.questions.length > 0;

// The questions that stand open in the pane or over the conversation, by whoever shows them: one read serves both.
const wanted = new Map<object, { workspaceId: string; open: string[] }>();
// The records of the project of a workspace. `rests`: over a conversation, where a project without any is asked about
// only now and then.
export function useWork(hostId: string, workspaceId: string, rests = false) {
  const read = useRpc(workRead);
  const mine = useRef({}).current;
  useEffect(() => () => void wanted.delete(mine), [mine]);
  const query = useQuery({
    queryKey: ['work', hostId, workspaceId],
    queryFn: async () => {
      const open = [...wanted.values()].flatMap(row => (row.workspaceId === workspaceId ? row.open : []));
      const found = await read({ workspaceId, open, agents: watch.stand() });
      // A failure and no answer: so the last good one stays.
      if (found.why !== null) throw new Error(found.why);
      return found;
    },
    retry: false,
    staleTime: rests ? every / 2 : 0,
    refetchInterval: ({ state: { data } }) =>
      rests && data && !(data.work && holdsWork(data.work)) ? 6 * every : every,
  });
  const work = query.data?.work ?? undefined;
  return {
    query,
    work,
    old: useOld(work, query.dataUpdatedAt),
    ask: (open: string[]) => void wanted.set(mine, { workspaceId, open }),
  };
}

const fresh = 120_000;
// Since when what stands here could not be read again; its own clock, because nothing comes in to say so.
function useOld(work: Work | undefined, readAt: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, []);
  return work && now - readAt > fresh ? work.at : undefined;
}

// The pane may show just one piece. The pill shares that filter until the pane leaves.
const focused = new Map<string, string>();
export function useSharePiece(workspace: string, id?: string) {
  useEffect(() => {
    if (!id) return;
    focused.set(workspace, id);
    for (const tell of heard) tell();
    return () => {
      focused.delete(workspace);
      for (const tell of heard) tell();
    };
  }, [workspace, id]);
}
export function useFocusedPiece(workspace: string) {
  const now = () => focused.get(workspace);
  return useSyncExternalStore(hear, now, now);
}
const off = new Set<string>();
const heard = new Set<() => void>();
const hear = (tell: () => void) => {
  heard.add(tell);
  return () => heard.delete(tell);
};
// Whether he took the filter off in a workspace, so that the pane and what stands over the conversation count alike.
export function useFilterOff(workspaceId: string): [boolean, (next: boolean) => void] {
  const now = () => off.has(workspaceId);
  const set = (next: boolean) => {
    if (next) off.add(workspaceId);
    else off.delete(workspaceId);
    for (const tell of heard) tell();
  };
  return [useSyncExternalStore(hear, now, now), set];
}
