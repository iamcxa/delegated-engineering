import { useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import type { Step } from '../../shared/work.ts';
import { useHint } from './hints.tsx';
import { useLive } from './live.ts';
import { servedBy } from './served.ts';
import { useSince } from './looks.ts';
import { counted, nameOf, underWay } from './model.ts';
import { useShownState } from './needing.tsx';
import { Press, Words, useScreen, useSight, type Pop } from './parts.tsx';
import { stepAsPop } from './purpose.tsx';
import { leftAt, useLeft } from './stack.tsx';
import { useStepStands } from './stands.tsx';
import { Stretch, type Look } from './track.tsx';
import { useAsked } from './waiting-list.tsx';

const gap = 3;
const least = 20;
const goal = 23;
// How much wider than a finished step the one is that holds the work.
const growth = (count: number) => (count < 2 ? 1 : Math.max(1.5, count / 9));
// Whether each step of a row this wide is a place to press of its own.
export const isApart = (width: number, count: number, reserved = gap + goal, shares = count - 1 + growth(count)) =>
  (width - reserved) / shares >= least;

// The step the keyboard goes to from this one; the row does not go round.
export function stepTo(key: string, at: number, count: number) {
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[key];
  return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

// What a step looks like. What he answered for, and what is paused, holds the work and nobody is at it.
function useLookOf(board: string, id: string) {
  const { old, waiting: queue } = useScreen();
  const target = queue?.targets.get(id);
  const { restIn, halted, isDropped, isTold, notedIn } = useAsked();
  const shown = useShownState(halted);
  const live = useLive();
  const waiting = (step: Step): Look => {
    const noted = notedIn([step]);
    // He wrote back, and the agent is at it.
    if (noted === 'asking') return 'rest';
    if (isTold(step)) return target && !('stop' in target) && step.questions.includes(target.key) ? 'his' : 'rest';
    return noted || restIn([step]) || isDropped(step) ? 'rest' : 'his';
  };
  return (step: Step): Look => {
    const state = shown(board, step);
    if (state === 'needs') return 'his';
    if (state === 'asking') return 'rest';
    if (state === 'halted') return 'his';
    if (state === 'waiting') return waiting(step);
    const looks: Partial<Record<Step['state'], Look>> = {
      ...{
        done: 'done',
        stuck: 'stuck',
        working: !old && live(step) ? 'moving' : 'idle',
        paused: 'rest',
        silent: 'idle',
        announced: 'rest',
      },
    };
    return looks[state] ?? 'none';
  };
}

// Where he last looked.
export function Since({ count }: { count: number }) {
  const { say, colors } = useScreen();
  if (!count) return null;
  return (
    <View testID="work-since" style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
      <View style={{ width: 2, height: 12, backgroundColor: colors.foreground }} />
      <Words as="small">{say('stepsSince', { count })}</Words>
    </View>
  );
}
function Before() {
  const { colors } = useScreen();
  const line = {
    position: 'absolute',
    left: -1,
    top: '50%',
    marginTop: -8,
    height: 16,
    width: 2,
    borderRadius: 2,
    zIndex: 1,
  } as const;
  return (
    <View aria-hidden testID="work-looked" style={{ ...line, opacity: 0.8, backgroundColor: colors.foreground }} />
  );
}
// The end of the way; it lights when everything is done.
function Goal({ there, id }: { there: boolean; id: string }) {
  const { colors, popped, say, work } = useScreen();
  const purpose = popped && work.boards.purposes.find(r => r.id === id);
  const outcome = purpose && servedBy(work, purpose).outcome;
  const word = outcome ? say('endGoal', { name: nameOf(outcome) }) : undefined;
  const { ref, onHoverIn, onHoverOut } = useHint({ word, side: 'above' });
  if (!popped || !word) return null;
  const color = there ? colors.statusSuccess : colors.foregroundMuted;
  const size = { width: 18, height: 18, marginLeft: 5, borderRadius: 9, borderWidth: 1.5 } as const;
  return (
    <View
      role="img"
      accessibilityLabel={word}
      ref={ref}
      {...{ onPointerEnter: onHoverIn, onPointerLeave: onHoverOut }}
      testID={there ? 'work-goal-reached' : 'work-goal'}
      style={{ ...size, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
}

// How the steps of one piece of work stand, each with its share of the row.
type Way = ReturnType<typeof useWay>;
export function useWay(board: string, id: string, steps: Step[]) {
  const lookOf = useLookOf(board, id);
  const { kept } = counted(steps);
  const fresh = useSince(
    id,
    kept.filter(({ state }) => state === 'done').map(step => step.id),
  );
  const rows = kept.map((step, index) => {
    const look = lookOf(step);
    return { step, look, nth: index, fresh: fresh.indexOf(step.id) };
  });
  return { id, rows, fresh: fresh.length, there: rows.length > 0 && rows.every(({ look }) => look === 'done') };
}
const shareOf = ({ look }: Way['rows'][number], count: number) => (['done', 'none'].includes(look) ? 1 : growth(count));

type Button = { focus?: () => void };
// On the page of a piece of work the questions and a link to an agent stand right above the row.
const useSide = () => (useScreen().popped ? 'below' : 'above');

function Block({
  row,
  share,
  board,
  piece,
  stop,
  hold,
  onStop,
  onKey,
}: {
  row: Way['rows'][number];
  share: number;
  board: string;
  piece?: string;
  // The keyboard comes to the row here.
  stop: boolean;
  hold: (button: Button | null) => void;
  onStop: () => void;
  onKey: (key: string) => boolean;
}) {
  const { open, say } = useScreen();
  const { step, look, nth, fresh } = row;
  const said = useStepStands()(board, step).state || '';
  const pop: Pop = piece
    ? { kind: 'work', id: piece, atStep: { board, id: step.id, done: step.state === 'done' } }
    : { ...stepAsPop(board, step), block: true };
  const see = useSight(useLeft() === leftAt(pop));
  const [over, setOver] = useState(false);
  const name = nameOf(step);
  const word = `${say('step')} ${nth + 1} ${name} · ${typeof said === 'string' ? said : said.text}`;
  const { ref, onHoverIn, onHoverOut, onFocus, onBlur } = useHint({ word, side: useSide() });
  return (
    <View ref={see} style={{ flexGrow: share, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
      {!fresh && <Before />}
      <Pressable
        ref={button => {
          ref.current = button;
          hold(button as Button | null);
        }}
        testID={`work-block-${step.id}`}
        accessibilityRole="button"
        accessibilityLabel={word}
        tabIndex={stop ? 0 : -1}
        onPress={() => open(pop)}
        onHoverIn={() => {
          setOver(true);
          onHoverIn();
        }}
        onHoverOut={() => {
          setOver(false);
          onHoverOut();
        }}
        onFocus={event => {
          onStop();
          onFocus(event);
        }}
        onBlur={onBlur}
        {...{
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            if (onKey(event.key)) event.preventDefault();
          },
        }}
        style={{ height: 32, justifyContent: 'center', paddingHorizontal: piece ? 0 : gap / 2, borderRadius: 6 }}
      >
        <Stretch look={look} nth={nth} lit={over} />
      </Pressable>
    </View>
  );
}

// Every step a place to press, and one stop for the keyboard.
function Apart({ way: { rows }, board, piece }: { way: Way; board: string; piece?: string }) {
  const buttons = useRef(new Map<string, Button | null>());
  const [last, setLast] = useState<string>();
  const steps = rows.map(({ step }) => step);
  const at = steps.find(step => step.id === last) ?? underWay(steps)[0] ?? steps[0];
  return rows.map((row, index) => (
    <Block
      key={row.step.id}
      row={row}
      share={shareOf(row, rows.length)}
      board={board}
      piece={piece}
      stop={row.step === at}
      hold={button => void buttons.current.set(row.step.id, button)}
      onStop={() => setLast(row.step.id)}
      onKey={key => {
        const to = stepTo(key, index, steps.length);
        if (to !== undefined) buttons.current.get(steps[to].id)?.focus?.();
        return to !== undefined;
      }}
    />
  ));
}

export function Drawn({ way: { id, rows, there }, compact }: { way: Way; compact?: boolean }) {
  return (
    <>
      {rows.map(row => (
        <View
          key={row.step.id}
          style={{
            ...{ flexGrow: shareOf(row, rows.length), flexShrink: 1, flexBasis: 0, minWidth: 0 },
            ...{ height: compact ? 18 : 32, justifyContent: 'center', paddingHorizontal: compact ? 0 : 1 },
          }}
        >
          {!row.fresh && <Before />}
          <Stretch look={row.look} nth={row.nth} />
        </View>
      ))}
      <Goal id={id} there={there} />
    </>
  );
}
// The steps too narrow to press one by one: one place that opens the list of all of them.
function Together({ way, word, count, id }: { way: Way; word: string; count: number; id: string }) {
  const { colors, open, phone, say, popped } = useScreen();
  const pop: Pop = { kind: 'work', id };
  const see = useSight(useLeft() === leftAt(pop));
  const all = say('stepsAll', { count });
  const side = useSide();
  if (popped)
    return (
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
        <Drawn way={way} />
      </View>
    );
  return (
    <View ref={see} style={{ flex: 1 }}>
      <Press
        testID="work-blocks"
        label={`${word}${say('comma')}${all}`}
        hint={{ word: all, side }}
        onPress={() => open(pop)}
        hover={colors.surface2}
        style={{ height: phone ? 44 : 30, flexDirection: 'row', alignItems: 'center', borderRadius: 6 }}
      >
        <Drawn way={way} />
      </Press>
    </View>
  );
}

export function CardBar({ way, board, single }: { way: Way; board: string; single: boolean }) {
  const { phone } = useScreen();
  const [width, setWidth] = useState(0);
  const count = way.rows.length;
  const columnGap = Math.min(gap, width / (2 * count));
  const weights = way.rows.map(row => shareOf(row, count));
  const shares = weights.reduce((sum, weight) => sum + weight, 0) / Math.min(...weights);
  const apart = !phone && !single && isApart(width, count, columnGap * (count - 1), shares);
  return (
    <View
      testID="work-bar"
      role={apart ? 'toolbar' : undefined}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width)}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', columnGap, marginVertical: apart ? -7 : 0 }}
    >
      {apart ? <Apart way={way} board={board} piece={way.id} /> : <Drawn way={way} compact />}
    </View>
  );
}

// The way of one piece of work, from its first step to its goal: one stretch for each step that was not skipped, in
// their order.
export function Course({ way, steps, board, id }: { way: Way; steps: Step[]; board: string; id: string }) {
  const { phone, say } = useScreen();
  const { all, done } = counted(steps);
  const [width, setWidth] = useState(0);
  const apart = !phone && isApart(width, all);
  const word = [say('steps', { all, done }), way.fresh > 0 && say('stepsSince', { count: way.fresh })]
    .filter(Boolean)
    .join(say('comma'));
  return (
    <View
      testID="work-bar"
      role={apart ? 'toolbar' : undefined}
      accessibilityLabel={word}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width)}
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', zIndex: 1, marginHorizontal: -gap / 2 } as const),
        ...(phone ? { height: 44, marginVertical: -5 } : { height: 34 }),
      }}
    >
      {apart ? (
        <>
          <Apart way={way} board={board} />
          <Goal id={id} there={way.there} />
        </>
      ) : (
        <Together way={way} word={word} count={steps.length} id={id} />
      )}
    </View>
  );
}
