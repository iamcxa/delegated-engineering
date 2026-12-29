import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { useNext } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { PopView } from './frame.tsx';
import {
  clock,
  counted as countedIn,
  isActive,
  isOver,
  lastDoing,
  lastOf,
  nameOf,
  ago,
  overWord,
  ring,
  stageName,
  whoOf,
} from './model.ts';
import { Words, faded, his, useScreen, type Pop, type Tone } from './parts.tsx';
import { Pulse } from './pulse.tsx';
import { AllLine, Empty, Group, Row, type Bit } from './rows.tsx';
import { askedBy, countedBy, firstOf, movesOf, piecesOf, underWayOf, type Piece, type State } from './view.ts';
import { useAsked } from './waiting-list.tsx';
import type { Word } from './words.ts';

// The one colour of what is under way: light, unless it is stuck or waits for him.
export function useEdge() {
  const { colors } = useScreen();
  return (state: State) =>
    ({ stuck: colors.statusDanger, his: his.fill })[state as 'stuck'] ?? faded(colors.foreground, 'd0');
}

// How far it is, as a circle and in numbers.
function Ring({ steps, state }: { steps: Step[]; state: State }) {
  const { colors, say } = useScreen();
  const edgeOf = useEdge();
  const { all, done, kept } = countedIn(steps);
  // What he answered for is no longer under way, and not begun again yet.
  const now = state === 'told' || state === 'noting' ? 0 : kept.filter(isActive).length;
  const look = { full: colors.statusSuccess, edge: edgeOf(state), dark: faded(colors.foregroundMuted, '48') };
  const svg = ring({ done, now, rest: all - done - now }, { ...look, on: colors.surface0 });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View aria-hidden>
        <Icon icon={{ svg }} size={18} color={colors.statusSuccess} />
      </View>
      <Words as="small" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
        {say('stepsOf', { done, all })}
      </Words>
    </View>
  );
}

// The numbers of the questions with these keys, as he reads them.
export function useIds() {
  const { work } = useScreen();
  return (keys: string[]) => keys.map(key => work.boards.questions.find(row => row.key === key)?.id ?? '').join('、');
}
// Who or what moves a stuck step: the step it waits for, else the one who wrote it last; with the words of its stage.
export function useMover() {
  const { chinese, say, work } = useScreen();
  return ({ by, waits_for, stage }: Step) => {
    const name = whoOf(work, by) ?? (by && work.boards.agents[by] && say('unnamed'));
    const who = name
      ? say('moverIs', { name })
      : say(!by ? 'noMover' : work.boards.agents_read ? 'moverGone' : 'agentsUnread');
    const said = stage && say('stageSaid', { stage: stageName(stage, chinese) });
    return [waits_for ? say('behind', { name: waits_for }) : who, said].filter(Boolean).join(' · ');
  };
}
// What is done on it now, in the words of the one who does it.
export function useDoing() {
  const { chinese, say } = useScreen();
  return ({ unit, steps }: Piece, asks: Set<string>) => {
    const { newest, stuck } = movesOf(steps, asks);
    const at = newest ?? stuck;
    const stage = at?.stage ? stageName(at.stage, chinese) : undefined;
    const now = unit.kind === 'purpose' ? unit.row.now?.text : undefined;
    const what = stage ?? now ?? (at && nameOf(at));
    return newest ? what : lastDoing(what, say);
  };
}

// The small line of a piece of work: its state, and what goes with that.
export function usePieceBits() {
  const { chinese, say, work } = useScreen();
  const { asks, notedIn } = useAsked();
  const [idsOf, mover, doing, next] = [useIds(), useMover(), useDoing(), useNext()];
  const loud = (word: Word, tone: Tone, args?: Record<string, string>): Bit => ({ text: say(word, args), tone });
  return (piece: Piece): Bit[] => {
    const { unit, state, steps } = piece;
    const asked = askedBy(steps, asks);
    const waits = asked.length > 0 && loud('waitsForAnswer', 'his', { id: idsOf(asked) });
    const [taken] = steps.flatMap(step => next(step) ?? []);
    const { stuck, held } = movesOf(steps, asks);
    const time = stuck && ago(stuck.state_since ?? stuck.updated, work.at, say);
    const paused = steps.find(step => step.state === 'paused');
    const announced = steps.find(step => step.state === 'announced');
    const [first] = steps.filter(step => !isOver(step.state));
    const ahead = first?.waits_for
      ? say('nextAfter', { name: first.waits_for })
      : first?.stage && stageName(first.stage, chinese);
    return {
      stuck: () => [time && loud('stuckFor', 'danger', { time }), stuck && mover(stuck), waits],
      moving: () => [
        say('working'),
        time && loud('stuckIn', 'danger', { count: String(held), time }),
        waits,
        doing(piece, asks) ?? say('noStage'),
      ],
      announced: () => [say('announced', { time: clock(announced?.eta ?? lastOf(unit)) }), waits],
      paused: () => [
        say('paused', { name: paused?.waits_for ?? '' }),
        paused?.waits_for_stuck && loud('thatIsStuck', 'danger'),
        waits,
      ],
      his: () => [waits],
      noting: () => [say(notedIn(steps) ?? 'taking')],
      told: () => [say('youAnswered'), taken && say('nextIs', { name: taken })],
      lost: () => [say('askedLost', { id: idsOf(asked) }), say('askedGone')],
      next: () => [say('todo'), ahead],
      old: () => [say('untouched'), say('lastMove', { time: clock(lastOf(unit)) })],
      done: () => [say(overWord(unit)), clock(lastOf(unit))],
    }[state]();
  };
}

