import type { WaitTarget } from './waiting-order.ts';
import { parentLines, quietBits, whyOf, type Halt } from './halts.ts';
import { PieceControls, canMove, usePendingPiece } from './piece-controls.tsx';
import { loadOf, runningOf } from './record-words.ts';
import { hasRegister } from './register.ts';
import { Unregistered } from './unregistered.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { useWorkAsk } from './work-box.tsx';
import { useNews } from './following.tsx';
import { useState, type ReactNode, type ComponentProps } from 'react';
import { View } from 'react-native';
import { nameOfNeed } from '../../shared/need.ts';
import { pieceThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useTaking } from './taking.tsx';
import {
  nameOf,
  pieceNumber,
  stepLine,
  pieceTitle,
  stageName,
  ago,
  clock,
  lastOf,
  calledOf,
  dayTime,
} from './model.ts';
import { AskMe, NeedCount } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Arrow, Press, Words, faded, his, useScreen, type Pop } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { CardBar, useWay, Drawn } from './course.tsx';
import { useCardStyle, useGroupStyle } from './waiting-section.tsx';
import { useLive } from './live.ts';
import { askedBy, byAgent, linkOf, goalOf, movesOf, progressOrder, type Line, type Piece } from './view.ts';
import { useAsked } from './waiting-list.tsx';
import { useIds } from './stands.tsx';
import { Empty, Numeral, Row, WrappedBits, numberWidth, type Bit } from './rows.tsx';
import { asBits, signOf, usePieceStands } from './stands.tsx';
import { StuckPiece } from './stuck.tsx';

import type { Word } from './words.ts';

export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
type PieceProps = { piece: Piece; active?: boolean; bet?: string };
export function PieceRow({ piece, active, bet }: PieceProps) {
  const { unit } = piece;
  const { say, work, wide, waiting } = useScreen();
  const news = useNews(unit.row.board, unit.id);
  const missed: Bit = useWorkAsk(unit.row).failed && { text: say('missedRow'), tone: active ? 'muted' : 'danger' };
  const record = unit.record;
  const pending = usePendingPiece();
  const stands = usePieceStands();
  const id = pieceNumber(unit.row, unit.record) ?? say('whole');
  const pop = pieceAsPop(piece);
  const target = waiting?.targets.get(unit.id);
  const bar = active && <BarLine piece={piece} single={!!target} />;
  if (target)
    return (
      <StoppedFor
        piece={piece}
        target={target}
        go={() => waiting?.go(target.key)}
        extra={[missed, news, bet]}
        bar={bar}
      />
    );
  if (record && ((!active && record.place !== 'done') || record.requested || canMove(work, record))) {
    const message = pending(record);
    return (
      <PieceLine
        piece={piece}
        testID={`work-unit-${unit.id}`}
        id={id}
        title={nameOf(unit.row)}
        bits={message ? [message] : [missed, news, ...parentLines(piece, work.at, say), ...asBits(stands(piece)), bet]}
        pop={pop}
        lineEnd={wide || message ? 'beside' : 'below'}
        act={canMove(work, record) && <PieceControls row={record} />}
        card={active}
      >
        {bar}
      </PieceLine>
    );
  }

  return <BoardRow piece={piece} bar={bar} bet={bet} news={news} missed={missed} />;
}
function stopLabel(target: WaitTarget, say: ReturnType<typeof useScreen>['say']) {
  return 'stop' in target
    ? say(target.stop.why === 'permission' ? 'haltPermission' : 'haltError')
    : say('stoppedFor', { id: target.id });
}

