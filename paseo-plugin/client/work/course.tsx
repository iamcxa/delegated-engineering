import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import type { Step } from '../../shared/work.ts';
import { useCalm } from './calm.ts';
import { useHint } from './hints.tsx';
import { useSince } from './looks.ts';
import { counted, nameOf, underWay } from './model.ts';
import { Press, faded, isDark, useScreen, useSight, type Pop } from './parts.tsx';
import { stepAsPop, useStepBits } from './purpose.tsx';
import { leftAt, useLeft } from './stack.tsx';
import { useAsked } from './waiting-list.tsx';

const gap = 3;
const least = 20;
const goal = 23;
// How much wider than a finished step the one is that holds the work.
export const growth = (count: number) => (count < 2 ? 1 : Math.max(1.5, count / 9));
// Whether each step of a row this wide is a place to press of its own.
export const isApart = (width: number, count: number) => (width - gap - goal) / (count - 1 + growth(count)) >= least;

// The step the keyboard goes to from this one; the row does not go round.
export function stepTo(key: string, at: number, count: number) {
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[key];
  return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

const stripes = (color: string) =>
  ({ backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 6px)` }) as ViewStyle;

// Movement that only a browser can do without work of the page; elsewhere everything stands still.
const moves = StyleSheet.create(
  (Platform.OS === 'web'
    ? {
        through: {
          animationKeyframes: [
            { '0%': { transform: [{ translateX: '-100%' }] }, '100%': { transform: [{ translateX: '200%' }] } },
          ],
          ...{ animationDuration: '3.6s', animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
        },
        wake: {
          animationKeyframes: [
            { '0%': { opacity: 0 }, '4%': { opacity: 0.8 }, '16%': { opacity: 0 }, '100%': { opacity: 0 } },
          ],
          ...{ animationDuration: '2.8s', animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
        },
      }
    : { through: {}, wake: {} }) as Record<'through' | 'wake', ViewStyle>,
);
const over = { position: 'absolute', top: 0, bottom: 0, left: 0 } as const;

type Looks = 'done' | 'moving' | 'rest' | 'his' | 'stuck' | 'todo';
// What a step looks like. What he answered for, and what is paused, holds the work and nobody is at it.
function useLookOf() {
  const { old } = useScreen();
  const { isTold, notedIn } = useAsked();
  const atWork = old ? 'rest' : 'moving';
  const waiting = (step: Step): Looks => {
    const noted = notedIn([step]);
    // He wrote back, and the agent is at it.
    if (noted === 'asking') return atWork;
    return noted || isTold(step) ? 'rest' : 'his';
  };
  return (step: Step): Looks => {
    if (step.state === 'waiting') return waiting(step);
    const looks: Partial<Record<Step['state'], Looks>> = {
      ...{ done: 'done', stuck: 'stuck', working: atWork, paused: 'rest', announced: 'rest' },
    };
    return looks[step.state] ?? 'todo';
  };
}

// The light that goes through the step at work, and over those done since he last looked, one after the other.
function Light({ through, after }: { through: boolean; after: number }) {
  const { colors } = useScreen();
  const light = isDark(colors.surface0) ? 'rgba(240,255,236,0.8)' : faded(colors.statusSuccess, '8c');
  if (through) {
    const wave = { backgroundImage: `linear-gradient(90deg, transparent, ${light}, transparent)` } as ViewStyle;
    return <View style={[over, { width: '50%', opacity: 0.55 }, wave, moves.through]} />;
  }
  const late = { animationDelay: `${(after * 0.11).toFixed(2)}s` } as ViewStyle;
  return <View style={[over, { right: 0, backgroundColor: light, opacity: 0 }, moves.wake, late]} />;
}

// What a step looks like. Dim: done before he last looked. `fresh`: done since, the how manieth of those. The one that
// holds the work is higher and has one even tint, so that no part of it reads as a share that is done.
function useDrawn() {
  const { colors } = useScreen();
  const { statusSuccess: green, statusDanger: red, foregroundMuted } = colors;
  const [dark, orange] = isDark(colors.surface0) ? [true, '#cf9674'] : [false, '#8f5534'];
  const line = (color: string) => ({ height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: color });
  return (look: Looks, at: number, fresh: number, calm: boolean): ViewStyle =>
    ({
      done:
        fresh < 0
          ? { height: 6, opacity: 0.5 + 0.22 * at, backgroundColor: green }
          : { height: 8, backgroundColor: green },
      todo: { height: 3, backgroundColor: faded(foregroundMuted, '66') },
      moving: { ...line(green), backgroundColor: calm ? faded(green, '55') : dark ? '#2a352d' : '#e0ecdf' },
      rest: line(foregroundMuted),
      his: line(orange),
      stuck: { ...line(red), ...stripes(red) },
    })[look];
}
function Stretch({
  look,
  at,
  fresh,
  runs,
  lit,
}: {
  look: Looks;
  at: number;
  fresh: number;
  runs: boolean;
  lit?: boolean;
}) {
  const { colors } = useScreen();
  const calm = useCalm();
  const style = useDrawn()(look, at, fresh, calm);
  const around = { outlineWidth: 1.5, outlineStyle: 'solid', outlineOffset: 1.5 } as const;
  const lights = !calm && (look === 'moving' || (fresh >= 0 && runs));
  return (
    <View
      aria-hidden
      style={{
        ...({ borderRadius: 3, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } as const),
        ...style,
        ...(lit && { ...around, outlineColor: colors.foreground }),
      }}
    >
      {look === 'his' && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: style.borderColor }} />}
      {lights && <Light through={look === 'moving'} after={fresh} />}
    </View>
  );
}

// Where he last looked.
function Before() {
  const { colors } = useScreen();
  const line = { position: 'absolute', left: -1, top: 2, bottom: 2, width: 2, borderRadius: 2, zIndex: 1 } as const;
  return (
    <View aria-hidden testID="work-looked" style={{ ...line, opacity: 0.8, backgroundColor: colors.foreground }} />
  );
}
// The end of the way; it lights when everything is done.
function Goal({ there }: { there: boolean }) {
  const { colors } = useScreen();
  const color = there ? colors.statusSuccess : colors.foregroundMuted;
  const size = { width: 18, height: 18, marginLeft: 5, borderRadius: 9, borderWidth: 1.5 } as const;
  return (
    <View
      aria-hidden
      testID={there ? 'work-goal-reached' : 'work-goal'}
      style={{ ...size, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
}

// How the steps of one piece of work stand, each with its share of the row.
type Way = ReturnType<typeof useWay>;
export function useWay(id: string, steps: Step[]) {
  const lookOf = useLookOf();
  const { kept } = counted(steps);
  const fresh = useSince(
    id,
    kept.filter(({ state }) => state === 'done').map(step => step.id),
  );
  const rows = kept.map((step, index) => {
    const look = lookOf(step);
    return { step, look, at: index / Math.max(1, kept.length), fresh: fresh.indexOf(step.id) };
  });
  const runs = rows.some(({ look }) => look === 'moving');
  return { rows, runs, fresh: fresh.length, there: rows.length > 0 && rows.every(({ look }) => look === 'done') };
}
const shareOf = ({ look }: Way['rows'][number], count: number) => (['done', 'todo'].includes(look) ? 1 : growth(count));

type Button = { focus?: () => void };
// On the page of a piece of work the questions and a link to an agent stand right above the row.
const useSide = () => (useScreen().popped ? 'below' : 'above');

function Block({
  row,
  runs,
  share,
  board,
  stop,
  hold,
  onStop,
  onKey,
}: {
  row: Way['rows'][number];
  runs: boolean;
  share: number;
  board: string;
  // The keyboard comes to the row here.
  stop: boolean;
  hold: (button: Button | null) => void;
  onStop: () => void;
  onKey: (key: string) => boolean;
}) {
  const { open } = useScreen();
  const { step, look, at, fresh } = row;
  const said = useStepBits()(step).find(bit => !!bit) || '';
  const pop: Pop = { ...stepAsPop(board, step), block: true };
  const see = useSight(useLeft() === leftAt(pop));
  const [over, setOver] = useState(false);
  const name = nameOf(step);
  const word = `${name === step.id ? '' : `${step.id} `}${name} · ${typeof said === 'string' ? said : said.text}`;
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
        style={{ height: 30, justifyContent: 'center', paddingHorizontal: gap / 2, borderRadius: 6 }}
      >
        <Stretch look={look} at={at} fresh={fresh} runs={runs} lit={over} />
      </Pressable>
    </View>
  );
}

// Every step a place to press, and one stop for the keyboard.
function Apart({ way: { rows, runs }, board }: { way: Way; board: string }) {
  const buttons = useRef(new Map<string, Button | null>());
  const [last, setLast] = useState<string>();
  const steps = rows.map(({ step }) => step);
  const at = steps.find(step => step.id === last) ?? underWay(steps)[0] ?? steps[0];
  return rows.map((row, index) => (
    <Block
      key={row.step.id}
      row={row}
      runs={runs}
      share={shareOf(row, rows.length)}
      board={board}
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

function Drawn({ way: { rows, runs, there } }: { way: Way }) {
  return (
    <>
      {rows.map(row => (
        <View
          key={row.step.id}
          style={{
            ...{ flexGrow: shareOf(row, rows.length), flexShrink: 1, flexBasis: 0, minWidth: 0 },
            ...{ height: 30, justifyContent: 'center', paddingHorizontal: 1 },
          }}
        >
          {!row.fresh && <Before />}
          <Stretch look={row.look} at={row.at} fresh={row.fresh} runs={runs} />
        </View>
      ))}
      <Goal there={there} />
    </>
  );
}
// The steps too narrow to press one by one: one place that opens the list of all of them.
function Together({ way, word, count, id }: { way: Way; word: string; count: number; id: string }) {
  const { colors, open, phone, say } = useScreen();
  const pop: Pop = { kind: 'steps', id };
  const see = useSight(useLeft() === leftAt(pop));
  const all = say('stepsAll', { count });
  return (
    <View ref={see} style={{ flex: 1 }}>
      <Press
        testID="work-blocks"
        label={`${word}${say('comma')}${all}`}
        hint={{ word: all, side: useSide() }}
        onPress={() => open(pop)}
        hover={colors.surface2}
        style={{ height: phone ? 44 : 30, flexDirection: 'row', alignItems: 'center', borderRadius: 6 }}
      >
        <Drawn way={way} />
      </Press>
    </View>
  );
}

// The way of one piece of work, from its first step to its goal: one stretch for each step that was not skipped, in
// their order. `still`: it is only to be looked at.
export function Course({
  way,
  steps,
  board,
  id,
  still,
}: {
  way: Way;
  steps: Step[];
  board: string;
  id: string;
  still?: boolean;
}) {
  const { phone, say } = useScreen();
  const { all, done } = counted(steps);
  const [width, setWidth] = useState(0);
  const apart = !still && !phone && isApart(width, all);
  const word = [say('steps', { all, done }), way.fresh > 0 && say('stepsSince', { count: way.fresh })]
    .filter(Boolean)
    .join(say('comma'));
  return (
    <View
      testID="work-bar"
      role={still ? 'img' : apart ? 'toolbar' : undefined}
      accessibilityLabel={word}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width)}
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', zIndex: 1, marginHorizontal: -gap / 2 } as const),
        ...(phone && !still ? { height: 44, marginVertical: -5 } : { height: 34 }),
      }}
    >
      {still ? (
        <Drawn way={way} />
      ) : apart ? (
        <>
          <Apart way={way} board={board} />
          <Goal there={way.there} />
        </>
      ) : (
        <Together way={way} word={word} count={steps.length} id={id} />
      )}
    </View>
  );
}
