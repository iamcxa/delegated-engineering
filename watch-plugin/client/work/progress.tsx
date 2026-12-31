import type { WaitTarget } from './waiting-order.ts';
import { parentLines, type Halt } from './halts.ts';
import { PieceControls, canMove, usePendingPiece } from './piece-controls.tsx';
import { loadOf } from './record-words.ts';
import { hasRegister } from './register.ts';
import { Unregistered } from './unregistered.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { useWorkAsk } from './work-box.tsx';
import { useNews } from './following.tsx';
import { useState } from 'react';
import { View } from 'react-native';
import { nameOfNeed } from '../../shared/need.ts';
import { pieceThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useTaking } from './taking.tsx';
import { nameOf, pieceNumber, stepLine, pieceTitle } from './model.ts';
import { AskMe, NeedCount } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Arrow, Press, Words, faded, his, useScreen, type Pop } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { Course, useWay, Since, Drawn } from './course.tsx';
import { Stretch } from './track.tsx';
import { useLive } from './live.ts';
import { servedBy } from './served.ts';
import { askedBy, byAgent, byLine, lines, movesOf, type Line, type Piece } from './view.ts';
import { useAsked } from './waiting-list.tsx';
import { useIds } from './stands.tsx';
import { ago, clock, lastOf, calledOf } from './model.ts';
import { Small } from './rows.tsx';
import { Empty, Row, type Bit } from './rows.tsx';
import { asBits, signOf, usePieceStands } from './stands.tsx';
import { StuckPiece } from './stuck.tsx';

import type { Word } from './words.ts';

export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
type PieceProps = { piece: Piece; active?: boolean; bet?: string };
export function PieceRow({ piece, active, bet }: PieceProps) {
  const { unit } = piece;
  const { say, work, wide, waiting } = useScreen();
  const news = useNews(unit.row.board, unit.id);
  const missed = useWorkAsk(unit.row).failed && { text: say('missedRow'), tone: 'danger' as const };
  const record = unit.record;
  const pending = usePendingPiece();
  const stands = usePieceStands();
  const id = pieceNumber(unit.row, unit.record) ?? say('whole');
  const pop = pieceAsPop(piece);
  const target = waiting?.targets.get(unit.id);
  if (waiting && target)
    return <StoppedFor piece={piece} target={target} go={() => waiting.go(target.key)} extra={[missed, news, bet]} />;
  if (record && ((!active && record.place !== 'done') || record.requested || canMove(work, record))) {
    const message = pending(record);
    return (
      <Row
        testID={`work-unit-${unit.id}`}
        id={id}
        title={nameOf(unit.row)}
        bits={message ? [message] : [missed, news, ...parentLines(piece, work.at, say), ...asBits(stands(piece)), bet]}
        pop={pop}
        lineEnd={wide || message ? 'beside' : 'below'}
        act={canMove(work, record) && <PieceControls row={record} />}
      />
    );
  }

  return <BoardRow piece={piece} active={active} bet={bet} news={news} missed={missed} />;
}
function stopLabel(target: WaitTarget, say: ReturnType<typeof useScreen>['say']) {
  return 'stop' in target
    ? say(target.stop.why === 'permission' ? 'haltPermission' : 'haltError')
    : say('stoppedFor', { id: target.id });
}

