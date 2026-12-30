import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  askMeText,
  nameOfNeed,
  needBack,
  needLook,
  needOf,
  needRead,
  needTell,
  workspaceOf,
  type AllTold,
  type Need,
  type Told,
} from '../../shared/need.ts';
import { isThere, type Step } from '../../shared/work.ts';
import { leftBy, lookAgain, timed, usePresses, type Pressed, type Timed } from './answering.tsx';
import { isOver } from './model.ts';
import { useScreen } from './parts.tsx';
import { isHalted, type Piece } from './view.ts';

type Needing = {
  // What he told an agent to ask, as the host has it.
  of: (need: Need) => Told | undefined;
  // What he just pressed, until it is known whether the host has it.
  pressedOf: (need: Need) => ({ said: string } & Pressed) | undefined;
  lostOf: (need: Need) => boolean;
  held: Told[];
  leftOf: (due: number) => number;
  // The needs of which that went out, by name. While he can take it back nobody has been told.
  told: Set<string>;
  // One of which nobody knows whether it arrived does not go out again.
  mayTell: (need: Need) => boolean;
  tell: (need: Need, said: string) => void;
  takeBack: (id: string) => void;
};
const NeedingContext = createContext<Needing | null>(null);
export const NeedingCarrier = NeedingContext.Provider;
export function useNeeding() {
  const needing = useContext(NeedingContext);
  if (!needing) throw new Error('This part stands outside the work panel');
  return needing;
}

const wentOut: Told['state'][] = ['sending', 'sent'];
const nobodyGot: Told['state'][] = ['gone', 'closed', 'failed'];
export function NeedingProvider({
  hostId,
  workspaceId,
  children,
}: {
  hostId: string;
  workspaceId: string;
  children: ReactNode;
}) {
  const { chinese } = useScreen();
  const client = useQueryClient();
  const queryKey = ['work-needs', hostId];
  const [read, tellCall, lookCall, backCall] = [useRpc(needRead), useRpc(needTell), useRpc(needLook), useRpc(needBack)];
  const query = useQuery({
    networkMode: 'always',
    queryKey,
    queryFn: () => timed(() => read({})),
    refetchInterval: ({ state }) => lookAgain(state.data?.rows),
  });
  const kept = query.data;
  const take = (data: Timed<AllTold>) => void client.setQueryData(queryKey, data);
  const { goingOf, lostOf, press } = usePresses<{ said: string }, Timed<AllTold>>(
    kept,
    ({ rows }, name) => rows.find(row => nameOfNeed(row) === name)?.id,
  );
  const rows = kept?.rows ?? [];
  const of = (need: Need) => rows.find(row => nameOfNeed(row) === nameOfNeed(need));
  const pressedOf = (need: Need) => goingOf(nameOfNeed(need));
  const needing: Needing = {
    of,
    pressedOf,
    mayTell: need => !pressedOf(need) && nobodyGot.includes(of(need)?.state ?? 'gone'),
    lostOf: need => lostOf(nameOfNeed(need)),
    held: rows.filter(({ state }) => state === 'held'),
    leftOf: due => leftBy(due, kept?.now, kept?.since),
    told: new Set(rows.filter(({ state }) => wentOut.includes(state)).map(nameOfNeed)),
    tell: (need, said) => {
      const language = chinese ? 'zh' : 'en';
      press(
        nameOfNeed(need),
        { said },
        {
          send: id => timed(() => tellCall({ workspaceId, ...need, language, press: id })),
          look: id => timed(() => lookCall({ press: id })),
          take,
          back: () => {},
        },
      );
    },
    takeBack: id => void timed(() => backCall({ id })).then(take, () => query.refetch()),
  };
  return <NeedingContext.Provider value={needing}>{children}</NeedingContext.Provider>;
}

// The state of a step as he meets it: one that needs him is his, whatever the board calls it, until he told its agent to
// ask him. `halted`: the agents that cannot go on by themselves.
export function useShownState(halted?: Map<Step, unknown>) {
  const { told } = useNeeding();
  return (board: string, step: Step) => {
    const need = needOf(board, step);
    if (!need) return isHalted(step, halted) ? 'halted' : step.state;
    return told.has(nameOfNeed(need)) ? 'asking' : 'needs';
  };
}

// What a piece of work needs of him, told by the first of its steps that says so; and what is sent when he presses.
export function useNeedIn() {
  const { chinese, work, say } = useScreen();
  const { mayTell, lostOf, of } = useNeeding();
  return ({ unit, steps }: Pick<Piece, 'unit' | 'steps'>) => {
    const step = steps.find(row => row.needs && !isOver(row.state));
    const need = step && needOf(unit.row.board, step);
    if (!step || !need) return undefined;
    const { agents, agents_read } = work.boards;
    return {
      ...{ need, step, what: step.needs?.what },
      failure: mayTell(need) &&
        (of(need)?.state === 'failed' || lostOf(need)) && { text: say('askMeLost'), tone: 'danger' as const },
      said: askMeText(step.id, unit.kind === 'purpose', chinese ? 'zh' : 'en'),
      // Nobody is there to ask him.
      away: !step.by || (agents_read && !isThere(agents[step.by], workspaceOf(need.key))),
    };
  };
}
export type InNeed = NonNullable<ReturnType<ReturnType<typeof useNeedIn>>>;
