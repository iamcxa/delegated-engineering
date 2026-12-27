import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { useNext } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { Close, FootBar, PopView } from './frame.tsx';
import { clock, counted, isActive, isOver, lately, lastOf, nameOf, ring, stageName } from './model.ts';
import { Words, faded, his, useScreen, type Pop, type Tone } from './parts.tsx';
import { AllLine, Empty, Group, Row, type Bit } from './rows.tsx';
import { askedBy, countedBy, movesOf, piecesOf, pressing, underWayOf, type Piece, type State } from './view.ts';
import { useAsked } from './waiting-list.tsx';
import type { Word } from './words.ts';

// The one colour of what is under way: light, unless it is stuck, may have stopped, or waits for him.
export function useEdge() {
  const { colors } = useScreen();
  return (state: State) =>
    ({ stuck: colors.statusDanger, quiet: colors.statusWarning, his: his.fill, lost: his.fill })[state as 'stuck'] ??
    faded(colors.foreground, 'd0');
}

// How far it is, as a circle and in numbers.
function Ring({ steps, state }: { steps: Step[]; state: State }) {
  const { colors, say } = useScreen();
  const edgeOf = useEdge();
  const { all, done, kept } = counted(steps);
  const now = kept.filter(isActive).length;
  const look = { full: colors.statusSuccess, edge: edgeOf(state), dark: faded(colors.foregroundMuted, '48') };
  const svg = ring({ done, now, rest: all - done - now }, { ...look, on: colors.surface1 });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View aria-hidden>
        <Icon icon={{ svg }} size={20} color={colors.statusSuccess} />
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
// Who or what moves a stuck step: the step it waits for, else the words of its stage, as written.
export function useMover() {
  const { say } = useScreen();
  return ({ waits_for, stage }: Step) => {
    if (waits_for) return say('behind', { name: waits_for });
    return stage ? say('stageSaid', { stage }) : say('noMover');
  };
}
// What is done on it now, in the words of the one who does it.
export function useDoing() {
  const { chinese, say } = useScreen();
  return ({ unit, steps }: Piece, asks: Set<string>) => {
    const { newest } = movesOf(steps, asks);
    const stage = newest?.stage ? stageName(newest.stage, chinese) : undefined;
    const now = unit.kind === 'purpose' ? unit.row.now?.text : undefined;
    return lately(unit.row, stage ?? now ?? (newest && nameOf(newest)), say);
  };
}

// The small line of a piece of work: its state, and what goes with that.
export function usePieceBits() {
  const { chinese, say } = useScreen();
  const { asks } = useAsked();
  const [idsOf, mover, doing, next] = [useIds(), useMover(), useDoing(), useNext()];
  const loud = (word: Word, tone: Tone, args?: Record<string, string>): Bit => ({ text: say(word, args), tone });
  return (piece: Piece): Bit[] => {
    const { unit, state, steps } = piece;
    const asked = askedBy(steps, asks);
    const waits = asked.length > 0 && loud('waitsForAnswer', 'warning', { id: idsOf(asked) });
    const [taken] = steps.flatMap(step => next(step) ?? []);
    const { stuck } = movesOf(steps, asks);
    const [first] = steps.filter(step => !isOver(step.state));
    const ahead = first?.waits_for
      ? say('nextAfter', { name: first.waits_for })
      : first?.stage && stageName(first.stage, chinese);
    return {
      stuck: () => [loud('stuck', 'danger'), stuck && mover(stuck), waits],
      quiet: () => [loud('quiet', 'warning'), waits, doing(piece, asks)],
      moving: () => [say('working'), waits, doing(piece, asks) ?? say('noStage')],
      his: () => (taken ? [say('youAnswered'), say('nextIs', { name: taken })] : [waits]),
      lost: () => [waits, say('askedGone')],
      next: () => [say('todo'), ahead],
      old: () => [say('untouched'), say('lastMove', { time: clock(lastOf(unit)) })],
      done: () => [say(unit.state === 'skipped' ? 'notDoing' : 'done'), clock(lastOf(unit))],
    }[state]();
  };
}

export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
export function PieceRow({ piece }: { piece: Piece }) {
  const bits = usePieceBits()(piece);
  const { unit, state, steps } = piece;
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      title={nameOf(unit.row)}
      bits={bits}
      trail={unit.kind === 'purpose' && steps.length > 1 && <Ring steps={steps} state={state} />}
      pop={pieceAsPop(piece)}
    />
  );
}

// Every piece of work the page shows, by what it does now.
export function usePieces() {
  const { place, work } = useScreen();
  const { asks, gone } = useAsked();
  const pieces = piecesOf(work, place, asks, gone);
  return { pieces, now: underWayOf(pieces) };
}

const counts: Record<State, Word> = {
  moving: 'countMoving',
  quiet: 'countQuiet',
  stuck: 'countStuck',
  his: 'countHis',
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
  const quiet = of('quiet').length;
  return (
    <PopView
      title={say(quiet ? 'worksNowQuiet' : 'worksNow', { count: now.length })}
      bits={(['next', 'old', 'done'] as const).map(state => {
        const count = of(state).length;
        return count > 0 && say(counts[state], { count });
      })}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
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

// How far several pieces of work are: how many move, are stuck and wait for him, the first of those, and one line to all,
// which counts only what no number above it does.
export function ProgressCard() {
  const { say, wide } = useScreen();
  const { pieces, now } = usePieces();
  const of = (state: State) => pieces.filter(piece => piece.state === state).length;
  const [quiet, over] = [of('quiet'), of('done')];
  const allDone = pieces.length > 0 && over === pieces.length;
  const shown = allDone ? pieces.slice(0, 1) : now.slice(0, wide ? 5 : 3);
  const rest = now.length > shown.length ? now.slice(shown.length) : pieces.filter(piece => !shown.includes(piece));
  const count = now.length > shown.length ? now.length : pieces.length;
  const numbers: [number, string][] = allDone
    ? [[over, say('doneWorks')]]
    : [
        [of('moving'), say('movingWorks')],
        ...(['stuck', 'his'] as const).flatMap((state): [number, string][] =>
          of(state) ? [[of(state), say(state === 'stuck' ? 'stuckWorks' : 'hisWorks')]] : [],
        ),
      ];
  const unsaid = countedBy(rest).filter(({ state }) => !pressing.includes(state));
  const said = unsaid.map(part => say(counts[part.state], { count: part.count }));
  return (
    <Card testID="work-progress">
      <Head name={say('progress')} numbers={numbers} none={pieces.length ? undefined : say('noWork')} />
      {quiet > 0 && (
        <Words testID="work-quiet" as="note" tone="warning" style={{ lineHeight: 18, paddingBottom: 3 }}>
          {say('quietWorks', { count: quiet })}
        </Words>
      )}
      {rowsOf(shown)}
      {pieces.length > 0 && !shown.length && <Empty text={say('calm')} />}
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
