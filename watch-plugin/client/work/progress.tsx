import { useStopPanel } from './stop-panel.tsx';
import { useStopActions } from './stop-actions.tsx';
import type { WaitTarget } from './waiting-order.ts';
import { parentLines, quietBits, quietOf } from './halts.ts';
import { PieceControls, usePendingPiece } from './piece-controls.tsx';
import { loadOf, runningOf } from './record-words.ts';
import { canMove, hasRegister } from './register.ts';
import { Unregistered } from './unregistered.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { useWorkAsk } from './work-box.tsx';
import { useFollowing, useNews } from './following.tsx';
import { useState, useEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { Platform, View, type LayoutChangeEvent } from 'react-native';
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
  minutesBetween,
  stepOwner,
  isOver,
  calledOf,
  dayTime,
} from './model.ts';
import { AskMe, NeedCount } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Arrow, Press, Words, faded, his, isDark, useScreen, type Pop } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { CardBar, useWay, Drawn } from './course.tsx';
import { useCardStyle, useGroupStyle } from './waiting-section.tsx';
import { useLive } from './live.ts';
import {
  askedBy,
  byAgent,
  linkOf,
  goalOf,
  movesOf,
  progressOrder,
  lastMove,
  unseenBoard,
  type Trouble,
  type Line,
  type Piece,
} from './view.ts';
import { useCalm } from './calm.ts';
import { useAsked, useRound } from './waiting-list.tsx';
import { useIds } from './stands.tsx';
import { Dot, Row, WrappedBits, type Bit } from './rows.tsx';
import { asBits, useBehind, useRestStands, usePieceStands } from './stands.tsx';
import { StuckPiece, Reason, useStop } from './stuck.tsx';

import type { Word } from './words.ts';

export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
import { ChatButton } from './who.tsx';
import { IconButton } from './acts.tsx';
import { Icon } from '@getpaseo/plugin/client/ui';
import { Pulse } from './pulse.tsx';
import type { Step } from '../../shared/work.ts';

type PieceProps = { piece: Piece; reason?: Trouble; bet?: string };
function stopLabel(target: WaitTarget, say: ReturnType<typeof useScreen>['say']) {
  return 'stop' in target
    ? say(target.stop.why === 'permission' ? 'haltPermission' : 'haltError')
    : say('stoppedFor', { id: target.id });
}

function Folded({ piece, bet, extra }: PieceProps & { extra: Bit[] }) {
  const { work, say, waiting, wide } = useScreen();
  const { unit, steps } = piece;
  const { row, record } = unit;
  const id = pieceNumber(row, record);
  const target = waiting?.targets.get(unit.id);
  const pending = usePendingPiece();
  const message = record && pending(record);
  const stands = usePieceStands();
  const way = useWay(row.board, unit.id, target && unit.kind === 'purpose' ? steps : []);
  const step = target && !('stop' in target) && steps.find(s => s.questions.includes(target.key));
  const bits = target
    ? [
        step && unit.kind === 'purpose' && stepLine(steps, step, say),
        { text: stopLabel(target, say), tone: 'his' as const },
      ]
    : asBits(stands(piece));
  return (
    <Row
      id={id}
      lead={id ? undefined : <Dot />}
      testID={`work-unit-${unit.id}`}
      title={nameOf(row)}
      bits={[message, ...extra, ...parentLines(piece, work.at, say), ...bits, bet]}
      pop={pieceAsPop(piece)}
      onPress={target && (() => waiting?.go(target.key))}
      lineEnd={wide || message ? 'beside' : 'below'}
      act={record && canMove(work, record) && <PieceControls row={record} />}
    >
      {!!way.rows.length && (
        <View style={{ flexDirection: 'row' }}>
          <Drawn way={way} />
        </View>
      )}
    </Row>
  );
}

