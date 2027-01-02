import { useStopActions } from './stop-actions.tsx';
import type { Rest } from '../../shared/resting.ts';
import { stopsOf } from './halts.ts';
import { RestCount, RestLine } from './later.tsx';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { boxOf, type Given } from '../../shared/answer.ts';
import type { Question, Step } from '../../shared/work.ts';
import { IconSign, waitAction } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Arrives, useNew } from './calling.tsx';
import { WaitingGroup, WaitingItem } from './waiting-section.tsx';
import { waitingItems } from './waiting-order.ts';
import { usePieces } from './pieces.ts';
import type { Piece } from './view.ts';
import { AnswerRow, useWays } from './counting.tsx';
import { PopView } from './frame.tsx';
import { nameOf, ago, calledOf, dayTime, recordIn, pieceNumber } from './model.ts';
import { useScreen } from './parts.tsx';
import { isAnswered, isBack, isHis, isListed, isNoted, standingOf, type Noted, type Reach } from './reach.ts';
import { Empty, QuestionRow, type Bit } from './rows.tsx';
import { Section } from './section.tsx';
import { questionThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useIsTaken, useTaking } from './taking.tsx';
import { useNeeding } from './needing.tsx';
import { watch } from './stopped.ts';
import { StoppedRow, useWent, useStuck } from './stuck.tsx';
import { belongsTo } from './view.ts';
import { asItIs, isGone, isUnread, placed, roundOf, type Round, type Seen } from './whose.ts';
import type { Say, Word } from './words.ts';

// `counted`: see below. `over`: the pointer is over the pane. `unread`: those that waited when their board was
// last read, and it cannot be read now.
type Later = { question: Question; rest: Rest };
type Held = Round & {
  keeping: boolean;
  late: Map<string, number>;
  resting: Later[];
  putting: Later[];
  counted: Set<string>;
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
// Each confirmation stays briefly, independently of later presses. A send still in flight
// has no receipt yet, and taking the answer back cancels its timer.
function useClosing(reach: ReturnType<typeof useReach>, resting: Later[]) {
  const held = useWays().filter(({ ways }) => ways.includes('held'));
  const shown = useRef(new Map<string, Question>()).current;
  const [, redraw] = useState(0);
  for (const { question } of held) shown.set(question.key, question);
  for (const { question } of resting) shown.delete(question.key);
  const closing = [...shown.values()].filter(q => {
    const { given } = reach(q);
    return !held.some(h => h.question.key === q.key) && given?.state !== 'sending';
  });
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>()).current;
  useEffect(() => {
    for (const [key, timer] of timers) {
      if (closing.some(q => q.key === key)) continue;
      clearTimeout(timer);
      timers.delete(key);
    }
    for (const { key } of closing) {
      if (timers.has(key)) continue;
      timers.set(
        key,
        setTimeout(() => {
          shown.delete(key);
          timers.delete(key);
          redraw(n => n + 1);
        }, 1200),
      );
    }
  });
  useEffect(
    () => () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
    [timers],
  );
  return new Set(shown.keys());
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
// so that the order does not change under his hands. `counted`: questions with a countdown or a brief confirmation. `over`: the pointer is over the pane.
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
  const kept = useRef<{ filter: string; round: Round }>(undefined);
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
  // Rank both groups before separating this conversation from the others.
  const { open } = usePieces({ kind: 'all', missing: false }, unread);
  const now = roundOf(work, rows, sent, shown, open, wrote);
  const counted = useClosing(reach, resting);
  const busy = still || counted.size > 0 || putting.length > 0;
  const filter = place.kind === 'mine' ? `mine:${place.whose.id}` : place.kind;
  const before = busy && kept.current?.filter === filter ? kept.current.round : undefined;
  const round = placed(now, before, counted, row => asItIs(work, row));
  kept.current = { filter, round };
  const held = { ...round, keeping: !!before, late: now.late, resting, putting, counted, over, unread };
  return <RoundContext.Provider value={held}>{children}</RoundContext.Provider>;
}

