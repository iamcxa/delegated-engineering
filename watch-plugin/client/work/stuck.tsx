import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from 'react';
import { View, Platform } from 'react-native';
import { revealPermission } from './reveal.ts';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconButton, IconSign, waitAction } from './acts.tsx';
import { useConversation } from './who.tsx';
import { ago, calledOf, handlingBy, nameOf, pieceNumber, pieceTitle } from './model.ts';
import { his, Words, useScreen } from './parts.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { usePieces } from './pieces.ts';
import { PieceLine, useFeedback } from './progress.tsx';
import { Row, numberWidth } from './rows.tsx';
import { useCalled } from './stands.tsx';
import { watch, type Stopped } from './stopped.ts';
import { blockedStep, byProgram, reasonOf, whyOf, wordsOf, type Halt } from './halts.ts';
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
export function Reason({ icon, text }: { icon?: 'TriangleAlert' | 'Clock'; text: string }) {
  const { colors } = useScreen();
  const danger = icon === 'TriangleAlert';
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginVertical: 2 }}>
      <View aria-hidden style={{ height: 21, width: 16, alignItems: 'center', justifyContent: 'center' }}>
        {icon ? (
          <Icon name={icon} size={16} color={danger ? colors.statusDanger : colors.foreground} />
        ) : (
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: his.fill }} />
        )}
      </View>
      <Words tone={danger ? 'danger' : icon ? 'plain' : 'his'} style={{ flex: 1, minWidth: 0 }}>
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

const receiver = (row: Halt) => (row.helpers ? row.parent?.id : row.id);
function reminder(row: Halt, name: string, time: string, say: Say) {
  const officer = row.parent?.name || say('unnamed');
  const count = row.helpers ?? 1;
  const many = count > 1;
  return {
    name: officer,
    act: 'talk' as const,
    words: say('openRecipient'),
    title: say(many ? 'officerMany' : 'officerOne', { officer, count }),
    bits: [
      !many && name,
      say(many ? 'officerLongest' : 'officerWait', { time }),
      row.parent?.failed && parentLine(row, say),
    ],
  };
}
export function useStop(row: Halt, on?: boolean) {
  const { say, work } = useScreen();
  const { here, press, reveal } = useConversation(receiver(row));
  const name = useStoppedName()(row);
  const { visit, hint } = useReveal();
  const words = say(row.why === 'permission' ? 'seeCommand' : 'seeWhy');
  const open = reveal ?? press;
  if (row.helpers)
    return { ...reminder(row, name, ago(row.since, work.at, say), say), here, go: open, hint: undefined };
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
  return { here, go, name, words, bits, title, act: 'inspect' as const, hint: hint(row.id) };
}
function stopReason(permission: boolean, id: string | undefined, say: Say) {
  return {
    text: say(permission ? 'permissionStops' : 'errorStops', { id: id ?? say('piece') }),
    tone: 'plain' as const,
  };
}
export function StoppedRow({ row, lead, on, stopped }: { row: Halt; lead?: boolean; on?: boolean; stopped?: boolean }) {
  const { say, colors } = useScreen();
  const { here, go, name, words, bits, title, hint, act } = useStop(row, on);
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
            act={act}
            style={waitAction}
            testID={`work-chat-${receiver(row)}`}
            onPress={go}
            look={lead ? 'lead' : 'end'}
            word={words}
            short={words}
          />
        )
      }
      beside={on && <Icon name="Check" size={16} color={colors.foregroundMuted} />}
      pop={!on && piece ? { kind: 'work', id: piece.id } : undefined}
      onPress={row.unit || row.helpers ? undefined : go}
    />
  );
}

function canHandle(piece: Piece, id: string | null, work: ReturnType<typeof useScreen>['work']) {
  const held = piece.steps.flatMap(s => s.questions);
  return (
    id &&
    work.boards.agents[id] &&
    !work.failed.length &&
    !work.boards.questions.some(q => held.includes(q.key) && q.waits)
  );
}
function stepSource(step: Step, identified: unknown, say: Say) {
  if (byProgram(step)) return say('program');
  return !identified && !wordsOf(step) && say('noMoverKnown');
}
export function StuckPiece({ piece }: { piece: Piece }) {
  const { say, work } = useScreen();
  const step = blockedStep(piece);
  const program = byProgram(step);
  const id = program ? null : handlingBy(work, step);
  const who = useCalled()(id);
  const handling = canHandle(piece, id, work);
  const time = ago(step.state_since ?? step.updated, work.at, say);
  const title = nameOf(piece.unit.row);
  const what = reasonOf(step, say);
  const text =
    program && what === title
      ? say('blockedFor', { time })
      : program || wordsOf(step)
        ? say('blockSaid', { time, what })
        : say('blockMissing', { time });
  const extra = useFeedback(piece);
  const ask = usePieceAsk(piece);
  const countdown = usePresetHold()(piece, 'stuck');
  if (countdown) return countdown;
  return (
    <PieceLine
      piece={piece}
      step={step}
      move
      testID={`work-stuck-${piece.unit.id}`}
      reason={<Reason icon="TriangleAlert" text={text} />}
      bits={[
        ...extra,
        handling && who ? say('handling', { name: who }) : who,
        stepSource(step, who || ask.status, say),
      ]}
      status={ask.status}
      act={
        program ? (
          <IconSign act="open" look="end" word={say('openNamed', { name: title })} short={say('openShort')} />
        ) : (
          ask.act
        )
      }
    />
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
    before.current = agents.filter(row => !row.helpers);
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
