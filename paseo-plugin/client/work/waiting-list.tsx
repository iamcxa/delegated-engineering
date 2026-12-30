import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';
import type { Given } from '../../shared/answer.ts';
import type { Question, Step } from '../../shared/work.ts';
import { IconSign } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Arrives, CallingCount, useNew } from './calling.tsx';
import { Card } from './card.tsx';
import { AnswerRow, useWays } from './counting.tsx';
import { Folds, foldTime } from './drain.tsx';
import { PopView } from './frame.tsx';
import { ago, calledOf, recordIn } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { isAnswered, isBack, isHis, isListed, isNoted, standingOf, type Noted, type Reach } from './reach.ts';
import { AllLine, Empty, QuestionRow, type Bit } from './rows.tsx';
import { Heading, Section } from './section.tsx';
import { questionThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useIsTaken, useTaking } from './taking.tsx';
import { useNeeding } from './needing.tsx';
import { OthersNeed, StoppedRow, StuckCard, useOthersNeed, useStuck } from './stuck.tsx';
import { usePieces } from './pieces.ts';
import { belongsTo } from './view.ts';
import { asItIs, isGone, isUnread, placed, roundOf, type Round, type Seen } from './whose.ts';
import type { Say, Word } from './words.ts';

// `counted`, `leaving`: see below. `over`: the pointer is over the pane. `unread`: those that waited when their board was
// last read, and it cannot be read now.
type Held = Round & { counted: Set<string>; leaving: Set<string>; over: RefObject<boolean>; unread: Question[] };
const RoundContext = createContext<Held | null>(null);
export const RoundCarrier = RoundContext.Provider;
export function useRound() {
  const round = useContext(RoundContext);
  if (!round) throw new Error('This part stands outside the work panel');
  return round;
}
// How long the rows of what he sent stay after the last of them stopped counting.
const linger = 900;
// Whether they still stand there: for as long as one counts, a moment more, and while the pointer is where they would
// move under it; then those that leave fold away.
function useStays(running: boolean, over: RefObject<boolean>) {
  const stays = useRef<false | 'stand' | 'fold'>(false);
  const [, again] = useState(0);
  if (running) stays.current = 'stand';
  useEffect(() => {
    if (running || !stays.current) return;
    const turn = (to: false | 'fold') => {
      stays.current = to;
      again(count => count + 1);
    };
    let folding: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      if (over.current) return;
      clearInterval(timer);
      turn('fold');
      folding = setTimeout(() => turn(false), foldTime);
    }, linger);
    return () => {
      clearInterval(timer);
      clearTimeout(folding);
    };
  }, [running, over]);
  return stays.current;
}
// What waits for him now. While a pop-up is open, or something he sent can be taken back, the rows keep their places,
// so that the order does not change under his hands. `counted`: the questions whose answers counted down since the rows
// last folded; those stay until all of them do. `over`: the pointer is over the pane.
export function RoundProvider({
  still,
  over,
  children,
}: {
  still: boolean;
  over: RefObject<boolean>;
  children: ReactNode;
}) {
  const { place, work } = useScreen();
  const reach = useReach();
  const kept = useRef<Round>(undefined);
  const isTaken = useIsTaken();
  const known = useRef<Seen[]>([]);
  const gaps = known.current.filter(seen => isUnread(work, seen));
  const read = work.boards.questions.filter(row => row.waits);
  known.current = [...read.map(question => ({ question, failed: work.failed })), ...gaps];
  const unread = gaps.map(({ question }) => question);
  const rows = [...read, ...unread].filter(row => !isTaken(row));
  const sent = new Set(rows.filter(row => !isListed(standingOf(row, reach(row)))).map(row => row.key));
  const shown = belongsTo(place);
  const wrote = new Set(rows.filter(row => isBack(row, reach(row).given)).map(row => row.key));
  const now = roundOf(work, rows, sent, shown, wrote);
  const counting = useWays().filter(({ ways }) => ways.includes('held'));
  const stays = useStays(counting.length > 0, over);
  const counted = useRef(new Set<string>());
  counted.current = new Set(stays ? [...counted.current, ...counting.map(({ question }) => question.key)] : []);
  const busy = still || stays;
  const round = placed(now, busy ? kept.current : undefined, counted.current, row => asItIs(work, row));
  kept.current = busy ? round : undefined;
  const left = new Set([...now.waits, ...now.others].map(({ key }) => key));
  const folds = stays === 'fold' && !still;
  const leaving = new Set(folds ? [...counted.current].filter(key => !left.has(key)) : []);
  const held = { ...round, counted: counted.current, leaving, over, unread };
  return <RoundContext.Provider value={held}>{children}</RoundContext.Provider>;
}

