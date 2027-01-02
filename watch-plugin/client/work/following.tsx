import { createContext, useContext, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  followAsk,
  followBack,
  followDraft,
  followLook,
  followRead,
  type FollowUp,
  type Threads,
} from '../../shared/follow-up.ts';
import { leftBy, usePresses, useTyped, type Box, type Pressed } from './answering.tsx';
import { useAway, useScreen, type Said } from './parts.tsx';
import { useWorkRounds } from './work-rounds.ts';

type Asking = { said: string; at: string };
type Following = {
  tied: ReturnType<typeof useWorkRounds>;
  of: (key: string) => FollowUp[];
  // How long until he can no longer take it back, in milliseconds.
  leftOf: (row: FollowUp) => number;
  draftOf: (key: string) => string;
  // What he just sent, until it is known whether the host has it.
  askingOf: (key: string) => (Asking & Pressed) | undefined;
  // His words never reached the host; they are in the box again.
  lostOf: (key: string) => boolean;
  unsavedOf: (key: string) => boolean;
  ask: (talk: Said, said: string) => void;
  // The talks he went on with here and can still take his last sentence back in.
  held: Said[];
  takeBack: (id: string) => void;
  boxOf: (key: string) => Box;
};
const FollowingContext = createContext<Following | null>(null);
export const FollowingCarrier = FollowingContext.Provider;
export function useFollowing() {
  const following = useContext(FollowingContext);
  if (!following) throw new Error('This part stands outside the work panel');
  return following;
}

const moving: FollowUp['state'][] = ['held', 'sending', 'waiting'];
const isMoving = (row?: FollowUp) => !!row && moving.includes(row.state);

export function useThreads(hostId: string, workspaceId: string) {
  const queryKey = ['work-follow-ups', hostId, workspaceId];
  const read = useRpc(followRead);
  const query = useQuery({
    networkMode: 'always',
    queryKey,
    queryFn: () => read({ workspaceId }),
    // One on its way changes by itself.
    refetchInterval: ({ state }) => {
      if (state.data?.rows.some(row => row.state === 'held' || row.state === 'sending')) return 1000;
      return state.data?.rows.some(isMoving) ? 4000 : 20_000;
    },
  });
  return { queryKey, query, tied: useWorkRounds(hostId, workspaceId) };
}

export function FollowingProvider({
  threads: { queryKey, query, tied },
  workspaceId,
  children,
}: {
  threads: ReturnType<typeof useThreads>;
  workspaceId: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const askCall = useRpc(followAsk);
  const lookCall = useRpc(followLook);
  const backCall = useRpc(followBack);
  const draftCall = useRpc(followDraft);
  const { typed, of, type, show, boxOf, forget, flush } = useTyped(
    async (key, text) => {
      const data = await draftCall({ workspaceId, key, text });
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, data);
    },
    query.data?.drafts,
    () => client.getQueryData<Threads>(queryKey)?.drafts,
  );
  useAway(flush);
  // The list of talks leaves out what stands in a thread, so it is read again with the threads.
  const take = (data: Threads) => {
    client.setQueryData(queryKey, data);
    void client.invalidateQueries({ queryKey: ['work-talks', workspaceId] });
  };
  const standing = ({ rows }: Threads, key: string) => rows.filter(row => row.key === key).at(-1)?.id;
  const { goingOf, lostOf, press } = usePresses<Asking, Threads>(query.data, standing);
  const here = useRef(new Map<string, Said>()).current;
  const lastOf = (key: string) => query.data?.rows.filter(row => row.key === key).at(-1);
  const following: Following = {
    tied,
    held: [...here.values()].filter(({ key }) => lastOf(key)?.state === 'held'),
    of: key => query.data?.rows.filter(row => row.key === key) ?? [],
    leftOf: ({ sent }) => leftBy(Date.parse(sent), query.data?.now, query.dataUpdatedAt),
    draftOf: of,
    askingOf: goingOf,
    lostOf,
    unsavedOf: key => !!typed[key]?.failed,
    ask: (talk, said) => {
      const { kind, key } = talk;
      here.set(key, talk);
      forget(key);
      press(
        key,
        { said, at: new Date().toISOString() },
        {
          send: id => askCall({ workspaceId, kind, key, said, press: id }),
          look: id => lookCall({ workspaceId, press: id }),
          take,
          back: saved => (saved ? show : type)(key, said),
        },
      );
    },
    takeBack: id => {
      flush();
      void backCall({ workspaceId, id }).then(take, () => query.refetch());
    },
    boxOf,
  };
  return <FollowingContext.Provider value={following}>{children}</FollowingContext.Provider>;
}

export function useNews(board: string, piece?: string, step?: string) {
  const { work, say } = useScreen();
  const { tied } = useFollowing();
  const found = tied.rows.some(
    r =>
      r.where.board === board &&
      r.where.run === work.boards.starts?.[board] &&
      (!piece || r.where.piece === piece) &&
      (!step || r.where.step === step) &&
      tied.fresh(r),
  );
  return found && { text: say('newReply'), tone: 'his' as const };
}
