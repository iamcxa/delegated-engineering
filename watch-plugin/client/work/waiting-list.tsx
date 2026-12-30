import type { Rest } from '../../shared/resting.ts';
import { stopsOf } from './halts.ts';
import { RestCount, RestLine } from './later.tsx';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';
import { boxOf, type Given } from '../../shared/answer.ts';
import type { Question, Step } from '../../shared/work.ts';
import { IconSign } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Arrives, CallingCount, useNew } from './calling.tsx';
import { Card } from './card.tsx';
import { AnswerRow, useWays } from './counting.tsx';
import { Folds, foldTime } from './drain.tsx';
import { PopView } from './frame.tsx';
import { ago, calledOf, dayTime, recordIn } from './model.ts';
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
type Later = { question: Question; rest: Rest };
type Held = Round & {
  resting: Later[];
  putting: Later[];
  counted: Set<string>;
  leaving: Set<string>;
  over: RefObject<boolean>;
  unread: Question[];
};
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
// Resting questions stay among the timeline entries, beside answered ones.
function groupsOf(rows: Question[], reach: ReturnType<typeof useReach>) {
  const sent = new Set<string>();
  const resting: Later[] = [];
  const putting: Later[] = [];
  for (const question of rows) {
    const read = reach(question);
    const state = standingOf(question, read);
    if (!isListed(state)) sent.add(question.key);
    if (read.rest && state === 'rests') resting.push({ question, rest: read.rest });
    if (read.rest && state === 'putOff') putting.push({ question, rest: read.rest });
  }
  resting.sort((a, b) => a.rest.until - b.rest.until);
  return { sent, resting, putting };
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
  const { sent, resting, putting } = groupsOf(rows, reach);
  const shown = belongsTo(place);
  const wrote = new Set(
    rows.filter(row => !reach(row).given?.kind && isBack(row, reach(row).given)).map(row => row.key),
  );
  const now = roundOf(work, rows, sent, shown, wrote);
  const counting = useWays().filter(({ ways }) => ways.includes('held'));
  const stays = useStays(counting.length > 0, over);
  const counted = useRef(new Set<string>());
  counted.current = new Set(stays ? [...counted.current, ...counting.map(({ question }) => question.key)] : []);
  // Undoing an answer from rest moves its row straight back into the separate group.
  for (const { question } of resting) counted.current.delete(question.key);
  const busy = still || stays || putting.length > 0;
  const round = placed(now, busy ? kept.current : undefined, counted.current, row => asItIs(work, row));
  kept.current = busy ? round : undefined;
  const left = new Set([...now.waits, ...now.others].map(({ key }) => key));
  const folds = stays === 'fold' && !still;
  const leaving = new Set(folds ? [...counted.current].filter(key => !left.has(key)) : []);
  const held = {
    ...round,
    resting,
    putting,
    counted: new Set([...counted.current, ...putting.map(({ question }) => question.key)]),
    leaving,
    over,
    unread,
  };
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
  const rests = new Map<string, Later>();
  const { halted, agents } = stopsOf(work, stopped);
  const waitingForAgent = (given: Given | undefined, reach: Reach) => given?.kind === 'ask' && reach === 'held';
  waits.forEach(row => {
    const read = reachOf(row);
    const { given, reach, rest } = read;
    const state = standingOf(row, read);
    if (isGone(work, row) && !isBack(row, given)) gone.add(row.key);
    if (waitingForAgent(given, reach)) noted.set(row.key, 'going');
    else if (isNoted(reach)) noted.set(row.key, reach);
    else if (rest && (state === 'rests' || state === 'putOff')) rests.set(row.key, { question: row, rest });
    else (isHis(state) ? asks : told).add(row.key);
  });
  const has = ({ questions }: Of, of: { has: (key: string) => boolean }) => questions.some(key => of.has(key));
  return {
    asks,
    rests,
    restIn: (steps: Of[]) =>
      steps.some(step => has(step, asks) || has(step, noted))
        ? undefined
        : [...rests.values()]
            .filter(({ question }) => steps.some(step => step.questions.includes(question.key)))
            .sort((a, b) => a.rest.until - b.rest.until)[0],
    told,
    noted,
    gone,
    // A resting question can still be answered from the piece or step it belongs to.
    rowsOf: (steps: Of[]) =>
      waits.filter(({ key }) => (asks.has(key) || rests.has(key)) && steps.some(step => step.questions.includes(key))),
    halted,
    agents,
    pressed: useNeeding().told,
    dropped: new Set(all.filter(isTaken).map(({ key }) => key)),
    // Whether he took away what it asked him; and whether he answered all of it.
    isDropped: (step: Of) => all.some(row => step.questions.includes(row.key) && isTaken(row)),
    isTold: (step: Of) => has(step, told) && !has(step, rests) && !has(step, asks) && !has(step, noted),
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
  const asking = { queued: 'agentQueued', checking: 'sent' } as const;
  const plain: Partial<Record<Reach, Word>> = {
    ...{ taking: 'taking', unheard: 'unheard', going: 'going', asking: 'agentReads', held: 'canTakeBack' },
  };
  const asked = (given: Given | undefined, reach: Reach): Bit => {
    if (given?.state === 'gone') return red('nobodyGot');
    if (reach === 'nobody') return red('sentGone');
    if (given?.unsure) return red('unsureRow');
    if (given?.kind !== 'ask') return false;
    if (given.linked) return { text: say('agentReplied'), tone: 'his' };
    if (reach === 'asking') return say('waitingReply');
    return false;
  };
  return ({ reach, given, activity, late }: ReturnType<ReturnType<typeof useReach>>): Bit => {
    if (late) return { text: say('agentReplied'), tone: 'his' };
    const clarification = asked(given, reach);
    if (clarification) return clarification;
    if (reach === 'back') return { text: say('stillWaits'), tone: 'his' };
    if (reach === 'asking' && typeof activity === 'string') return say(asking[activity]);
    const word = plain[reach];
    if (word) return say(word);
    return given && wordsIn(say, given);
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
    if (question.answer || given?.kind === 'ask') return false;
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
  const { draftOf, pickOf, resting } = useAnswering();
  const missed = useMissedBit();
  const over = (question: Question, lost: Bit): Bit[] => {
    const read = reachOf(question);
    const { given, reach } = read;
    if (!lost && reach === 'received') return [bitOf(read)];
    const other = !!given?.unsure || (isAnswered(reach) && reach !== 'otherwise');
    return [lost || (other && bitOf(read)), recordIn(say, question)];
  };
  const later = (question: Question, read: ReturnType<typeof reachOf>): Bit[] | undefined => {
    const state = standingOf(question, read);
    if (!read.rest || !['open', 'rests', 'putOff'].includes(state)) return;
    const time = dayTime(new Date(read.rest.until).toISOString(), new Date(resting.now).toISOString(), say);
    const when = say(state === 'open' ? 'backSince' : 'asksAgain', { time });
    const failed = resting.lost;
    if (state === 'rests' && failed?.word === 'undoRestFailed' && failed.name === boxOf(question))
      return [when, { text: say(failed.word), tone: 'danger' }];
    return [when];
  };
  return (question: Question): Bit[] => {
    const read = reachOf(question);
    const { reach } = read;
    const lost = missed(question);
    if (!question.waits) return over(question, lost);
    const begun = !!pickOf(question) || !!draftOf(question).trim();
    const half: Bit = begun && { text: say('halfWritten'), tone: 'his' };
    const when = later(question, read);
    if (when) return [...when, lost, read.rest?.state === 'back' && half];
    if (lost) return [lost];
    if (isAnswered(reach) || (reach === 'back' && !begun) || read.given?.kind === 'ask') return [bitOf(read)];
    return half ? [half] : [];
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
  const read = useReach()(question);
  const standing = standingOf(question, read);
  const states = useWaitBit()(question);
  const under = useWordsUnder()(question);
  const asker = useAsker()(question);
  const counts = useWays().some(row => row.question.key === question.key);
  const over = !isHis(standing);
  const waiting: Bit = { text: say('waiting'), tone: 'his' };
  const returned = standing === 'open' && read.rest?.state === 'back';
  const status = returned || !states.some(Boolean) ? [waiting] : states;
  const going = useTaking().of(questionThing(question));
  if (going?.state === 'held') return <AwayCount last={going} id={question.id} out="away" />;
  if (standing === 'putOff' && read.rest) return <RestCount question={question} rest={read.rest} />;
  if (counts) return <AnswerRow question={question} />;
  return (
    <QuestionRow
      question={question}
      tone={over ? 'muted' : 'his'}
      quiet={over}
      bits={[...status, asker, !over && ago(question.asked, work.at, say), ...(returned ? states : [])]}
      under={[under]}
      act={
        (standing === 'open' || standing === 'rests') && (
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
  const reach = useReach();
  if (!questions.length) return null;
  const lead = questions.find(row => standingOf(row, reach(row)) === 'open');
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
      {questions.map(question => (
        <WaitingRow key={question.key} question={question} lead={question === lead} />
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

// A timed return is a new arrival even if this question has already been on screen.
export const arrivalOf = (row: Question, rest?: Rest) =>
  rest?.state === 'back' ? `${row.key} ${rest.until}` : row.key;

// Keep just the outgoing row for its closing animation. Its number and the list have already changed.
function useFolding(rows: Question[]) {
  const { putting, resting } = useRound();
  const last = useRef<{ row: Later; at: number }[]>([]);
  const [, redraw] = useState(0);
  const leaving = last.current.filter(({ row }) =>
    resting.some(other => other.question.key === row.question.key && other.rest.until === row.rest.until),
  );
  const current = putting.flatMap(row => {
    const at = rows.findIndex(question => question.key === row.question.key);
    return at < 0 ? [] : [{ row, at }];
  });
  last.current = [...leaving, ...current];
  const keys = leaving.map(({ row }) => row.question.key).join('\n');
  useEffect(() => {
    if (!keys) return;
    const timer = setTimeout(() => {
      last.current = last.current.filter(({ row }) => !keys.split('\n').includes(row.question.key));
      redraw(n => n + 1);
    }, foldTime);
    return () => clearTimeout(timer);
  }, [keys]);
  const shown: { question: Question; out?: Later }[] = rows.map(question => ({ question }));
  for (const { row, at } of leaving) shown.splice(at, 0, { question: row.question, out: row });
  return shown;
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
  const shown = firstRows(rows, row => row === lead || counting.has(row.key) || fresh.includes(row.key));
  return (
    <Card testID={testID} calls={calls}>
      {children}
      {useFolding(shown).map(({ question: row, out }) => (
        <Folds key={row.key} away={!!out || leaving.has(row.key)}>
          <Arrives fresh={fresh.includes(row.key)}>
            {out ? <RestCount {...out} /> : <WaitingRow question={row} lead={row === lead} />}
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
function useWaitingCount(rows: Question[]) {
  const reach = useReach();
  return rows.filter(row => isHis(standingOf(row, reach(row)))).length;
}

export function WaitingCard() {
  const { say } = useScreen();
  const { waits, others, resting } = useRound();
  const lead = useLead();
  const words = useOthersWords();
  const { agents, others: stuck } = useStuck();
  const lacking = useOthersNeed();
  const waiting = useWaitingCount(waits);
  const otherCount = others.length + stuck.length + lacking.length;
  const needs = usePieces().his.filter(({ state }) => state === 'needs').length;
  const reach = useReach();
  const arrivals = [...waits, ...others].map(row => arrivalOf(row, reach(row).rest));
  const arrived = useNew(arrivals);
  const fresh = [...waits, ...others].filter((_, i) => arrived.includes(arrivals[i])).map(row => row.key);
  // A row that he answered may still stand there; it does not call him.
  const calls = waiting > 0;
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
          <CallingCount count={waiting} fresh={waits.some(({ key }) => fresh.includes(key))} />
        </View>
        {!waits.length && (
          <Words as="note" tone="muted" style={{ paddingVertical: 4 }}>
            {agents.length ? say('hands', { count: agents.length }) : words.none}
          </Words>
        )}
      </Asks>
      {otherCount > 0 && (
        <Asks testID="work-others" rows={others} fresh={fresh} lead={lead} foot={<OthersNeed pieces={lacking} />}>
          <View style={{ marginBottom: 4 }}>
            <Heading name={words.head} count={otherCount} />
          </View>
          {stuck.map(row => (
            <StoppedRow key={row.id} row={row} />
          ))}
        </Asks>
      )}
      {resting.length > 0 && <RestLine rows={resting} />}
    </View>
  );
}

// All of them, in the same two groups and the same order.
export function AsksView() {
  const { place, say, work } = useScreen();
  const { waits, others, resting } = useRound();
  const lead = useLead();
  const words = useOthersWords();
  const by = place.kind === 'mine' ? place.whose.id : undefined;
  const name = by && waits.every(row => row.by === by) ? calledOf(work, by, say) : undefined;
  const rows = (questions: Question[]) =>
    questions.map(row => <WaitingRow key={row.key} question={row} lead={row === lead} />);
  const own = name ? say('askedByName', { name }) : say(place.kind === 'work' ? 'thisWork' : 'waiting');
  // The page has the name of the group as long as there is one group alone.
  const waiting = useWaitingCount(waits);
  const single = place.kind === 'all';
  return (
    <PopView title={single ? `${say('waiting')} ${waiting}` : say('waiting')} bits={[]}>
      {single ? (
        rows(waits)
      ) : (
        <Section name={own} count={waiting}>
          {rows(waits)}
        </Section>
      )}
      {!waits.length && <Empty text={words.none} />}
      {others.length > 0 && (
        <Section name={words.head} count={others.length}>
          {rows(others)}
        </Section>
      )}
      {resting.length > 0 && (
        <Section name={say('putOffList')} count={resting.length}>
          {rows(resting.map(row => row.question))}
        </Section>
      )}
    </PopView>
  );
}