// The questions a step can wait for: each makes its step his to move, until he has answered it. An answer that did not
// arrive, or that he takes back, makes it his again. `noted`: he pressed, and the host has not said that it has the
// answer, or he wrote back without an option and the agent is at it; so they neither wait for him nor are answered, and
// the word says how that stands.
export function useAsked() {
  const { stopped = [], work } = useScreen();
  const reachOf = useReach();
  const { unread = [] } = useContext(RoundContext) ?? {};
  const isTaken = useIsTaken();
  const all = [...work.boards.questions.filter(row => row.waits), ...unread];
  const waits = all.filter(row => !isTaken(row));
  const noted = new Map<string, Noted>();
  const told = new Set<string>();
  const asks = new Set<string>();
  const gone = new Set<string>();
  const halted = new Map(stopped.map(row => [row.id, row] as const));
  for (const row of waits) {
    const { given, reach } = reachOf(row);
    if (isGone(work, row) && !isBack(row, given)) gone.add(row.key);
    if (isNoted(reach)) noted.set(row.key, reach);
    else (isHis(standingOf(row, { given, reach })) ? asks : told).add(row.key);
  }
  const has = ({ questions }: Of, of: { has: (key: string) => boolean }) => questions.some(key => of.has(key));
  return {
    asks,
    told,
    noted,
    gone,
    // Those of these steps that wait for him.
    rowsOf: (steps: Of[]) =>
      waits.filter(({ key }) => asks.has(key) && steps.some(step => step.questions.includes(key))),
    halted,
    pressed: useNeeding().told,
    dropped: new Set(all.filter(isTaken).map(({ key }) => key)),
    // Whether he took away what it asked him; and whether he answered all of it.
    isDropped: (step: Of) => all.some(row => step.questions.includes(row.key) && isTaken(row)),
    isTold: (step: Of) => has(step, told) && !has(step, asks) && !has(step, noted),
    // How the last of his answers for these steps stands with the host, once nothing of theirs waits for him.
    notedIn: (steps: Of[]) => (steps.some(step => has(step, asks)) ? undefined : notedOf(steps, noted)),
  };
}
type Of = Pick<Step, 'questions'>;
function notedOf(steps: Of[], noted: Map<string, Noted>) {
  const found = steps.flatMap(({ questions }) => questions.flatMap(key => noted.get(key) ?? []));
  return found.find(reach => reach === 'unheard') ?? found[0];
}

// How far his answer to a question is, for as long as the question is open.
function useReachBit() {
  const { say } = useScreen();
  const red = (word: Word): Bit => ({ text: say(word), tone: 'danger' });
  const plain: Partial<Record<Reach, Word>> = {
    ...{ taking: 'taking', unheard: 'unheard', going: 'going', asking: 'agentReads', held: 'canTakeBack' },
  };
  return (reach: Reach, given?: Given): Bit => {
    if (given?.state === 'gone') return red('nobodyGot');
    if (reach === 'nobody') return red('sentGone');
    if (given?.unsure) return red('unsureRow');
    if (reach === 'back') return { text: say('stillWaits'), tone: 'his' };
    const word = plain[reach];
    return word ? say(word) : given && wordsIn(say, given);
  };
}
function wordsIn(say: Say, { choice, said, words }: Given) {
  const answer = [said, words].filter(Boolean).join('，').replace(/\s+/g, ' ');
  return say(choice === null ? 'youWroteBack' : 'youSaid', { answer });
}
// The words themselves, where the state before them only says what became of them. Beside another answer on record they
// would read as that one.
function useWordsUnder() {
  const { say } = useScreen();
  const reachOf = useReach();
  return (question: Question) => {
    const { given, reach } = reachOf(question);
    if (question.answer) return false;
    const told = reach === 'asking' || reach === 'going' || reach === 'back' || reach === 'nobody';
    return !!given && (told || !!given.unsure || given.state === 'gone') && wordsIn(say, given);
  };
}
// That his answer did not arrive, for as long as no other one of his did.
export function useMissedBit() {
  const { say } = useScreen();
  const reachOf = useReach();
  const { lostOf } = useAnswering();
  return (question: Question): Bit => {
    const { given, reach } = reachOf(question);
    const shut = reach === 'before' || (reach === 'back' && given?.state === 'closed');
    const missed = reach === 'failed' || shut || lostOf(question);
    return missed && { text: say('missedRow'), tone: 'danger' };
  };
}
// The same, else whether he began to write; nothing while it just waits. Of a question that is over it says what the
// record holds, beside what became of an answer that is not that one.
export function useWaitBit() {
  const { say } = useScreen();
  const reachOf = useReach();
  const bitOf = useReachBit();
  const { draftOf, pickOf } = useAnswering();
  const missed = useMissedBit();
  const over = (question: Question, lost: Bit): Bit[] => {
    const { given, reach } = reachOf(question);
    if (!lost && reach === 'received') return [bitOf(reach, given)];
    const other = !!given?.unsure || (isAnswered(reach) && reach !== 'otherwise');
    return [lost || (other && bitOf(reach, given)), recordIn(say, question)];
  };
  return (question: Question): Bit[] => {
    const { given, reach } = reachOf(question);
    const lost = missed(question);
    if (!question.waits) return over(question, lost);
    if (lost) return [lost];
    const begun = !!pickOf(question) || !!draftOf(question).trim();
    if (isAnswered(reach) || (reach === 'back' && !begun)) return [bitOf(reach, given)];
    return begun ? [{ text: say('halfWritten'), tone: 'his' }] : [];
  };
}

