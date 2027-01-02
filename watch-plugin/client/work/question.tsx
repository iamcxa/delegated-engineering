import { useEffect } from 'react';
import { View } from 'react-native';
import { ChangeButton, QuestionTalk } from './question-talk.tsx';
import { boxOf, type Prior, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAskedOf } from './asked.tsx';
import { useOwnWords, useReach } from './answering.tsx';
import { PopView, besideOf } from './frame.tsx';
import { useFiles } from './files.tsx';
import { FilesPart } from './files-part.tsx';
import { pieceOf, questionThing } from '../../shared/away.ts';
import { useAwayFoot } from './away.tsx';
import { Asking, Background, Holds, QuestionQuiet } from './grounds.tsx';
import { ago, answerText, calledOf, dayTime, everyUnit, nameOf } from './model.ts';
import { Options } from './options.tsx';
import { Words, useScreen, type AskedOf, type Pop, type Said } from './parts.tsx';
import { isHis, standingOf, headOf, isUnknown } from './reach.ts';
import { QuestionRow } from './rows.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';
import { useAsker, useMissedBit, useWaitBit } from './waiting-list.tsx';
import { Nobody, NotKnown, Unsent, Unsure, asPop, useSuperseded } from './waiting.tsx';
import { isGone, type Turn } from './whose.ts';
import type { Word } from './words.ts';

// A question he was asked: what he chose or how far his answer is, who asked and when; and under it the step it was
// about, where that is not the page it stands on (`step`), and his own words.
export function AskedRow({ question, among, step }: { question: Question; among?: AskedOf; step?: string | false }) {
  const { say, work } = useScreen();
  const timeline = useScreen().timeline;
  const read = useReach()(question);
  const waiting = isHis(standingOf(question, read));
  const own = useOwnWords()(question);
  const waits = useWaitBit()(question);
  const missed = useMissedBit()(question);
  const file = useFiles().openOf(question.key);
  const asker = useAsker()(question);
  const { answer } = question;
  const said = answerText(question);
  const letter = question.options.find(option => option.letter && option.letter === answer?.choice);
  const words = own ?? said?.words;
  return (
    <QuestionRow
      question={question}
      bits={[
        ...(said
          ? [
              letter
                ? say('youChoseIt', { letter: answer?.choice ?? '', label: letter.label ?? '' })
                : say('youAnswered'),
            ]
          : waits),
        file && { text: say('attachedOpen'), tone: 'success' },
        said && missed && { text: say('otherNotSent'), tone: 'danger' },
        timeline && waiting && { text: say('waiting'), tone: 'his' },
        timeline ? step : asker,
        !timeline && dayTime(answer?.at ?? question.asked, work.at, say),
      ]}
      under={[timeline ? question.question !== question.title && question.question : step, words?.replace(/\s+/g, ' ')]}
      pop={{ kind: 'question', question, among }}
    />
  );
}

// His own words with an answer: exactly, when the panel itself has them; else as the agent noted them, under what he sent
// from here when that is something else, or not known yet to have gone out.
function OwnWords({ question }: { question: Question }) {
  const { colors, say } = useScreen();
  const own = useOwnWords()(question);
  const { given, reach, paused } = useReach()(question);
  const sent =
    !paused && (reach === 'otherwise' || isUnknown(reach))
      ? [given?.said, given?.words].flatMap(text => text ?? [])
      : [];
  const { answer, options } = question;
  const picked = options.some(({ letter }) => letter !== null && letter === answer?.choice);
  const noted = [picked ? undefined : answer?.choice, answerText(question)?.words];
  const texts = own ? [own] : [...new Set(noted.flatMap(text => text ?? []))];
  if (!texts.length && !sent.length) return null;
  // Your answer is what the section over it is called.
  const said = (title: Word, lines: string[]) =>
    lines.length > 0 && (
      <>
        {title !== 'yourAnswer' && (
          <Words as="small" tone="muted">
            {say(title)}
          </Words>
        )}
        {lines.map(text => (
          <Words key={text}>{text}</Words>
        ))}
      </>
    );
  return (
    <View
      style={{ backgroundColor: colors.surface1, borderRadius: 10, padding: 14, paddingVertical: 10, marginBottom: 8 }}
    >
      {given && said(headOf(given), sent)}
      <NotKnown reach={reach} />
      {given?.unsure && !paused && <Unsure given={given} />}
      {said(own ? 'youWrote' : 'youWroteNoted', texts)}
    </View>
  );
}

// The rows of the list it was opened from, a few more whenever he comes near their end. One that stopped waiting while he
// went through those that wait keeps its place among them.
function useAmong(question: Question, turn?: Turn, among?: AskedOf) {
  const [limit, setLimit] = useKept('limit', among?.limit ?? 20);
  const asked = useAskedOf({ ...among, limit }, !!among);
  const rows = (among && asked?.rows) || [];
  const at = rows.findIndex(row => row.key === question.key);
  const short = !!asked && at >= 0 && rows.length === limit && rows.length < asked.found && at >= rows.length - 2;
  useEffect(() => {
    if (short) setLimit(limit + 50);
  });
  if (!among) return turn && besideOf(turn.rows, turn.at, asPop);
  return besideOf(rows, at, (row): Pop => ({ kind: 'question', question: row, among }));
}

