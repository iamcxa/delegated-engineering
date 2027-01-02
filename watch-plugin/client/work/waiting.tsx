import { useWritten } from './draft.ts';
import { useProjectWorkspaces } from './stopped.ts';
import { ChatButton } from './who.tsx';
import { LaterNote } from './later.tsx';
import { useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { ChangeButton, ChangeNote, Paused, QuestionTalk } from './question-talk.tsx';
import { currentAnswer, recordedSince, type Given, type Prior } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Earlier } from './earlier.tsx';
import { AnswerRow, useWays } from './counting.tsx';
import { FilesPart } from './files-part.tsx';
import { PopView, ToolRoom, besideOf, useGoOnTo, useStoodOn } from './frame.tsx';
import { Asking, Background, Holds, QuestionQuiet } from './grounds.tsx';
import { ago, answerText, calledOf, choiceOf, dayTime, inOwnWords, sayings, sending } from './model.ts';
import { Options } from './options.tsx';
import { Words, softGround, useScreen, type Pop } from './parts.tsx';
import { headOf, isAnswered, isHeard, isHis, isListed, isUnknown, standingOf, type Reach } from './reach.ts';
import { Small } from './rows.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';
import { useRound } from './waiting-list.tsx';
import { questionThing } from '../../shared/away.ts';
import { MenuRow, useAwayTool } from './away.tsx';
import { asItIs, isGone, nextIn, othersIn, turnIn } from './whose.ts';
import type { Word } from './words.ts';
import { NotSaved, OwnBox } from './writing.tsx';

export const asPop = (question: Question): Pop => ({ kind: 'question', question });

function useTurn(question: Question) {
  const reachOf = useReach();
  return turnIn(useRound(), question.key, row => !isHis(standingOf(row, reachOf(row))));
}
function useOthers(question: Question) {
  const reachOf = useReach();
  return othersIn(useRound(), question.key, row => isListed(standingOf(row, reachOf(row))));
}
// After he sent one the next of its group that he can answer comes by itself; with none he is back where he came from.
function useGoOn(question: Question, stay = false) {
  const goOnTo = useGoOnTo();
  const reachOf = useReach();
  const next = nextIn(useRound(), question.key, row => standingOf(row, reachOf(row)) !== 'open');
  const others = useOthers(question);
  return () => {
    if (!stay) goOnTo(next ? asPop(next) : null, others);
  };
}

// How it stands with what he sent, and what he can do about it.
function Status({ text, loud, children }: { text: string; loud?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 8 }}>
      <Words as="note" tone={loud ? 'warning' : 'soft'} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 120 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

function Copy({ text }: { text: string }) {
  return <CopyButton testID="work-copy" side="above" text={text} does="copyAnswer" />;
}

const textIn = ({ said, words }: Given) => [said, words].filter(Boolean).join('\n');

export function CopyGiven({ given }: { given: Given }) {
  return <Copy text={textIn(given)} />;
}

// What he wrote for a question that stopped waiting before he sent it, or before it went out (`held`). The host keeps
// the draft of a press until it has the answer, so while that is not known the draft tells nothing.
export function Unsent({ question, held }: { question: Question; held?: Given }) {
  const { say } = useScreen();
  const { reach } = useReach()(question);
  const { draftOf, lostOf } = useAnswering();
  // What failed stands in his draft again.
  const draft = draftOf(question);
  const begun = draft !== held?.said && draft !== held?.words && draft;
  const text = [held && textIn(held), begun].filter(Boolean).join('\n');
  if (!text.trim() || isUnknown(reach)) return null;
  // Whether it is all of an answer that did not arrive, beside another one.
  const other = (held ? !begun : lostOf(question)) && (question.answer || (!held && isAnswered(reach)));
  return (
    <View testID="work-unsent">
      <Status
        text={say(
          held?.from && held.state === 'closed' && question.answer
            ? 'answerChanged'
            : other
              ? 'otherNotSent'
              : 'unsent',
        )}
        loud
      >
        <Copy text={text} />
      </Status>
      <Words>{text}</Words>
    </View>
  );
}

// As on the host, a late record of the original delivery is still the answer he meant to change.
export function useSuperseded(question: Question, given?: Given) {
  const { historyOf } = useAnswering();
  if (given?.state !== 'gone' || !given.from || !question.answer || given.from.at === question.answer.at) return false;
  return !recordedSince(question, historyOf(question).at(-1), given.from.at);
}