// Who asked, by name, or that nobody is there any more.
export function useAsker() {
  const { say, work } = useScreen();
  return (question: Question) => {
    const name = calledOf(work, question.by, say);
    if (isGone(work, question))
      return name ? say('awayNow', { name }) : say(question.by ? 'askedGone' : 'askedByNobody');
    return name ?? say(work.boards.agents_read ? 'anAgent' : 'agentsUnread');
  };
}

// A question that waits for him, by its number in his colour until he has answered it. `lead`: the one to begin with.
export function WaitingRow({ question, lead }: { question: Question; lead?: boolean }) {
  const { say, work } = useScreen();
  const standing = standingOf(question, useReach()(question));
  const states = useWaitBit()(question);
  const under = useWordsUnder()(question);
  const asker = useAsker()(question);
  const counts = useWays().some(row => row.question.key === question.key);
  const over = !isHis(standing);
  const waiting: Bit = { text: say('waiting'), tone: 'his' };
  const going = useTaking().of(questionThing(question));
  if (going?.state === 'held') return <AwayCount last={going} id={question.id} out="away" />;
  if (counts) return <AnswerRow question={question} />;
  return (
    <QuestionRow
      question={question}
      tone={over ? 'muted' : 'his'}
      quiet={over}
      bits={[...(states.some(Boolean) ? states : [waiting]), asker, !over && ago(question.asked, work.at, say)]}
      under={[under]}
      act={
        standing === 'open' && (
          <IconSign
            act="reply"
            look={lead ? 'lead' : 'end'}
            word={say('answerOne', { id: question.id })}
            short={say('answer')}
          />
        )
      }
    />
  );
}

// What waits for him in one piece of work or step, on a ground of its own.
export function AskBlock({ questions }: { questions: Question[] }) {
  const { colors, say } = useScreen();
  if (!questions.length) return null;
  return (
    <View
      testID="work-ask"
      role="region"
      accessibilityLabel={say('waiting')}
      style={{
        ...{ backgroundColor: colors.surface1, borderRadius: 12, marginHorizontal: -8, marginTop: 12 },
        ...{ paddingHorizontal: 16, paddingVertical: 4 },
      }}
    >
      {questions.map((question, index) => (
        <WaitingRow key={question.key} question={question} lead={!index} />
      ))}
    </View>
  );
}

const few = 3;
// The rows that stand on the page itself: the first three, but always what counts down there or did until they fold
// together (`must`) and the one to begin with, also when they are more than three.
export function firstRows<Row>(rows: Row[], must: (row: Row) => boolean) {
  const wanted = rows.filter(must);
  const more = rows.filter(row => !must(row)).slice(0, Math.max(0, few - wanted.length));
  return rows.filter(row => wanted.includes(row) || more.includes(row));
}

// The one to begin with: the first that he can answer, his own before those of others. What is stuck comes before all of
// them.
function useLead() {
  const { waits, others } = useRound();
  const reach = useReach();
  const { agents, pieces } = useStuck();
  if (agents.length || pieces.length) return undefined;
  return [...waits, ...others].find(row => standingOf(row, reach(row)) === 'open');
}
// What stands over the questions that are not of what the panel shows, and that there is none of its own.
function useOthersWords() {
  const { place, say, work } = useScreen();
  const { others } = useRound();
  const alone = place.kind === 'work';
  const name = place.kind === 'mine' ? calledOf(work, place.whose.id, say) : undefined;
  const mine = name ? say('asksNoneOf', { name }) : say('asksNoneAgent');
  return {
    head: say(alone ? 'otherWorks' : 'otherAgents'),
    none: !others.length ? say('asksNone') : alone ? say('asksNoneWork') : mine,
  };
}

