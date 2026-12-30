import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Given } from '../../shared/answer.ts';
import type { Question, Step } from '../../shared/work.ts';
import { IconSign } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { AnswerRow, Numeral, isRunning, useWays } from './counting.tsx';
import { PopView } from './frame.tsx';
import { ago, answerText, calledOf } from './model.ts';
import { Arrow, Press, Words, useScreen, useSight } from './parts.tsx';
import { isAnswered, isBack, isNoted, isSettled, isUnknown, type Noted, type Reach } from './reach.ts';
import { AllLine, Group, Small, rowStyle, type Bit } from './rows.tsx';
import { useLeft } from './stack.tsx';
import { belongsTo } from './view.ts';
import { asItIs, isGone, placed, roundOf, type Round } from './whose.ts';
import type { Say } from './words.ts';

// `counted`: the questions whose answers counted down since the rows last folded.
const RoundContext = createContext<(Round & { counted: Set<string> }) | null>(null);
export const RoundCarrier = RoundContext.Provider;
export function useRound() {
  const round = useContext(RoundContext);
  if (!round) throw new Error('This part stands outside the work panel');
  return round;
}
const away: Reach[] = ['sent', 'received', 'before'];
// How long the rows of what he sent stay after the last of them stopped counting.
const linger = 900;
// Whether they still stand there: for as long as one counts, a moment more, and while the pointer is where they would
// move under it.
function useStays(running: boolean, over: RefObject<boolean>) {
  const stays = useRef(false);
  const [, again] = useState(0);
  if (running) stays.current = true;
  useEffect(() => {
    if (running || !stays.current) return;
    const timer = setInterval(() => {
      if (over.current) return;
      clearInterval(timer);
      stays.current = false;
      again(count => count + 1);
    }, linger);
    return () => clearInterval(timer);
  }, [running, over]);
  return stays.current;
}
// What waits for him now. While a pop-up is open, or something he sent can be taken back, the rows keep their places,
// so that the order does not change under his hands. `over`: the pointer is over the pane.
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
  const rows = work.boards.questions.filter(row => row.waits);
  const sent = new Set(rows.filter(row => away.includes(reach(row).reach)).map(row => row.key));
  const shown = belongsTo(place);
  const wrote = new Set(rows.filter(row => isBack(row, reach(row).given)).map(row => row.key));
  const now = roundOf(work, rows, sent, shown, place.kind === 'work', wrote);
  const counting = useWays().filter(({ ways }) => isRunning(ways));
  const stays = useStays(counting.length > 0, over);
  const counted = useRef(new Set<string>());
  counted.current = new Set(stays ? [...counted.current, ...counting.map(({ question }) => question.key)] : []);
  const busy = still || stays;
  const round = placed(now, busy ? kept.current : undefined, row => asItIs(work, row));
  kept.current = busy ? round : undefined;
  return <RoundContext.Provider value={{ ...round, counted: counted.current }}>{children}</RoundContext.Provider>;
}

