import { createContext, useContext, useRef, type ReactNode } from 'react';
import type { Question } from '../../shared/work.ts';
import { useAnswering, useReach } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { FootBar, Close, PopView, useTurnTo } from './frame.tsx';
import { ago, whoOf } from './model.ts';
import { useScreen } from './parts.tsx';
import { isAnswered, type Reach } from './reach.ts';
import { AllLine, Group, QuestionRow, type Bit } from './rows.tsx';
import { belongsTo } from './view.ts';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';
import { useWays } from './strips.tsx';
import { isGone, roundOf, type Round } from './whose.ts';

const RoundContext = createContext<Round | null>(null);
export const RoundCarrier = RoundContext.Provider;
export function useRound() {
  const round = useContext(RoundContext);
  if (!round) throw new Error('This part stands outside the work panel');
  return round;
}
const away: Reach[] = ['sent', 'received', 'before'];
// What waits for him now. While a pop-up is open, or something he sent can be taken back, it stays as it was, so that
// the order does not change under his hands.
export function RoundProvider({ still, children }: { still: boolean; children: ReactNode }) {
  const { place, work } = useScreen();
  const reach = useReach();
  const kept = useRef<Round>(undefined);
  const rows = work.boards.questions.filter(row => row.waits);
  const sent = new Set(rows.filter(row => away.includes(reach(row).reach)).map(row => row.key));
  const shown = belongsTo(place);
  const all = roundOf(work, rows, sent, shown);
  const now = place.kind === 'work' ? { ...all, gone: all.gone.filter(shown) } : all;
  const ways = useWays();
  const busy = still || ways.some(({ way }) => way !== 'missed' && way !== 'unsure');
  kept.current = busy ? (kept.current ?? now) : undefined;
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

export function WaitingRow({ question, onPress }: { question: Question; onPress?: () => void }) {
  const { place } = useScreen();
  const asker = useAsker()(question);
  const own = place.kind === 'work' || (place.kind === 'mine' && question.by === place.whose.id);
  // The list of all that wait holds those of other work too.
  const bits = [useWaitBit()(question), (onPress || !own) && asker];
  return <QuestionRow question={question} bits={bits} onPress={onPress} />;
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
  const reachOf = useReach();
  const count = round.own.filter(row => !isAnswered(reachOf(row).reach)).length;
  const line = allLine(round, place.kind === 'mine', say);
  return (
    <Card testID="work-waits">
      <Head
        name={say('waiting')}
        numbers={[[count, say('asksCount')]]}
        none={count ? undefined : say(round.own.length ? 'allAnswered' : 'asksNone')}
      />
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
  const first = own.find(row => !isAnswered(reachOf(row).reach));
  const rows = (questions: Question[]) =>
    questions.map(row => <WaitingRow key={row.key} question={row} onPress={() => go(row)} />);
  return (
    <PopView
      title={say('asksTitle')}
      bits={[say(own.length ? 'asksHint' : 'asksNone')]}
      foot={
        <FootBar>
          {first ? (
            <Button main testID="work-start" label={say('startAt', { id: first.id })} onPress={() => go(first)} />
          ) : (
            <Close />
          )}
        </FootBar>
      }
    >
      {rows(own)}
      {others.length > 0 && (
        <Group text={say(place.kind === 'work' ? 'asksElsewhere' : 'asksOthers', { count: others.length })}>
          {rows(others)}
        </Group>
      )}
      {gone.length > 0 && <Group text={say('asksGone', { count: gone.length })}>{rows(gone)}</Group>}
      {sent.length > 0 && <Group text={say('asksSent', { count: sent.length })}>{rows(sent)}</Group>}
    </PopView>
  );
}
