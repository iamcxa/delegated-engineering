import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering, useReach } from './answering.tsx';
import { Earlier } from './earlier.tsx';
import { PopView, besideOf } from './frame.tsx';
import { Asking, Background, Grounds, QuestionMeta } from './grounds.tsx';
import { ago, answerText, choiceOf, clock, inOwnWords, sayings, sending, whoOf } from './model.ts';
import { Letter, Options } from './options.tsx';
import { Words, his, useScreen, type Pop } from './parts.tsx';
import { Pictures } from './pictures.tsx';
import { headOf, isAnswered, isHeard, isSettled, isUnknown, type Reach } from './reach.ts';
import { Small } from './rows.tsx';
import { useRound } from './waiting-list.tsx';
import { nextIn, turnIn } from './whose.ts';
import type { Word } from './words.ts';
import { NotSaved, OwnBox } from './writing.tsx';

export const asPop = (question: Question): Pop => ({ kind: 'question', question });

function useTurn(question: Question) {
  const reachOf = useReach();
  return turnIn(useRound(), question.key, row => isSettled(reachOf(row).reach));
}
// After he sent one: the next that still waits comes by itself, and with none the pop-up closes. What he came from is
// behind him then, so there is no way back to it.
function useGoOn(question: Question) {
  const { open } = useScreen();
  const reachOf = useReach();
  const next = nextIn(useRound(), question.key, row => isSettled(reachOf(row).reach));
  return () => {
    open(null);
    if (next) open(asPop(next));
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
      <Status text={say(other ? 'otherNotSent' : 'unsent')} loud>
        <Copy text={text} />
      </Status>
      <Words>{text}</Words>
    </View>
  );
}