// Nobody has his words, or the one that got them is gone: he can copy them or, while the question waits, name another
// agent. Nothing goes out by itself.
export function Nobody({ question, given, text }: { question: Question; given: Given; text: string }) {
  const { say, work, workspaceId } = useScreen();
  const { give } = useAnswering();
  const goOn = useGoOn(question);
  const [handing, setHanding] = useKept('handing', false);
  const superseded = useSuperseded(question, given);
  const people =
    !superseded && given.kind !== 'ask' && (question.waits || given.from) ? Object.entries(work.boards.agents) : [];
  const near = useProjectWorkspaces(workspaceId);
  const others = people.filter(
    ([id, agent]) => id !== question.by && agent.seat && agent.workspaceId && near.has(agent.workspaceId),
  );
  const words = given.choice === null ? given.said : (given.words ?? '');
  const hand = handing && others.length > 0;
  const what: Word =
    given.choice === null || given.choice === undefined ? 'handOwn' : words.trim() ? 'handBoth' : 'handLetter';
  return (
    <>
      <Status text={text} loud>
        <CopyGiven given={given} />
        {hand && (
          <IconButton
            act="fold"
            side="above"
            testID="work-hand-not"
            word={say('notNowDoes')}
            short={say('notNow')}
            onPress={() => setHanding(false)}
          />
        )}
        {!hand && others.length > 0 && (
          <IconButton
            act="give"
            side="above"
            testID="work-hand"
            word={say('handOverDoes')}
            short={say('handOver')}
            onPress={() => setHanding(true)}
          />
        )}
      </Status>
      {hand && (
        <View style={{ marginTop: 8 }}>
          <Words as="small" tone="muted">
            {say('handTo')}
          </Words>
          {others.map(([id]) => {
            const name = calledOf(work, id, say) ?? id;
            return (
              <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Words style={{ flex: 1, fontWeight: '500' }}>{name}</Words>
                <IconButton
                  act="send"
                  side="left"
                  tone="his"
                  testID="work-hand-to"
                  word={say(what, { name, letter: given.choice ?? '' })}
                  short={say(given.choice ? 'sendLetter' : 'sendOwn', { letter: given.choice ?? '' })}
                  onPress={() => {
                    give(question, { choice: given.choice, words, change: given.from?.at }, id);
                    goOn();
                  }}
                />
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}

function Recorded({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const answer = answerText(question);
  return (
    question.answer &&
    answer && (
      <>
        <Small bits={[say('recorded', { time: dayTime(question.answer.at, work.at, say) })]} />
        <Words tone="soft">{answer.words ?? answer.picked}</Words>
      </>
    )
  );
}

function Before({ question, given }: { question: Question; given: Given }) {
  const { say, work } = useScreen();
  const { by } = question;
  const there = say('goTo', { name: calledOf(work, by, say) ?? say('anAgent') });
  return (
    <>
      <Status text={say(question.answer ? 'before' : 'beforeEnded')} loud>
        <CopyGiven given={given} />
        <ChatButton by={by} testID="work-go-there" word={there} />
      </Status>
      <Recorded question={question} />
    </>
  );
}

// Nobody knows whether it arrived, whatever the board says by now.
export function Unsure({ given }: { given: Given }) {
  const { say } = useScreen();
  return (
    <Status text={say('unsure')} loud>
      <CopyGiven given={given} />
    </Status>
  );
}

// He pressed, and the host has not said yet whether it holds the answer.
export function NotKnown({ reach }: { reach: Reach }) {
  const { say } = useScreen();
  return isUnknown(reach) && <Status text={say(reach)} loud={reach === 'unheard'} />;
}

// Whether nobody was there to get his answer, or the one that got it is gone since.
const goneWord = ({ waits }: Question, { state }: Given): Word =>
  state === 'gone' ? 'nobody' : waits ? 'backGone' : 'sentGone';

// He wrote back, and the question still waits for his answer.
function Again({ question, given }: { question: Question; given: Given }) {
  const { say, work } = useScreen();
  if (given.state === 'closed') return <CopyGiven given={given} />;
  if (given.state === 'gone') return <Nobody question={question} given={given} text={say('nobody')} />;
  if (!isHeard(work, question, given)) return <Nobody question={question} given={given} text={say('backGone')} />;
  return <Status text={say('backAgain')} />;
}

function After({ question, given, reach }: { question: Question; given: Given; reach: Reach }) {
  const { say, work, colors } = useScreen();
  const { paused } = useAnswering();
  const name = calledOf(work, given.to ?? question.by, say) ?? say('anAgent');
  return (
    <View
      testID={`work-reach-${reach}`}
      style={{ backgroundColor: softGround(colors), borderRadius: 9, paddingHorizontal: 14, paddingVertical: 10 }}
    >
      {[given.said, given.words].map(
        text =>
          text && (
            <Words key={text} bold={text === given.said && given.choice !== null}>
              {text}
            </Words>
          ),
      )}
      <NotKnown reach={reach} />
      {reach === 'sent' && !given.unsure && <Status text={say('sent')} />}
      {given.unsure && !paused?.(given) && <Unsure given={given} />}
      {reach === 'received' && <Status text={say('received', { name })} />}
      {reach === 'nobody' && <Nobody question={question} given={given} text={say(goneWord(question, given))} />}
      {reach === 'going' && <Status text={say('going')} />}
      {reach === 'asking' && <Status text={say('askingNow', { name })} />}
      {reach === 'back' && !given.unsure && <Again question={question} given={given} />}
      {reach === 'before' && <Before question={question} given={given} />}
      {reach === 'otherwise' && <Recorded question={question} />}
    </View>
  );
}

function useWritingLabel(question: Question, chosen: string, compact: boolean, prior?: Prior) {
  const { say } = useScreen();
  const { label, hint } = sayings(chosen, question.options.length > 0);
  if (compact) return { label: say('cardWords', { id: question.id }), hint };
  return { label: question.by && !prior ? say('wordsYours') : say(label, { letter: chosen }), hint };
}

type Reply = { question: Question; shut?: boolean; after?: () => void; prior?: Prior };

function Goes({ question, chosen }: { question: Question; chosen: string }) {
  const { say } = useScreen();
  const written = useWritten(useAnswering().boxOf(question));
  const { goes } = sending(chosen, written, question.options.length > 0);
  return goes && say(goes);
}

function ReplyBox({
  question,
  compact,
  asked,
  clear,
  ...rest
}: Reply & { compact: boolean; asked: number; clear: () => void }) {
  const { say } = useScreen();
  const { boxOf } = useAnswering();
  const { chosen, written, enter } = useReply({ question, ...rest });
  const { label, hint } = useWritingLabel(question, chosen, compact, rest.prior);
  const unpick = chosen && chosen !== inOwnWords && written && say('unpick', { letter: chosen });
  return (
    <OwnBox
      compact={compact}
      box={boxOf(question)}
      testID="work-own-words"
      label={label}
      named
      beside={
        unpick && (
          <IconButton
            style={{ height: 22, marginVertical: -2, paddingHorizontal: 4 }}
            act="clear"
            look="small"
            testID="work-unpick"
            word={unpick}
            short={unpick}
            onPress={clear}
          />
        )
      }
      hint={say(hint)}
      focus={asked}
      send={enter}
    />
  );
}

// `beside`: another answer of his stands above, so the one that `failed` is told apart from it.
export function Ask({
  question,
  compact,
  prior,
  failed,
  beside,
  shut = false,
  after,
}: Reply & {
  compact?: (choices: ReactNode) => ReactNode;
  failed: boolean;
  beside: boolean;
}) {
  const { say, work } = useScreen();
  const { boxOf, pickOf, pick, unsavedOf, changedOf, of } = useAnswering();
  function failureWord(): Word {
    // The editor may already have advanced. Compare the board with the refused press.
    const tried = prior && changedOf(question);
    if (tried) {
      const row = asItIs(work, question);
      if (row.answer && row.answer.at !== tried && !recordedSince(row, of(row), tried)) return 'answerChanged';
    }
    return beside ? 'otherNotSent' : 'notSent';
  }
  const [asked, setAsked] = useState(0);
  const picked = pickOf(question);
  const own = useWritten(!question.by && !picked ? boxOf(question) : undefined);
  const chosen = own ? inOwnWords : picked;
  const choose = (choice: string) => {
    pick(question, choice);
    if (choice === inOwnWords) setAsked(asked + 1);
  };
  const warning = compact ? { marginTop: 0, marginBottom: 8 } : { marginTop: 12 };
  const choices = (
    <>
      {prior && <ChangeNote question={question} prior={prior} />}
      {failed && (
        <Words testID="work-not-sent" as="note" tone="danger" style={warning}>
          {say(failureWord())}
        </Words>
      )}
      <Options
        compact={!!compact}
        question={question}
        current={prior?.choice}
        chosen={chosen}
        goes={prior ? say('changeToThis') : <Goes question={question} chosen={chosen} />}
        choose={choose}
      />
    </>
  );
  const controls = (
    <>
      {compact ? compact(choices) : choices}
      <ReplyBox
        question={question}
        after={after}
        shut={shut}
        prior={prior}
        compact={!!compact}
        asked={asked}
        clear={() => choose('')}
      />
      {unsavedOf(question) && <NotSaved />}
    </>
  );
  if (compact) return controls;
  if (prior) return <Section name={say('correctAnswer')}>{controls}</Section>;
  const worker = !isGone(work, question) && calledOf(work, question.by, say);
  return (
    <>
      <Background question={question} />
      <FilesPart question={question} />
      <Section name={say('yourAnswer')}>
        {worker && (
          <Words as="note" tone="soft" style={{ marginBottom: 8 }}>
            {say('sentWorker', { name: worker })}
          </Words>
        )}
        {controls}
      </Section>
    </>
  );
}

// What a press on the button sends, or why nothing can go out yet. `shut`: another answer to it is on its way.

function sizes(phone: boolean, selected: boolean) {
  if (!phone) return { ask: { height: 38 }, send: selected ? undefined : { height: 38 } };
  return {
    ask: { ...(selected ? { width: 90 } : { flex: 1 }), paddingHorizontal: 4 },
    send: { flex: 1, paddingHorizontal: 6 },
  };
}

function useReply({ question, shut, after, prior }: Reply) {
  const { open, popped } = useScreen();
  const { boxOf, draftOf, pickOf, give } = useAnswering();
  const written = useWritten(boxOf(question));
  const chosen = choiceOf(pickOf(question), draftOf(question));
  const action = sending(chosen, written, question.options.length > 0);
  const choice = chosen === inOwnWords ? null : chosen;
  const both = !!question.by && !prior && written;
  const showMissing = () => {
    if (prior) after?.();
    if (!popped) open(asPop(question));
  };
  const send = () => {
    give(question, { choice, words: draftOf(question), change: prior?.at }, undefined, after, showMissing);
  };
  const disabled = shut || !!action.off || (!!prior && !!choice && choice === prior.choice);
  const ask = () =>
    give(question, { choice: null, words: draftOf(question), ask: true }, undefined, undefined, showMissing);
  const enter = disabled || both ? undefined : send;
  return { chosen, written, enter, choice, both, disabled, send, ask, ...action };
}

export function useSending(question: Question, shut: boolean, after?: () => void, prior?: Prior) {
  const { say, phone, width } = useScreen();
  const reply = useReply({ question, shut, after, prior });
  const { chosen, choice, both, disabled, send, ask, off, does, short, enter } = reply;
  const label = question.options.find(({ letter }) => letter === chosen)?.label ?? '';
  const plain = both && !choice;
  const action = (brief = false) => {
    if (prior && !off) return say(choice ? 'instead' : 'replaceWords', { letter: chosen });
    if (plain) {
      const narrow = width === undefined ? phone : width <= 390;
      return say(brief && narrow ? 'asAnswerShort' : 'asAnswer');
    }
  };
  const size = sizes(phone, !!choice);
  const button = (
    <IconButton
      act="send"
      look={plain ? 'end' : 'main'}
      style={size.send}
      testID="work-send"
      word={action() ?? say(shut ? 'cannotSendYet' : does, { letter: chosen, label })}
      short={action(true) ?? say(short, { letter: chosen })}
      off={disabled}
      onPress={send}
    />
  );
  const buttons = both ? (
    <View
      style={{
        flexDirection: 'row',
        gap: 8,
        ...(phone ? { width: '100%' } : { flexShrink: 1 }),
        justifyContent: 'flex-end',
      }}
    >
      <IconButton
        act="askMe"
        look="end"
        style={size.ask}
        testID="watch-ask"
        word={say('askFirst')}
        short={say('askFirst')}
        off={shut}
        onPress={ask}
      />
      {button}
    </View>
  ) : (
    button
  );
  return { buttons, both, enter };
}

function ReplyButtons({ question, shut = false, after, prior }: Reply) {
  return useSending(question, shut, after, prior).buttons;
}

// Advance only the answer the board refused. The pick and draft stay in their own boxes.
export function useRefusedChange(
  question: Question | undefined,
  prior: Prior | undefined,
  advance: (answer: Prior, row: Question) => void,
) {
  const { work } = useScreen();
  const { changedOf, of } = useAnswering();
  useLayoutEffect(() => {
    if (!question || !prior || changedOf(question) !== prior.at) return;
    const row = asItIs(work, question);
    const answer = currentAnswer(row, of(row));
    if (answer && Date.parse(answer.at) > Date.parse(prior.at)) advance(answer, row);
  }, [question, prior, work, changedOf, of, advance]);
}

export function useCancelChange(question: Question, close: () => void) {
  const { pick, boxOf, lostOf } = useAnswering();
  return () => {
    if (!lostOf(question)) {
      pick(question, '');
      boxOf(question).onChange?.('');
    }
    close();
  };
}
export function ChangePage({ question, prior, cancel }: { question: Question; prior: Prior; cancel: () => void }) {
  const { say, work } = useScreen();
  const { lostOf } = useAnswering();
  const discard = useCancelChange(question, cancel);
  return (
    <PopView
      title={question.title ?? question.question ?? question.id}
      under={<Asking question={question} />}
      quiet={
        <QuestionQuiet question={question} when={say('youAnsweredAt', { time: dayTime(prior.at, work.at, say) })} />
      }
      foot={{
        unit: 'unitQuestion',
        spread: true,
        act: (
          <View
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
          >
            <IconButton
              act="close"
              testID="watch-cancel"
              word={say('keepAnswer')}
              short={say('keepAnswer')}
              onPress={discard}
            />
            <ReplyButtons question={question} after={cancel} prior={prior} />
          </View>
        ),
      }}
    >
      <Ask question={question} prior={prior} after={cancel} failed={lostOf(question)} beside={false} />
      <Background question={question} />
      <FilesPart question={question} />
      <QuestionTalk question={question} />
    </PopView>
  );
}

// `away`: something of his stands above the question. `sent`: it is his answer, so there is nothing to give any more.
// `shut`: nothing else can go out yet. What he wrote without an option leaves him free to answer.
function standOf({ waits }: Question, lost: boolean, given: Given | undefined, reach: Reach) {
  const back = ['going', 'asking', 'back'].includes(reach);
  const away = !!given && (isAnswered(reach) || back);
  return { away, sent: away && !back && (!lost || !waits), shut: back ? given?.state === 'sending' : away };
}

// What went wrong with his answer stands before everything else; how a good one goes stands where he gave it.
const wrong: Reach[] = ['nobody', 'before'];
function Sent({ question, given, reach }: { question: Question; given: Given; reach: Reach }) {
  const { say } = useScreen();
  const { paused } = useAnswering();
  const counts = useWays().some(row => row.question.key === question.key);
  const after = <After question={question} given={given} reach={reach} />;
  const loud = wrong.includes(reach) || given.unsure;
  const superseded = useSuperseded(question, given);
  return (
    <>
      {!question.waits && <Unsent question={question} />}
      {loud && (
        <Section name={say(reach === 'before' ? 'unsent' : headOf(given))}>
          {after}
          {paused?.(given) && (
            <View style={{ marginTop: 12 }}>
              <Paused question={question} row={given} />
            </View>
          )}
        </Section>
      )}
      <Background question={question} />
      <FilesPart question={question} />
      <Section name={say(loud ? 'couldChoose' : 'yourAnswer')}>
        {!loud && <View style={{ marginBottom: 8 }}>{counts ? <AnswerRow alone question={question} /> : after}</View>}
        {superseded && <Recorded question={question} />}
        <Options question={question} chosen={superseded ? (question.answer?.choice ?? null) : given.choice} />
      </Section>
    </>
  );
}

// The way to all of them, unless he came from there: then the way back leads to it. Its number is that of the rows there.
function ToList({ question, menu }: { question: Question; menu: boolean }) {
  const { open, say } = useScreen();
  const round = useRound();
  const fromList = useStoodOn() === 'asks';
  const word = say('asksAll', { count: round.waits.length + round.others.length });
  const others = useOthers(question);
  if (fromList || !others) return null;
  const go = () => open({ kind: 'asks' });
  const Button = menu ? MenuRow : IconButton;
  return <Button act="list" look="small" testID="work-turn-list" word={word} short={word} onPress={go} />;
}

// What it means to take a question away: who hears of it, and what waits for it.
function useQuestionAway() {
  const { say, work } = useScreen();
  return (question: Question) => {
    if (isGone(work, question)) return say('awayNobody');
    const name = calledOf(work, question.by, say) ?? say('anAgent');
    if (!question.holds?.length || !question.ticket) return say('awayQuestion', { name });
    return say('awayQuestionHolds', { name, step: `${say('step')} ${question.ticket}` });
  };
}

function useQuestionTools(question: Question, read: ReturnType<ReturnType<typeof useReach>>, sent: boolean) {
  const { phone, wide } = useScreen();
  const { rest } = read;
  const standing = standingOf(question, read);
  const { resting } = useAnswering();

  const room = useContext(ToolRoom);
  const [needed, setNeeded] = useState(0);
  const menu = phone || !wide || needed > room;
  const list = <ToList question={question} menu={!sent && menu} />;
  const { tool, box } = useAwayTool(
    questionThing(question),
    {
      number: question.id,
      first: useQuestionAway()(question),
    },
    {
      list: standing === 'rests' ? null : list,
      menu,
      question: standing === 'open' || standing === 'rests' ? question : undefined,
      wake: standing === 'rests' && rest ? () => void resting.end(question, rest.until) : undefined,
    },
  );
  const later = standing === 'rests' || standing === 'putOff';
  return {
    tools: (
      <View
        style={{ flexDirection: 'row' }}
        // The web host starts observing at mount, even if the drawer opens narrow.
        onLayout={e => {
          if (!menu && !sent) setNeeded(e.nativeEvent.layout.width);
        }}
      >
        {sent ? list : tool}
      </View>
    ),
    box: !sent && box,
    note: !sent && <LaterNote question={question} rest={later ? rest : undefined} />,
  };
}

function useSpread(question: Question, sent: boolean) {
  const { phone } = useScreen();
  const { boxOf } = useAnswering();
  return useWritten(phone && question.by && !sent ? boxOf(question) : undefined);
}

// A question he can answer, one at a time, in the order of the list; or one he answered, and how far that is.
export function WaitingView({ question, change }: { question: Question; change?: (prior: Prior) => void }) {
  const { say, work } = useScreen();
  const lost = useAnswering().lostOf(question);
  const read = useReach()(question);
  const { given, reach } = read;
  const turn = useTurn(question);
  const { away, sent, shut } = standOf(question, lost, given, reach);
  const goOn = useGoOn(question, isGone(work, question));
  const spread = useSpread(question, sent);
  const { tools, box, note } = useQuestionTools(question, read, sent);
  const when = (answered: boolean) => {
    const time = ago(question.asked, work.at, say);
    if (!answered || !given) return say('waited', { time });
    return !isUnknown(reach) && say('youAnsweredAt', { time: dayTime(given.at, work.at, say) });
  };
  return (
    <PopView
      title={question.title ?? question.question ?? question.id}
      under={<Asking question={question} />}
      quiet={<QuestionQuiet question={question} when={when(sent && reach !== 'nobody' && given?.kind !== 'ask')} />}
      tools={tools}
      above={box}
      foot={{
        unit: 'unitQuestion',
        beside: turn && besideOf(turn.rows, turn.at, asPop),
        spread,
        act: !sent ? (
          <ReplyButtons question={question} shut={shut} after={goOn} />
        ) : (
          <ChangeButton question={question} change={change} />
        ),
      }}
    >
      {note}
      <Earlier question={question} />
      {given && sent ? (
        <>
          <Sent question={question} given={given} reach={reach} />
          <QuestionTalk question={question} />
        </>
      ) : (
        <>
          <QuestionTalk question={question} />
          {given?.from && given.linked && !question.answer && <Status text={say('notRecorded')} />}
          {given?.kind === 'ask' && given.state === 'gone' && <Status loud text={say('nobody')} />}
          {given && away && !(given.from && given.linked) && (given.kind !== 'ask' || given.state !== 'sent') && (
            <Section name={say(given.state === 'closed' ? 'unsent' : headOf(given))}>
              <After question={question} given={given} reach={reach} />
            </Section>
          )}
          <Ask question={question} failed={lost || reach === 'failed'} beside={away} shut={shut} after={goOn} />
        </>
      )}
      <Holds question={question} />
    </PopView>
  );
}
