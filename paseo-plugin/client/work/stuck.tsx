import { useNews } from './following.tsx';
import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconSign } from './acts.tsx';
import { useConversation } from './who.tsx';
import { Card } from './card.tsx';
import { ago, asTitled, calledOf, nameOf, stepsIn } from './model.ts';
import { AskMe } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Words, useScreen } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { pieceAsPop } from './progress.tsx';
import { AllLine, Row } from './rows.tsx';
import { haltWord, useCalled, usePieceStands } from './stands.tsx';
import { watch, type Stopped } from './stopped.ts';
import { isHalted, type Piece, type Place } from './view.ts';
import { useRound } from './waiting-list.tsx';

// Whether an agent that cannot go on belongs to what the panel shows. `open`: the agent whose conversation he has open.
function isShown(place: Place, open?: string): (row: Stopped) => boolean {
  if (place.kind === 'all') return () => true;
  if (place.kind === 'mine') return ({ id }) => id === place.whose.id || id === open;
  return ({ id }) => stepsIn(place.unit).some(step => step.by === id && isHalted(step, new Map([[id, true]])));
}
// Everything that cannot go on in what the panel shows, the agents before the work that its record calls stuck; and the
// agents of others. None of it is a question, so none of it counts among them.
export function useStuck() {
  const { line, place, stopped = [] } = useScreen();
  const { stuck } = usePieces();
  const mine = isShown(place, line[0]);
  return {
    agents: stopped.filter(mine),
    others: place.kind === 'mine' ? stopped.filter(row => !mine(row)) : [],
    pieces: stuck.filter(({ state }) => state === 'stuck'),
  };
}

// An agent that cannot go on, as he knows it.
export function useStoppedName() {
  const { say, work } = useScreen();
  return ({ id, name }: Stopped) => calledOf(work, id, say) ?? (name ? asTitled(name, say) : say('unnamed'));
}
function Warning({ on }: { on?: boolean }) {
  const { colors } = useScreen();
  return (
    <View aria-hidden style={{ width: 40, height: 21, justifyContent: 'center' }}>
      <Icon name={on ? 'Check' : 'TriangleAlert'} size={14} color={on ? colors.foregroundMuted : colors.statusDanger} />
    </View>
  );
}
// The pane can neither give the permission nor mend the error: the way leads to its conversation. `on`: it went on by
// itself.
export function StoppedRow({ row, lead, on }: { row: Stopped; lead?: boolean; on?: boolean }) {
  const { say, work } = useScreen();
  const { here, press } = useConversation(row.id);
  const name = useStoppedName()(row);
  const go = on ? undefined : press;
  return (
    <Row
      testID={`work-stopped-${row.id}`}
      lead={<Warning on={on} />}
      title={name}
      under={[!on && here]}
      bits={on ? [say('wentOn')] : [{ text: say(haltWord[row.why]), tone: 'danger' }, ago(row.since, work.at, say)]}
      act={
        go && <IconSign act="talk" look={lead ? 'lead' : 'end'} word={say('goTo', { name })} short={say('goToShort')} />
      }
      onPress={go}
    />
  );
}
function StuckPiece({ piece, lead }: { piece: Piece; lead?: boolean }) {
  const { say } = useScreen();
  const { state, when, who } = usePieceStands()(piece);
  const { kind, row } = piece.unit;
  const does = kind === 'lone' ? say('openPiece', { id: row.id }) : say('openWhole');
  return (
    <Row
      testID={`work-stuck-${piece.unit.id}`}
      lead={<Warning />}
      title={who ?? nameOf(row)}
      bits={[useNews(row.board, piece.unit.id), state, when]}
      under={[kind === 'purpose' && !!who && nameOf(row)]}
      act={
        <IconSign act="open" look={lead ? 'lead' : 'end'} word={say('openNamed', { name: nameOf(row) })} short={does} />
      }
      pop={pieceAsPop(piece)}
    />
  );
}

const lasts = 900;
// Those that went on by themselves. Each stands there a moment longer and says so, and never leaves while the pointer is
// where the rest would move.
function useWent(over: RefObject<boolean>) {
  const { stopped = [] } = useScreen();
  const { agents } = useStuck();
  const before = useRef<Stopped[]>([]);
  const [went, setWent] = useState<Stopped[]>([]);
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
  const { agents, pieces } = useStuck();
  const went = useWent(useRound().over);
  const [open, setOpen] = useState(false);
  const count = agents.length + pieces.length;
  if (!count && !went.length) return null;
  const rows = [
    ...agents.map((row, at) => <StoppedRow key={row.id} row={row} lead={!at} />),
    ...pieces.map((piece, at) => <StuckPiece key={piece.unit.id} piece={piece} lead={!agents.length && !at} />),
  ];
  const left = rows.length - few;
  return (
    <Card testID="work-halt">
      <Words testID="work-head" bold style={{ fontSize: 18, lineHeight: 28, marginBottom: 4 }}>
        {say('stuck')} {count}
      </Words>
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
    </Card>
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
      bits={[`${name} ${say(open ? 'needsYou' : 'needsYouTold')}`]}
      act={open && !inNeed.away && <AskMe row inNeed={inNeed} />}
      pop={pieceAsPop(piece)}
    />
  );
}