function StoppedFor({
  piece,
  target,
  go,
  extra,
  bar,
}: {
  piece: Piece;
  target: WaitTarget;
  go: () => void;
  extra: Bit[];
  bar: ReactNode;
}) {
  const { say, work, wide } = useScreen();
  const { unit, steps } = piece;
  const { record } = unit;
  const pending = usePendingPiece();
  const message = record && pending(record);
  const step = !('stop' in target) && steps.find(row => row.questions.includes(target.key));
  const label = step && unit.kind === 'purpose' && stepLine(steps, step, say);
  const bits: Bit[] =
    'stop' in target
      ? haltBits(piece, target.stop, work.at, say, !!bar)
      : [label && { text: label, short: true, tone: 'muted' }, { text: stopLabel(target, say), tone: 'his' }];
  bits.push(message, ...extra);
  const card = bar ? (
    <PieceLine
      piece={piece}
      card
      id={pieceNumber(unit.row, unit.record) ?? say('whole')}
      testID={`work-unit-${unit.id}`}
      title={nameOf(unit.row)}
      onPress={go}
      bits={bits}
    >
      {bar}
    </PieceLine>
  ) : (
    <WaitingLink piece={piece} bits={bits} go={go} />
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
function WaitingLink({ piece: { unit, steps }, bits, go }: { piece: Piece; bits: Bit[]; go: () => void }) {
  const { colors, phone } = useScreen();
  const way = useWay(unit.row.board, unit.id, unit.kind === 'purpose' ? steps : []);
  return (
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
          <WrappedBits bits={bits} />
        </View>
      </View>
      {!!way.rows.length && (
        <View style={{ flexDirection: 'row' }}>
          <Drawn way={way} />
        </View>
      )}
    </Press>
  );
}
function showMoving({ state, unit }: Piece) {
  return state === 'moving' || (unit.record?.place === 'doing' && ['his', 'lost'].includes(state));
}
function BoardRow({ piece, bar, bet, news, missed }: PieceProps & { news: Bit; missed: Bit; bar: ReactNode }) {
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
  if (state === 'stuck') return <StuckPiece piece={piece} bar={bar} />;
  if (state === 'halted') return <Halted piece={piece} bar={bar} />;
  if (state === 'silent') return <QuietPiece piece={piece} bar={bar} missed={missed} />;
  if (bar && showMoving(piece)) return <Moving piece={piece} extra={[missed, news]} bar={bar} />;
  return (
    <PieceLine
      piece={piece}
      testID={`work-unit-${unit.id}`}
      id={id}
      card={!!bar}
      tone={['his', 'lost', 'needs'].includes(state) ? 'his' : 'muted'}
      title={nameOf(unit.row)}
      bits={[inNeed?.failure, missed, news, ...parentLines(piece, work.at, say), ...asBits(stands), bet]}
      sign={signOf(state)}
      act={state === 'needs' && inNeed && !inNeed.away && mayTell(inNeed.need) && <AskMe row inNeed={inNeed} />}
      pop={pop}
    >
      {bar}
    </PieceLine>
  );
}

function haltBits(
  piece: Piece,
  stop: Halt,
  now: string,
  say: ReturnType<typeof useScreen>['say'],
  card: boolean,
): Bit[] {
  const permission = stop.why === 'permission';
  const when = say('waited', { time: ago(stop.since, now, say) });
  const label = stop.step && piece.unit.kind === 'purpose' && stepLine(piece.steps, stop.step, say);
  return [
    { text: say(permission ? 'haltPermission' : 'haltError'), tone: 'his' },
    when,
    label,
    card && permission && whyOf(stop, say),
    ...parentLines(piece, now, say),
  ];
}
function Halted({ piece, bar }: { piece: Piece; bar: ReactNode }) {
  const { work, say, phone } = useScreen();
  const stop = useAsked().agents.find(a => a.unit?.id === piece.unit.id && (!a.step || piece.steps.includes(a.step)));
  if (!stop) return null;
  return (
    <PieceLine
      piece={piece}
      testID={`work-unit-${piece.unit.id}`}
      card={!!bar}
      id={pieceNumber(piece.unit.row, piece.unit.record) ?? say('whole')}
      lead={bar ? undefined : <PieceNumber unit={piece.unit} />}
      title={nameOf(piece.unit.row)}
      bits={haltBits(piece, stop, work.at, say, !!bar)}
      sign={!phone && signOf('halted')}
      to={phone ? false : 'right'}
      pop={pieceAsPop(piece)}
    >
      {bar}
    </PieceLine>
  );
}
function useStart(unit: Piece['unit']) {
  const { say } = useScreen();
  return unit.row.started && say('startedOn', { date: clock(unit.row.started).split(' ')[0] });
}
export function PieceLine({
  piece: { unit, steps },
  bits = [],
  ...props
}: ComponentProps<typeof Row> & { piece: Piece }) {
  const { chinese } = useScreen();
  const date = useStart(unit);
  const flat = props.card && (unit.kind === 'lone' || !steps.length);
  const stage = unit.kind === 'lone' && unit.row.stage;
  const line = flat ? [stage && stageName(stage, chinese), ...bits, date] : bits;
  return <Row {...props} bits={line} />;
}
function Started({ unit }: { unit: Piece['unit'] }) {
  const since = useStart(unit);
  return (
    since && (
      <Words as="small" tone="muted">
        {since}
      </Words>
    )
  );
}
export function PieceNumber({ unit }: { unit: Piece['unit'] }) {
  const { say } = useScreen();
  return (
    <View style={{ width: numberWidth }}>
      <Numeral id={pieceNumber(unit.row, unit.record) ?? say('whole')} />
      <Started unit={unit} />
    </View>
  );
}
function QuietPiece({ piece, missed, bar }: { piece: Piece; missed: Bit; bar: ReactNode }) {
  const { say, work } = useScreen();
  const { unit } = piece;
  const stands = usePieceStands()(piece);
  const news = useNews(unit.row.board, unit.id);
  const ask = usePieceAsk(piece);
  const silent = piece.steps.find(s => s.state === 'silent');
  return (
    <PieceLine
      piece={piece}
      testID={`work-unit-${unit.id}`}
      card={!!bar}
      id={pieceNumber(unit.row, unit.record) ?? say('whole')}
      lead={bar ? undefined : <PieceNumber unit={unit} />}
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
    >
      {bar}
    </PieceLine>
  );
}

function BarLine({ piece: { unit, steps }, single }: { piece: Piece; single: boolean }) {
  const { wide, say } = useScreen();
  const way = useWay(unit.row.board, unit.id, unit.kind === 'purpose' ? steps : []);
  if (!way.rows.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
      <CardBar way={way} board={unit.row.board} single={single} />
      {way.fresh > 0 && (
        <Words testID="work-since" as="small">
          {say(wide ? 'sinceLook' : 'justDone', { count: way.fresh })}
        </Words>
      )}
      <Started unit={unit} />
    </View>
  );
}

function Moving({ piece, extra, bar }: { piece: Piece; extra: Bit[]; bar: ReactNode }) {
  const { unit } = piece;
  const { say, work, phone, open, colors } = useScreen();
  const { bits, detail, stuck, held } = useMoving(piece, extra);
  return (
    <PieceLine
      piece={piece}
      card
      testID={`work-unit-${unit.id}`}
      id={pieceNumber(unit.row, unit.record) ?? say('whole')}
      title={nameOf(unit.row)}
      bits={bits}
      under={[detail]}
      pop={pieceAsPop(piece)}
    >
      {stuck && (
        <Press
          onPress={() => open({ kind: 'step', board: unit.row.board, id: stuck.id })}
          hover={colors.surface2}
          style={{ minHeight: phone ? 44 : 32, justifyContent: 'center' }}
        >
          <Words tone="danger">{say('stuckIn', { count: held, time: ago(stuck.updated, work.at, say) })}</Words>
        </Press>
      )}
      {bar}
    </PieceLine>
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
  return (piece: Piece) => goalOf(work, piece);
}
function Reason({ piece, count }: { piece: Piece; count: number }) {
  const { say, open, colors, phone, pending, historyFailed, work, place, conversation } = useScreen();
  const { outcome, bet } = useGoal()(piece);
  if (pending === 'work' || historyFailed !== undefined) return null;
  if (work.goals && place.kind === 'mine' && bet?.id === linkOf(work, place, conversation)) return null;
  if (!outcome || !bet)
    return (
      <View style={{ marginVertical: 6, paddingHorizontal: 4 }}>
        <WrappedBits bits={[say('noBetYet'), say('pieceCount', { count })]} />
      </View>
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
        paddingHorizontal: 4,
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
function simpleIdle({ state, unit: { record } }: Piece, work: ReturnType<typeof useScreen>['work']) {
  return state !== 'silent' && !(record && (record.requested || canMove(work, record)));
}
function Fold({
  line,
  rows,
  bets,
  showFirst,
}: {
  showFirst: boolean;
  line: Line | 'stale';
  rows: Piece[];
  bets: Set<string | undefined>;
}) {
  const { say, phone, colors, wide, waiting, work } = useScreen();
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
        {line === 'stale' ? (
          <Words tone="muted" style={{ flex: 1 }}>
            {say('idlePieces', { count: rows.length })}
          </Words>
        ) : (
          <>
            <View style={{ width: wide ? 104 : 96, flexDirection: 'row', gap: 6 }}>
              <Words bold>{say(lineNames[line])}</Words>
              <Words tone="muted">{say('pieceCount', { count: rows.length })}</Words>
            </View>
            <View style={{ flex: 1 }}>{!visible.length && <Preview piece={rows[0]} line={line} />}</View>
          </>
        )}
        {!single && <Arrow to={open ? 'up' : 'down'} />}
      </Press>
      {visible.map(piece => (
        <View key={piece.unit.id} style={lightOf(waiting?.bright.has(piece.unit.id))}>
          {line === 'stale' && simpleIdle(piece, work) ? (
            <Row
              id={pieceNumber(piece.unit.row, piece.unit.record) ?? say('whole')}
              testID={`work-unit-${piece.unit.id}`}
              title={nameOf(piece.unit.row)}
              bits={[say('lastMove', { time: dayTime(lastOf(piece.unit), work.at, say) }), label(piece)]}
              pop={pieceAsPop(piece)}
            />
          ) : (
            <PieceRow piece={piece} bet={label(piece)} />
          )}
        </View>
      ))}
    </View>
  );
}
function Places({
  rest,
  idle,
  bets,
  combined,
}: {
  rest: ReturnType<typeof progressOrder>['rest'];
  idle: boolean;
  bets: Set<string | undefined>;
  combined?: boolean;
}) {
  const { colors, say, phone } = useScreen();
  const [open, set] = useState(false);
  const folds = rest.map(({ line, rows }) => (
    <Fold showFirst={idle && line === 'next'} key={line} line={line} rows={rows} bets={bets} />
  ));
  if (!combined || !rest.length || (rest.length === 1 && rest[0].line === 'stale')) return folds;
  const summary = rest
    .map(({ line, rows }) =>
      line === 'stale'
        ? say('idlePieces', { count: rows.length })
        : `${say(lineNames[line])} ${say('pieceCount', { count: rows.length })}`,
    )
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
  const { say, work, place } = useScreen();
  const registered = hasRegister(work) && place.kind === 'mine';
  const rows = registered ? runningOf(work, place.whose.id, place.whose.visible) : [];
  const over = rows.length > 2 && !(rows.length === 3 && rows.some(r => r.allowed));
  const idle = rows.length - active.length;
  const stuck = active.filter(p => p.state === 'stuck').length;
  const comma = registered ? say('comma') : '';
  const size = agent ? 'small' : 'body';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: registered ? 0 : 5 }}>
      <Words as={size} tone={agent ? 'muted' : 'plain'} bold={!agent} style={registered && { marginRight: 5 }}>
        {say('barMoving')}
      </Words>
      <Words as={size} tone="muted">
        {say('pieceCount', { count: active.length }) + comma}
      </Words>
      {!!stuck && (
        <Words as="note" tone="danger">
          {say(registered ? 'belowLimit' : 'lineStuck', { count: stuck }) + comma}
        </Words>
      )}
      {registered && <Words tone="muted">{loadOf(rows, say) + (over ? comma : '')}</Words>}
      {over && (
        <Words tone="plain">
          {say('overTwo', { n: rows.length - 2 })}
          {idle > 0 && say('includingIdle', { n: idle })}
        </Words>
      )}
    </View>
  );
}
function Heading({ agent, active }: { agent?: string; active: Piece[] }) {
  const { wide, say, incomplete, work } = useScreen();
  const side = wide || !!agent || !hasRegister(work);
  return (
    <View
      style={{
        flexDirection: side ? 'row' : 'column',
        alignItems: side ? 'baseline' : 'flex-start',
        gap: side ? 12 : 4,
        marginTop: 4,
        marginBottom: active.length ? 10 : 4,
      }}
    >
      <Words bold lines={1} style={agent ? { flexShrink: 1 } : { fontSize: 18, lineHeight: 28 }}>
        {agent ?? say('progress')}
      </Words>
      {(!!active.length || (!agent && !incomplete)) && <Count agent={agent} active={active} />}
    </View>
  );
}
function BetGroup({ rows }: { rows: Piece[] }) {
  const { colors, place, waiting } = useScreen();
  const helped = place.kind === 'mine' && place.whose.worker?.unit;
  const style = useCardStyle();
  return (
    <View style={{ gap: 8, marginBottom: 12 }}>
      <Reason piece={rows[0]} count={rows.length} />
      {rows.map(piece => (
        <View
          key={piece.unit.id}
          style={{
            ...style,
            ...(helped === piece.unit.id && {
              backgroundColor: faded(colors.statusSuccess, '1f'),
              borderColor: colors.statusSuccess,
            }),
            ...lightOf(waiting?.bright.has(piece.unit.id)),
          }}
        >
          <PieceRow piece={piece} active />
        </View>
      ))}
    </View>
  );
}
function Block({ pieces, agent }: { pieces: Piece[]; agent?: string }) {
  const { work, say, colors, incomplete, place, conversation, line } = useScreen();
  const goal = useGoal();
  const { rest, active, stale } = progressOrder(work, pieces, useLive(), place, conversation, line);
  const doing = active.flat();
  const bets = new Set(doing.map(p => goal(p).bet?.id));
  const style = useGroupStyle();
  return (
    <View style={agent ? { borderTopWidth: 1, borderColor: colors.border } : style}>
      <Heading agent={agent} active={doing} />
      {!doing.length && !stale.length && !agent && !incomplete && (
        <Empty text={say(pieces.length ? 'noneDoing' : 'emptyWork')} />
      )}
      {active.map(rows => (
        <BetGroup key={rows[0].unit.id} rows={rows} />
      ))}
      {!agent && <Unregistered />}
      <Places rest={rest} idle={!agent && !doing.length} bets={bets} combined={!!agent} />
    </View>
  );
}
export function ProgressPart() {
  const { place, work, say } = useScreen();
  const { open, today } = usePieces();
  const style = useGroupStyle();
  const pieces = [...open, ...today];
  if (place.kind !== 'all' || !pieces.length) return <Block pieces={pieces} />;
  const by = byAgent(work, pieces, place.back?.id);
  return (
    <View testID="work-progress" style={style}>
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
): Bit[] {
  const { work, say } = screen;
  if (piece.quiet?.length) return piece.quiet.flatMap(stop => quietBits(stop, work.at, say));
  const at = current?.updated ?? lastOf(piece.unit);
  if (current && live(current)) return [{ text: say('runningNow'), tone: 'soft', icon: signOf('moving', 10) }];
  return [say('noMove', { time: ago(at, work.at, say) })];
}
function useMoving(piece: Piece, extra: Bit[]) {
  const { unit, steps } = piece;
  const screen = useScreen();
  const { say, work, chinese } = screen;
  const { asks, halted } = useAsked();
  const { newest, stuck, held } = movesOf(
    steps.filter(step => !halted.has(step)),
    asks,
  );
  const current = newest ?? steps.find(s => s.state === 'working') ?? steps.find(s => s.state === 'waiting');
  const ids = useIds()(askedBy(steps, asks));
  const live = useLive();
  const label = current && unit.kind === 'purpose' && stepLine(steps, current, say);
  const end = current?.eta;
  const eta = end && Date.parse(end) > Date.parse(work.at) ? ago(work.at, end, say) : undefined;
  const report = current?.percent != null && `${current.percent}%`;
  const bits: Bit[] = [
    ...extra,
    label && { text: label, tone: 'muted', short: true },
    ...movingTimes(piece, current, live, screen),
    [report, eta && say('stepLeft', { time: eta })].filter(Boolean).join(say('comma')),
    ids && { text: say(newest && !unit.record ? 'alsoWaits' : 'stepAsks', { ids }), tone: 'his' },
  ];
  const now = unit.kind === 'purpose' ? unit.row.now?.text : undefined;
  const detail =
    now ||
    current?.news ||
    current?.detail ||
    current?.note ||
    (unit.kind === 'purpose' && current?.stage && stageName(current.stage, chinese));
  return { bits, stuck, held, detail };
}
