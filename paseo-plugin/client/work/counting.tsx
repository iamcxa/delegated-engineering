import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View, type ViewStyle } from 'react-native';
import { boxOf, holdFor, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAnswering, type Pressed } from './answering.tsx';
import { useCalm } from './calm.ts';
import { useShow } from './frame.tsx';
import { Press, Words, faded, softGround, useScreen, type Tone } from './parts.tsx';
import { Small, rowStyle, type Bit } from './rows.tsx';
import { useStand } from './sight.tsx';
import { asItIs } from './whose.ts';

// The ground that empties while he can take something back. It never turns: turning means that an agent works.
function Drain({ left }: { left: number }) {
  const { colors } = useScreen();
  const share = useRef(new Animated.Value(Math.min(1, left / holdFor))).current;
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs down once, from where it stood
  useEffect(() => {
    const run = Animated.timing(share, { toValue: 0, duration: left, easing: Easing.linear, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, []);
  const width = share.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const ground = faded(colors.foregroundMuted, '38');
  return (
    <Animated.View
      aria-hidden
      style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width, backgroundColor: ground }}
    />
  );
}

// `left`: how long he can take it back when it first stands here. `grows`: a reply that took long made that shorter than
// it is, and a quicker one may say so later.
type Counts = { left: number; grows?: boolean };
function useEnd({ left, grows }: Counts) {
  const now = Date.now();
  const end = useRef(now + left);
  if (grows && now + left > end.current + 200) end.current = now + left;
  const until = end.current;
  const [over, setOver] = useState(left <= 0 ? until : 0);
  useEffect(() => {
    const timer = setTimeout(() => setOver(until), until - Date.now());
    return () => clearTimeout(timer);
  }, [until]);
  return { until, over: over === until };
}

// Something he sent, on the place where it stands: its ground empties while he can take it back, and the button for that
// stands at its right end. `line`: what he sent. When the time is over the place stays and only the button goes.
export function Counting({
  counts,
  name,
  line,
  back,
  over: above,
  children,
  style,
  testID,
}: {
  counts?: Counts;
  // By which the page knows whether he sees it.
  name: string;
  line: (soon?: string) => ReactNode;
  back: { word: string; press: () => void };
  // Stands above it, and the button with it.
  over?: string;
  children?: ReactNode;
  style?: ViewStyle;
  testID: string;
}) {
  const { colors, say } = useScreen();
  const stand = useStand(name);
  const calm = useCalm();
  const soon = say('inSeconds', { count: holdFor / 1000 });
  const { until, over } = useEnd(counts ?? { left: 0 });
  const running = !!counts && !over;
  const button = running && (
    <IconButton
      act="undo"
      look="row"
      side="left"
      testID={`${testID}-back`}
      word={back.word}
      short={say('takeBack')}
      onPress={back.press}
    />
  );
  const body = (
    <View
      ref={stand}
      testID={testID}
      accessibilityLiveRegion="polite"
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', overflow: 'hidden', borderRadius: 9, zIndex: 0 } as const),
        backgroundColor: running ? softGround(colors) : undefined,
        ...style,
      }}
    >
      {running && !calm && <Drain key={until} left={until - Date.now()} />}
      {line(running && calm ? soon : undefined)}
      {!above && button && <View style={{ marginRight: 8 }}>{button}</View>}
      {children}
    </View>
  );
  if (!above) return body;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, minHeight: 32 }}>
        <Words as="small" tone="muted">
          {running && calm ? `${above} · ${soon}` : above}
        </Words>
        {button}
      </View>
      {body}
    </View>
  );
}

export type Way = 'taking' | 'unheard' | 'held' | 'missed' | 'unsure';
// What the row of an answer says of it: on its way, still his to take back, or not arrived. One that went out needs none.
// `here`: he gave it here and has not looked at what became of it. One that did not arrive may leave another panel's to
// take back.
export function waysOf(given: (Given & Pressed) | undefined, pressed: boolean, lost: boolean, here: boolean): Way[] {
  if (pressed) return [given?.unheard ? 'unheard' : 'taking'];
  if (given?.state === 'held') return lost && here ? ['missed', 'held'] : ['held'];
  if (!here || !(lost || given)) return [];
  if (lost) return ['missed'];
  if (given?.unsure) return ['unsure'];
  return given?.state === 'sent' || given?.state === 'sending' ? [] : ['missed'];
}
export const isRunning = (ways: Way[]) => ways.some(way => way !== 'missed' && way !== 'unsure');

