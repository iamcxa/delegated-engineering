import { parentLines } from './halts.ts';
import { PiecePrompt } from './piece-ask.tsx';
import { useLive } from './live.ts';
import { useWorkBox } from './work-box.tsx';
import { View } from 'react-native';
import { useAnswering } from './answering.tsx';
import { stopWords } from './reveal.ts';
import { useStoppedName, useReveal } from './stuck.tsx';
import { IconButton } from './acts.tsx';
import { PopView, besideOf } from './frame.tsx';
import { pieceThing, stopsFor, toldOf } from '../../shared/away.ts';
import { useAwayFoot, useAwayTool } from './away.tsx';
import { PieceControls, Refusal, usePendingPiece } from './piece-controls.tsx';
import { ago, calledOf, doneAt, isOver, nameOf, signersOf, underWay, type Unit } from './model.ts';
import { HolderOf, NowPart, Took, WhyPart } from './page-parts.tsx';
import { Words, useScreen } from './parts.tsx';
import { NeedPart } from './need.tsx';
import { useNeedIn } from './needing.tsx';
import { usePieces } from './pieces.ts';
import { lineNames, pieceAsPop } from './progress.tsx';
import { StepsPart } from './purpose.tsx';
import { Section } from './section.tsx';
import { signOf, usePieceStands, type Stands } from './stands.tsx';
import { reportOf } from './step.tsx';
import { TimelinePart } from './timeline.tsx';
import { asDisplayed, pageOrder, lineOfPiece, movesOf, piecesOf, type Piece } from './view.ts';
import { AskBlock, useAsked, useWaitingItems } from './waiting-list.tsx';
import { Quiet } from './who.tsx';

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

function useCurrent(
  { steps, unit, state }: Piece,
  { asks, halted }: ReturnType<typeof useAsked>,
  live: ReturnType<typeof useLive>,
) {
  const { say, work } = useScreen();
  const { newest } = movesOf(
    steps.filter(step => !halted?.has(step)),
    asks,
  );
  const blocked = state === 'stuck' ? steps.find(s => s.state === 'stuck') : undefined;
  const current = blocked ?? newest ?? underWay(steps)[0] ?? steps.find(s => !isOver(s.state)) ?? steps.at(-1);
  const number =
    current && unit.kind === 'purpose' && unit.state !== 'done'
      ? `${say('step')} ${steps.indexOf(current) + 1}`
      : undefined;
  const description = number && current && [number, nameOf(current)].join(' ');
  const moving = state === 'moving' && current;
  const idle = moving && !live(current) && say('noMove', { time: ago(current.updated, work.at, say) });
  const summary = moving && (description || idle || say('runningNow'));
  return {
    current,
    summary,
    description,
    idle,
    blocked: state === 'stuck',
    report: current && reportOf(current),
  };
}

function currentStands(stands: Stands, { summary, current, description, idle }: ReturnType<typeof useCurrent>) {
  if (!summary || !current) return stands;
  const more = stands.more.filter(bit => bit !== nameOf(current) && bit !== current.note);
  return { ...stands, state: summary, when: description ? idle : stands.when, more };
}

function Controls({ unit }: { unit: Unit }) {
  return unit.record ? <PieceControls row={unit.record} /> : null;
}
function usePageStands(
  piece: Piece,
  progress: ReturnType<typeof useCurrent>,
  away: ReturnType<typeof useAwayFoot>,
): Stands {
  const { unit } = piece;
  const { say } = useScreen();
  const pending = usePendingPiece();
  const message = unit.record && pending(unit.record);
  const details = usePieceStands()(piece);
  const stands = unit.record && unit.record.place !== 'doing' ? details : currentStands(details, progress);
  if (away) return { state: say('tookAway'), when: away.when, more: [] };
  if (message) return { state: message, more: [] };
  if (!piece.steps.length) return stands;
  if (
    (piece.state === 'his' || piece.state === 'lost') &&
    (!unit.record || unit.record.place === 'doing' || unit.record.wait?.question)
  )
    return { ...stands, state: { text: say('waiting'), tone: 'his' }, when: undefined };
  return stands;
}

