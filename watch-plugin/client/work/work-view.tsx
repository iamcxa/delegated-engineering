import { PiecePrompt } from './piece-ask.tsx';
import { useLive } from './live.ts';
import { useWorkBox } from './work-box.tsx';
import { View } from 'react-native';
import type { Purpose } from '../../shared/work.ts';
import { useAnswering } from './answering.tsx';
import { useStoppedName } from './stuck.tsx';
import { IconButton } from './acts.tsx';
import { PopView, besideOf } from './frame.tsx';
import { pieceThing, stopsFor, toldOf } from '../../shared/away.ts';
import { useAwayFoot, useAwayTool } from './away.tsx';
import { ahead, calledOf, doneAt, isAt, isOver, nameOf, signersOf, type Unit } from './model.ts';
import { HolderOf, NowPart, Took, WhyPart } from './page-parts.tsx';
import { Words, useScreen } from './parts.tsx';
import { NeedPart } from './need.tsx';
import { useNeedIn } from './needing.tsx';
import { usePieces } from './pieces.ts';
import { lineNames, pieceAsPop } from './progress.tsx';
import { CoursePart, StepRow } from './purpose.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';
import { signOf, usePieceStands, type Stands } from './stands.tsx';
import { reportOf } from './step.tsx';
import { TimelinePart } from './timeline.tsx';
import { pageOrder, lineOfPiece, movesOf, piecesOf, type Piece } from './view.ts';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { Quiet } from './who.tsx';

// Its steps: the way of them, those under way, and all of them in their order when he wants them.
function StepsPart({ purpose, whole }: { purpose: Purpose; whole: boolean }) {
  const { say } = useScreen();
  const [all, setAll] = useKept('steps', true);
  const { board, steps } = purpose;
  const now = steps.filter(isAt);
  const first = now.length ? now : ahead(steps).slice(0, 1);
  const shown = all || whole ? steps : steps.filter(step => first.includes(step));
  const left = steps.length - first.length;
  return (
    <Section
      testID="work-steps"
      name={say('stepsTitle')}
      count={steps.length}
      folds={!whole && left > 0 ? { open: all, turn: setAll, more: say('moreSteps', { count: left }) } : undefined}
    >
      <CoursePart purpose={purpose} onAll={() => setAll(true)} />
      {shown.map(step => (
        <StepRow key={step.id} board={board} step={step} number={steps.indexOf(step) + 1} />
      ))}
    </Section>
  );
}

// What it means to take it away: whether its agent stops, what goes with it, and what waits for it.
function usePieceAway() {
  const { say, work } = useScreen();
  return ({ unit, steps }: Piece, asks: number) => {
    const { board } = unit.row;
    const by = toldOf(unit.row);
    const name = calledOf(work, by, say) ?? say('holder');
    const busy = steps.some(step => step.state === 'working');
    const told = signersOf(unit.row).holds ? 'awayTold' : 'awaySeveral';
    const how = busy ? (by && stopsFor(work, unit.id, by) ? 'awayStops' : told) : 'awayIdle';
    const waits = work.boards.tickets.filter(row => row.board === board && row.waits_for_id === unit.row.id);
    return [
      say(how, { name }),
      asks > 0 && say('awayAsks', { count: asks }),
      waits.length > 0 && say('awayWaits', { name, others: waits.map(row => `${say('piece')} ${row.id}`).join('、') }),
      say('awayDone'),
    ]
      .filter(Boolean)
      .join('');
  };
}

function useWorkFoot(
  row: Unit['row'],
  away: ReturnType<typeof useAwayFoot>,
  box: React.ReactNode,
  write?: true | string,
) {
  const step = typeof write === 'string' && 'steps' in row ? row.steps.find(s => s.id === write) : undefined;
  const ask = useWorkBox(row, step, undefined, write ? true : undefined);
  if (away) return { act: away.act, above: null };
  return box ? { act: null, above: box } : ask;
}