// It turns: an agent works. The sign: it is stuck. The one dot: he moves it.
export const marks: Partial<Record<State, Step['state']>> = { moving: 'working', stuck: 'stuck', his: 'waiting' };
export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
export function PieceRow({ piece }: { piece: Piece }) {
  const bits = usePieceBits()(piece);
  const { unit, state, steps } = piece;
  const mark = marks[state];
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      title={nameOf(unit.row)}
      bits={bits}
      sign={mark && <Pulse state={mark} />}
      trail={unit.kind === 'purpose' && steps.length > 1 && <Ring steps={steps} state={state} />}
      pop={pieceAsPop(piece)}
    />
  );
}

// Every piece of work the page shows, by what it does now.
export function usePieces() {
  const { place, work } = useScreen();
  const pieces = piecesOf(work, place, useAsked());
  return { pieces, now: underWayOf(pieces) };
}

const counts: Record<State, Word> = {
  moving: 'countMoving',
  announced: 'countAnnounced',
  paused: 'countPaused',
  stuck: 'countStuck',
  his: 'countHis',
  noting: 'countNoting',
  told: 'countTold',
  lost: 'countLost',
  next: 'countNext',
  old: 'countOld',
  done: 'countDone',
};
const rowsOf = (pieces: Piece[]): ReactNode[] => pieces.map(piece => <PieceRow key={piece.unit.id} piece={piece} />);

export function WorksView() {
  const { say } = useScreen();
  const { pieces, now } = usePieces();
  const of = (state: State) => pieces.filter(piece => piece.state === state);
  return (
    <PopView
      title={say('worksNow', { count: now.length })}
      bits={(['next', 'old', 'done'] as const).map(state => {
        const count = of(state).length;
        return count > 0 && say(counts[state], { count });
      })}
    >
      {rowsOf(now)}
      {(['lost', 'next', 'old', 'done'] as const).map(state => {
        const rows = of(state);
        return (
          rows.length > 0 && (
            <Group key={state} text={say(counts[state], { count: rows.length })}>
              {rowsOf(rows)}
            </Group>
          )
        );
      })}
    </PopView>
  );
}

// How far several pieces of work are: how many move and are stuck, the first of those, and one line to all, which counts
// what no number above it does. `first`: nothing waits for him, so this comes first.
export function ProgressCard({ first }: { first: boolean }) {
  const { say, wide } = useScreen();
  const { pieces, now } = usePieces();
  const of = (state: State) => pieces.filter(piece => piece.state === state).length;
  const over = of('done');
  const allDone = pieces.length > 0 && over === pieces.length;
  const shown = allDone ? pieces.slice(0, 1) : firstOf(now, wide ? 5 : 3, piece => piece.state === 'moving');
  const rest = pieces.filter(
    piece => !shown.includes(piece) && (now.length === shown.length || now.includes(piece) || piece.state === 'old'),
  );
  const count = now.length > shown.length ? now.length : pieces.length;
  const counted: [number, string][] = [
    [allDone ? over : 0, say('doneWorks')],
    [of('moving'), say('movingWorks')],
    [of('stuck'), say('stuckWorks')],
  ];
  const unsaid = countedBy(rest).filter(({ state }) => !['stuck', 'moving', 'his'].includes(state));
  const said = unsaid.map(part => say(counts[part.state], { count: part.count }));
  return (
    <Card testID="work-progress" first={first}>
      <Head name={say('progress')} counts={counted.filter(([count]) => count)} large={first} />
      {rowsOf(shown)}
      {!shown.length && <Empty text={say(pieces.length ? 'calm' : 'noWork')} />}
      {rest.length > 0 && (
        <AllLine
          testID="work-works-all"
          text={say('worksAll', { count })}
          note={said.length ? say('notListed', { what: said.join('、') }) : undefined}
          pop={{ kind: 'works' }}
        />
      )}
    </Card>
  );
}
