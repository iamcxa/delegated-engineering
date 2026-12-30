import { useReducer, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { projectPractices, type Practice, type PracticeRequest, type PracticeResult } from '../../shared/practices.ts';
import { leftBy, lookAgain, timed, usePresses, type Timed } from './answering.tsx';

type Data = Timed<PracticeResult>;
type Action = 'remove' | 'restore' | 'rewrite';
export function usePracticeBook(hostId: string, workspaceId: string, enabled: boolean) {
  const rpc = useRpc(projectPractices);
  const client = useQueryClient();
  const queryKey = ['work-practices', hostId, workspaceId];
  const drafts = useRef(new Map<string, string>()).current;
  const retries = useRef(new Set<string>()).current;
  const [, refresh] = useReducer(n => n + 1, 0);
  const draftKey = (id: string) => JSON.stringify([...queryKey, id]);
  const call = (request: PracticeRequest) => timed(() => rpc({ workspaceId, request }));
  const query = useQuery({
    networkMode: 'always',
    queryKey,
    enabled,
    queryFn: () => call({ action: 'read' }),
    refetchInterval: ({ state: { data } }) =>
      data?.rows.some(row => row.versions.at(-1)?.translation === 'pending') ? 2000 : lookAgain(data?.changes),
  });
  const data = query.data;
  const take = (value: Data) =>
    void client.setQueryData<Data>(queryKey, old => (old && old.now > value.now ? old : value));
  const { press, goingOf, lostOf } = usePresses<{ action: Action }, Data>(
    data,
    (read, id) => read.changes.find(c => c.key === id)?.press,
  );
  const update = (request: PracticeRequest) => void call(request).then(take, () => query.refetch());
  const rows = [...(data?.rows ?? [])].reverse();
  const active = rows.filter(
    row => row.active || data?.changes.some(c => c.key === row.id && c.state === 'held' && c.said === 'restore'),
  );
  const fresh = active.filter(row => !row.seen);
  const seen = active.filter(row => row.seen);
  const removed = rows.filter(row => !row.active);
  const of = (id: string) => data?.changes.find(c => c.key === id);
  const held = (id: string) => {
    const change = of(id);
    return change?.state === 'held' ? change : undefined;
  };
  return {
    rows,
    active: [...fresh, ...seen],
    fresh,
    seen,
    removed,
    of,
    held,
    now: data?.now,
    failed: query.isError,
    loading: !data,
    lost: (id: string) => lostOf(id) || of(id)?.state === 'failed',
    busy: (id: string) => !!goingOf(id) || !!held(id) || of(id)?.state === 'sending',
    left: (due: number) => leftBy(due, data?.now, data?.since),
    retrying: (id: string) => retries.has(draftKey(id)),
    retry: (id: string) => {
      const key = draftKey(id);
      if (retries.has(key)) return;
      retries.add(key);
      refresh();
      void call({ action: 'translate', id })
        .then(take, () => query.refetch())
        .finally(() => {
          retries.delete(key);
          refresh();
        });
    },
    draftOf: (id: string) => drafts.get(draftKey(id)),
    discard: (id: string) => drafts.delete(draftKey(id)),
    cancel: (id: string, press: string, words?: string | null, reopen?: (words: string) => void) =>
      void call({ action: 'cancel', press }).then(
        result => {
          if (!result.refused && words) {
            drafts.set(draftKey(id), words);
            reopen?.(words);
          }
          take(result);
        },
        () => query.refetch(),
      ),
    visit: () => update({ action: 'open' }),
    markSeen: (id: string) => {
      if (fresh.some(row => row.id === id)) update({ action: 'seen', ids: [id] });
    },
    edit: ({ id, rev }: Practice, action: Action, words?: string) =>
      press(
        id,
        { action },
        {
          send: press => call({ action, id, rev, words, press }),
          look: press => call({ action: 'look', press }),
          take,
          back: () => {
            if (words) drafts.set(draftKey(id), words);
          },
        },
      ),
  };
}
export type PracticeBook = ReturnType<typeof usePracticeBook>;