function useWayOf() {
  const { of, here, lostOf, pressedOf } = useAnswering();
  const own = new Set(here.map(boxOf));
  return (question: Question) => {
    const pressed = pressedOf(question);
    const given = pressed ?? of(question);
    return { given, ways: waysOf(given, !!pressed, lostOf(question), own.has(boxOf(question))) };
  };
}
// The answers of which that is so, in the order he gave them. The host holds those of every project; here stand only
// this one's.
export function useWays() {
  const { work } = useScreen();
  const { held, here } = useAnswering();
  const wayOf = useWayOf();
  const own = new Map(here.map(question => [boxOf(question), question]));
  const asked = [
    ...own.values(),
    ...held.flatMap(given => {
      const box = boxOf(given);
      return own.has(box) ? [] : (work.boards.questions.find(row => boxOf(row) === box) ?? []);
    }),
  ];
  return asked.flatMap(row => {
    const question = asItIs(work, row);
    const { ways } = wayOf(question);
    return ways.length ? [{ question, ways }] : [];
  });
}
export const nameOfCount = (question: Question) => `question ${boxOf(question)}`;

// What he sent, in one line.
function useTold() {
  const { say } = useScreen();
  return ({ choice, said, words }: Given) => {
    const one = (text: string) => text.replace(/\s+/g, ' ').trim();
    if (choice === null) return say('youWroteBack', { answer: one(said) });
    const letter = say('youChose', { letter: choice });
    return words?.trim() ? `${letter}${say('comma')}${say('addedWords', { words: one(words) })}` : letter;
  };
}

// The row of a question while something is to be said of the answer he gave: the same in every list, on the page of the
// question (`alone`) and at the foot.
export function AnswerRow({ question, alone, onPress }: { question: Question; alone?: boolean; onPress?: () => void }) {
  const { popped, say } = useScreen();
  const { leftOf, takeBack } = useAnswering();
  const { given, ways } = useWayOf()(question);
  const told = useTold();
  const show = useShow();
  const go = () => show({ kind: 'question', question });
  const held = ways.includes('held') && given;
  const over = ways.includes('missed') || ways.includes('unsure');
  const red = (word: 'missedRow' | 'unsureRow'): Bit => ({ text: say(word), tone: 'danger' });
  const bits = (soon?: string): Bit[] => [
    ways.includes('missed') && red('missedRow'),
    ways.includes('unsure') && red('unsureRow'),
    ways.includes('taking') && say('taking'),
    ways.includes('unheard') && say('unheard'),
    soon,
    held && told(held),
  ];
  const { id, title, question: text } = question;
  const press = () => {
    if (held) takeBack(held);
    go();
  };
  const back = { word: say('takeBackOne', { id }), press };
  return (
    <Counting
      testID={`work-count-${id}`}
      name={nameOfCount(question)}
      counts={held ? { left: leftOf(held.due), grows: true } : undefined}
      back={back}
      style={alone ? { paddingLeft: 12, minHeight: 40 } : { marginHorizontal: -8 }}
      line={soon =>
        alone ? (
          <View style={{ flex: 1, minWidth: 0, paddingVertical: 6 }}>
            <Small as="note" tone="soft" bits={bits(soon)} />
          </View>
        ) : (
          <NumberedLine id={id} title={title ?? text ?? id} lines={popped ? undefined : 3} onPress={onPress ?? go}>
            <Small bits={bits(soon)} tone="soft" lines={popped ? 2 : 1} />
          </NumberedLine>
        )
      }
    >
      {over && !held && !alone && (
        <View style={{ marginRight: 8 }}>
          <IconButton
            act="open"
            look="row"
            side="left"
            testID={`work-count-${id}-open`}
            word={say('openOne', { id })}
            short={say('openShort')}
            onPress={onPress ?? go}
          />
        </View>
      )}
    </Counting>
  );
}

// A number and what it names, with a small line under it, as every row of the lists has them.
export function NumberedLine({
  id,
  title,
  tone = 'his',
  lines,
  onPress,
  children,
}: {
  id?: string;
  title: string;
  tone?: Tone;
  lines?: number;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Press onPress={onPress} hover="transparent" style={{ ...rowStyle, flex: 1, minWidth: 0, marginHorizontal: 0 }}>
      {id && <Numeral id={id} tone={tone} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words as="title" lines={lines} style={{ fontWeight: '600' }}>
          {title}
        </Words>
        {children}
      </View>
    </Press>
  );
}
export function Numeral({ id, tone }: { id: string; tone: Tone }) {
  return (
    <Words
      as="note"
      bold
      tone={tone}
      style={{ width: 38, flexShrink: 0, lineHeight: 23, fontVariant: ['tabular-nums'] }}
    >
      {id}
    </Words>
  );
}