// The questions a step can wait for: each makes its step his to move, until he has answered it. An answer that did not
// arrive, or that he takes back, makes it his again. `noted`: he pressed, and the host has not said that it has the
// answer, or he wrote back without an option and the agent is at it; so they neither wait for him nor are answered, and
// the word says how that stands.
export function useAsked() {
  const { work } = useScreen();
  const reachOf = useReach();
  const waits = work.boards.questions.filter(row => row.waits);
  const noted = new Map<string, Noted>();
  const told = new Set<string>();
  const asks = new Set<string>();
  const gone = new Set<string>();
  for (const row of waits) {
    const { given, reach } = reachOf(row);
    if (isGone(work, row) && !isBack(row, given)) gone.add(row.key);
    if (isNoted(reach)) noted.set(row.key, reach);
    else (isSettled(reach) ? told : asks).add(row.key);
  }
  const has = ({ questions }: Of, of: { has: (key: string) => boolean }) => questions.some(key => of.has(key));
  return {
    asks,
    told,
    noted,
    gone,
    // Whether he answered everything a step asked him.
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

// How far his answer to a question is.
function useReachBit() {
  const { say } = useScreen();
  return (reach: Reach, given?: Given): Bit => {
    if (given?.state === 'gone') return { text: say('nobodyGot'), tone: 'danger' };
    if (reach === 'nobody') return { text: say('sentGone'), tone: 'danger' };
    if (given?.unsure) return { text: say('unsureRow'), tone: 'danger' };
    if (isUnknown(reach)) return say(reach);
    return reach === 'held' ? say('canTakeBack') : given && wordsIn(say, given);
  };
}
function wordsIn(say: Say, { choice, said, words }: Given) {
  const answer = [said, words].filter(Boolean).join('，');
  return say(choice === null ? 'youWroteBack' : 'youSaid', { answer });
}
// The words themselves, where the note before them only says what became of them.
function useWordsBit() {
  const { say } = useScreen();
  const reachOf = useReach();
  return (question: Question): Bit => {
    const { given } = reachOf(question);
    return !!given && (given.unsure || given.state === 'gone') && wordsIn(say, given);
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
// What the record holds of a question that is over and got no answer from here.
function recordIn(say: Say, question: Question) {
  const { picked, words } = answerText(question) ?? {};
  const answer = picked || words;
  if (answer) return say('youSaid', { answer: answer.split('\n')[0] });
  return say(question.answer ? 'youAnswered' : 'answeredNever');
}
// The same, else whether he began to write; nothing while it just waits.
export function useWaitBit() {
  const { say } = useScreen();
  const reachOf = useReach();
  const bitOf = useReachBit();
  const { draftOf, pickOf } = useAnswering();
  const missed = useMissedBit();
  return (question: Question): Bit => {
    const { given, reach } = reachOf(question);
    const lost = missed(question);
    if (lost) return lost;
    if (!question.waits && !isAnswered(reach)) return recordIn(say, question);
    const begun = !!pickOf(question) || !!draftOf(question).trim();
    if (isAnswered(reach) || (reach === 'back' && !begun)) return bitOf(reach, given);
    return begun && say('halfWritten');
  };
}

export function useAsker() {
  const { say, work } = useScreen();
  return ({ by }: Question) => {
    const name = calledOf(work, by, say);
    if (name) return say('askedByName', { name });
    return by && !work.boards.agents_read ? say('agentsUnread') : undefined;
  };
}

// A question that waits for him, by its number in his colour until he has answered it. `lead`: the one to begin with.
// `inWork`: it stands with the work it belongs to, so nobody has to say who asks.
export function WaitingRow({
  question,
  lead,
  inWork,
  onPress,
}: {
  question: Question;
  lead?: boolean;
  inWork?: boolean;
  onPress?: () => void;
}) {
  const { colors, open, say } = useScreen();
  const { asks, noted } = useAsked();
  const counts = useWays().some(row => row.question.key === question.key);
  const over = !asks.has(question.key);
  const answered = over && !noted.has(question.key);
  const see = useSight(useLeft() === `question ${question.key}`);
  if (counts) return <AnswerRow question={question} onPress={onPress} />;
  return (
    <View ref={see}>
      <Press
        testID={`work-question-${question.id}`}
        onPress={onPress ?? (() => open({ kind: 'question', question }))}
        hover={colors.surface2}
        style={rowStyle}
      >
        <Told question={question} over={over} inWork={inWork} noted={noted.get(question.key)} />
        {lead ? (
          <IconSign act="open" look="lead" word={say('answerOne', { id: question.id })} short={say('answer')} />
        ) : (
          <View style={{ alignSelf: 'center' }}>
            {answered ? <Icon name="Check" size={16} color={colors.foregroundMuted} /> : <Arrow to="right" />}
          </View>
        )}
      </Press>
    </View>
  );
}
function Told({
  question,
  over,
  inWork,
  noted,
}: {
  question: Question;
  over: boolean;
  inWork?: boolean;
  // How what he wrote stands with the host and the agent.
  noted?: Noted;
}) {
  const { popped, say, work } = useScreen();
  const state = useWaitBit()(question);
  const words = useWordsBit()(question);
  const asker = useAsker()(question) ?? say('askedByNobody');
  const bits = [
    state || (inWork && say('answersThis')),
    words,
    noted === 'going' && say('going'),
    noted === 'asking' && say('agentBusy'),
    !inWork && (isGone(work, question) ? say('askedGone') : asker),
    !over && say('waited', { time: ago(question.asked, work.at, say) }),
  ];
  const { id, title, question: text } = question;
  return (
    <>
      <Numeral id={id} tone={over ? 'muted' : 'his'} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words
          as="title"
          tone={over ? 'muted' : 'plain'}
          lines={popped ? undefined : 3}
          style={{ fontWeight: over ? '500' : '600' }}
        >
          {title ?? text ?? id}
        </Words>
        <Small bits={bits} lines={2} />
      </View>
    </>
  );
}

// What waits for him in one piece of work or step, on a ground of its own.
export function AskBlock({ questions }: { questions: Question[] }) {
  const { colors } = useScreen();
  if (!questions.length) return null;
  return (
    <View
      testID="work-ask"
      style={{
        ...{ backgroundColor: colors.surface1, borderRadius: 12, marginHorizontal: -8 },
        ...{ paddingHorizontal: 16, paddingVertical: 8 },
      }}
    >
      {questions.map((question, index) => (
        <WaitingRow key={question.key} question={question} lead={!index} inWork />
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
// The names of those who asked these, each once.
function useAskers() {
  const { say, work } = useScreen();
  return (rows: Question[]) => [...new Set(rows.flatMap(row => calledOf(work, row.by, say) ?? []))].join(say('and'));
}
// The one line to all that waits, for as long as any of it stands there and not on the page.
function AllAsks({ shown }: { shown: Question[] }) {
  const { place, say } = useScreen();
  const { live } = useRound();
  const { elsewhere, idle, gone, sent } = live;
  const { asks, noted } = useAsked();
  const askers = useAskers();
  const here = new Set(shown.map(row => row.key));
  const rest = live.waits.filter(row => !here.has(row.key));
  if (![...rest, ...elsewhere, ...idle, ...gone, ...sent].some(row => !here.has(row.key))) return null;
  const left = live.waits.filter(row => asks.has(row.key)).length;
  const asking = live.waits.filter(row => noted.get(row.key) === 'asking').length;
  const others = askers(rest.filter(row => !belongsTo(place)(row)));
  const parts = [
    rest.length > 0 && (left > 0 ? say('asksAll', { count: left }) : say('asksSee')),
    rest.length > 0 && asking > 0 && say('asksAsking', { count: asking }),
    others && say('asksAlso', { names: others }),
    elsewhere.length > 0 && say('asksElsewhere', { count: elsewhere.length }),
    idle.length > 0 && say('asksIdle', { count: idle.length }),
    gone.length > 0 && say('asksGone', { count: gone.length }),
    sent.length > 0 && say('asksSent', { count: sent.length }),
  ].filter((part): part is string => !!part);
  const [text = '', ...notes] = parts;
  return <AllLine testID="work-asks-all" text={text} note={notes.join(' · ') || undefined} pop={{ kind: 'asks' }} />;
}

// What waits for him, whoever asked: the first of it with the one button of the page, and one line to all of it.
export function WaitingCard() {
  const { place, say } = useScreen();
  const { counted, waits, live } = useRound();
  const { asks, noted } = useAsked();
  const left = live.waits.filter(row => asks.has(row.key));
  const first = waits.find(row => left.includes(row));
  const counting = new Set([...counted, ...useWays().map(({ question }) => question.key)]);
  const shown = firstRows(waits, row => row === first || counting.has(row.key));
  // The filter is on one agent, and these are not its own alone.
  const mixed = left.length > 0 && place.kind === 'mine' && !left.every(belongsTo(place));
  const [going] = live.waits.flatMap(row => noted.get(row.key) ?? []);
  // A row that keeps its place may be one that he need not answer any more, and did not.
  const quiet = waits.some(row => [...live.idle, ...live.gone].some(({ key }) => key === row.key));
  if (!waits.length) {
    return (
      <View testID="work-waits">
        <Words as="note" tone="muted" style={{ paddingVertical: 8 }}>
          {say('asksNone')}
        </Words>
        <AllAsks shown={[]} />
      </View>
    );
  }
  return (
    <Card testID="work-waits" first>
      <Head
        name={
          left.length ? say('asksWaiting', { count: left.length }) : say(going ?? (quiet ? 'asksNone' : 'allAnswered'))
        }
        large
        note={mixed && say('asksEvery')}
      />
      {shown.map(row => (
        <WaitingRow key={row.key} question={row} lead={row === first} />
      ))}
      <AllAsks shown={shown} />
    </Card>
  );
}

export function AsksView() {
  const { place, say } = useScreen();
  const { asks } = useAsked();
  const { waits, elsewhere, idle, gone, sent, live } = useRound();
  const shown = belongsTo(place);
  const first = waits.find(row => asks.has(row.key) && live.waits.includes(row));
  const rows = (questions: Question[]) =>
    questions.map(row => <WaitingRow key={row.key} question={row} lead={row === first} />);
  // His own come before those of others. One that came to wait while he looks stands behind both, with what came after it.
  const others = [...waits.map(row => !shown(row)), true].indexOf(true);
  const came = waits.findIndex((row, at) => at > others && shown(row));
  const end = came < 0 ? waits.length : came;
  const now = (questions: Question[]) => questions.filter(row => live.waits.includes(row));
  const parts = [
    ['asksOthers', waits.slice(others, end), now(waits.slice(others, end))],
    ['asksMore', waits.slice(end), now(waits.slice(end))],
    ['asksElsewhere', elsewhere, live.elsewhere],
    ['asksIdle', idle, live.idle],
    ['asksGone', gone, live.gone],
    ['asksSent', sent, live.sent],
  ] as const;
  return (
    <PopView title={say('asksTitle')} bits={[say(waits.length ? 'asksHint' : 'asksNone')]}>
      {rows(waits.slice(0, others))}
      {parts.map(
        ([word, questions, left]) =>
          questions.length > 0 && (
            <Group key={word} text={left.length ? say(word, { count: left.length }) : say('asksWere')}>
              {rows(questions)}
            </Group>
          ),
      )}
    </PopView>
  );
}
