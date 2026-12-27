import { createContext, useContext, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  followAsk,
  followBack,
  followDraft,
  followRead,
  type Followed,
  type FollowUp,
  type Threads,
} from '../../shared/follow-up.ts';
import { useTyped, type Box } from './answering.tsx';
import { useAway } from './parts.tsx';

export type On = Pick<Followed, 'kind' | 'key' | 'agent'>;
type Asking = { said: string; at: string };
type Following = {
  of: (key: string) => FollowUp[];
  draftOf: (key: string) => string;
  // What he just sent, until the host has it.
  askingOf: (key: string) => Asking | undefined;
  // His words never reached the host; they are in the box again.
  lostOf: (key: string) => boolean;
  unsavedOf: (key: string) => boolean;
  ask: (on: On, said: string) => void;
  takeBack: (key: string) => void;
  boxOf: (key: string) => Box;
};
const FollowingContext = createContext<Following | null>(null);
export const FollowingCarrier = FollowingContext.Provider;
export function useFollowing() {
  const following = useContext(FollowingContext);
  if (!following) throw new Error('This part stands outside the work panel');
  return following;
}

const moving: FollowUp['state'][] = ['held', 'waiting'];
const isMoving = (row?: FollowUp) => !!row && moving.includes(row.state);

export function FollowingProvider({
  hostId,
  workspaceId,
  children,
}: {
  hostId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = ['work-follow-ups', hostId, workspaceId];
  const read = useRpc(followRead);
  const askCall = useRpc(followAsk);
  const backCall = useRpc(followBack);
  const draftCall = useRpc(followDraft);
  const [lost, setLost] = useState<string[]>([]);
  const [asking, setAsking] = useState<Record<string, Asking>>({});
  const query = useQuery({
    queryKey,
    queryFn: () => read({ workspaceId }),
    // One on its way changes by itself.
    refetchInterval: ({ state }) => {
      if (state.data?.rows.some(row => row.state === 'held')) return 1000;
      return state.data?.rows.some(isMoving) ? 4000 : 20_000;
    },
  });
  const { typed, of, type, show, boxOf, forget, flush } = useTyped(
    (key, text) => draftCall({ workspaceId, key, text }).then(data => client.setQueryData(queryKey, data)),
    query.data?.drafts,
  );
  useAway(flush);
  // The list of talks leaves out what stands in a thread, so it is read again with the threads.
  const take = (data: Threads) => {
    client.setQueryData(queryKey, data);
    void client.invalidateQueries({ queryKey: ['work-talks', workspaceId] });
  };
  const following: Following = {
    of: key => query.data?.rows.filter(row => row.key === key) ?? [],
    draftOf: of,
    askingOf: key => asking[key],
    lostOf: key => lost.includes(key),
    unsavedOf: key => !!typed[key]?.failed,
    ask: ({ kind, key }, said) => {
      forget(key);
      setLost(before => before.filter(entry => entry !== key));
      setAsking(before => ({ ...before, [key]: { said, at: new Date().toISOString() } }));
      const back = (put: typeof show) => {
        put(key, said);
        setLost(before => [...before, key]);
      };
      const call = askCall({ workspaceId, kind, key, said }).then(
        ({ refused, ...data }) => {
          take(data);
          if (refused) back(show);
        },
        () => back(type),
      );
      void call.then(() => setAsking(({ [key]: _, ...rest }) => rest));
    },
    takeBack: key => {
      flush();
      void backCall({ workspaceId, key }).then(take, () => query.refetch());
    },
    boxOf,
  };
  return <FollowingContext.Provider value={following}>{children}</FollowingContext.Provider>;
}
