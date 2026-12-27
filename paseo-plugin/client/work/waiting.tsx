import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { copyText } from '@getpaseo/plugin/client/ui';
import type { Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { useAnswering, useReach } from './answering.tsx';
import { Earlier } from './earlier.tsx';
import { Close, FootBar, PopView, besideOf, useTurnTo } from './frame.tsx';
import { Grounds, StepFact } from './grounds.tsx';
import { ago, answerText, clock, whoOf } from './model.ts';
import { Options } from './options.tsx';
import { Words, useScreen, type Pop } from './parts.tsx';
import { isAnswered, isUnknown, type Reach } from './reach.ts';
import { Folded, Small } from './rows.tsx';
import { Undo } from './undo.tsx';
import { useAsker, useRound } from './waiting-list.tsx';
import { isGone, turnIn } from './whose.ts';
import { Button, NotSaved, OwnBox, buttons, useSeconds } from './writing.tsx';

export const asPop = (question: Question): Pop => ({ kind: 'question', question });

// How it stands with what he sent, and what he can do about it.
function Status({ text, loud, children }: { text: string; loud?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 8 }}>
      <Words as="note" tone={loud ? 'warning' : 'soft'} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 120 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

function Held({ given }: { given: Given }) {
  const { say } = useScreen();
  const { takeBack } = useAnswering();
  return (
    <Status text={say('backWithin', { count: useSeconds(given.due) })}>
      <Button testID="work-take-back" label={say('takeBack')} onPress={() => takeBack(given)} />
    </Status>
  );
}

function Copy({ text }: { text: string }) {
  const { say } = useScreen();
  const [copied, setCopied] = useState<'copied' | 'notCopied'>();
  const copy = () =>
    copyText(text).then(
      () => setCopied('copied'),
      () => setCopied('notCopied'),
    );
  return <Button testID="work-copy" label={say(copied ?? 'copy')} onPress={copy} />;
}

const textIn = ({ said, words }: Given) => [said, words].filter(Boolean).join('\n');

// What he wrote for a question that stopped waiting before he sent it, or before it went out (`held`). The host keeps
// the draft of a press until it has the answer, so while that is not known the draft tells nothing.
export function Unsent({ question, held }: { question: Question; held?: Given }) {
  const { say } = useScreen();
  const { reach } = useReach()(question);
  const text = [held && textIn(held), useAnswering().draftOf(question)].filter(Boolean).join('\n');
  if (!text.trim() || isUnknown(reach)) return null;
  return (
    <View testID="work-unsent" style={{ marginBottom: 12 }}>
      <Status text={say('unsent')} loud>
        <Copy text={text} />
      </Status>
      <Words>{text}</Words>
    </View>
  );
}

// Nobody has his words: he can copy them or, while the question waits, name another agent. Nothing goes out by itself.
function Nobody({ question, given }: { question: Question; given: Given }) {
  const { say, work } = useScreen();
  const { give } = useAnswering();
  const [handing, setHanding] = useState(false);
  const people = question.waits ? Object.entries(work.boards.people) : [];
  const others = people.filter(([id, agent]) => id !== question.by && agent.seat);
  const words = given.choice === null ? given.said : (given.words ?? '');
  if (!handing || !others.length) {
    return (
      <Status text={say('nobody')} loud>
        <Copy text={textIn(given)} />
        {others.length > 0 && <Button testID="work-hand" label={say('handOver')} onPress={() => setHanding(true)} />}
      </Status>
    );
  }
  return (
    <>
      <Status text={say('handTo')} />
      <View style={{ ...buttons, marginTop: 6 }}>
        {others.map(([id]) => (
          <Button
            key={id}
            main
            label={whoOf(work, id) ?? id}
            onPress={() => give(question, { choice: given.choice, words }, id)}
          />
        ))}
        <Button label={say('notNow')} onPress={() => setHanding(false)} />
      </View>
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
  const { say } = useScreen();
  const { openAgent } = useAnswering();
  const { by } = question;
  return (
    <>
      <Status text={say(question.answer ? 'before' : 'beforeEnded')} loud>
        <Copy text={textIn(given)} />
        {by && openAgent && <Button label={say('goThere')} onPress={() => openAgent(by)} />}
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

function After({ question, given, reach }: { question: Question; given: Given; reach: Reach }) {
  const { say, work, colors } = useScreen();
  const name = whoOf(work, given.to ?? question.by) ?? say('anAgent');
  return (
    <View
      testID={`work-reach-${reach}`}
      style={{ backgroundColor: colors.surface2, borderRadius: 10, padding: 14, paddingVertical: 12, marginBottom: 14 }}
    >
      <Words as="small" tone="muted">
        {say(reach === 'before' ? 'unsent' : 'youSent')}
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
      {reach === 'held' && <Held given={given} />}
      {reach === 'sent' && !given.unsure && <Status text={say('sent')} />}
      {given.unsure && <Unsure given={given} />}
      {reach === 'received' && <Status text={say('received', { name })} />}
      {reach === 'nobody' && <Nobody question={question} given={given} />}
      {reach === 'before' && <Before question={question} given={given} />}
      {reach === 'otherwise' && <Recorded question={question} />}
    </View>
  );
}

export const textOf = ({ question, title }: Question) => (question && question !== title ? question : '');

function Ask({ question, failed }: { question: Question; failed: boolean }) {
  const { say } = useScreen();
  const { boxOf, pickOf, pick, unsavedOf } = useAnswering();
  return (
    <>
      {failed && (
        <Words testID="work-not-sent" as="note" tone="danger" style={{ marginBottom: 8 }}>
          {say('notSent')}
        </Words>
      )}
      {textOf(question) !== '' && <Words tone="soft">{textOf(question)}</Words>}
      <Options question={question} chosen={pickOf(question) || null} choose={letter => pick(question, letter)} />
      <OwnBox
        box={boxOf(question)}
        testID="work-own-words"
        label={say('own')}
        hint={say(question.options.length ? 'own' : 'ownOnly')}
        height={46}
      />
      {unsavedOf(question) && <NotSaved />}
      <View style={{ height: 10 }} />
    </>
  );
}

// What he sends, as soon as there is something to send; once it is on its way, the next question.
// `shut`: another answer to it is on its way.
function Main({ question, next, sent, shut }: { question: Question; next?: Question; sent: boolean; shut: boolean }) {
  const { say } = useScreen();
  const { draftOf, pickOf, give } = useAnswering();
  const turnTo = useTurnTo();
  const [choice, words] = [pickOf(question) || null, draftOf(question)];
  if (!sent) {
    return (
      <Button
        testID="work-send"
        main
        label={say('send')}
        disabled={shut || (choice === null && !words.trim())}
        onPress={() => give(question, { choice, words })}
      />
    );
  }
  return (
    <Button
      testID="work-next"
      main={!!next}
      label={say(next ? 'answerNext' : 'finish')}
      onPress={() => turnTo(next ? asPop(next) : { kind: 'answered' })}
    />
  );
}

// A question he can answer: one at a time, in the order of the list. After he sent it, it stays until he goes on.
export function WaitingView({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const reachOf = useReach();
  const lost = useAnswering().lostOf(question);
  const { given, reach } = reachOf(question);
  const answered = (row: Question) => isAnswered(reachOf(row).reach);
  const turn = turnIn(useRound(), question.key, answered);
  const away = !!given && isAnswered(reach);
  const sent = away && (!lost || !question.waits);
  const asker = useAsker()(question);
  const gone = isGone(work, question);
  return (
    <PopView
      title={question.title ?? question.question ?? question.id}
      bits={[
        question.id,
        gone ? { text: say(question.by ? 'askedGone' : 'askedByNobody'), tone: 'warning' } : asker,
        say('waited', { time: ago(question.asked, work.at, say) }),
      ]}
      foot={
        <>
          <Undo but={question} />
          <FootBar unit="unitQuestion" beside={turn && besideOf(turn.rows, turn.at, asPop)} list={{ kind: 'asks' }}>
            <Main question={question} next={turn?.next} sent={sent} shut={away} />
          </FootBar>
        </>
      }
    >
      {sent ? (
        <>
          {!question.waits && <Unsent question={question} />}
          <After question={question} given={given} reach={reach} />
          <Folded testID="work-see-question" label={say('seeQuestion')}>
            {textOf(question) !== '' && <Words tone="soft">{textOf(question)}</Words>}
            <Options question={question} chosen={given.choice} />
          </Folded>
        </>
      ) : (
        <>
          {away && <After question={question} given={given} reach={reach} />}
          <Ask question={question} failed={lost || reach === 'failed'} />
        </>
      )}
      <Earlier question={question} />
      <Grounds question={question} />
      <StepFact question={question} />
    </PopView>
  );
}

// Nothing of the list is left to answer.
export function AnsweredView() {
  const { place, say } = useScreen();
  const { others } = useRound();
  const more = place.kind === 'mine' ? others.length : 0;
  return (
    <PopView
      title={say('allAnswered')}
      bits={[say(more ? 'asksMore' : 'asksNone', { more })]}
      foot={
        <>
          <Undo />
          <FootBar list={{ kind: 'asks' }}>
            <Close />
          </FootBar>
        </>
      }
    />
  );
}
