import { useNews } from './following.tsx';
import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconButton, IconSign } from './acts.tsx';
import { useConversation } from './who.tsx';
import { Card } from './card.tsx';
import { ago, calledOf, nameOf } from './model.ts';
import { AskMe } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Words, useScreen } from './parts.tsx';
import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { usePieces } from './pieces.ts';
import { pieceAsPop } from './progress.tsx';
import { AllLine, Row } from './rows.tsx';
import { useCalled } from './stands.tsx';
import { watch, type Stopped } from './stopped.ts';
import { blockedStep, byProgram, moverOf, reasonOf, whyOf, wordsOf, type Halt } from './halts.ts';
import type { Step } from '../../shared/work.ts';
import type { Say } from './words.ts';
import type { Piece } from './view.ts';
import { useRound } from './waiting-list.tsx';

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

function stoppedBits(row: Halt, name: string, now: string, say: Say) {
  const { unit, step } = row;
  return [
    unit?.kind === 'purpose' && step && stepLine(step, say),
    row.parent?.command,
    moverOf(row, say),
    unit ? name : say('notPlaced'),
    parentLine(row, say),
    say('blockedFor', { time: ago(row.since, now, say) }),
  ];
}

export function StoppedRow({ row, lead, on }: { row: Halt; lead?: boolean; on?: boolean }) {
  const { say, work, colors } = useScreen();
  const { here, press } = useConversation(row.id);
  const name = useStoppedName()(row);
  const go = on ? undefined : press;
  const { unit } = row;
  const whole = unit?.kind === 'purpose';
  return (
    <Row
      testID={`work-stopped-${row.id}`}
      id={whole ? say('whole') : unit?.row.id}
      title={unit ? nameOf(unit.row) : name}
      quiet={on}
      under={[!on && here]}
      reason={!on && <Reason icon={row.why === 'permission' ? 'Hand' : 'TriangleAlert'} text={whyOf(row, say)} />}
      bits={on ? [say('wentOn'), unit && name] : stoppedBits(row, name, work.at, say)}
      act={
        go && (
          <IconButton
            act="talk"
            testID={`work-chat-${row.id}`}
            onPress={go}
            look={lead ? 'lead' : 'end'}
            word={say('goTo', { name })}
            short={say('goToShort')}
          />
        )
      }
      beside={on && <Icon name="Check" size={16} color={colors.foregroundMuted} />}
      pop={!on && unit ? { kind: 'work', id: unit.id } : undefined}
      onPress={unit ? undefined : go}
    />
  );
}

function reasonIcon(step: Step) {
  if (byProgram(step)) return 'TriangleAlert';
  return wordsOf(step) ? 'MessageSquare' : 'CircleHelp';
}

function StuckPiece({ piece, lead }: { piece: Piece; lead?: boolean }) {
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
      id={kind === 'lone' ? row.id : say('whole')}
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
function useWent(over: RefObject<boolean>, agents: Halt[]) {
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

const few = 3;
// What cannot go on, over the questions; it is there only while something is stuck.
export function StuckCard() {
  const { say } = useScreen();
  const { blocks, open } = usePieces();
  const held = usePresetHold();
  const resumed = open
    .filter(p => !blocks.pieces.includes(p))
    .map(p => held(p, 'stuck'))
    .filter(Boolean);
  const { count } = blocks;
  const went = useWent(useRound().over, blocks.agents);
  if (!count && !went.length) return resumed.length ? <Card testID="work-halt">{resumed}</Card> : null;
  return (
    <Card testID="work-halt">
      <Words testID="work-head" bold style={{ fontSize: 18, lineHeight: 28, marginBottom: 4 }}>
        {say('stuck')} {count}
      </Words>
      {resumed}
      <StuckRows blocks={blocks} went={went} />
    </Card>
  );
}

export function StuckRows({ blocks, went = [] }: { blocks: ReturnType<typeof useStuck>; went?: Halt[] }) {
  const { say } = useScreen();
  const { agents, pieces } = blocks;
  const [open, setOpen] = useState(false);
  const rows = [
    ...agents.map((row, at) => <StoppedRow key={row.id} row={row} lead={!at} />),
    ...pieces.map((piece, at) => <StuckPiece key={piece.unit.id} piece={piece} lead={!agents.length && !at} />),
  ];
  const left = rows.length - few;
  return (
    <>
      {open ? rows : rows.slice(0, few)}
      {left > 0 && (
        <AllLine
          testID="work-halt-more"
          to={open ? 'up' : 'down'}
          text={open ? say('sectionLess') : say('halted', { count: left })}
          onPress={() => setOpen(!open)}
        />
      )}
      {went.map(row => (
        <StoppedRow key={row.id} row={row} on />
      ))}
    </>
  );
}

// Work of other agents that needs him while nobody has asked him: where the panel shows one agent alone it would say
// nothing of that.
export function useOthersNeed() {
  const { place } = useScreen();
  const own = new Set(usePieces().open.map(({ unit }) => unit.id));
  const { open } = usePieces({ kind: 'all', missing: false });
  if (place.kind !== 'mine') return [];
  return open.filter(({ state, unit }) => (state === 'needs' || state === 'asking') && !own.has(unit.id));
}
export function OthersNeed({ pieces }: { pieces: Piece[] }) {
  const { say, seeAll } = useScreen();
  const left = pieces.length - few;
  return (
    <>
      {pieces.slice(0, few).map(piece => (
        <OtherNeed key={piece.unit.id} piece={piece} />
      ))}
      {left > 0 && (
        <Row
          testID="work-need-more"
          title={say('needsMore', { count: left })}
          act={seeAll && <IconSign act="all" look="end" word={say('onlyClear')} short={say('onlyClear')} />}
          onPress={seeAll}
        />
      )}
    </>
  );
}
function OtherNeed({ piece }: { piece: Piece }) {
  const { say } = useScreen();
  const { mayTell } = useNeeding();
  const inNeed = useNeedIn()(piece);
  const called = useCalled();
  const { kind, row } = piece.unit;
  const open = !!inNeed && piece.state === 'needs' && mayTell(inNeed.need);
  const name = kind === 'lone' ? `${say('piece')} ${row.id}` : nameOf(row);
  return (
    <Row
      testID={`work-other-need-${piece.unit.id}`}
      title={called(inNeed?.step.by ?? null) ?? nameOf(row)}
      bits={[inNeed?.failure, `${name} ${say(open ? 'needsYou' : 'needsYouTold')}`]}
      act={open && !inNeed.away && <AskMe row inNeed={inNeed} />}
      pop={pieceAsPop(piece)}
    />
  );
}