function usePieceCount(piece: Piece) {
  const { work } = useScreen();
  const { unit } = piece;
  const id = pieceNumber(unit.row, unit.record);
  const inNeed = useNeedIn()(piece);
  const { held } = useNeeding();
  const told = held.find(row => inNeed && nameOfNeed(row) === nameOfNeed(inNeed.need));
  const going = useTaking().of(pieceThing(unit.id));
  const preset = usePresetHold();
  const countdown = preset(piece, 'silent') ?? preset(piece, 'stuck');
  if (countdown) return countdown;
  if (going?.state === 'held') return <AwayCount last={going} id={id} out="away" />;
  if (told)
    return (
      <NeedCount
        told={told}
        id={id ?? ''}
        title={nameOf(unit.row)}
        by={inNeed ? stepOwner(work, inNeed.step) : null}
        pop={pieceAsPop(piece)}
      />
    );
}
export function PieceRow({ piece, reason, bet, active }: PieceProps & { active?: boolean }) {
  const counter = usePieceCount(piece);
  const extra = useFeedback(piece);
  if (counter) return counter;
  if (!active && piece.state !== 'silent') return <Folded piece={piece} bet={bet} extra={extra} />;
  if (reason === 'stuck') return <StuckPiece piece={piece} />;
  if (reason === 'silent' || reason === 'late' || !active)
    return <QuietPiece piece={piece} late={reason === 'late'} extra={extra} />;
  if (reason === 'gone') return <Gone piece={piece} extra={extra} />;
  if (reason === 'halted') return <Halted piece={piece} extra={extra} />;
  if (reason) return <Needs piece={piece} extra={extra} />;
  return <Moving piece={piece} extra={extra} />;
}

export function useFeedback({ unit }: Piece): Bit[] {
  const { say } = useScreen();
  const news = useNews(unit.row.board, unit.id);
  const missed = useWorkAsk(unit.row).failed;
  return [missed && { text: say('missedRow'), tone: 'danger' }, news];
}