// Some of the questions, on a ground of their own, with the way to all where not all of them stand there.
function Asks({
  rows,
  lead,
  calls,
  fresh = [],
  foot,
  children,
  testID,
}: {
  rows: Question[];
  lead?: Question;
  calls?: boolean;
  // Those that just came.
  fresh?: string[];
  foot?: ReactNode;
  children: ReactNode;
  testID: string;
}) {
  const { say } = useScreen();
  const { counted, leaving, waits, others } = useRound();
  const counting = new Set([...counted, ...useWays().map(({ question }) => question.key)]);
  const shown = firstRows(rows, row => row === lead || counting.has(row.key));
  return (
    <Card testID={testID} calls={calls}>
      {children}
      {shown.map(row => (
        <Folds key={row.key} away={leaving.has(row.key)}>
          <Arrives fresh={fresh.includes(row.key)}>
            <WaitingRow question={row} lead={row === lead} />
          </Arrives>
        </Folds>
      ))}
      {shown.length < rows.length && (
        <AllLine
          testID={`${testID}-all`}
          text={say('asksAll', { count: waits.length + others.length })}
          pop={{ kind: 'asks' }}
        />
      )}
      {foot}
    </Card>
  );
}
// What waits for him in what the panel shows, and in a part of its own what others wait for: every open question stands
// in one of the two, however old it is and whether its asker is still there or not.
export function WaitingCard() {
  const { say } = useScreen();
  const { waits, others } = useRound();
  const lead = useLead();
  const words = useOthersWords();
  const stuck = useStuck().others;
  const lacking = useOthersNeed();
  const needs = usePieces().his.filter(({ state }) => state === 'needs').length;
  const fresh = useNew([...waits, ...others].map(({ key }) => key));
  // A row that he answered may still stand there; it does not call him.
  const reach = useReach();
  const calls = waits.some(row => !['held', 'told', 'over'].includes(standingOf(row, reach(row))));
  return (
    <View style={{ gap: 12 }}>
      <StuckCard />
      <Asks
        testID="work-waits"
        rows={waits}
        lead={lead}
        calls={calls}
        fresh={fresh}
        foot={
          needs > 0 && (
            <Words testID="work-needs" as="note" tone="muted" style={{ paddingVertical: 6 }}>
              {say('needsNotAsked', { count: needs })}
            </Words>
          )
        }
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Words testID="work-head" bold style={{ fontSize: 18, lineHeight: 28 }}>
            {say('waiting')}
          </Words>
          <CallingCount count={waits.length} fresh={waits.some(({ key }) => fresh.includes(key))} />
        </View>
        {!waits.length && (
          <Words as="note" tone="muted" style={{ paddingVertical: 4 }}>
            {words.none}
          </Words>
        )}
      </Asks>
      {others.length + stuck.length + lacking.length > 0 && (
        <Asks testID="work-others" rows={others} lead={lead} foot={<OthersNeed pieces={lacking} />}>
          <View style={{ marginBottom: 4 }}>
            <Heading name={words.head} count={others.length} />
          </View>
          {stuck.map(row => (
            <StoppedRow key={row.id} row={row} />
          ))}
        </Asks>
      )}
    </View>
  );
}

// All of them, in the same two groups and the same order.
export function AsksView() {
  const { place, say, work } = useScreen();
  const { waits, others } = useRound();
  const lead = useLead();
  const words = useOthersWords();
  const by = place.kind === 'mine' ? place.whose.id : undefined;
  const name = by && waits.every(row => row.by === by) ? calledOf(work, by, say) : undefined;
  const rows = (questions: Question[]) =>
    questions.map(row => <WaitingRow key={row.key} question={row} lead={row === lead} />);
  const own = name ? say('askedByName', { name }) : say(place.kind === 'work' ? 'thisWork' : 'waiting');
  // The page has the name of the group as long as there is one group alone.
  const single = place.kind === 'all';
  return (
    <PopView title={single ? `${say('waiting')} ${waits.length}` : say('waiting')} bits={[]}>
      {single ? (
        rows(waits)
      ) : (
        <Section name={own} count={waits.length}>
          {rows(waits)}
        </Section>
      )}
      {!waits.length && <Empty text={words.none} />}
      {others.length > 0 && (
        <Section name={words.head} count={others.length}>
          {rows(others)}
        </Section>
      )}
    </PopView>
  );
}
