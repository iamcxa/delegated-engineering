import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  awayDo,
  awayLook,
  awayRead,
  awayTakeBack,
  isAway,
  nameOfThing,
  pieceOf,
  pieceThing,
  questionThing,
  type AllTaken,
  type Last,
  type Thing,
} from '../../shared/away.ts';
import type { Question } from '../../shared/work.ts';
import { leftBy, lookAgain, timed, usePresses, type Pressed, type Timed } from './answering.tsx';
import { foldTime } from './drain.tsx';
import { useScreen } from './parts.tsx';

type Taking = {
  failed: boolean;
  loading: boolean;
  // The last thing he did with it, as the host has it.
  of: (thing: Thing) => Last | undefined;
  pressedOf: (thing: Thing) => ({ act: Last['act'] } & Pressed) | undefined;
  // What he just did never reached the host.
  lostOf: (thing: Thing) => boolean;
  isGone: (thing: Thing) => boolean;
  // Everything that is away now, what he took last first; it keeps its place while he puts it back.
  away: Last[];
  // What he put back, once that went out.
  back: Last[];
  held: Last[];
  leftOf: (due: number) => number;
  take: (thing: Thing) => void;
  putBack: (thing: Thing) => void;
  takeBack: (id: string) => void;
};
const TakingContext = createContext<Taking | null>(null);
export const TakingCarrier = TakingContext.Provider;
export function useTaking() {
  const taking = useContext(TakingContext);
  if (!taking) throw new Error('This part stands outside the work panel');
  return taking;
}

// How soon to read again: not while a row that leaves its list folds away, for with the next read it is gone.
function nextLook(data?: Timed<AllTaken>) {
  const held = data?.rows.filter(({ state }) => state === 'held') ?? [];
  const left = Math.min(...held.map(({ due }) => leftBy(due, data?.now, data?.since)));
  return left > 0 && left < 1500 ? left + foldTime + 100 : lookAgain(data?.rows);
}

export function TakingProvider({
  hostId,
  workspaceId,
  children,
}: {
  hostId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = ['work-away', hostId, workspaceId];
  const [read, call] = [useRpc(awayRead), useRpc(awayDo)];
  const [lookCall, backCall] = [useRpc(awayLook), useRpc(awayTakeBack)];
  const query = useQuery({
    networkMode: 'always',
    queryKey,
    queryFn: () => timed(() => read({ workspaceId })),
    refetchInterval: ({ state }) => nextLook(state.data),
  });
  const kept = query.data;
  const rows = kept?.rows ?? [];
  const take = (data: Timed<AllTaken>) => void client.setQueryData(queryKey, data);
  // The host leaves the talks that are away out of their list.
  const talks = rows.flatMap(row => (row.kind === 'talk' && isAway(row) ? [row.key] : [])).join('\n');
  // biome-ignore lint/correctness/useExhaustiveDependencies: whenever another set of them is away
  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['work-talks', workspaceId] });
  }, [talks]);
  const { goingOf, lostOf, press } = usePresses<{ act: Last['act'] }, Timed<AllTaken>>(
    kept,
    ({ rows }, name) => rows.find(row => nameOfThing(row) === name)?.id,
  );
  const act = (what: Last['act']) => (thing: Thing) => {
    const { kind, key, asked } = thing;
    press(
      nameOfThing(thing),
      { act: what },
      {
        send: id => timed(() => call({ workspaceId, kind, key, asked, act: what, press: id })),
        look: id => timed(() => lookCall({ workspaceId, press: id })),
        take,
        back: () => {},
      },
    );
  };
  const of = (thing: Thing) => rows.find(row => nameOfThing(row) === nameOfThing(thing));
  const taking: Taking = {
    of,
    pressedOf: thing => goingOf(nameOfThing(thing)),
    lostOf: thing => lostOf(nameOfThing(thing)),
    isGone: thing => {
      const last = of(thing);
      return !!last && isAway(last);
    },
    failed: query.isError,
    loading: !kept && !query.isError,
    away: rows.filter(isAway).reverse(),
    back: rows.filter(row => row.act === 'back' && !isAway(row) && ['sent', 'gone', 'unsure'].includes(row.state)),
    held: rows.filter(({ state }) => state === 'held'),
    leftOf: due => leftBy(due, kept?.now, kept?.since),
    take: act('away'),
    putBack: act('back'),
    takeBack: id => void timed(() => backCall({ workspaceId, id })).then(take, () => query.refetch()),
  };
  return <TakingContext.Provider value={taking}>{children}</TakingContext.Provider>;
}

// Whether a question is away: by itself, or with the piece of work it belongs to.
export function useIsTaken() {
  const { work } = useScreen();
  const { isGone } = useTaking();
  return (question: Question) => {
    const piece = pieceOf(work, question.board, question.ticket);
    return isGone(questionThing(question)) || (!!piece && isGone(pieceThing(piece)));
  };
}
