import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { joined, workRead, type Work } from '../../shared/work.ts';
import { watch } from './stopped.ts';

const every = 20_000;
export const holdsWork = ({ boards, register }: Work) =>
  !!register?.pieces.some(r => !r.legacy) ||
  !!register?.failed.length ||
  boards.purposes.length + boards.tickets.length + boards.questions.length > 0;

// The questions that stand open in the pane or over the conversation, by whoever shows them: one read serves both.
const wanted = new Map<object, { hostId: string; workspaceId: string; open: string[] }>();
// The records of the project of a workspace. `rests`: over a conversation, where a project without any is asked about
// only now and then.
export function useWork(hostId: string, workspaceId: string, rests = false) {
  const read = useRpc(workRead);
  type Reply = Awaited<ReturnType<typeof read>>;
  type Copy = Omit<Exclude<Reply, { checkedAt: string }>, 'work'> & { work: Work | null };
  const checked = (result: Reply, previous?: Copy): Copy => {
    if ('checkedAt' in result) {
      if (!previous?.work || previous.token !== result.token) throw new Error('Missing work copy');
      return { ...previous, work: { ...previous.work, at: result.checkedAt } };
    }
    if (result.why !== null) throw new Error(result.why);
    return result;
  };
  const complete = (pending: NonNullable<Copy['pending']>, work: Work, next: Reply): Copy => {
    if (pending === 'work' && next.historyFailed !== undefined) return { ...next, why: null, work };
    const result = checked(next);
    if (!next.work || pending === 'refresh') return result;
    return { ...next, work: pending === 'boards' ? joined(next.work, work) : joined(work, next.work) };
  };
  const mine = useRef({}).current;
  useEffect(() => () => void wanted.delete(mine), [mine]);
  const query = useQuery({
    networkMode: 'always',
    queryKey: ['work', hostId, workspaceId],
    queryFn: async ({ client, queryKey, signal }) => {
      const open = [...wanted.values()].flatMap(row =>
        row.hostId === hostId && row.workspaceId === workspaceId ? row.open : [],
      );
      const input = { workspaceId, open, agents: watch.stand() };
      const previous = client.getQueryData<Copy>(queryKey);
      const current = previous?.token ? { ...input, token: previous.token } : input;
      const reply = await read(previous?.work ? current : { ...input, phase: 'open' });
      const first = checked(reply, previous === client.getQueryData(queryKey) ? previous : undefined);
      const { pending, work } = first;
      if (!pending || !work || signal.aborted) return first;
      if (pending !== 'refresh') client.setQueryData(queryKey, first);
      else if (!client.getQueryData(queryKey)) client.setQueryData(queryKey, first, { updatedAt: Date.parse(work.at) });
      return complete(pending, work, await read({ ...input, phase: pending }));
    },
    retry: false,
    staleTime: rests ? every / 2 : 0,
    refetchInterval: ({ state: { data } }) =>
      rests && data && !(data.work && holdsWork(data.work)) ? 6 * every : every,
  });
  const pending = query.data?.pending;
  const work = pending === 'boards' || (rests && pending === 'refresh') ? undefined : (query.data?.work ?? undefined);
  return {
    query,
    work,
    old: useOld(query.isError ? work : undefined, query.dataUpdatedAt),
    ask: (open: string[]) => void wanted.set(mine, { hostId, workspaceId, open }),
  };
}

const fresh = 120_000;
// A pause leaves the last read successful. Only a failed refresh starts the wait for the warning.
function useOld(failed: Work | undefined, readAt: number) {
  const [, wake] = useState(0);
  const late = Date.now() - readAt > fresh;
  useEffect(() => {
    if (!failed || late) return;
    const timer = setTimeout(() => wake(n => n + 1), readAt + fresh + 1 - Date.now());
    return () => clearTimeout(timer);
  }, [failed, late, readAt]);
  return late ? failed?.at : undefined;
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