// Keep the placement when it explains an order, a pause or a dependency.
function showPlace({ state, unit }: Piece) {
  if (state === 'moving') return true;
  const row = unit.record;
  return row && (row.place === 'next' || row.place === 'paused' || row.wait?.piece || row.wait?.day);
}
// Everything about one piece of work, from any page: where it stands, what waits for him, why it is done, its steps and
// what happened.
export function WorkView({ whole, write }: { whole: Unit; write?: true | string }) {
  const { id } = whole;
  const { say, work, place, conversation, line, progress: sections } = useScreen();
  const { visit, hint } = useReveal();
  const asked = useAsked();
  const { openAgent } = useAnswering();
  const nameOfStopped = useStoppedName();
  const stops = asked.agents.filter(agent => agent.unit?.id === id);
  const pieces = usePieces();
  const { targets } = useWaitingItems(pieces);
  const live = useLive();
  const rows = pageOrder(work, place, [...pieces.open, ...pieces.today], live, conversation, line, {
    ...asDisplayed(sections),
    targets,
  });

  const [piece] = piecesOf(work, { kind: 'work', unit: whole }, asked);
  const { state, steps, unit } = piece;
  const { row } = unit;
  const at = lineOfPiece(work, piece);
  const progress = useCurrent(piece, asked, live);
  const { current, description, report } = progress;

  const inNeed = useNeedIn()(piece);
  const over = isOver(unit.state);
  const waits = asked.rowsOf(steps, unit.record?.wait);
  const thing = pieceThing(id);
  const { tool, box } = useAwayTool(thing, {
    number: unit.kind === 'lone' ? unit.row.id : null,
    first: usePieceAway()(piece, waits.length),
  });
  const away = useAwayFoot(thing);
  const stands = usePageStands(piece, progress, away);
  const foot = useWorkFoot(row, away, box, write);
  const actions = row.board ? foot : undefined;

  return (
    <PopView
      title={nameOf(row)}
      quiet={
        <Quiet wrap>
          <HolderOf unit={unit} />
          <Took since from={row.started} to={over ? (doneAt(unit) ?? row.finished) : null} over={over} />
        </Quiet>
      }
      tools={<View style={{ flexDirection: 'row' }}>{!!row.board && !over && !away && tool}</View>}
      above={actions?.above}
      foot={{
        act: actions?.act,
        unit: 'unitWork',
        beside: besideOf(
          rows,
          rows.findIndex(entry => entry.unit.id === id),
          pieceAsPop,
        ),
      }}
    >
      <Refusal />
      <NowPart
        stands={stands}
        placement={!away && at && showPlace(piece) ? say(lineNames[at.line]) : undefined}
        sign={!away && state !== 'moving' && signOf(state, 14)}
        done={state === 'done' && unit.state === 'done'}
        blocked={progress.blocked}
        step={description}
        more={[report, ...parentLines(piece, work.at, say)]}
      >
        {!away && current?.note && state === 'moving' && <Words style={{ marginTop: 6 }}>{current.note}</Words>}
        {!away &&
          openAgent &&
          stops.map(stop => (
            <View key={stop.id}>
              <IconButton
                act="talk"
                look="lead"
                style={{ alignSelf: 'flex-start', marginTop: 8 }}
                testID={`work-go-${stop.id}`}
                {...stopWords(say, stop.why, stop.id === conversation, nameOfStopped(stop))}
                onPress={() => visit(stop.id, stop.why === 'permission', () => openAgent(stop.id))}
              />
              {hint(stop.id) && <Words as="note">{hint(stop.id)}</Words>}
            </View>
          ))}
        <Controls unit={unit} />
        {!!row.board && !away && !stops.length && <PiecePrompt piece={piece} />}
        {inNeed && !away && <NeedPart inNeed={inNeed} />}
      </NowPart>
      <AskBlock questions={waits} />
      <WhyPart row={row} step={current} />
      {unit.kind === 'purpose' && unit.row.steps.length ? (
        <StepsPart purpose={unit.row} />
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