function StoppedFor({ piece, target, go, extra }: { piece: Piece; target: WaitTarget; go: () => void; extra: Bit[] }) {
  const { say, colors, phone, work, wide } = useScreen();
  const { unit, steps } = piece;
  const { record } = unit;
  const pending = usePendingPiece();
  const message = record && pending(record);
  const way = useWay(unit.row.board, unit.id, unit.kind === 'purpose' ? steps : []);
  const bits =
    'stop' in target
      ? haltBits(piece, target.stop, work.at, say)
      : [{ text: stopLabel(target, say), tone: 'his' as const }];
  const card = (
    <Press
      testID={`work-unit-${unit.id}`}
      onPress={go}
      hover={colors.surface2}
      style={{ minHeight: phone ? 44 : 32, paddingVertical: 8 }}
    >
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <PieceNumber unit={unit} />
        <View style={{ flex: 1 }}>
          <Words bold>{nameOf(unit.row)}</Words>
          <Small wrap bits={[...bits, message, ...extra]} />
        </View>
      </View>
      {!!way.rows.length && (
        <View style={{ flexDirection: 'row' }}>
          <Drawn way={way} />
        </View>
      )}
    </Press>
  );
  if (!record || !canMove(work, record)) return card;
  const beside = wide || !!message;
  return (
    <View style={{ flexDirection: beside ? 'row' : 'column', gap: 4 }}>
      <View style={beside && { flex: 1, minWidth: 0 }}>{card}</View>
      <View style={{ alignSelf: beside ? 'center' : 'flex-end' }}>
        <PieceControls row={record} />
      </View>
    </View>
  );
}
function showMoving({ state, unit }: Piece) {
  return state === 'moving' || (unit.record?.place === 'doing' && ['his', 'lost'].includes(state));
}
function BoardRow({ piece, active, bet, news, missed }: PieceProps & { news: Bit; missed: Bit }) {
  const { say, work } = useScreen();
  const stands = usePieceStands()(piece);
  const { unit, state } = piece;

  const id = pieceNumber(unit.row, unit.record) ?? say('whole');
  const pop = pieceAsPop(piece);
  const inNeed = useNeedIn()(piece);
  const { held, mayTell } = useNeeding();
  const told = held.find(row => inNeed && nameOfNeed(row) === nameOfNeed(inNeed.need));
  const going = useTaking().of(pieceThing(unit.id));
  const preset = usePresetHold();
  const countdown = preset(piece, 'silent') ?? preset(piece, 'stuck');
  if (countdown) return countdown;
  if (going?.state === 'held') return <AwayCount last={going} id={id} out="away" />;
  if (told) return <NeedCount told={told} id={id} title={nameOf(unit.row)} by={inNeed?.step.by ?? null} pop={pop} />;
  if (state === 'stuck') return <StuckPiece piece={piece} />;
  if (state === 'halted') return <Halted piece={piece} />;
  if (state === 'silent') return <QuietPiece piece={piece} missed={missed} />;
  if (active && showMoving(piece)) return <Moving piece={piece} extra={[missed, news]} />;
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      id={id}
      lead={active ? <PieceNumber unit={unit} /> : undefined}
      tone={['his', 'lost', 'needs'].includes(state) ? 'his' : 'muted'}
      title={nameOf(unit.row)}
      bits={[inNeed?.failure, missed, news, ...parentLines(piece, work.at, say), ...asBits(stands), bet]}
      sign={signOf(state)}
      act={state === 'needs' && inNeed && !inNeed.away && mayTell(inNeed.need) && <AskMe row inNeed={inNeed} />}
      pop={pop}
    />
  );
}

