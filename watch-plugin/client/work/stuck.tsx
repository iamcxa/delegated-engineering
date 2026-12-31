import { useNews } from './following.tsx';
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { View, Platform } from 'react-native';
import { revealPermission } from './reveal.ts';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconButton, IconSign, waitAction } from './acts.tsx';
import { useConversation } from './who.tsx';
import { ago, calledOf, nameOf, pieceNumber, pieceTitle, stepLine } from './model.ts';
import { his, Words, useScreen } from './parts.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { usePieces } from './pieces.ts';
import { pieceAsPop, PieceNumber, PieceLine } from './progress.tsx';
import { Row, numberWidth } from './rows.tsx';
import { useCalled } from './stands.tsx';
import { watch, type Stopped } from './stopped.ts';
import { parentLines, blockedStep, byProgram, reasonOf, whyOf, wordsOf, type Halt } from './halts.ts';
import type { Step } from '../../shared/work.ts';
import type { Say } from './words.ts';
import type { Piece } from './view.ts';

export function useStuck() {
  return usePieces().blocks;
}

// An agent that cannot go on, as he knows it.
export function useStoppedName() {
  const { say, work } = useScreen();
  return ({ id, name }: Stopped) => {
    return name || calledOf(work, id, say) || say('unnamed');
  };
}
function Reason({ icon, text }: { icon: 'Hand' | 'TriangleAlert' | 'MessageSquare' | 'CircleHelp'; text: string }) {
  const { colors } = useScreen();
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginVertical: 2 }}>
      <View aria-hidden style={{ height: 20, justifyContent: 'center' }}>
        <Icon name={icon} size={14} color={colors.statusDanger} />
      </View>
      <Words as="note" tone="danger" style={{ flex: 1, minWidth: 0 }}>
        {text}
      </Words>
    </View>
  );
}

function parentLine({ parent }: Halt, say: Say) {
  if (!parent) return;
  const key = parent.uncertain ? 'parentUncertain' : parent.failed ? 'parentFailed' : 'parentAgent';
  return say(key, { name: parent.name || say('unnamed') });
}

export function useReveal() {
  const [hint, set] = useState<string>();
  const { conversation, say } = useScreen();
  function visit(id: string, permission: boolean, go: () => void) {
    if (!permission) return go();
    if (Platform?.OS === 'ios' || Platform?.OS === 'android') {
      set(id);
      if (id !== conversation) go();
      return;
    }
    go();
    revealPermission(id, id !== conversation);
  }
  return { visit, hint: (id: string) => (id === hint ? say('permissionBelow') : undefined) };
}

function useStop(row: Halt, on?: boolean) {
  const { say, work } = useScreen();
  const { here, press, reveal } = useConversation(row.id);
  const name = useStoppedName()(row);
  const { visit, hint } = useReveal();
  const words = say(row.why === 'permission' ? 'seeCommand' : 'seeWhy');
  const open = reveal ?? press;
  const go = !on && open ? () => visit(row.id, row.why === 'permission', open) : undefined;
  const piece = row.unit && pieceTitle(row.unit.row, row.unit.record);
  const title = on ? piece || name : whyOf(row, say);
  const bits = [
    name,
    row.unit && !row.unit.record && !pieceNumber(row.unit.row) && piece,
    say('waited', { time: ago(row.since, work.at, say) }),
    row.command ?? row.parent?.command,
    row.parent && parentLine(row, say),
  ];
  return { here, go, name, words, bits, title, hint: hint(row.id) };
}
function stopReason(permission: boolean, id: string | undefined, say: Say) {
  return {
    text: say(permission ? 'permissionStops' : 'errorStops', { id: id ?? say('whole') }),
    tone: 'plain' as const,
  };
}
export function StoppedRow({ row, lead, on, stopped }: { row: Halt; lead?: boolean; on?: boolean; stopped?: boolean }) {
  const { say, colors } = useScreen();
  const { here, go, name, words, bits, title, hint } = useStop(row, on);
  const piece = row.unit;
  const permission = row.why === 'permission';
  const id = piece && pieceNumber(piece.row, piece.record);
  const shown = stopped ? [stopReason(permission, id, say), ...bits] : bits;
  return (
    <Row
      testID={`work-stopped-${row.id}`}
      waiting
      id={id}
      tone="his"
      lead={
        id ? undefined : (
          <View style={{ width: numberWidth, height: 21, justifyContent: 'center' }}>
            <Icon name={permission ? 'Hand' : 'TriangleAlert'} size={16} color={his?.fill} />
          </View>
        )
      }
      title={title}
      quiet={on}
      under={[!on && !go && here, hint]}
      bits={on ? [say('wentOn'), row.unit && name] : shown}
      act={
        go && (
          <IconButton
            act="inspect"
            style={waitAction}
            testID={`work-chat-${row.id}`}
            onPress={go}
            look={lead ? 'lead' : 'end'}
            word={words}
            short={words}
          />
        )
      }
      beside={on && <Icon name="Check" size={16} color={colors.foregroundMuted} />}
      pop={!on && piece ? { kind: 'work', id: piece.id } : undefined}
      onPress={row.unit ? undefined : go}
    />
  );
}

