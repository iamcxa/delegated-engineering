import { usePieceAsk, usePresetHold } from './piece-ask.tsx';
import { useWorkAsk } from './work-box.tsx';
import { useNews } from './following.tsx';
import { useState } from 'react';
import { View } from 'react-native';
import { nameOfNeed } from '../../shared/need.ts';
import { pieceThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useTaking } from './taking.tsx';
import { nameOf } from './model.ts';
import { AskMe, NeedCount } from './need.tsx';
import { useNeedIn, useNeeding } from './needing.tsx';
import { Press, Words, useScreen, type Pop, type Tone } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { CoursePart } from './purpose.tsx';
import { Empty, Row, type Bit } from './rows.tsx';
import { Section } from './section.tsx';
import { asBits, signOf, usePieceStands } from './stands.tsx';
import { StoppedRow } from './stuck.tsx';
import { Stretch, type Look } from './track.tsx';
import { bar, courseOf, type Piece, type Stand } from './view.ts';
import type { Word } from './words.ts';

export const pieceAsPop = ({ unit }: Piece): Pop => ({ kind: 'work', id: unit.id });
export function PieceRow({ piece }: { piece: Piece }) {
  const { say } = useScreen();
  const stands = usePieceStands()(piece);
  const { unit, state } = piece;
  const news = useNews(unit.row.board, unit.id);
  const missed = useWorkAsk(unit.row).failed && { text: say('missedRow'), tone: 'danger' as const };
  const whole = unit.kind === 'purpose';
  const id = whole ? say('whole') : unit.row.id;
  const pop = pieceAsPop(piece);
  const inNeed = useNeedIn()(piece);
  const { held, mayTell } = useNeeding();
  const told = held.find(row => inNeed && nameOfNeed(row) === nameOfNeed(inNeed.need));
  const going = useTaking().of(pieceThing(unit.id));
  const countdown = usePresetHold()(piece, 'silent');
  if (countdown) return countdown;
  if (going?.state === 'held') return <AwayCount last={going} id={id} out="away" />;
  if (told) return <NeedCount told={told} id={id} title={nameOf(unit.row)} by={inNeed?.step.by ?? null} pop={pop} />;
  if (state === 'silent') return <QuietPiece piece={piece} missed={missed} />;
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      id={id}
      tone={['his', 'lost', 'needs'].includes(state) ? 'his' : 'muted'}
      title={nameOf(unit.row)}
      bits={[inNeed?.failure, missed, news, ...asBits(stands)]}
      sign={signOf(state)}
      act={state === 'needs' && inNeed && !inNeed.away && mayTell(inNeed.need) && <AskMe row inNeed={inNeed} />}
      pop={pop}
    />
  );
}

function QuietPiece({ piece, missed }: { piece: Piece; missed: Bit }) {
  const { say } = useScreen();
  const { unit } = piece;
  const stands = usePieceStands()(piece);
  const news = useNews(unit.row.board, unit.id);
  const ask = usePieceAsk(piece);
  return (
    <Row
      testID={`work-unit-${unit.id}`}
      id={unit.kind === 'purpose' ? say('whole') : unit.row.id}
      tone="muted"
      title={nameOf(unit.row)}
      bits={[ask.status || missed || news, stands.state, stands.who]}
      under={stands.more.map(bit => typeof bit === 'string' && bit)}
      sign={signOf(piece.state)}
      act={ask.act}
      pop={pieceAsPop(piece)}
    />
  );
}