function haltBits(piece: Piece, stop: Halt, now: string, say: ReturnType<typeof useScreen>['say']): Bit[] {
  const permission = stop.why === 'permission';
  const when = say('waited', { time: ago(stop.since, now, say) });
  const label = stop.step && piece.unit.kind === 'purpose' && stepLine(piece.steps, stop.step, say);
  return [
    { text: say(permission ? 'haltPermission' : 'haltError'), tone: 'his' },
    when,
    label,
    ...parentLines(piece, now, say),
  ];
}
function Halted({ piece }: { piece: Piece }) {
  const { work, say, phone } = useScreen();
  const stop = useAsked().agents.find(a => a.unit?.id === piece.unit.id);
  if (!stop) return null;
  return (
    <Row
      testID={`work-unit-${piece.unit.id}`}
      lead={<PieceNumber unit={piece.unit} />}
      title={nameOf(piece.unit.row)}
      bits={haltBits(piece, stop, work.at, say)}
      sign={!phone && signOf('halted')}
      to={phone ? false : 'right'}
      pop={pieceAsPop(piece)}
    />
  );
}
export function PieceNumber({ unit }: { unit: Piece['unit'] }) {
  const { say } = useScreen();
  const since = unit.row.started;
  return (
    <View style={{ width: 50 }}>
      <Words as="note" tone="muted" bold>
        {pieceNumber(unit.row, unit.record) ?? say('whole')}
      </Words>
      {since && (
        <Words as="small" tone="muted">
          {say('startedOn', { date: clock(since).split(' ')[0] })}
        </Words>
      )}
    </View>
  );
}
function QuietPiece({ piece, missed }: { piece: Piece; missed: Bit }) {
  const { say, work } = useScreen();
  const { unit } = piece;
  const stands = usePieceStands()(piece);
  const news = useNews(unit.row.board, unit.id);
  const ask = usePieceAsk(piece);
  const silent = piece.steps.find(s => s.state === 'silent');
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      lead={<PieceNumber unit={unit} />}
      tone="muted"
      title={nameOf(unit.row)}
      bits={[
        ask.status || missed || news,
        ...parentLines(piece, work.at, say),
        stands.state,
        unit.kind === 'purpose' && silent ? stepLine(piece.steps, silent, say) : stands.who,
      ]}
      under={stands.more.map(bit => typeof bit === 'string' && bit)}
      sign={signOf(piece.state)}
      act={ask.act}
      pop={pieceAsPop(piece)}
    />
  );
}