type Details = { piece: Piece; extra: Bit[] };
function Gone({ piece, extra }: Details) {
  const { say } = useScreen();
  return <PieceLine piece={piece} bits={extra} reason={<Reason icon="Clock" text={say('leftUnowned')} />} move />;
}
function Halted({ piece, extra }: Details) {
  const stop = useAsked().agents.find(a => a.unit?.id === piece.unit.id && (!a.step || piece.steps.includes(a.step)));
  return stop && <OtherStop piece={piece} extra={extra} stop={stop} />;
}
function sentence(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
function OtherStop({ piece, extra, stop }: Details & { stop: import('./halts.ts').Halt }) {
  const { work, say } = useScreen();
  const { name, go, chat, words, hint } = useStop(stop);
  const panel = useStopPanel(stop, 'progress', chat);
  const text = say(stop.why === 'permission' ? 'haltPermission' : 'haltError').trim();
  const line = (
    <PieceLine
      piece={piece}
      step={stop.step}
      summary={panel?.summary}
      reason={<Reason text={sentence(text)} />}
      bits={[...extra, name, say('waited', { time: ago(stop.since, work.at, say) }), hint]}
      act={
        panel
          ? panel.act
          : go && (
              <IconButton testID="work-check-stop" act="inspect" look="end" word={words} short={words} onPress={go} />
            )
      }
    />
  );
  return panel?.detail ? (
    <>
      {line}
      {panel.detail}
    </>
  ) : (
    line
  );
}
function Needs({ piece, extra }: Details) {
  const { work, say, open } = useScreen();
  const { mayTell } = useNeeding();
  const need = useNeedIn()(piece);
  const { rowsOf, asks } = useAsked();
  const q = rowsOf(piece.steps).find(row => asks.has(row.key));
  if (piece.state === 'needs' && need) {
    const text = [say('needsYou'), ago(need.need.since, work.at, say)].join(' · ');
    return (
      <PieceLine
        piece={piece}
        step={need.step}
        reason={<Reason text={text} />}
        bits={[...extra, need.failure]}
        act={!need.away && mayTell(need.need) && <AskMe row inNeed={need} />}
      />
    );
  }
  if (!q) return <Moving piece={piece} extra={extra} />;
  const name = calledOf(work, q.by, say);
  const step = piece.steps.find(s => s.questions.includes(q.key));
  return (
    <PieceLine
      piece={piece}
      step={step}
      reason={<Reason text={sentence(say('waitsForAnswer', { id: q.id }))} />}
      bits={[...extra, name && say('askedByName', { name }), piece.state === 'lost' && say('askedGone')]}
      act={
        <IconButton
          testID="work-check-answer"
          act="reply"
          look="end"
          word={say('answer')}
          short={say('answer')}
          onPress={() => open({ kind: 'question', question: q })}
        />
      }
    />
  );
}

function AskLate({ piece }: { piece: Piece }) {
  const { say, open, conversation } = useScreen();
  const { unit } = piece;
  if (unit.row.board)
    return (
      <IconButton
        testID="work-check-late"
        act="askMe"
        look="end"
        word={say('askProgress')}
        short={say('askProgress')}
        onPress={() => open({ kind: 'work', id: unit.id, write: true })}
      />
    );
  const by = unit.record?.owner;
  if (!by) return null;
  return by === conversation ? (
    <Words as="small" tone="muted">
      {say('thisChat')}
    </Words>
  ) : (
    <ChatButton by={by} word={say('goToShort')} testID={`work-late-${unit.id}`} />
  );
}
function QuietPiece({ piece, extra, late }: Details & { late: boolean }) {
  const { say, work } = useScreen();
  const ask = usePieceAsk(piece);
  const silent = piece.steps.find(s => s.state === 'silent');
  const [quiet, last] = silent
    ? quietOf(silent, work.at, say)
    : [say('quietDays', { time: ago(lastMove(piece), work.at, say) })];
  const text = last ? say('lastSaid', { quiet, last }) : say('nothingSaid', { quiet });
  return (
    <PieceLine
      piece={piece}
      step={silent}
      reason={<Reason icon="Clock" text={sentence(text)} />}
      bits={extra}
      status={!late && ask.status}
      act={late ? <AskLate piece={piece} /> : ask.act}
    />
  );
}

function useStart(unit: Piece['unit']) {
  const { say } = useScreen();
  return unit.row.started && say('startedOn', { date: clock(unit.row.started).split(' ')[0] });
}
export function PieceLine({
  piece,
  step,
  bits = [],
  move,
  status,
  summary,
  act,
  ...props
}: Pick<ComponentProps<typeof Row>, 'testID' | 'act' | 'reason' | 'bits'> & {
  piece: Piece;
  step?: Step;
  move?: boolean;
  status?: Bit;
  summary?: ReactNode;
}) {
  const { unit } = piece;
  const { row, record } = unit;
  const { work, say } = useScreen();
  const pending = usePendingPiece();
  const id = pieceNumber(row, record);
  const change = move && record && canMove(work, record);
  const message = record && pending(record);
  const failed = status && typeof status === 'object' && status.tone === 'danger';
  const sent = status && !failed && !change && !act;
  const bar = <StepBar piece={piece} step={step} />;
  return (
    <Row
      card
      pop={pieceAsPop(piece)}
      id={id}
      lead={id ? undefined : <Dot />}
      title={nameOf(row)}
      testID={`work-unit-${unit.id}`}
      bits={[failed && status, ...bits, message, ...parentLines(piece, work.at, say)]}
      act={change ? <PieceControls row={record} /> : sent ? <WrappedBits bits={[status]} /> : act}
      {...props}
    >
      {summary ? (
        <>
          {summary}
          {bar}
        </>
      ) : (
        bar
      )}
    </Row>
  );
}

function useProgressBar({ unit, steps }: Piece) {
  const { say, wide, width } = useScreen();
  const way = useWay(unit.row.board, unit.id, unit.kind === 'purpose' ? steps : []);
  const date = useStart(unit);
  const fresh = way.fresh > 0 && say(wide ? 'sinceLook' : 'justDone', { count: way.fresh });
  const narrow = (width ?? 390) < 360;
  const bar = !!way.rows.length && (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 5 }}>
      <CardBar way={way} board={unit.row.board} />
      {!!fresh && !narrow && (
        <Words testID="work-since" as="small">
          {fresh}
        </Words>
      )}
      {!!date && (
        <Words as="small" tone="muted">
          {date}
        </Words>
      )}
    </View>
  );
  return { bar, fresh: narrow && fresh, date: !bar && date };
}
function stepLabel({ unit, steps }: Piece, step: Step | undefined, { say, chinese }: ReturnType<typeof useScreen>) {
  if (unit.kind === 'lone') return unit.row.stage && stageName(unit.row.stage, chinese);
  return step && stepLine(steps, step, say);
}
function StepBar({ piece, step }: { piece: Piece; step?: Step }) {
  const { bar, fresh, date } = useProgressBar(piece);
  const label = stepLabel(piece, step ?? piece.steps.find(s => !isOver(s.state)), useScreen());
  return (
    <>
      <WrappedBits bits={[label, fresh, date]} />
      {bar}
    </>
  );
}

