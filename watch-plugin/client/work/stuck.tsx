import { useNews } from './following.tsx';
import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconButton, IconSign } from './acts.tsx';
import { useConversation } from './who.tsx';
import { ago, calledOf, nameOf, pieceNumber, pieceTitle } from './model.ts';
import { his, Words, useScreen } from './parts.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { usePieces } from './pieces.ts';
import { pieceAsPop } from './progress.tsx';
import { Row } from './rows.tsx';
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
function Reason({ icon, text }: { icon: 'Hand' | 'TriangleAlert' | 'MessageSquare' | 'CircleHelp'; text: string }) {
  const { colors } = useScreen();
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginVertical: 2 }}>
      <View aria-hidden style={{ height: 20, justifyContent: 'center' }}>
        <Icon name={icon} size={14} color={colors.statusDanger} />
      </View>
      <Words as="note" style={{ flex: 1, minWidth: 0 }}>
        {text}
      </Words>
    </View>
  );
}

const stepLine = (step: Step, say: Say) => `${say('step')} ${step.id} ${nameOf(step)}`;

function parentLine({ parent }: Halt, say: Say) {
  if (!parent) return;
  const key = parent.uncertain ? 'parentUncertain' : parent.failed ? 'parentFailed' : 'parentAgent';
  return say(key, { name: parent.name || say('unnamed') });
}

function useStop(row: Halt, on?: boolean) {
  const { say, work, conversation } = useScreen();
  const { here, press, reveal } = useConversation(row.id);
  const name = useStoppedName()(row);
  const allow = row.why === 'permission' && conversation === row.id;
  const go = on ? undefined : allow ? reveal : press;
  const piece = row.unit && pieceTitle(row.unit.row);
  const title = on ? piece || name : whyOf(row, say);
  const bits = [
    piece || name,
    say('waited', { time: ago(row.since, work.at, say) }),
    !row.parent?.detail && row.parent?.command,
    row.parent?.failed && parentLine(row, say),
  ];
  return { here, go, name, allow, bits, title };
}
export function StoppedRow({ row, lead, on, drawer }: { row: Halt; lead?: boolean; on?: boolean; drawer?: number }) {
  const { say, colors, shut } = useScreen();
  const { here, go, name, allow, bits, title } = useStop(row, on);
  const piece = row.unit;
  const permission = row.why === 'permission';
  return (
    <Row
      testID={`work-stopped-${row.id}`}
      drawer={drawer}
      lead={
        <View style={{ width: shut ? 28 : 50, height: 21, justifyContent: 'center' }}>
          <Icon
            name={permission ? 'Hand' : 'TriangleAlert'}
            size={16}
            color={permission ? his?.fill : colors.statusDanger}
          />
        </View>
      }
      title={title}
      quiet={on}
      under={[!on && !go && here]}
      bits={on ? [say('wentOn'), row.unit && name] : bits}
      act={
        go && (
          <IconButton
            act="talk"
            testID={`work-chat-${row.id}`}
            onPress={go}
            look={lead || shut ? 'lead' : 'end'}
            word={allow ? say('goAllow') : say('goTo', { name })}
            short={say(allow ? 'goAllow' : 'goToShort')}
          />
        )
      }
      beside={on && <Icon name="Check" size={16} color={colors.foregroundMuted} />}
      pop={!on && piece ? { kind: 'work', id: piece.id } : undefined}
      onPress={row.unit ? undefined : go}
    />
  );
}

function reasonIcon(step: Step) {
  if (byProgram(step)) return 'TriangleAlert';
  return wordsOf(step) ? 'MessageSquare' : 'CircleHelp';
}

export function StuckPiece({ piece, lead }: { piece: Piece; lead?: boolean }) {
  const { say, work } = useScreen();
  const { kind, row } = piece.unit;
  const step = blockedStep(piece);
  const icon = reasonIcon(step);
  const program = byProgram(step);
  const who = useCalled()(program ? null : (step.mark?.by ?? step.by));
  const time = ago(step.state_since ?? step.updated, work.at, say);
  const title = nameOf(row);
  const reason = reasonOf(step, say);
  const news = useNews(row.board, piece.unit.id);
  const ask = usePieceAsk(piece, lead);
  const countdown = usePresetHold()(piece, 'stuck');
  if (countdown) return countdown;
  return (
    <Row
      testID={`work-stuck-${piece.unit.id}`}
      id={pieceNumber(row) ?? say('whole')}
      title={title}
      reason={(!program || reason !== title) && <Reason icon={icon} text={reason} />}
      bits={[
        ask.status || news,
        kind === 'purpose' && stepLine(step, say),
        program ? say('program') : !ask.status && icon === 'CircleHelp' && say('noMoverKnown'),
        who,
        say('blockedFor', { time }),
      ]}
      act={
        program ? (
          <IconSign
            act="open"
            look={lead ? 'lead' : 'end'}
            word={say('openNamed', { name: title })}
            short={say('openShort')}
          />
        ) : (
          ask.act
        )
      }
      pop={pieceAsPop(piece)}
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
