import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { boxOf, holdFor, idIn, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAnswering, type Pressed } from './answering.tsx';
import { useShow } from './frame.tsx';
import { Words, faded, useScreen } from './parts.tsx';
import { asItIs } from './whose.ts';
import type { Word } from './words.ts';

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
  until,
  testID,
  text,
  children,
}: {
  until?: number;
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
      {until !== undefined && <Drain key={until} left={until - Date.now()} />}
      <Words as="note" style={{ flex: 1 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

// What he just sent, for as long as he can take it back. `left`: how long that is when it first stands here. `grows`: a
// reply that took long made it shorter than it is, and a quicker one may say so later.
export function Held({
  text,
  back,
  left,
  grows,
  onBack,
  testID,
}: {
  text: string;
  // What a press on it takes back.
  back: string;
  left: number;
  grows?: boolean;
  onBack: () => void;
  testID: string;
}) {
  const { say } = useScreen();
  const now = Date.now();
  const end = useRef(now + left);
  if (grows && now + left > end.current + 200) end.current = now + left;
  const until = end.current;
  const [over, setOver] = useState(left <= 0 ? until : 0);
  useEffect(() => {
    const timer = setTimeout(() => setOver(until), until - Date.now());
    return () => clearTimeout(timer);
  }, [until]);
  if (over === until) return null;
  return (
    <Line testID={testID} text={text} until={until}>
      <IconButton
        act="undo"
        look="strip"
        side="above"
        testID={`${testID}-back`}
        word={back}
        short={say('takeBack')}
        onPress={onBack}
      />
    </Line>
  );
}
export const heldArgs = { count: seconds };

export type Way = 'taking' | 'unheard' | 'held' | 'missed' | 'unsure';
// What the strips say of an answer: on its way, still his to take back, or not arrived. One that went out needs none.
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
    const ways = waysOf(given, !!pressed, lostOf(question), own.has(boxOf(question)));
    return ways.map(way => ({ question, given, way }));
  });
}

// Every board counts its own questions. Where another one of this number is in the records at hand, the strip says which.
export function useStripName() {
  const { say, work } = useScreen();
  const { here } = useAnswering();
  return (question: Question) => {
    const { id, key, title } = question;
    const seen = [...work.boards.questions, ...here];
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
      <Held
        grows
        testID="work-strip"
        text={say('sentOne', { id, ...heldArgs })}
        back={say('takeBackOne', { id: question.id })}
        left={leftOf(given.due)}
        onBack={back}
      />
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
      {over && (
        <IconButton
          act="open"
          look="strip"
          side="above"
          testID="work-strip-open"
          word={say('openOne', { id: question.id })}
          short={say('openShort')}
          onPress={go}
        />
      )}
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
        <AnswerStrip key={`${boxOf(row.question)} ${row.given ? idIn(row.way, row.given) : row.way}`} {...row} />
      ))}
    </View>
  );
}
