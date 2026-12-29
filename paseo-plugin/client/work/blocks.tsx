import { useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import type { Step } from '../../shared/work.ts';
import { useHint } from './hints.tsx';
import { counted, isActive, nameOf, underWay } from './model.ts';
import { Press, faded, useScreen, useSight, type Pop } from './parts.tsx';
import { useEdge } from './progress.tsx';
import { stepAsPop, useStepBits } from './purpose.tsx';
import { leftAt, useLeft } from './stack.tsx';
import type { State } from './view.ts';
import { useAsked } from './waiting-list.tsx';

const gap = 3;
const least = 24;
// Whether each step of a row this wide is a place to press of its own. The row reaches half a gap beyond its blocks.
export const isApart = (width: number, count: number) => width / count - gap >= least;

// The step the keyboard goes to from this one; the row does not go round.
export function stepTo(key: string, at: number, count: number) {
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: count - 1 }[key];
  return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

const states: Partial<Record<Step['state'], State>> = {
  stuck: 'stuck',
  waiting: 'his',
  announced: 'announced',
  paused: 'paused',
};
const hatched = (color: string) =>
  ({ backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 5px)` }) as ViewStyle;

// Filled for done, hollow for under way, a thin line for not begun; stuck and what waits for him differ in more than
// their colour.
function Look({ step, lit }: { step: Step; lit?: boolean }) {
  const { colors } = useScreen();
  const edgeOf = useEdge();
  const { isTold, notedIn } = useAsked();
  const { state } = step;
  const his = state === 'waiting' && !isTold(step) && !notedIn([step]);
  const edge = edgeOf(states[state] ?? 'moving');
  const base = { height: 8, borderRadius: 3, alignItems: 'center', justifyContent: 'center' } as const;
  const around = {
    outlineWidth: 1.5,
    outlineStyle: 'solid',
    outlineColor: colors.foreground,
    outlineOffset: 1.5,
  } as const;
  const look = () => {
    if (state === 'done') return { backgroundColor: colors.statusSuccess };
    if (!isActive(step) || (state === 'waiting' && !his))
      return { height: 3, marginVertical: 2.5, backgroundColor: faded(colors.foregroundMuted, 'b3') };
    return { borderWidth: 1.5, borderColor: edge, ...(state === 'stuck' && hatched(edge)) };
  };
  return (
    <View aria-hidden style={[base, look(), lit && around]}>
      {his && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: edge }} />}
    </View>
  );
}

const tall = { wide: { height: 24, marginVertical: -8 }, phone: { height: 44, marginVertical: -18 } } as const;
const cell = { flex: 1, minWidth: 0, paddingHorizontal: gap / 2 } as const;
type Button = { focus?: () => void };
// On the page of a piece of work the questions and a link to an agent stand right above the row.
const useSide = () => (useScreen().popped ? 'below' : 'above');

function Block({
  step,
  board,
  stop,
  hold,
  onStop,
  onKey,
}: {
  step: Step;
  board: string;
  // The keyboard comes to the row here.
  stop: boolean;
  hold: (button: Button | null) => void;
  onStop: () => void;
  onKey: (key: string) => boolean;
}) {
  const { open } = useScreen();
  const said = useStepBits()(step).find(bit => !!bit) || '';
  const pop: Pop = { ...stepAsPop(board, step), block: true };
  const see = useSight(useLeft() === leftAt(pop));
  const [over, setOver] = useState(false);
  const name = nameOf(step);
  const word = `${name === step.id ? '' : `${step.id} `}${name} · ${typeof said === 'string' ? said : said.text}`;
  const { ref, onHoverIn, onHoverOut, onFocus, onBlur } = useHint({ word, side: useSide() });
  return (
    <View ref={see} style={{ flex: 1, minWidth: 0 }}>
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
        style={{ height: 24, justifyContent: 'center', paddingHorizontal: gap / 2, borderRadius: 6 }}
      >
        <Look step={step} lit={over} />
      </Pressable>
    </View>
  );
}

// Every step a place to press, and one stop for the keyboard.
function Apart({ steps, board }: { steps: Step[]; board: string }) {
  const buttons = useRef(new Map<string, Button | null>());
  const [last, setLast] = useState<string>();
  const at = steps.find(step => step.id === last) ?? underWay(steps)[0] ?? steps[0];
  return steps.map((step, index) => (
    <Block
      key={step.id}
      step={step}
      board={board}
      stop={step === at}
      hold={button => void buttons.current.set(step.id, button)}
      onStop={() => setLast(step.id)}
      onKey={key => {
        const to = stepTo(key, index, steps.length);
        if (to !== undefined) buttons.current.get(steps[to].id)?.focus?.();
        return to !== undefined;
      }}
    />
  ));
}

// The steps too narrow to press one by one: one place that opens the list of all of them.
function Together({ steps, count, id }: { steps: Step[]; count: number; id: string }) {
  const { colors, open, phone, say } = useScreen();
  const pop: Pop = { kind: 'steps', id };
  const side = useSide();
  const see = useSight(useLeft() === leftAt(pop));
  const { all, done } = counted(steps);
  const word = say('stepsAll', { count });
  return (
    <View ref={see} style={{ flex: 1 }}>
      <Press
        testID="work-blocks"
        label={`${say('steps', { all, done })}${say('comma')}${word}`}
        hint={{ word, side }}
        onPress={() => open(pop)}
        hover={colors.surface2}
        style={{ height: phone ? 44 : 24, flexDirection: 'row', alignItems: 'center', borderRadius: 6 }}
      >
        {steps.map(step => (
          <View key={step.id} style={cell}>
            <Look step={step} />
          </View>
        ))}
      </Press>
    </View>
  );
}

// One block for each step that was not skipped, in their order. What is pressed is taller than what is drawn, over the empty space around it.
export function Blocks({ steps, board, id }: { steps: Step[]; board: string; id: string }) {
  const { phone, say } = useScreen();
  const { all, done, kept } = counted(steps);
  const [width, setWidth] = useState(0);
  return (
    <View
      testID="work-bar"
      role={phone || !isApart(width, all) ? undefined : 'toolbar'}
      accessibilityLabel={say('steps', { all, done })}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width)}
      style={{ flexDirection: 'row', zIndex: 1, marginHorizontal: -gap / 2, ...tall[phone ? 'phone' : 'wide'] }}
    >
      {!phone && isApart(width, all) ? (
        <Apart steps={kept} board={board} />
      ) : (
        <Together steps={kept} count={steps.length} id={id} />
      )}
    </View>
  );
}