// The questions a step can wait for: each makes its step his to move, until he has answered it. An answer that did not
// arrive, or that he takes back, makes it his again. `noted`: he pressed, and the host has not said that it has the
// answer, or he wrote back without an option and the agent is at it; so they neither wait for him nor are answered, and
// the word says how that stands.
export function useAsked(unread?: Question[]) {
  const { stopped = [], work } = useScreen();
  const reachOf = useReach();
  const round = useContext(RoundContext);
  const isTaken = useIsTaken();
  const all = [...work.boards.questions.filter(row => row.waits), ...(unread ?? round?.unread ?? [])];
  const waits = all.filter(row => !isTaken(row));
  const noted = new Map<string, Noted>();
  const told = new Set<string>();
  const asks = new Set<string>();
  const unsent = new Set<string>();
  const gone = new Set<string>();
  const rests = new Map<string, Later>();
  const { resting } = useAnswering();
  const { halted, agents, quiet } = stopsOf(work, stopped, resting.now);
  const waitingForAgent = (given: Given | undefined, reach: Reach) => given?.kind === 'ask' && reach === 'held';
  const markAnswer = (key: string, state: ReturnType<typeof standingOf>, given?: Given) => {
    (isHis(state) ? asks : told).add(key);
    if (state === 'held' || given?.state === 'sending') unsent.add(key);
  };
  waits.forEach(row => {
    const read = reachOf(row);
    const { given, reach, rest } = read;
    const state = standingOf(row, read);
    if (isGone(work, row) && !isBack(row, given)) gone.add(row.key);
    if (waitingForAgent(given, reach)) noted.set(row.key, 'going');
    else if (isNoted(reach)) noted.set(row.key, reach);
    else if (rest && (state === 'rests' || state === 'putOff')) rests.set(row.key, { question: row, rest });
    else markAnswer(row.key, state, given);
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
    rowsOf: (steps: Of[], wait?: { question?: string; asked?: string } | null) =>
      onPage(waits, round).filter(
        ({ key, asked }) =>
          (asks.has(key) || rests.has(key)) &&
          ((wait?.question === key && (!wait.asked || wait.asked === asked)) ||
            steps.some(step => step.questions.includes(key))),
      ),
    halted,
    agents,
    quiet,
    pressed: useNeeding().told,
    dropped: new Set(all.filter(isTaken).map(({ key }) => key)),
    // Whether he took away what it asked him; and whether he answered all of it.
    isDropped: (step: Of) => all.some(row => step.questions.includes(row.key) && isTaken(row)),
    awaitsAnswer: (step: Of) => has(step, asks) || has(step, unsent),
    isTold: (step: Of) => has(step, told) && !has(step, rests) && !has(step, asks) && !has(step, noted),
    // How the last of his answers for these steps stands with the host, once nothing of theirs waits for him.
    notedIn: (steps: Of[]) => (steps.some(step => has(step, asks)) ? undefined : notedOf(steps, noted)),
  };
}

// A piece can also show questions outside the round, including ones set aside for later.
function onPage(waits: Question[], round: Round | null) {
  if (!round) return waits;
  const left = new Set(waits);
  const ranked = [...round.waits, ...round.others].filter(row => left.delete(row));
  return [...ranked, ...left];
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
      return [when, { text: say(failed.word, { id: question.id }), tone: 'danger' }];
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

function stoppedNumber(piece?: Piece) {
  return piece && pieceNumber(piece.unit.row, piece.unit.record);
}

function waited(time: string, say: Say) {
  return time === say('now') ? say('justNow') : say('waited', { time });
}

// A question that waits for him, by its number in his colour until he has answered it. `lead`: the one to begin with.
function useWaitingBits(
  question: Question,
  states: Bit[],
  over: boolean,
  returned: boolean,
  first?: { piece?: Piece },
  local?: boolean,
): Bit[] {
  const { say, work } = useScreen();
  const asker = useAsker()(question);
  const time = ago(question.asked, work.at, say);
  const waiting: Bit = { text: say('waiting'), tone: 'his' };
  if (!first && !local)
    return [
      ...(returned || !states.some(Boolean) ? [waiting] : states),
      asker,
      !over && time,
      ...(returned ? states : []),
    ];
  const unit = first?.piece?.unit;
  const number = unit && (stoppedNumber(first?.piece) ?? nameOf(unit.row));
  if (over) return states;
  return [
    number && { text: say('questionStops', { id: number }), tone: 'plain' },
    waited(time, say),
    ...states,
    isGone(work, question) && say('askedGone'),
  ];
}
export function WaitingRow({
  question,
  lead,
  first,
  local,
}: {
  question: Question;
  lead?: boolean;
  first?: { piece?: Piece; sent?: boolean };
  local?: boolean;
}) {
  const { say } = useScreen();
  const read = useReach()(question);
  const standing = standingOf(question, read);
  const status = useWaitBit()(question);
  const states = first && read.given?.state === 'sending' ? [say('going')] : status;
  const under = useWordsUnder()(question);
  const counts = useWays().some(row => row.question.key === question.key);
  const over = !isHis(standing);
  const bits = useWaitingBits(question, states, over, standing === 'open' && read.rest?.state === 'back', first, local);
  const going = useTaking().of(questionThing(question));
  if (going?.state === 'held') return <AwayCount last={going} id={question.id} out="away" />;
  if (standing === 'putOff' && read.rest) return <RestCount question={question} rest={read.rest} />;
  const piece = stoppedNumber(first?.piece);
  if (counts) return <AnswerRow question={question} waitingRow={!!first} piece={piece} />;
  return (
    <QuestionRow
      question={question}
      tone={over ? 'muted' : 'his'}
      quiet={over}
      waiting={!!first}
      bits={first?.sent ? [say('answerSent'), piece, ...(!question.waits ? states : [])] : bits}
      under={[under]}
      act={
        (standing === 'open' || standing === 'rests') && (
          <IconSign
            act="reply"
            style={first && waitAction}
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
  const { say } = useScreen();
  const reach = useReach();
  if (!questions.length) return null;
  const lead = questions.find(row => standingOf(row, reach(row)) === 'open');
  return (
    <Section testID="work-ask" name={say('waiting')} count={questions.length}>
      {questions.map(question => (
        <WaitingRow key={question.key} question={question} lead={question === lead} local />
      ))}
    </Section>
  );
}

// The one to begin with: the first that he can answer, his own before those of others. What is stuck comes before all of
// them.
function useLead() {
  const { waits, others } = useRound();
  const reach = useReach();
  const { agents } = useStuck();
  if (agents.length) return undefined;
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

function useWaitingCount(rows: Question[]) {
  const reach = useReach();
  return rows.filter(row => isHis(standingOf(row, reach(row)))).length;
}

// Keep the piece number through a board refresh that removes the wait. Light it once
// when its receipt goes away, even if another answer is still counting down.
function useBright(links: Map<string, string[]>, sent: Set<string>, counted: Set<string>) {
  const previous = useRef(new Map<string, string[]>());
  const receipts = useRef(new Set<string>());
  const [bright, light] = useState(new Set<string>());
  useEffect(() => {
    const finished = [...receipts.current].filter(key => !sent.has(key));
    const ids = finished.flatMap(key => previous.current.get(key) ?? []);
    if (ids.length) light(new Set(ids));
    const keep = new Map(links);
    for (const [key, pieces] of previous.current) {
      if (counted.has(key)) keep.set(key, pieces);
    }
    previous.current = keep;
    receipts.current = sent;
  });
  useEffect(() => {
    if (!bright.size) return;
    const timer = setTimeout(() => light(new Set()), 1200);
    return () => clearTimeout(timer);
  }, [bright]);
  return bright;
}

export function useWaitingItems({ open, blocks: { agents } }: ReturnType<typeof usePieces>) {
  const { waits, counted, late, keeping } = useRound();
  const actions = useStopActions();
  const lastStops = useRef(agents);
  const rows = [
    ...agents,
    ...lastStops.current.filter(
      row =>
        actions?.holds(row.id) &&
        (actions.hidesWent(row.id) || !watch.isRunning(row.id)) &&
        !agents.some(agent => agent.id === row.id),
    ),
  ];
  lastStops.current = rows;
  const previous = useRef<string[]>([]);
  const reach = useReach();
  const sent = new Set(
    waits
      .filter(row => {
        const { given } = reach(row);
        return counted.has(row.key) && given?.state === 'sent' && !given.unsure && given.kind !== 'ask';
      })
      .map(q => q.key),
  );
  const { items, targets, links } = waitingItems(
    waits,
    rows,
    open,
    sent,
    late,
    keeping || actions?.keeping() ? previous.current : undefined,
  );
  previous.current = items.map(item => item.key);
  return { items, targets, links, sent, waits, counted, agents };
}

export function useQueue() {
  const { items, targets, links, sent, waits, counted, agents } = useWaitingItems(usePieces());
  const reach = useReach();
  const bright = useBright(links, sent, counted);
  const lead = items.find(item => 'stop' in item || standingOf(item.question, reach(item.question)) === 'open');
  const keysFor = (ids: Set<string>) =>
    items
      .filter(item =>
        'stop' in item
          ? item.piece && ids.has(item.piece.unit.id)
          : !sent.has(item.key) && links.get(item.key)?.some(id => ids.has(id)),
      )
      .map(item => item.key);
  return { items, lead, targets, sent, bright, keysFor, count: useWaitingCount(waits) + agents.length, agents };
}

export function WaitingSection({ queue }: { queue: ReturnType<typeof useQueue> }) {
  const { place, waiting } = useScreen();
  const { resting, over } = useRound();
  const { items, lead, count, agents, sent } = queue;
  const actions = useStopActions();
  const leadItem = actions?.open() ? undefined : lead;
  const went = useWent(over, agents).filter(row => !actions?.hidesWent(row.id));
  const visible = items.length > 0 || went.length > 0;
  useEffect(() => {
    if (!visible) waiting?.section(0, 0);
  }, [visible, waiting]);
  const reach = useReach();
  const arrivals = items.map(item =>
    'question' in item ? arrivalOf(item.question, reach(item.question).rest) : item.key + item.since,
  );
  const arrived = useNew(arrivals);
  const here = belongsTo(place);
  const later = resting.filter(({ question }) => here(question));
  return (
    <>
      {visible && (
        <WaitingGroup count={count}>
          {items.map((item, i) => (
            <WaitingItem key={item.key} id={item.key}>
              <Arrives fresh={arrived.includes(arrivals[i])}>
                {'stop' in item ? (
                  <StoppedRow row={item.stop} stopped={!!item.piece} lead={item === leadItem} />
                ) : (
                  <WaitingRow
                    question={item.question}
                    lead={item === leadItem}
                    first={{ piece: item.piece, sent: sent.has(item.key) }}
                  />
                )}
              </Arrives>
            </WaitingItem>
          ))}
          {went.map(row => (
            <StoppedRow key={row.id} row={row} on />
          ))}
        </WaitingGroup>
      )}
      {later.length > 0 && <RestLine rows={later} />}
    </>
  );
}

export function LaterView() {
  const { place, say, incomplete } = useScreen();
  const { failed, loading } = useAnswering().resting;
  const here = belongsTo(place);
  const rows = useRound().resting.filter(({ question }) => here(question));
  return (
    <PopView title={say('putOffList')} bits={[]}>
      {rows.map(({ question }) => (
        <WaitingRow key={question.key} question={question} />
      ))}
      {!rows.length && <Empty text={say(failed || incomplete ? 'waitingUnknown' : loading ? 'loading' : 'asksNone')} />}
    </PopView>
  );
}

// All of them, in the same two groups and the same order.
export function AsksView() {
  const { place, say, work, incomplete } = useScreen();
  const { waits, others, resting } = useRound();
  const lead = useLead();
  const words = useOthersWords();
  const by = place.kind === 'mine' ? place.whose.id : undefined;
  const name = by && waits.every(row => row.by === by) ? calledOf(work, by, say) : undefined;
  const rows = (questions: Question[]) =>
    questions.map(row => <WaitingRow key={row.key} question={row} lead={row === lead} />);
  const own = name ? say('askedByName', { name }) : say(place.kind === 'work' ? 'thisWork' : 'waiting');
  // The page has the name of the group as long as there is one group alone.
  const total = useWaitingCount(waits);
  const waiting = incomplete && !total ? undefined : total;
  const single = place.kind === 'all';
  return (
    <PopView title={single && waiting !== undefined ? `${say('waiting')} ${waiting}` : say('waiting')} bits={[]}>
      {single ? (
        rows(waits)
      ) : (
        <Section name={own} count={waiting}>
          {rows(waits)}
        </Section>
      )}
      {!waits.length && <Empty text={incomplete ? say('waitingUnknown') : words.none} />}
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