function Moving({ piece, extra }: { piece: Piece; extra: Bit[] }) {
  const { unit } = piece;
  const { say, work, wide, phone, open, colors } = useScreen();
  const { way, bits, steps, stuck, held, live } = useMoving(piece, extra);
  const delta = <Since count={way.fresh} />;
  return (
    <>
      <Press
        testID={`work-unit-${unit.id}`}
        onPress={() => open(pieceAsPop(piece))}
        hover={colors.surface2}
        style={{ flexDirection: 'row', gap: 12, minHeight: phone ? 44 : 38, alignItems: 'flex-start' }}
      >
        <PieceNumber unit={unit} />
        <View style={{ flex: 1 }}>
          <Words bold>{nameOf(unit.row)}</Words>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {!way.rows.length && (
              <View style={{ width: 22 }}>
                <Stretch look={steps.some(live) ? 'moving' : 'idle'} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Small bits={bits} />
            </View>
          </View>
          {!wide && delta}
        </View>
        {wide && <View style={{ alignSelf: 'flex-end' }}>{delta}</View>}
      </Press>
      {stuck && (
        <Press
          onPress={() => open({ kind: 'step', board: unit.row.board, id: stuck.id })}
          hover={colors.surface2}
          style={{ minHeight: phone ? 44 : 32, justifyContent: 'center' }}
        >
          <Words tone="danger">{say('stuckIn', { count: held, time: ago(stuck.updated, work.at, say) })}</Words>
        </Press>
      )}
      {!!way.rows.length && <Course way={way} steps={steps} board={unit.row.board} id={unit.id} />}
    </>
  );
}
export const lineNames: Record<Line, Word> = {
  doing: 'barMoving',
  next: 'lineNext',
  waiting: 'barWaits',
  paused: 'linePause',
  today: 'barToday',
};
function useGoal() {
  const { work } = useScreen();
  return ({ unit: { row } }: Piece) => servedBy(work, row, 'card' in row ? row.card : undefined);
}
function Reason({ piece }: { piece: Piece }) {
  const { say, open, colors, phone } = useScreen();
  const { outcome, bet } = useGoal()(piece);
  if (!outcome || !bet)
    return (
      <Words tone="muted" as="small" style={{ marginVertical: 6 }}>
        {say('noBetYet')}
      </Words>
    );
  const text = say('aim', { goal: nameOf(outcome), bet: nameOf(bet) });
  return (
    <Press
      testID="work-reason"
      hint={{ word: text, side: 'above' }}
      hover={colors.surface2}
      onPress={() => open({ kind: 'outcome', id: outcome.id })}
      style={{
        minHeight: phone ? 44 : 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginVertical: phone ? -4 : -2,
      }}
    >
      <Words as="small" tone="muted" lines={1} style={{ flexShrink: 1 }}>
        {say('goalPrefix', { goal: nameOf(outcome) })}
      </Words>
      <Words as="small" tone="muted">
        ›
      </Words>
      <Words as="small" tone="soft" lines={1} style={{ flexShrink: 0, maxWidth: '60%' }}>
        {nameOf(bet)}
      </Words>
    </Press>
  );
}
function Preview({ piece, line }: { piece: Piece; line: Line }) {
  const { say, wide, phone, waiting } = useScreen();
  const goal = useGoal();
  const stands = usePieceStands();
  const target = waiting?.targets.get(piece.unit.id);
  const reason = target ? stopLabel(target, say) : ['waiting', 'paused'].includes(line) && stands(piece).state;
  const unchecked = line === 'today' && goal(piece).untried && say('untried');
  const text = (typeof reason === 'object' ? reason?.text : reason) || unchecked;
  const tone = target ? 'his' : typeof reason === 'object' && reason?.tone === 'danger' ? 'danger' : 'muted';
  const side = wide || phone;
  return (
    <View
      style={{
        flexDirection: side ? 'row' : 'column',
        gap: side ? 10 : 0,
        ...lightOf(waiting?.bright.has(piece.unit.id)),
      }}
    >
      <Words tone="soft" lines={wide ? 1 : 2} style={{ flexShrink: 1 }}>
        {pieceTitle(piece.unit.row, piece.unit.record)}
      </Words>
      {!!text && (
        <Words tone={tone} as={wide ? 'body' : 'small'} lines={1}>
          {text}
        </Words>
      )}
    </View>
  );
}
function useBetLabel(bets: Set<string | undefined>, showFirst: boolean) {
  const goal = useGoal();
  const { say } = useScreen();
  return (piece: Piece) => {
    const { bet } = goal(piece);
    if (!bet || bets.has(bet.id)) return;
    return showFirst ? say('namedBet', { name: nameOf(bet) }) : nameOf(bet);
  };
}
function lightOf(bright?: boolean) {
  return bright ? { backgroundColor: faded(his.fill, '38'), borderRadius: 8 } : undefined;
}
function Fold({
  line,
  rows,
  bets,
  showFirst,
}: {
  showFirst: boolean;
  line: Line;
  rows: Piece[];
  bets: Set<string | undefined>;
}) {
  const { say, phone, colors, wide, waiting } = useScreen();
  const [open, set] = useState(false);
  const label = useBetLabel(bets, showFirst);
  const visible = open ? rows : rows.slice(0, showFirst ? 1 : 0);
  const single = showFirst && rows.length === 1;
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border }}>
      <Press
        testID={`work-place-${line}`}
        disabled={single}
        open={open}
        hover={colors.surface2}
        onPress={() => set(!open)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: phone ? 48 : 36,
          gap: wide ? 12 : 8,
          paddingVertical: wide ? 0 : 6,
        }}
      >
        <View style={{ width: wide ? 104 : 96, flexDirection: 'row', gap: 6 }}>
          <Words bold>{say(lineNames[line])}</Words>
          <Words tone="muted">{say('pieceCount', { count: rows.length })}</Words>
        </View>
        <View style={{ flex: 1 }}>{!visible.length && <Preview piece={rows[0]} line={line} />}</View>
        {!single && <Arrow to={open ? 'up' : 'down'} />}
      </Press>
      {visible.map(piece => (
        <View key={piece.unit.id} style={lightOf(waiting?.bright.has(piece.unit.id))}>
          <PieceRow piece={piece} bet={label(piece)} />
        </View>
      ))}
    </View>
  );
}
function Places({
  groups,
  bets,
  combined,
}: {
  groups: Map<Line, Piece[]>;
  bets: Set<string | undefined>;
  combined?: boolean;
}) {
  const { colors, say, phone } = useScreen();
  const [open, set] = useState(false);
  const rest = lines.slice(1).filter(line => groups.get(line)?.length);
  const idle = !combined && !groups.get('doing')?.length;
  const folds = rest.map(line => (
    <Fold showFirst={idle && line === 'next'} key={line} line={line} rows={groups.get(line) ?? []} bets={bets} />
  ));
  if (!combined || !rest.length) return folds;
  const summary = rest
    .map(line => `${say(lineNames[line])} ${say('pieceCount', { count: groups.get(line)?.length ?? 0 })}`)
    .join(' · ');
  return (
    <>
      <Press
        testID="work-agent-places"
        open={open}
        hover={colors.surface2}
        onPress={() => set(!open)}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: phone ? 44 : 36, gap: 6 }}
      >
        <Words tone="muted" lines={1} style={{ flex: 1 }}>
          {summary}
        </Words>
        <Arrow to={open ? 'up' : 'down'} />
      </Press>
      {open && folds}
    </>
  );
}
function Count({ agent, active }: { agent?: string; active: Piece[] }) {
  const { say, work } = useScreen();
  const registered = hasRegister(work) && !agent;
  const rows = active.flatMap(p => p.unit.record ?? []);
  const stuck = active.filter(p => p.state === 'stuck').length;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
      <Words as={agent ? 'small' : 'body'} tone={agent ? 'muted' : 'plain'} bold={!agent}>
        {say('barMoving')}
      </Words>
      <Words as={agent ? 'small' : 'body'} tone="muted">
        {say('pieceCount', { count: active.length })}
        {registered && say('comma')}
      </Words>
      {!!stuck && (
        <Words as="note" tone="danger">
          {say(registered ? 'belowLimit' : 'lineStuck', { count: stuck })}
          {registered && say('comma')}
        </Words>
      )}
      {registered && <Words tone="muted">{loadOf(rows, say)}</Words>}
      {registered && active.length > 2 && !(active.length === 3 && rows.some(r => r.allowed)) && (
        <Words tone="plain">
          {say('comma')}
          {say('overTwo', { n: active.length - 2 })}
        </Words>
      )}
    </View>
  );
}
function Heading({ agent, active }: { agent?: string; active: Piece[] }) {
  const { wide, say, incomplete } = useScreen();
  const side = wide || !!agent;
  return (
    <View
      style={{
        flexDirection: side ? 'row' : 'column',
        alignItems: side ? 'baseline' : 'flex-start',
        gap: side ? 12 : 4,
        marginVertical: 4,
      }}
    >
      <Words bold lines={1} style={agent ? { flexShrink: 1 } : { fontSize: 18, lineHeight: 28 }}>
        {agent ?? say('progress')}
      </Words>
      {(!!active.length || (!agent && !incomplete)) && <Count agent={agent} active={active} />}
    </View>
  );
}
function Block({ pieces, agent }: { pieces: Piece[]; agent?: string }) {
  const { work, say, colors, incomplete, place, waiting } = useScreen();
  const goal = useGoal();
  const groups = byLine(work, pieces);
  const active = groups.get('doing') ?? [];
  const bets = new Set(active.map(p => goal(p).bet?.id));
  const helped = place.kind === 'mine' && place.whose.worker?.unit;
  return (
    <View style={{ borderBottomWidth: 1, borderColor: colors.border }}>
      <Heading agent={agent} active={active} />
      {!active.length && !agent && !incomplete && <Empty text={say(pieces.length ? 'noneDoing' : 'emptyWork')} />}
      {active.map((piece, i) => {
        const prev = i ? goal(active[i - 1]).bet : undefined;
        return (
          <View
            key={piece.unit.id}
            style={{
              paddingBottom: i === active.length - 1 ? 8 : 0,
              ...(helped === piece.unit.id && {
                backgroundColor: colors.surface1,
                borderWidth: 1,
                borderRadius: 10,
                borderColor: colors.border,
                paddingHorizontal: 8,
                marginHorizontal: -9,
              }),
              ...lightOf(waiting?.bright.has(piece.unit.id)),
            }}
          >
            {(!prev || prev !== goal(piece).bet) && <Reason piece={piece} />}
            <PieceRow piece={piece} active />
            {!waiting?.targets.has(piece.unit.id) && !showMoving(piece) && piece.unit.kind === 'purpose' && (
              <RestCourse piece={piece} />
            )}
          </View>
        );
      })}
      {!agent && <Unregistered />}
      <Places groups={groups} bets={bets} combined={!!agent} />
    </View>
  );
}
function RestCourse({ piece: { unit, steps } }: { piece: Piece }) {
  const way = useWay(unit.row.board, unit.id, steps);
  return way.rows.length ? (
    <>
      <Course way={way} steps={steps} board={unit.row.board} id={unit.id} />
      <Since count={way.fresh} />
    </>
  ) : null;
}
export function ProgressPart() {
  const { place, work, say } = useScreen();
  const { open, today } = usePieces();
  const pieces = [...open, ...today];
  if (place.kind !== 'all' || !pieces.length) return <Block pieces={pieces} />;
  const by = byAgent(work, pieces, place.back?.id);
  return (
    <View testID="work-progress">
      <Words bold style={{ fontSize: 18, lineHeight: 28 }}>
        {say('progress')}
      </Words>
      {hasRegister(work) && (
        <Words tone="muted" as="small">
          {say('limitAll', { n: by.size - Number(by.has('')) })}
        </Words>
      )}
      <Unregistered />
      {[...by].map(([id, rows]) => (
        <Block key={id} agent={id ? (calledOf(work, id, say) ?? say('notPlaced')) : say('noOneOwns')} pieces={rows} />
      ))}
    </View>
  );
}