// A question of an agent as something he can go on from; none where nobody is recorded that asked it.
export function useSaidOf() {
  const { say, work } = useScreen();
  const ownOf = useOwnWords();
  return (question: Question): Said | undefined => {
    const { asked: at, by: agent, id, title } = question;
    if (!agent) return undefined;
    const said = answerText(question);
    return {
      ...{ kind: 'question', id, key: boxOf(question), agent, at, closed: isGone(work, question) },
      name: calledOf(work, agent, say) ?? say('anAgent'),
      said: question.question ?? title ?? id,
      answer: ownOf(question) ?? ([said?.picked, said?.words].filter(Boolean).join('。') || null),
    };
  };
}

// One he took away, by itself or with its piece of work: as he was asked it, and the way to put it back.
export function TakenView({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const foot = useAwayFoot(questionThing(question));
  const piece = everyUnit(work).find(({ id }) => id === pieceOf(work, question.board, question.ticket));
  const withIt = piece && say('awayWith', { name: nameOf(piece.row) });
  return (
    <PopView
      title={question.title ?? question.question ?? question.id}
      under={<Asking question={question} />}
      quiet={<QuestionQuiet question={question} when={ago(question.asked, work.at, say)} />}
      foot={{ act: foot?.act }}
    >
      <Words testID="work-taken" as="note" tone="soft" style={{ marginTop: 12 }}>
        {foot ? say('youTook', { time: foot.when }) : withIt}
      </Words>
      <Background question={question} />
      <FilesPart question={question} />
      {question.options.length > 0 && (
        <Section question name={say('couldChoose')}>
          <Options question={question} chosen={null} />
        </Section>
      )}
      <Holds question={question} />
    </PopView>
  );
}

const neverOut: Given['state'][] = ['closed', 'gone', 'failed'];
function replacementOf(given?: Given) {
  return given?.from && (given.state === 'sent' || given.state === 'gone') && !given.unsure ? given : undefined;
}
function Chosen({ question }: { question: Question }) {
  const { say } = useScreen();
  const { given, reach } = useReach()(question);
  const { answer } = question;
  const replacement = replacementOf(given);
  const superseded = useSuperseded(question, given);
  return (
    <>
      <OwnWords question={question} />
      {replacement?.state !== 'gone' && (
        <Unsent question={question} held={given && neverOut.includes(given.state) ? given : undefined} />
      )}
      {replacement && reach === 'otherwise' && (
        <Words tone="soft" as="note">
          {say('boardStill', { answer: answer?.choice ?? answer?.words ?? '' })}
        </Words>
      )}
      <Options
        question={question}
        chosen={replacement && !superseded ? replacement.choice : (answer?.choice ?? null)}
      />
    </>
  );
}
// A question that does not wait for him: as he was asked it, and what he answered, if anything.
export function AskedView({
  question,
  turn,
  among,
  change,
}: {
  change?: (prior: Prior) => void;
  question: Question;
  turn?: Turn;
  among?: AskedOf;
}) {
  const { open, say, work } = useScreen();
  const beside = useAmong(question, turn, among);
  const { given, paused } = useReach()(question);
  const gone = given?.from && given.state === 'gone' ? given : undefined;
  const shown = gone ? question.answer : (replacementOf(given) ?? question.answer);
  const { answer, by, title, id } = question;
  // The records may hold an answer that this read did not bring.
  const never = !answer && work.boards.questions.includes(question);
  const name = calledOf(work, by, say) ?? say('anAgent');
  const talk = useSaidOf()(question);
  const goOn = () => talk && open({ kind: 'talk', write: true, talk });
  return (
    <PopView
      title={title ?? question.question ?? id}
      under={<Asking question={question} />}
      quiet={
        <QuestionQuiet
          question={question}
          when={shown && say('youAnsweredAt', { time: dayTime(shown.at, work.at, say) })}
        />
      }
      foot={{
        unit: 'unitQuestion',
        beside,
        spread: true,
        act: by && !paused && (
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <IconButton
              act="ask"
              testID="work-go-on"
              word={say('goOnDoes', { name })}
              short={say('goOn')}
              onPress={goOn}
            />
            <ChangeButton question={question} change={change} />
          </View>
        ),
      }}
    >
      <Section question name={say('yourAnswer')}>
        {!answer && (
          <Words testID="work-waits-no-more" as="note" tone="muted" style={{ marginBottom: 8 }}>
            {say(never ? 'endedUnanswered' : 'waitsNoMore')}
          </Words>
        )}
        <Chosen question={question} />
      </Section>
      <QuestionTalk question={question} gone={gone}>
        {gone && <Nobody question={question} given={gone} text={say('nobody')} />}
      </QuestionTalk>
      <Background question={question} />
      <FilesPart question={question} />
    </PopView>
  );
}