function useCurrent({ steps, unit, state }: Piece, { asks, halted }: ReturnType<typeof useAsked>) {
  const { say } = useScreen();
  const live = useLive();
  const { newest } = movesOf(
    steps.filter(step => !halted?.has(step)),
    asks,
  );
  const current = newest ?? steps.find(s => !isOver(s.state)) ?? steps.at(-1);
  const number =
    current && unit.kind === 'purpose'
      ? say('stepNumber', { n: steps.indexOf(current) + 1, all: steps.length })
      : undefined;
  const description = number && current && [number, nameOf(current)].join(' ');
  const moving = state === 'moving' && current;
  const summary =
    moving && [description, live(current) ? say('runningNow') : say('working')].filter(Boolean).join(' · ');
  return { current, summary, description: !moving && description, report: current && reportOf(current) };
}

function currentStands(stands: Stands, { summary, current }: ReturnType<typeof useCurrent>) {
  if (!summary || !current) return stands;
  const more = stands.more.filter(bit => bit !== nameOf(current) && bit !== current.note);
  return { ...stands, state: summary, more };
}

// Everything about one piece of work, from any page: where it stands, what waits for him, why it is done, its steps and
// what happened. `steps`: he wants to see all of these.
export function WorkView({
  whole,
  steps: opened = false,
  write,
}: {
  whole: Unit;
  steps?: boolean;
  write?: true | string;
}) {
  const { id } = whole;
  const { say, work, place } = useScreen();
  const asked = useAsked();
  const { openAgent } = useAnswering();
  const nameOfStopped = useStoppedName();
  const stops = asked.agents.filter(agent => agent.unit?.id === id);
  const { open, today } = usePieces();
  const rows = pageOrder(work, place, [...open, ...today]);
  const pieceStands = usePieceStands();

  const [piece] = piecesOf(work, { kind: 'work', unit: whole }, asked);
  const { state, steps, unit } = piece;
  const { row } = unit;
  const at = lineOfPiece(work, piece);
  const progress = useCurrent(piece, asked);
  const { current, description, report } = progress;
  const stands = currentStands(pieceStands(piece), progress);
  const inNeed = useNeedIn()(piece);
  const over = isOver(unit.state);
  const waits = asked.rowsOf(steps);
  const thing = pieceThing(id);
  const { tool, box } = useAwayTool(thing, {
    number: unit.kind === 'lone' ? unit.row.id : null,
    first: usePieceAway()(piece, waits.length),
  });
  const away = useAwayFoot(thing);
  const foot = useWorkFoot(row, away, box, write);
  return (
    <PopView
      title={nameOf(row)}
      quiet={
        <Quiet wrap>
          <HolderOf unit={unit} />
          <Took since from={row.started} to={over ? (doneAt(unit) ?? row.finished) : null} over={over} />
        </Quiet>
      }
      tools={<View style={{ flexDirection: 'row' }}>{!over && !away && tool}</View>}
      above={foot.above}
      foot={{
        act: foot.act,
        unit: 'unitWork',
        beside: besideOf(
          rows,
          rows.findIndex(entry => entry.unit.id === id),
          pieceAsPop,
        ),
      }}
    >
      <NowPart
        stands={away ? { state: say('tookAway'), when: away.when, more: [] } : stands}
        placement={!away && at ? say(lineNames[at.line]) : undefined}
        sign={!away && state !== 'moving' && signOf(state, 14)}
        done={state === 'done' && unit.state === 'done'}
        more={[description, report]}
      >
        {!away && current?.note && state === 'moving' && <Words as="note">{current.note}</Words>}
        {!away &&
          openAgent &&
          stops.map(stop => (
            <IconButton
              key={stop.id}
              act="talk"
              look="lead"
              style={{ alignSelf: 'flex-start', marginTop: 8 }}
              testID={`work-go-${stop.id}`}
              word={say('goTo', { name: nameOfStopped(stop) })}
              short={say('goToShort')}
              onPress={() => openAgent(stop.id)}
            />
          ))}
        {!away && !stops.length && <PiecePrompt piece={piece} />}
        {inNeed && !away && <NeedPart inNeed={inNeed} />}
      </NowPart>
      <AskBlock questions={waits} />
      <WhyPart row={row} step={current} />
      {unit.kind === 'purpose' ? (
        <StepsPart purpose={unit.row} whole={opened} />
      ) : (
        <Section testID="work-steps" name={say('stepsTitle')}>
          <Words as="note" tone="muted">
            {say('notSplit')}
          </Words>
        </Section>
      )}
      <TimelinePart place={{ kind: 'work', unit }} />
    </PopView>
  );
}