// Nobody has his words, or the one that got them is gone: he can copy them or, while the question waits, name another
// agent. Nothing goes out by itself.
function Nobody({ question, given, text }: { question: Question; given: Given; text: string }) {
  const { colors, say, work } = useScreen();
  const { give } = useAnswering();
  const goOn = useGoOn(question);
  const [handing, setHanding] = useState(false);
  const people = question.waits ? Object.entries(work.boards.people) : [];
  const others = people.filter(([id, agent]) => id !== question.by && agent.seat);
  const words = given.choice === null ? given.said : (given.words ?? '');
  const hand = handing && others.length > 0;
  const what: Word =
    given.choice === null || given.choice === undefined ? 'handOwn' : words.trim() ? 'handBoth' : 'handLetter';
  return (
    <>
      <Status text={text} loud>
        <Copy text={textIn(given)} />
        {hand && (
          <IconButton
            shown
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
        <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderColor: colors.border }}>
          <Words as="small" tone="muted">
            {say('handTo')}
          </Words>
          {others.map(([id]) => {
            const name = whoOf(work, id) ?? id;
            return (
              <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Words style={{ flex: 1, fontWeight: '500' }}>{name}</Words>
                <IconButton
                  act="send"
                  side="left"
                  tone="his"
                  testID="work-hand-to"
                  word={say(what, { name, letter: given.choice ?? '' })}
                  short={say('send')}
                  onPress={() => {
                    give(question, { choice: given.choice, words }, id);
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
  const { say } = useScreen();
  const answer = answerText(question);
  return (
    question.answer &&
    answer && (
      <>
        <Small bits={[say('recorded', { time: clock(question.answer.at) })]} />
        <Words tone="soft">{answer.words ?? answer.picked}</Words>
      </>
    )
  );
}

function Before({ question, given }: { question: Question; given: Given }) {
  const { say, work } = useScreen();
  const { openAgent } = useAnswering();
  const { by } = question;
  const there = say('goTo', { name: whoOf(work, by) ?? say('anAgent') });
  return (
    <>
      <Status text={say(question.answer ? 'before' : 'beforeEnded')} loud>
        <Copy text={textIn(given)} />
        {by && openAgent && (
          <IconButton
            shown
            act="talk"
            testID="work-go-there"
            word={there}
            short={there}
            onPress={() => openAgent(by)}
          />
        )}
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
      <Copy text={textIn(given)} />
    </Status>
  );
}

// He pressed, and the host has not said yet whether it holds the answer.
export function NotKnown({ reach }: { reach: Reach }) {
  const { say } = useScreen();
  return isUnknown(reach) && <Status text={say(reach)} loud={reach === 'unheard'} />;
}

// He wrote back, and the question still waits for his answer.
function Again({ question, given }: { question: Question; given: Given }) {
  const { say, work } = useScreen();
  if (given.state === 'closed') return <Copy text={textIn(given)} />;
  if (given.state === 'gone') return <Nobody question={question} given={given} text={say('nobody')} />;
  if (!isHeard(work, question, given)) return <Nobody question={question} given={given} text={say('backGone')} />;
  return <Status text={say('backAgain')} />;
}

function After({ question, given, reach }: { question: Question; given: Given; reach: Reach }) {
  const { say, work, colors } = useScreen();
  const name = whoOf(work, given.to ?? question.by) ?? say('anAgent');
  return (
    <View
      testID={`work-reach-${reach}`}
      style={{ backgroundColor: colors.surface2, borderRadius: 10, padding: 14, paddingVertical: 10 }}
    >
      <Words as="small" tone="muted">
        {say(reach === 'before' || given.state === 'closed' ? 'unsent' : headOf(given))}
      </Words>
      {[given.said, given.words].map(
        text =>
          text && (
            <Words key={text} as="title" bold={text === given.said && given.choice !== null}>
              {text}
            </Words>
          ),
      )}
      <NotKnown reach={reach} />
      {reach === 'sent' && !given.unsure && <Status text={say('sent')} />}
      {given.unsure && <Unsure given={given} />}
      {reach === 'received' && <Status text={say('received', { name })} />}
      {reach === 'nobody' && <Nobody question={question} given={given} text={say('nobody')} />}
      {reach === 'going' && <Status text={say('going')} />}
      {reach === 'asking' && <Status text={say('askingNow', { name })} />}
      {reach === 'back' && !given.unsure && <Again question={question} given={given} />}
      {reach === 'before' && <Before question={question} given={given} />}
      {reach === 'otherwise' && <Recorded question={question} />}
    </View>
  );
}

// `beside`: another answer of his stands above, so the one that `failed` is told apart from it.
function Ask({ question, failed, beside }: { question: Question; failed: boolean; beside: boolean }) {
  const { say } = useScreen();
  const { boxOf, draftOf, pickOf, pick, unsavedOf } = useAnswering();
  const [asked, setAsked] = useState(0);
  const chosen = choiceOf(pickOf(question), draftOf(question));
  const { label, hint } = sayings(chosen, question.options.length > 0);
  const words = !!draftOf(question).trim();
  const { goes } = sending(chosen, words, question.options.length > 0);
  const choose = (choice: string) => {
    pick(question, choice);
    if (choice === inOwnWords) setAsked(asked + 1);
  };
  return (
    <>
      {failed && (
        <Words testID="work-not-sent" as="note" tone="danger">
          {say(beside ? 'otherNotSent' : 'notSent')}
        </Words>
      )}
      <Asking question={question} />
      <Pictures question={question} />
      <Background question={question} />
      <View style={{ gap: 8 }}>
        <Options question={question} chosen={chosen} goes={goes} choose={choose} />
        <OwnBox
          box={boxOf(question)}
          testID="work-own-words"
          label={say(label, { letter: chosen })}
          named
          hint={say(hint)}
          focus={asked}
          goes={!!goes && words}
        />
        {unsavedOf(question) && <NotSaved />}
      </View>
    </>
  );
}

// What he sends, as soon as there is something to send; the button carries the marks of what goes out. `shut`: another
// answer to it is on its way.
function Send({ question, shut }: { question: Question; shut: boolean }) {
  const { say } = useScreen();
  const { draftOf, pickOf, give } = useAnswering();
  const goOn = useGoOn(question);
  const words = draftOf(question);
  const chosen = choiceOf(pickOf(question), words);
  const choice = chosen === inOwnWords ? null : chosen;
  const { off, does, short } = sending(chosen, !!words.trim(), question.options.length > 0);
  const label = question.options.find(({ letter }) => letter === chosen)?.label ?? '';
  const mark = { ink: his.fill, ground: his.on };
  return (
    <IconButton
      act="send"
      look="main"
      testID="work-send"
      word={say(shut ? 'cannotSendYet' : does, { letter: chosen, label })}
      short={say(short, { letter: chosen })}
      off={shut || off}
      onPress={() => {
        give(question, { choice, words });
        goOn();
      }}
    >
      {!off && (
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {choice && <Letter text={choice} {...mark} />}
          {words.trim() !== '' && <Letter own {...mark} />}
        </View>
      )}
    </IconButton>
  );
}

// `away`: something of his stands above the question. `sent`: it is his answer, so there is nothing to give any more.
// `shut`: nothing else can go out yet. What he wrote without an option leaves him free to answer.
function standOf({ waits }: Question, lost: boolean, given: Given | undefined, reach: Reach) {
  const back = ['going', 'asking', 'back'].includes(reach);
  const away = !!given && (isAnswered(reach) || back);
  return { away, sent: away && !back && (!lost || !waits), shut: back ? given?.state === 'sending' : away };
}

// A question he can answer, one at a time, in the order of the list; or one he answered, and how far that is.
export function WaitingView({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const lost = useAnswering().lostOf(question);
  const { given, reach } = useReach()(question);
  const turn = useTurn(question);
  const { away, sent, shut } = standOf(question, lost, given, reach);
  const waited = say('waited', { time: ago(question.asked, work.at, say) });
  const answered = !!given && say('youAnsweredAt', { time: clock(given.at) });
  return (
    <PopView
      spaced
      title={question.title ?? question.question ?? question.id}
      meta={
        <QuestionMeta question={question} when={sent && reach !== 'nobody' ? !isUnknown(reach) && answered : waited} />
      }
      foot={{
        unit: 'unitQuestion',
        beside: turn && besideOf(turn.rows, turn.at, asPop),
        list: { kind: 'asks' },
        act: !sent && <Send question={question} shut={shut} />,
      }}
    >
      {given && sent ? (
        <>
          {!question.waits && <Unsent question={question} />}
          <After question={question} given={given} reach={reach} />
          <Asking question={question} />
          <Pictures question={question} />
          <Background question={question} />
          <Options question={question} chosen={given.choice} />
        </>
      ) : (
        <>
          {given && away && <After question={question} given={given} reach={reach} />}
          <Ask question={question} failed={lost || reach === 'failed'} beside={away} />
        </>
      )}
      <Earlier question={question} />
      <Grounds question={question} />
    </PopView>
  );
}