const looks: Record<Stand, Look> = { today: 'done', moving: 'moving', his: 'his', waits: 'rest', stuck: 'stuck' };
const names: Record<Stand, Word> = {
  ...({ today: 'barToday', moving: 'barMoving', his: 'barHis', waits: 'barWaits', stuck: 'barStuck' } as const),
};
// One group: a block for each piece in it, and under them how many they are. Without any it cannot be pressed. `dim`:
// another one is pressed.
function BarGroup({
  name,
  count,
  on,
  dim,
  press,
}: {
  name: Stand;
  count: number;
  on: boolean;
  dim: boolean;
  press: () => void;
}) {
  const { old, phone, say, wide } = useScreen();
  const [over, setOver] = useState(false);
  const roomy = wide && !phone;
  const today = name === 'today';
  const blocks = today ? 1 : Math.max(1, count);
  // Over records that are old nothing moves.
  const look = count ? (old && name === 'moving' ? 'rest' : looks[name]) : 'none';
  const room = roomy
    ? today
      ? { minWidth: 78, marginRight: 8 }
      : { minWidth: 46 }
    : narrow[today ? 'today' : 'other'];
  return (
    <Press
      testID={`work-group-${name}`}
      label={`${say(names[name])} ${say('pieceCount', { count })}`}
      disabled={!count}
      pressed={on}
      onPress={press}
      onOver={setOver}
      hover="transparent"
      style={{
        ...{ flexGrow: today ? 1.7 : blocks, flexShrink: 1, flexBasis: 0, ...room },
        ...{ paddingVertical: phone ? 10 : 8, opacity: dim ? 0.4 : 1 },
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, height: 6 }}>
        {[...Array(blocks).keys()].map(nth => (
          <View key={nth} style={{ flex: 1, minWidth: 0 }}>
            <Stretch look={look} nth={nth} />
          </View>
        ))}
      </View>
      <Counted name={name} count={count} strong={on || over} on={on} />
    </Press>
  );
}
// How many there are and what they are, under their blocks.
function Counted({ name, count, strong, on }: { name: Stand; count: number; strong: boolean; on: boolean }) {
  const { phone, say, wide } = useScreen();
  const line =
    wide && !phone
      ? ({ flexDirection: 'row', alignItems: 'baseline', columnGap: 5 } as const)
      : ({ alignItems: 'flex-start' } as const);
  return (
    <View style={{ marginTop: 8, ...line }}>
      <Words
        tone={count ? tones[name] : 'muted'}
        style={{ fontSize: 17, lineHeight: 20, fontWeight: count ? '600' : '400', fontVariant: ['tabular-nums'] }}
      >
        {count}
      </Words>
      <Words
        as="small"
        tone={strong && count > 0 ? 'plain' : 'muted'}
        lines={1}
        style={on && { textDecorationLine: 'underline' }}
      >
        {say(names[name])}
      </Words>
    </View>
  );
}
const narrow = { today: { minWidth: 54, marginRight: 4 }, other: { minWidth: 30 } };
const tones: Partial<Record<Stand, Tone>> = { his: 'his', stuck: 'danger' };
// How the work stands, in five groups; what was done today is one block apart from the others, which add up to the
// number over the bar. A press shows the pieces of one group alone.
function Bar({
  groups,
  chosen,
  choose,
}: {
  groups: ReturnType<typeof usePieces>;
  chosen?: Stand;
  choose: (to?: Stand) => void;
}) {
  const { phone, say, wide } = useScreen();
  return (
    <View
      testID="work-groups"
      role="group"
      accessibilityLabel={say('progress')}
      style={{ flexDirection: 'row', gap: wide && !phone ? 10 : 8, marginTop: 2, marginBottom: 6 }}
    >
      {bar.map(name => (
        <BarGroup
          key={name}
          name={name}
          count={name === 'stuck' ? groups.blocks.count : groups[name].length}
          on={chosen === name}
          dim={!!chosen && chosen !== name}
          press={() => choose(chosen === name ? undefined : name)}
        />
      ))}
    </View>
  );
}

// Where the work stands: the bar, and under it a row for each piece that is not over. The way of the only piece there is
// stands under its row, and stays when it has arrived.
export function ProgressPart() {
  const { place, say, work } = useScreen();
  const groups = usePieces();
  const [pressed, setPressed] = useState<Stand>();
  const { agents, pieces, count } = groups.blocks;
  const chosen = pressed && (pressed === 'stuck' ? count : groups[pressed].length) ? pressed : undefined;
  const rows = chosen === 'stuck' ? pieces : chosen ? groups[chosen] : groups.open;
  const stops = chosen === 'stuck' ? agents : [];
  const empty = !rows.length && !stops.length;
  const { isGone } = useTaking();
  const last = courseOf(work, place);
  const course = last && !isGone(pieceThing(last.id)) ? last : undefined;
  return (
    <Section testID="work-progress" name={say('progress')} count={groups.open.length}>
      <Bar groups={groups} chosen={chosen} choose={setPressed} />
      {stops.map(row => (
        <StoppedRow key={row.id} row={row} />
      ))}
      {rows.map(piece => (
        <PieceRow key={piece.unit.id} piece={piece} />
      ))}
      {empty && <Empty text={say(place.kind === 'work' ? 'workOver' : 'noWorkNow')} />}
      {course && (!rows.length || rows.some(({ unit }) => unit.id === course.id)) && <CoursePart purpose={course} />}
    </Section>
  );
}
