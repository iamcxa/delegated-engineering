import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { boxOf, holdFor, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAnswering, type Pressed } from './answering.tsx';
import { Folds } from './drain.tsx';
import { useShow } from './frame.tsx';
import { calledOf, recordIn } from './model.ts';
import { Press, Words, useScreen } from './parts.tsx';
import { Name, Numeral, Small, WrappedBits, rowStyle, waitingStyle, type Bit } from './rows.tsx';
import { useStand } from './sight.tsx';
import { asItIs } from './whose.ts';

// `left`: how long he can take it back when it first stands here. `grows`: a reply that took long made that shorter than
// it is, and a quicker one may say so later.
type Counts = { left: number; grows?: boolean };
export function useEnd({ left, grows }: Counts) {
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

// Something he sent, on the place where it stands. While he can take it back, the button for that stands at its right end
// and its ground runs down. `line`: what he sent. When the time is over the place stays and only the button goes.
export function Counting({
  counts,
  name,
  line,
  back,
  over: above,
  alone,
  leaves,
  children,
  style,
  testID,
}: {
  counts?: Counts;
  // By which the page knows whether he sees it.
  name: string;
  line: (soon: Bit) => ReactNode;
  back: { word: string; press: () => void };
  // Stands above it, and the button with it.
  over?: string;
  // It stands on a page and not in a list, whose rows reach beyond the words.
  alone?: boolean;
  // When the time is over it goes out of the list it stands in.
  leaves?: boolean;
  children?: ReactNode;
  style?: ViewStyle;
  testID: string;
}) {
  const { say, latestInset } = useScreen();
  const stand = useStand(name);
  const soon = { text: say('inSeconds', { count: holdFor / 1000 }), tone: 'plain' as const };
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
      until={until}
    />
  );
  const body = (
    <View
      ref={stand}
      testID={testID}
      accessibilityLiveRegion="polite"
      style={{
        ...({ flexDirection: 'row', alignItems: 'center' } as const),
        ...(alone ? { minHeight: 40 } : !above && { marginHorizontal: -8 }),
        paddingTop: latestInset ? 29 : undefined,
        ...style,
      }}
    >
      {line(running ? soon : undefined)}
      {!above && button && <View style={{ marginRight: alone ? 0 : 8 }}>{button}</View>}
      {children}
    </View>
  );
  if (leaves) return <Folds away={over}>{body}</Folds>;
  if (!above) return body;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, minHeight: 32 }}>
        <Words as="small" tone="muted">
          {running ? `${above} · ${soon.text}` : above}
        </Words>
        {button}
      </View>
      {body}
    </View>
  );
}

type Way = 'taking' | 'unheard' | 'held' | 'missed' | 'unsure';
// What the row of an answer says of it: on its way, still his to take back, or not arrived. One that went out needs none.
// `here`: he gave it here and has not looked at what became of it. One that did not arrive may leave another panel's to
// take back.
function waysOf(given: (Given & Pressed) | undefined, pressed: boolean, lost: boolean, here: boolean): Way[] {
  if (pressed) return [given?.unheard ? 'unheard' : 'taking'];
  if (given?.state === 'held') return lost && here ? ['missed', 'held'] : ['held'];
  if (!here || !(lost || given)) return [];
  if (lost) return ['missed'];
  if (given?.unsure) return ['unsure'];
  return given?.state === 'sent' || given?.state === 'sending' ? [] : ['missed'];
}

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
  return ({ choice, said, words, from }: Given) => {
    const one = (text: string) => text.replace(/\s+/g, ' ').trim();
    if (choice === null) return say('youWroteBack', { answer: one(said) });
    const letter = say(from ? 'instead' : 'youChose', { letter: choice });
    return words?.trim() ? `${letter}${say('comma')}${say('addedWords', { words: one(words) })}` : letter;
  };
}

// The row of a question while something is to be said of the answer he gave: the same in every list, on the page of the
// question (`alone`) and at the foot.
export function AnswerRow({
  question,
  alone,
  piece,
  waitingRow,
}: {
  question: Question;
  piece?: string;
  waitingRow?: boolean;
  alone?: boolean;
}) {
  const { popped, say, work } = useScreen();
  const { leftOf, takeBack, paused } = useAnswering();
  const { given, ways } = useWayOf()(question);
  const told = useTold();
  const show = useShow();
  const go = () => show({ kind: 'question', question });
  const held = ways.includes('held') && given;
  const over = ways.includes('missed') || ways.includes('unsure');
  const red = (word: 'missedRow' | 'unsureRow' | 'pausedRow'): Bit => ({ text: say(word), tone: 'danger' });
  const bits = (soon: Bit): Bit[] => [
    ways.includes('missed') && red('missedRow'),
    ways.includes('unsure') && red(given && paused?.(given) ? 'pausedRow' : 'unsureRow'),
    over && !question.waits && recordIn(say, question),
    ways.includes('taking') && say('taking'),
    ways.includes('unheard') && say('unheard'),
    soon && waitingRow ? say('answerSoon', { count: holdFor / 1000 }) : soon,
    soon && waitingRow && piece,
    !alone && !waitingRow && calledOf(work, question.by, say),
    !waitingRow && held && told(held),
  ];
  const { id, title, question: text } = question;
  const press = () => {
    if (held) takeBack(held);
    if (!waitingRow) go();
  };
  const back = { word: say('takeBackOne', { id }), press };
  const subtitle = (soon: Bit) =>
    waitingRow ? <WrappedBits bits={bits(soon)} /> : <Small bits={bits(soon)} lines={popped || over ? 2 : 1} />;
  const lines = waitingRow || popped ? undefined : 3;
  return (
    <Counting
      testID={`work-count-${id}`}
      name={nameOfCount(question)}
      style={waitingRow ? { marginHorizontal: 0 } : undefined}
      counts={held ? { left: leftOf(held.due), grows: true } : undefined}
      back={back}
      alone={alone}
      line={soon =>
        alone ? (
          <View style={{ flex: 1, minWidth: 0, paddingVertical: 6 }}>
            <Small as="note" bits={bits(soon)} />
          </View>
        ) : (
          <NumberedLine
            waitingRow={waitingRow}
            id={id}
            title={title ?? text ?? id}
            waits={over && !held}
            lines={lines}
            onPress={go}
          >
            {subtitle(soon)}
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
            onPress={go}
          />
        </View>
      )}
    </Counting>
  );
}

// A number and what it names, with a small line under it, as every row of the lists has them. `waits`: it is still his to
// do, so it is as loud as those.
export function NumberedLine({
  waitingRow,
  id,
  title,
  waits,
  lines,
  onPress,
  children,
}: {
  waitingRow?: boolean;
  id?: string;
  title: string;
  waits?: boolean;
  lines?: number;
  onPress: () => void;
  children: ReactNode;
}) {
  const inset = waitingRow ? waitingStyle : { marginHorizontal: 0 };
  return (
    <Press onPress={onPress} hover="transparent" style={{ ...rowStyle, flex: 1, minWidth: 0, ...inset }}>
      {id && <Numeral waiting={waitingRow} id={id} tone={waits ? 'his' : 'muted'} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Name quiet={!waits} lines={lines}>
          {title}
        </Name>
        {children}
      </View>
    </Press>
  );
}