function useMoving(piece: Piece, extra: Bit[]) {
  const { unit, steps } = piece;
  const screen = useScreen();
  const { chinese } = screen;
  const { asks, halted } = useAsked();
  const { newest, stuck, held } = movesOf(
    steps.filter(step => !halted.has(step)),
    asks,
  );
  const current = newest ?? steps.find(step => step.state === piece.state) ?? steps.find(step => !isOver(step.state));
  const ids = useIds()(askedBy(steps, asks));
  const label = stepLabel(piece, current, screen);
  const bits: Bit[] = [...extra, label, ...useMovingBits(piece, current, ids)];
  const now = unit.kind === 'purpose' ? unit.row.now?.text : undefined;
  const detail =
    now ||
    current?.news ||
    current?.detail ||
    current?.note ||
    (unit.kind === 'purpose' && current?.stage && stageName(current.stage, chinese));
  return { bits, detail, stuck, held };
}
function useMovingBits(piece: Piece, current: Step | undefined, ids: string): Bit[] {
  const { unit, state, steps } = piece;
  const { work, say, chinese } = useScreen();
  const end = current?.eta;
  const eta =
    state !== 'announced' && end && Date.parse(end) > Date.parse(work.at) ? ago(work.at, end, say) : undefined;
  const report = current?.percent != null && `${current.percent}%`;
  const behind = useBehind();
  const rest = useRestStands()(steps, undefined);
  return [
    [report, eta && say('stepLeft', { time: eta })].filter(Boolean).join(chinese ? '，' : ', '),
    ids && { text: say('alsoWaits', { ids }), tone: 'his' },
    state === 'announced' && current && say('announced', { time: dayTime(end ?? current.updated, work.at, say) }),
    ...(state === 'told' ? [say('youAnswered'), say('goesOn')] : []),
    state === 'dropped' && say('youDropped'),
    state === 'asking' && say('toldToAsk'),
    unit.record?.requested && say('askedHand'),
    current && behind(unit.row.board, current),
    rest?.state,
    ...(rest?.more ?? []),
    ...(piece.quiet?.flatMap(stop => quietBits(stop, work.at, say)) ?? []),
  ];
}
export function RightTime({ at }: { at?: string }) {
  const { work, say } = useScreen();
  const text = at
    ? minutesBetween(at, work.at) < 1
      ? say('justNow')
      : say('ago', { time: ago(at, work.at, say) })
    : say('nowDoing');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 21 }}>
      {!at && <Pulse state="working" />}
      <Words as="small" tone={at ? 'muted' : 'plain'}>
        {text}
      </Words>
    </View>
  );
}
function Moving({ piece, extra }: Details) {
  const { unit } = piece;
  const { say, work, phone, open, colors } = useScreen();
  const { bits, detail, stuck, held } = useMoving(piece, extra);
  const { bar, fresh, date } = useProgressBar(piece);
  const id = pieceNumber(unit.row, unit.record);
  const live = useLive();
  return (
    <Row
      card
      id={id}
      lead={!id ? <Dot /> : undefined}
      title={nameOf(unit.row)}
      pop={pieceAsPop(piece)}
      testID={`work-unit-${unit.id}`}
      right={!unseenBoard(piece) && <RightTime at={piece.steps.some(live) ? undefined : lastMove(piece)} />}
      bits={[...bits, fresh, date]}
      under={[detail]}
    >
      {stuck && (
        <Press
          onPress={() => open({ kind: 'step', board: unit.row.board, id: stuck.id })}
          hover={colors.surface2}
          style={{ minHeight: phone ? 44 : 32, alignItems: 'center', flexDirection: 'row', gap: 6 }}
        >
          <Pulse state="stuck" size={16} />
          <Words tone="danger" style={{ flex: 1 }}>
            {say('stuckIn', { count: held, time: ago(stuck.state_since ?? stuck.updated, work.at, say) })}
          </Words>
        </Press>
      )}
      {bar}
    </Row>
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
function BetLine({ piece, count }: { piece: Piece; count: number }) {
  const { say, open, colors, phone, pending, historyFailed, work, place, conversation, line } = useScreen();
  const { outcome, bet } = useGoal()(piece);
  if (pending === 'work' || historyFailed !== undefined) return null;
  if (work.goals && place.kind === 'mine' && bet && bet.id === linkOf(work, place, conversation, line)) return null;
  if (!outcome || !bet)
    return (
      <View style={{ minHeight: phone ? 44 : 32, justifyContent: 'center', paddingHorizontal: 12 }}>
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
        marginTop: 8,
        minHeight: phone ? 44 : 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
      }}
    >
      <Words as="small" tone="muted" lines={1} style={{ flexShrink: 1 }}>
        {say('goalPrefix', { goal: nameOf(outcome) })}
      </Words>
      <Words as="small" tone="muted">
        ›
      </Words>
      <Words bold as="small" tone="soft" lines={1} style={{ flexShrink: 0, maxWidth: '60%' }}>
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
  light,
  line,
  rows,
  bets,
  showFirst,
}: {
  light: Light;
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
          paddingHorizontal: 12,
          ...(!open && !showFirst && light(rows)),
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
        <View
          key={piece.unit.id}
          style={{
            paddingHorizontal: piece.state === 'silent' ? 0 : 12,
            ...light([piece]),
            ...lightOf(waiting?.bright.has(piece.unit.id)),
          }}
        >
          {line === 'stale' && simpleIdle(piece, work) ? (
            <Row
              id={pieceNumber(piece.unit.row, piece.unit.record)}
              lead={pieceNumber(piece.unit.row, piece.unit.record) ? undefined : <Dot />}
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
  light,
  rest,
  idle,
  bets,
  combined,
}: {
  light: Light;
  rest: ReturnType<typeof progressOrder>['rest'];
  idle: boolean;
  bets: Set<string | undefined>;
  combined?: boolean;
}) {
  const { colors, say, phone } = useScreen();
  const [open, set] = useState(false);
  const folds = rest.map(({ line, rows }) => (
    <Fold light={light} showFirst={idle && line === 'next'} key={line} line={line} rows={rows} bets={bets} />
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
        style={{
          borderTopWidth: 1,
          borderColor: colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: phone ? 48 : 36,
          paddingHorizontal: 12,
          gap: 6,
        }}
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
type Order = ReturnType<typeof progressOrder>;
function Count({ agent, order }: { agent?: string; order: Order }) {
  const { say, work, place } = useScreen();
  const registered = hasRegister(work) && place.kind === 'mine';
  const rows = registered ? runningOf(work, place.whose.id, place.whose.visible) : [];
  const over = rows.length > 2 && !(rows.length === 3 && rows.some(r => r.allowed));
  const { count, stuck } = order;
  const idle = rows.length - count;
  const comma = registered ? say('comma') : '';
  const size = agent ? 'small' : 'body';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1, columnGap: registered ? 0 : 5 }}>
      <Words as={size} tone={agent ? 'muted' : 'plain'} bold={!agent} style={registered && { marginRight: 5 }}>
        {say('barMoving')}
      </Words>
      <Words as={size} tone="muted">
        {say('pieceCount', { count }) + comma}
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
function Heading({ agent, order }: { agent?: string; order: Order }) {
  const { wide, say, incomplete, work } = useScreen();
  const side = wide || !!agent || !hasRegister(work);
  return (
    <View
      style={{
        flexDirection: side ? 'row' : 'column',
        alignItems: side ? 'baseline' : 'flex-start',
        gap: side ? 12 : 4,
        marginTop: agent ? 12 : 0,
        marginBottom: 12,
      }}
    >
      <Words bold lines={1} style={agent ? { flexShrink: 1 } : { fontSize: 18, lineHeight: 28, flexShrink: 0 }}>
        {agent ?? say('progress')}
      </Words>
      {(!!order.count || (!agent && !incomplete)) && <Count agent={agent} order={order} />}
    </View>
  );
}
export function SectionHeading({ name, count }: { name: Word; count: number }) {
  const { say } = useScreen();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
      <Words bold>{say(name)}</Words>
      <Words tone="muted">{String(count)}</Words>
    </View>
  );
}

function Yours({ pieces }: { pieces: Piece[] }) {
  const { say, phone, colors, waiting } = useScreen();
  const ids = new Set(pieces.map(p => p.unit.id));
  const keys = waiting?.keysFor(ids) ?? [];
  const numbers = pieces.map(({ unit }) => pieceNumber(unit.row, unit.record) ?? nameOf(unit.row));
  return (
    <Press
      testID="work-yours"
      onPress={() => waiting?.go(keys[0], keys)}
      hover={colors.surface2}
      style={{
        flexDirection: 'row',
        gap: 6,
        alignItems: 'center',
        paddingHorizontal: 12,
        minHeight: phone ? 48 : 36,
        borderTopWidth: 1,
        borderColor: colors.border,
        marginTop: 12,
        ...lightOf(pieces.some(p => waiting?.bright.has(p.unit.id))),
      }}
    >
      <Words bold>{say('yours')}</Words>
      <Words tone="muted">{say('pieceCount', { count: pieces.length })}</Words>
      <Words tone="muted" as="small" lines={1} style={{ flex: 1 }}>
        {numbers.join(say('listSeparator'))}
      </Words>
      <Words as="small" tone="muted">
        {say('seeAbove')}
      </Words>
      <Icon name="ArrowUp" color={colors.foregroundMuted} size={14} />
    </Press>
  );
}

type Light = ReturnType<typeof useLight>;
function Group({ rows, order, raised, light }: { rows: Piece[]; order: Order; raised?: boolean; light: Light }) {
  const { colors, place, waiting } = useScreen();
  const helped = place.kind === 'mine' && place.whose.worker?.unit;
  const style = useCardStyle();
  return (
    <View style={{ gap: raised ? 8 : 0 }}>
      {!raised && <BetLine piece={rows[0]} count={rows.length} />}
      {rows.map((piece, i) => {
        const id = piece.unit.id;
        return (
          <View
            key={id}
            style={{
              ...(raised ? style : { borderTopWidth: i ? 1 : 0, borderColor: colors.border }),
              ...(helped === id && {
                backgroundColor: faded(colors.statusSuccess, '1f'),
                borderColor: colors.statusSuccess,
              }),
              ...light([piece]),
              ...lightOf(waiting?.bright.has(id)),
            }}
          >
            <PieceRow piece={piece} active reason={order.current.get(id)?.reason} />
          </View>
        );
      })}
    </View>
  );
}

function useHeld() {
  const { changes } = useScreen();
  const { keeping } = useRound();
  const stops = useStopActions();
  const { tied } = useFollowing();
  const taking = useTaking();
  const needing = useNeeding();
  return (
    keeping ||
    stops?.keeping() ||
    !!taking.held.length ||
    !!needing.held.length ||
    tied.rows.some(r => r.preset && r.state === 'held') ||
    !!(changes?.current && changes.current.why === undefined)
  );
}
function useOrder(pieces: Piece[], group: string) {
  const { work, place, conversation, line, waiting, pending, historyFailed, progress } = useScreen();
  const before = useRef<Order['positions']>(undefined);
  const order = progressOrder(work, pieces, useLive(), place, conversation, line, {
    targets: waiting?.targets,
    ungrouped: pending === 'work' || historyFailed !== undefined,
    before: before.current,
    hold: useHeld(),
  });
  useEffect(() => {
    before.current = order.positions;
    progress?.set(group, order.positions);
    return () => {
      progress?.delete(group);
    };
  }, [order.positions, progress, group]);
  return order;
}
function useLight(order: Order) {
  const { colors } = useScreen();
  const calm = useCalm();
  const [ids, set] = useState<string[]>([]);
  const moves = order.moved.map(p => p.unit.id).join('\n');
  useEffect(() => {
    if (moves) set(moves.split('\n'));
  }, [moves]);
  useEffect(() => {
    if (!ids.length) return;
    const timer = setTimeout(() => set([]), 1200);
    return () => clearTimeout(timer);
  }, [ids]);
  return (rows: Piece[]) => ({
    ...(Platform.OS === 'web' && !calm && { transitionProperty: 'background-color', transitionDuration: '240ms' }),
    ...(rows.some(p => ids.includes(p.unit.id)) && {
      borderRadius: 8,
      backgroundColor: faded(colors.foreground, isDark(colors.surface0) ? '24' : '14'),
    }),
  });
}
function Part({ children, top }: { children: ReactNode; top: () => number }) {
  const { waiting } = useScreen();
  const previous = useRef<{ y: number; height: number }>(undefined);
  function resize({ nativeEvent: { layout } }: LayoutChangeEvent) {
    const was = previous.current;
    if (was) waiting?.resize(top() + was.y + was.height, layout.height - was.height);
    previous.current = layout;
  }
  return <View onLayout={resize}>{children}</View>;
}
function useBlockStyle(agent: string | undefined, { yours, rest }: Order) {
  const { colors } = useScreen();
  const style = useGroupStyle();
  if (!agent) return style;
  return { borderTopWidth: 1, borderColor: colors.border, paddingBottom: yours.length || rest.length ? 0 : 12 };
}
function Block({
  pieces,
  agent,
  group = '',
  parent,
}: {
  pieces: Piece[];
  agent?: string;
  group?: string;
  parent?: RefObject<number>;
}) {
  const offset = useRef(0);
  const top = () => offset.current + (parent?.current ?? 0);
  const { say, incomplete } = useScreen();
  const order = useOrder(pieces, group);
  const light = useLight(order);
  const { check, active, yours, rest, count } = order;
  const idle = !agent && !count;
  const empty = idle && !incomplete;
  const bets = new Set(active.map(rows => order.positions.get(rows[0].unit.id)?.bet));
  return (
    <View
      onLayout={e => {
        offset.current = e.nativeEvent.layout.y;
      }}
      testID={agent ? undefined : 'work-progress'}
      style={useBlockStyle(agent, order)}
    >
      <Heading agent={agent} order={order} />
      {empty && <Words tone="muted">{say(pieces.length ? 'noneDoing' : 'emptyWork')}</Words>}
      <Part top={top}>
        {!!check.length && (
          <View>
            {!agent && <SectionHeading name="toCheck" count={check.length} />}
            <Group light={light} raised rows={check} order={order} />
          </View>
        )}
      </Part>
      <Part top={top}>
        {!!active.length && (
          <View style={{ marginTop: check.length ? (agent ? 8 : 20) : 0 }}>
            {!agent && <SectionHeading name="inProgress" count={count - check.length - yours.length} />}
            {active.map(rows => (
              <Group light={light} key={rows[0].unit.id} rows={rows} order={order} />
            ))}
          </View>
        )}
      </Part>
      <Part top={top}>
        {!agent && <Unregistered after={!!(check.length || active.length || empty)} />}
        {!!yours.length && (
          <View style={light(yours)}>
            <Yours pieces={yours} />
          </View>
        )}
      </Part>
      <Part top={top}>
        <Places light={light} rest={rest} idle={idle} bets={bets} combined={!!agent} />
      </Part>
    </View>
  );
}
export function ProgressPart() {
  const { place, work, say } = useScreen();
  const { open, today } = usePieces();
  const style = useGroupStyle();
  const pieces = [...open, ...today];
  const parent = useRef(0);
  if (place.kind !== 'all' || !pieces.length)
    return <Block key={place.kind === 'mine' ? place.whose.id : place.kind} pieces={pieces} />;
  const by = byAgent(work, pieces, place.back?.id);
  const absent = work.boards.agents_read ? sentence(say('moverGone')) : say('agentsUnread');
  return (
    <View
      testID="work-progress"
      onLayout={e => {
        parent.current = e.nativeEvent.layout.y;
      }}
      style={style}
    >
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
        <Block
          key={id}
          parent={parent}
          group={id}
          agent={
            id ? (calledOf(work, id, say) ?? (work.boards.agents[id] ? say('unnamed') : absent)) : say('noOneOwns')
          }
          pieces={rows}
        />
      ))}
    </View>
  );
}
