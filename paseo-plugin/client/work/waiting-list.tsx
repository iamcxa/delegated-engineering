import { createContext, useContext, useRef, type ReactNode } from 'react';
import type { Question } from '../../shared/work.ts';
import { Card, Head } from './card.tsx';
import { FootBar, Close, PopView, useTurnTo } from './frame.tsx';
import { ago, whoOf } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { AllLine, Group, Row, type Bit } from './rows.tsx';
import { belongsTo } from './view.ts';
import { isGone, roundOf, type Round } from './whose.ts';

const RoundContext = createContext<Round | null>(null);
export const RoundCarrier = RoundContext.Provider;
export function useRound() {
  const round = useContext(RoundContext);
  if (!round) throw new Error('This part stands outside the work panel');
  return round;
}
// What waits for him now. While a pop-up is open it stays as it was when that opened, so that the number and the order
// do not change under his hands.
export function RoundProvider({ still, children }: { still: boolean; children: ReactNode }) {
  const { place, work } = useScreen();
  const kept = useRef<Round>(undefined);
  const rows = work.boards.questions.filter(row => row.waits);
  const shown = belongsTo(place);
  const all = roundOf(work, rows, shown);
  const now = place.kind === 'work' ? { ...all, gone: all.gone.filter(shown) } : all;
  kept.current = still ? (kept.current ?? now) : undefined;
  return <RoundContext.Provider value={kept.current ?? now}>{children}</RoundContext.Provider>;
}

// The questions a step can wait for: each makes its step his to move.
export function useAsked() {
  const { work } = useScreen();
  const waits = work.boards.questions.filter(row => row.waits);
  return {
    asks: new Set(waits.map(row => row.key)),
    gone: new Set(waits.filter(row => isGone(work, row)).map(row => row.key)),
  };
}

// What a waiting question holds up, else how long it waits. One without an answer may also have stopped waiting.
export function useWaitBit() {
  const { say, work } = useScreen();
  return (question: Question): Bit => {
    if (!question.waits) return say('answeredNever');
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
function allLine({ own, others, gone }: Round, filtered: boolean, say: ReturnType<typeof useScreen>['say']) {
  const [count, more] = [own.length, filtered ? others.length : 0];
  if (count > few) return say(more ? 'asksAllMore' : 'asksAll', { count, more });
  if (more) return say('asksMore', { more });
  return gone.length > 0 && say('asksGone', { count: gone.length });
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
  const turnTo = useTurnTo();
  const { own, others, gone } = useRound();
  const go = (question: Question) => turnTo({ kind: 'question', question });
  const rows = (questions: Question[], numbered = true) =>
    questions.map((row, index) => (
      <WaitingRow key={row.key} question={row} number={numbered ? index + 1 : undefined} onPress={() => go(row)} />
    ));
  return (
    <PopView
      title={say('asksTitle')}
      bits={[say(own.length ? 'asksHint' : 'asksNone')]}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
    >
      {rows(own)}
      {others.length > 0 && (
        <Group text={say(place.kind === 'work' ? 'asksElsewhere' : 'asksOthers', { count: others.length })}>
          {rows(others)}
        </Group>
      )}
      {gone.length > 0 && <Group text={say('asksGone', { count: gone.length })}>{rows(gone, false)}</Group>}
    </PopView>
  );
}
