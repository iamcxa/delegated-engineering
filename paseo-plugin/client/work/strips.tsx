import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { boxOf, holdFor, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { useAnswering, type Pressed } from './answering.tsx';
import { useShow } from './frame.tsx';
import { Words, faded, useScreen } from './parts.tsx';
import { asItIs } from './whose.ts';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';

const seconds = holdFor / 1000;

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
  const ground = faded(colors.foregroundMuted, '4d');
  return (
    <Animated.View
      aria-hidden
      style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width, backgroundColor: ground }}
    />
  );
}

function Line({
  left,
  testID,
  text,
  children,
}: {
  left?: number;
  testID: string;
  text: ReactNode;
  children?: ReactNode;
}) {
  const { colors } = useScreen();
  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, overflow: 'hidden' } as const),
        ...{ paddingVertical: 4, paddingLeft: 14, paddingRight: 6, borderRadius: 10, borderWidth: 1 },
        borderColor: faded(colors.foregroundMuted, '66'),
        backgroundColor: colors.surface1,
      }}
    >
      {left !== undefined && <Drain left={left} />}
      <Words as="note" style={{ flex: 1 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

// What he just sent, for as long as he can take it back. `left`: how long that is when it first stands here.
export function Held({
  text,
  left,
  onBack,
  testID,
}: {
  text: string;
  left: number;
  onBack: () => void;
  testID: string;
}) {
  const { say } = useScreen();
  const [over, setOver] = useState(left <= 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: its time is told once
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), left);
    return () => clearTimeout(timer);
  }, []);
  if (over) return null;
  return (
    <Line testID={testID} text={text} left={left}>
      <Button height={34} testID={`${testID}-back`} label={say('takeBack')} onPress={onBack} />
    </Line>
  );
}
export const heldArgs = { count: seconds };

export type Way = 'taking' | 'unheard' | 'held' | 'missed' | 'unsure';
// What a strip says of an answer he gave here: on its way, still his to take back, or not arrived. One that went out
// needs none.
export function wayOf(
  given: (Given & Pressed) | undefined,
  pressed: boolean,
  lost: boolean,
  here: boolean,
): Way | undefined {
  if (pressed) return given?.unheard ? 'unheard' : 'taking';
  if (lost) return 'missed';
  if (given?.state === 'held') return 'held';
  if (!given || !here) return undefined;
  if (given.unsure) return 'unsure';
  return given.state === 'sent' || given.state === 'sending' ? undefined : 'missed';
}

// The answers a strip speaks of, in the order he gave them. The host holds those of every project; here stand only this
// one's.
export function useWays() {
  const { work } = useScreen();
  const { of, held, here, lostOf, pressedOf } = useAnswering();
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
    const pressed = pressedOf(question);
    const given = pressed ?? of(question);
    const way = wayOf(given, !!pressed, lostOf(question), own.has(boxOf(question)));
    return way ? [{ question, given, way }] : [];
  });
}

// Every board counts its own questions. Where another one of this number stands on the pane too, the strip says which.
export function useStripName() {
  const { say, work } = useScreen();
  const { here } = useAnswering();
  return (question: Question) => {
    const { id, key, title } = question;
    const seen = [...work.boards.questions.filter(row => row.waits), ...here];
    if (!title || !seen.some(row => row.id === id && row.key !== key)) return id;
    return say('oneNamed', { id, title: title.length > 24 ? `${title.slice(0, 24)}…` : title });
  };
}

const told: Record<Exclude<Way, 'held'>, Word> = {
  ...{ taking: 'takingOne', unheard: 'unheardOne', missed: 'missedOne', unsure: 'unsureOne' },
};
function AnswerStrip({ question, given, way }: { question: Question; given?: Given; way: Way }) {
  const { say } = useScreen();
  const { leftOf, takeBack } = useAnswering();
  const show = useShow();
  const id = useStripName()(question);
  const go = () => show({ kind: 'question', question });
  if (way === 'held' && given) {
    const back = () => {
      takeBack(given);
      go();
    };
    return (
      <Held testID="work-strip" text={say('sentOne', { id, ...heldArgs })} left={leftOf(given.due)} onBack={back} />
    );
  }
  const word = told[way as Exclude<Way, 'held'>];
  const over = way === 'missed' || way === 'unsure';
  return (
    <Line
      testID={`work-strip-${way}`}
      text={
        <>
          <Words as="note" tone={over ? 'danger' : 'plain'} bold={over}>
            {say(word, { id })}
          </Words>
          {over && ` ${say('missedKept')}`}
        </>
      }
    >
      {over && <Button height={34} testID="work-strip-open" label={say('openOne', { id: question.id })} onPress={go} />}
    </Line>
  );
}

// What became of what he sent, over whatever he looks at by then. It stands in every pop-up's foot, and at the foot of
// the pane when none is open.
export function Strips() {
  const ways = useWays();
  if (!ways.length) return null;
  return (
    <View style={{ gap: 8, paddingBottom: 12 }}>
      {ways.map(row => (
        <AnswerStrip key={`${boxOf(row.question)} ${row.given?.at} ${row.way}`} {...row} />
      ))}
    </View>
  );
}