function canHandle(piece: Piece, step: Step, work: ReturnType<typeof useScreen>['work']) {
  const id = step.mark?.by ?? step.by;
  const held = piece.steps.flatMap(s => s.questions);
  return (
    id &&
    work.boards.agents[id] &&
    !work.failed.length &&
    !work.boards.questions.some(q => held.includes(q.key) && q.waits)
  );
}
function stepSource(step: Step, asked: unknown, say: Say) {
  if (byProgram(step)) return say('program');
  return !asked && !wordsOf(step) && say('noMoverKnown');
}
export function StuckPiece({ piece, bar }: { piece: Piece; bar?: ReactNode }) {
  const { say, work } = useScreen();
  const { kind, row } = piece.unit;
  const step = blockedStep(piece);

  const program = byProgram(step);
  const who = useCalled()(program ? null : (step.mark?.by ?? step.by));
  const handling = canHandle(piece, step, work);
  const time = ago(step.state_since ?? step.updated, work.at, say);
  const title = nameOf(row);
  const reason = reasonOf(step, say);
  const news = useNews(row.board, piece.unit.id);
  const ask = usePieceAsk(piece);
  const countdown = usePresetHold()(piece, 'stuck');
  if (countdown) return countdown;
  return (
    <PieceLine
      piece={piece}
      testID={`work-stuck-${piece.unit.id}`}
      id={pieceNumber(row, piece.unit.record) ?? say('whole')}
      card={!!bar}
      lead={bar ? undefined : <PieceNumber unit={piece.unit} />}
      title={title}
      reason={(!program || reason !== title) && <Reason icon="TriangleAlert" text={reason} />}
      bits={[
        { text: say('blockedFor', { time }), tone: 'danger' },
        ...parentLines(piece, work.at, say),
        handling && who ? say('handling', { name: who }) : who,
        kind === 'purpose' && stepLine(piece.steps, step, say),
        stepSource(step, ask.status, say),
        ask.status || news,
      ]}
      act={
        program ? (
          <IconSign act="open" look="end" word={say('openNamed', { name: title })} short={say('openShort')} />
        ) : (
          ask.act
        )
      }
      pop={pieceAsPop(piece)}
    >
      {bar}
    </PieceLine>
  );
}

const lasts = 900;
// Those that went on by themselves. Each stands there a moment longer and says so, and never leaves while the pointer is
// where the rest would move.
export function useWent(over: RefObject<boolean>, agents: Halt[]) {
  const { stopped = [] } = useScreen();
  const before = useRef<Halt[]>([]);
  const [went, setWent] = useState<Halt[]>([]);
  const all = stopped.map(({ id }) => id).join('\n');
  useLayoutEffect(() => {
    const still = new Set(all.split('\n'));
    const gone = before.current.filter(({ id }) => !still.has(id) && watch.isRunning(id));
    setWent(rows => [...rows.filter(({ id }) => !still.has(id)), ...gone]);
  }, [all]);
  useLayoutEffect(() => {
    before.current = agents;
  });
  useEffect(() => {
    if (!went.length) return;
    const timer = setInterval(() => {
      if (!over.current) setWent([]);
    }, lasts);
    return () => clearInterval(timer);
  }, [went, over]);
  return went;
}