function movingTimes(
  piece: Piece,
  current: Piece['steps'][number] | undefined,
  live: ReturnType<typeof useLive>,
  screen: ReturnType<typeof useScreen>,
) {
  const { work, say } = screen;
  if (piece.quiet?.length) return parentLines(piece, work.at, say);
  const at = current?.updated ?? lastOf(piece.unit);
  return [current && live(current) ? say('runningNow') : say('noMove', { time: ago(at, work.at, say) })];
}
function useMoving(piece: Piece, extra: Bit[]) {
  const { unit, steps } = piece;
  const screen = useScreen();
  const { say, work } = screen;
  const { asks, halted } = useAsked();
  const { newest, stuck, held } = movesOf(
    steps.filter(step => !halted.has(step)),
    asks,
  );
  const current = newest ?? steps.find(s => s.state === 'working') ?? steps.find(s => s.state === 'waiting');
  const way = useWay(unit.row.board, unit.id, unit.kind === 'purpose' ? steps : []);
  const n = way.rows.findIndex(r => r.step === current) + 1;
  const ids = useIds()(askedBy(steps, asks));
  const live = useLive();
  const number =
    current && n
      ? stepLine(
          way.rows.map(r => r.step),
          current,
          say,
          true,
        )
      : undefined;
  const end = current?.eta;
  const eta = end && Date.parse(end) > Date.parse(work.at) ? ago(work.at, end, say) : undefined;
  const report = current?.percent != null && `${current.percent}%`;
  const bits = [
    ...extra,
    number,
    ...movingTimes(piece, current, live, screen),
    [report, eta && say('stepLeft', { time: eta })].filter(Boolean).join(say('comma')),
    ids && (newest && !unit.record ? say('alsoWaits', { ids }) : `${ids} ${say('waiting')}`),
    !n && current?.news,
  ];
  return { way, bits, steps, stuck, held, live };
}
