import { createContext, useContext, useRef, type ReactNode } from 'react';
import type { Question } from '../../shared/work.ts';
import { useAnswering, useReach } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { FootBar, Close, PopView, useTurnTo } from './frame.tsx';
import { ago, whoOf } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { isAnswered, type Reach } from './reach.ts';
import { AllLine, Group, Row, type Bit } from './rows.tsx';
import { belongsTo } from './view.ts';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';
import { Undo } from './undo.tsx';
import { isGone, roundOf, type Round } from './whose.ts';

const RoundContext = createContext<Round | null>(null);
export const RoundCarrier = RoundContext.Provider;
export function useRound() {
  const round = useContext(RoundContext);
  if (!round) throw new Error('This part stands outside the work panel');
  return round;
}
const away: Reach[] = ['sent', 'received', 'before'];
// What waits for him now. While a pop-up is open it stays as it was when that opened, so that the number and the order
// do not change under his hands.
export function RoundProvider({ still, children }: { still: boolean; children: ReactNode }) {
  const { place, work } = useScreen();
  const reach = useReach();
  const kept = useRef<Round>(undefined);
  const rows = work.boards.questions.filter(row => row.waits);
  const sent = new Set(rows.filter(row => away.includes(reach(row).reach)).map(row => row.key));
  const shown = belongsTo(place);
  const all = roundOf(work, rows, sent, shown);
  const now = place.kind === 'work' ? { ...all, gone: all.gone.filter(shown) } : all;
  kept.current = still ? (kept.current ?? now) : undefined;
  return <RoundContext.Provider value={kept.current ?? now}>{children}</RoundContext.Provider>;
}

// The questions a step can wait for: each makes its step his to move until its agent has the answer.
export function useAsked() {
  const { work } = useScreen();
  const waits = work.boards.questions.filter(row => row.waits);
  return {
    asks: new Set(waits.map(row => row.key)),
    gone: new Set(waits.filter(row => isGone(work, row)).map(row => row.key)),
  };
}

const pressing: Partial<Record<Reach, Word>> = {
  ...{ taking: 'taking', unheard: 'unheard', held: 'canTakeBack', nobody: 'nobodyGot' },
};
// How far his answer to a question is, else what it holds up or how long it waits, if it still does.
export function useWaitBit() {
  const { say, work } = useScreen();
  const reachOf = useReach();
  const { draftOf, pickOf } = useAnswering();
  return (question: Question): Bit => {
    const { reach } = reachOf(question);
    if (!question.waits && (reach === 'before' || !isAnswered(reach))) return say('answeredNever');
    const press = pressing[reach];
    if (press) return { text: say(press), tone: 'warning' };
    if (isAnswered(reach)) return say('youAnswered');
    if (pickOf(question) || draftOf(question).trim()) return { text: say('halfWritten'), tone: 'warning' };
    const count = question.holds?.length;
    if (count) return { text: say('stepsWait', { count }), tone: 'warning' };
    return say('waited', { time: ago(question.asked, work.at, say) });
  };
}

export function useAsker() {
  const { say, work } = useScreen();
  return ({ by }: Question) => {
    const name = whoOf(work, by);
    return name && say('askedByName', { name });
  };
}

// `number`: its place in the list, which also names it and who asked.
export function WaitingRow({
  question,
  number,
  onPress,
}: {
  question: Question;
  number?: number;
  onPress?: () => void;
}) {
  const { place } = useScreen();
  const asker = useAsker()(question);
  const own = place.kind === 'mine' && question.by === place.whose.id;
  const listed = !!onPress;
  return (
    <Row
      testID={`work-question-${question.id}`}
      title={question.title ?? question.question ?? question.id}
      bits={[listed && question.id, useWaitBit()(question), (listed || !own) && place.kind !== 'work' && asker]}
      lead={
        number && (
          <Words bold tone="muted" style={{ width: 18, alignSelf: 'flex-start', fontVariant: ['tabular-nums'] }}>
            {number}
          </Words>
        )
      }
      pop={{ kind: 'question', question }}
      onPress={onPress}
    />
  );
}

const few = 3;
function allLine({ own, others, gone, sent }: Round, filtered: boolean, say: ReturnType<typeof useScreen>['say']) {
  const [count, more] = [own.length, filtered ? others.length : 0];
  if (count > few) return say(more ? 'asksAllMore' : 'asksAll', { count, more });
  if (more) return say('asksMore', { more });
  if (gone.length) return say('asksGone', { count: gone.length });
  return sent.length > 0 && say('asksSent', { count: sent.length });
}

// What waits for him: the first of it, and one line to all of it.
export function WaitingCard() {
  const { place, say } = useScreen();
  const round = useRound();
  const count = round.own.length;
  const line = allLine(round, place.kind === 'mine', say);
  return (
    <Card testID="work-waits">
      <Head name={say('waiting')} numbers={[[count, say('asksCount')]]} none={count ? undefined : say('asksNone')} />
      {round.own.slice(0, few).map(row => (
        <WaitingRow key={row.key} question={row} />
      ))}
      {line && <AllLine testID="work-asks-all" text={line} pop={{ kind: 'asks' }} />}
    </Card>
  );
}

export function AsksView() {
  const { place, say } = useScreen();
  const reachOf = useReach();
  const turnTo = useTurnTo();
  const { own, others, gone, sent } = useRound();
  const go = (question: Question) => turnTo({ kind: 'question', question });
  const first = own.findIndex(row => !isAnswered(reachOf(row).reach));
  const rows = (questions: Question[], numbered = true) =>
    questions.map((row, index) => (
      <WaitingRow key={row.key} question={row} number={numbered ? index + 1 : undefined} onPress={() => go(row)} />
    ));
  return (
    <PopView
      title={say('asksTitle')}
      bits={[say(own.length ? 'asksHint' : 'asksNone')]}
      foot={
        <>
          <Undo />
          <FootBar>
            {first < 0 ? (
              <Close />
            ) : (
              <Button
                main
                testID="work-start"
                label={say('startAt', { number: first + 1 })}
                onPress={() => go(own[first])}
              />
            )}
          </FootBar>
        </>
      }
    >
      {rows(own)}
      {others.length > 0 && (
        <Group text={say(place.kind === 'work' ? 'asksElsewhere' : 'asksOthers', { count: others.length })}>
          {rows(others)}
        </Group>
      )}
      {gone.length > 0 && <Group text={say('asksGone', { count: gone.length })}>{rows(gone, false)}</Group>}
      {sent.length > 0 && <Group text={say('asksSent', { count: sent.length })}>{rows(sent, false)}</Group>}
    </PopView>
  );
}
