import { useEffect } from 'react';
import { View } from 'react-native';
import { boxOf, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAskedOf } from './asked.tsx';
import { useOwnWords, useReach } from './answering.tsx';
import { PopView, besideOf } from './frame.tsx';
import { useFiles } from './files.tsx';
import { Asking, Background, Grounds, QuestionMeta } from './grounds.tsx';
import { answerText, clock, whoOf } from './model.ts';
import { Options } from './options.tsx';
import { Words, useScreen, type AskedOf, type Pop } from './parts.tsx';
import { Pictures } from './pictures.tsx';
import { headOf, isUnknown } from './reach.ts';
import { QuestionRow } from './rows.tsx';
import { useKept } from './stack.tsx';
import { useAsker, useMissedBit, useWaitBit } from './waiting-list.tsx';
import { NotKnown, Unsent, Unsure, asPop } from './waiting.tsx';
import { isGone, type Turn } from './whose.ts';
import type { Word } from './words.ts';

// A question he was asked, in one line: what he answered, or how far his answer is; and who asked, when another of
// these `rows` has its number.
export function AskedRow({ question, among, rows = [] }: { question: Question; among?: AskedOf; rows?: Question[] }) {
  const { say } = useScreen();
  const own = useOwnWords()(question);
  const waits = useWaitBit()(question);
  const missed = useMissedBit()(question);
  const file = useFiles().openOf(question.key);
  const asker = useAsker()(question) ?? say('askedByNobody');
  const twice = rows.some(({ id, key }) => id === question.id && key !== question.key);
  const answer = answerText(question);
  const said = answer && (answer.picked || own || answer.words || '');
  return (
    <QuestionRow
      question={question}
      bits={[
        twice && asker,
        file && { text: say('attachedOpen'), tone: 'success' },
        said !== undefined && missed && { text: say('otherNotSent'), tone: 'danger' },
        said === undefined ? waits : say('youSaid', { answer: said.split('\n')[0] }),
      ]}
      pop={{ kind: 'question', question, among }}
    />
  );
}

// His own words with an answer: exactly, when the panel itself has them; else as the agent noted them, under what he sent
// from here when that is something else, or not known yet to have gone out.
function OwnWords({ question }: { question: Question }) {
  const { colors, say } = useScreen();
  const own = useOwnWords()(question);
  const { given, reach } = useReach()(question);
  const sent = reach === 'otherwise' || isUnknown(reach) ? [given?.said, given?.words].flatMap(text => text ?? []) : [];
  const { answer, options } = question;
  const picked = options.some(({ letter }) => letter !== null && letter === answer?.choice);
  const noted = [picked ? undefined : answer?.choice, answerText(question)?.words];
  const texts = own ? [own] : [...new Set(noted.flatMap(text => text ?? []))];
  if (!texts.length && !sent.length) return null;
  const said = (title: Word, lines: string[]) =>
    lines.length > 0 && (
      <>
        <Words as="small" tone="muted">
          {say(title)}
        </Words>
        {lines.map(text => (
          <Words key={text}>{text}</Words>
        ))}
      </>
    );
  return (
    <View style={{ backgroundColor: colors.surface2, borderRadius: 10, padding: 14, paddingVertical: 10 }}>
      {given && said(headOf(given), sent)}
      <NotKnown reach={reach} />
      {given?.unsure && <Unsure given={given} />}
      {said(own ? 'youWrote' : 'youWroteNoted', texts)}
    </View>
  );
}

// The rows of the list it was opened from, a few more whenever he comes near their end. One that stopped waiting while he
// went through those that wait keeps its place among them.
function useAmong(question: Question, turn?: Turn, among?: AskedOf) {
  const [limit, setLimit] = useKept('limit', 20);
  const asked = useAskedOf({ ...among, limit }, !!among);
  const rows = (among && asked?.rows) || [];
  const at = rows.findIndex(row => row.key === question.key);
  const short = !!asked && rows.length < asked.found && at >= rows.length - 2;
  useEffect(() => {
    if (short) setLimit(limit + 50);
  });
  if (!among) return turn && besideOf(turn.rows, turn.at, asPop);
  return besideOf(rows, at, (row): Pop => ({ kind: 'question', question: row, among }));
}

const neverOut: Given['state'][] = ['closed', 'gone', 'failed'];
// A question that does not wait for him: as he was asked it, and what he answered, if anything.
export function AskedView({ question, turn, among }: { question: Question; turn?: Turn; among?: AskedOf }) {
  const { open, say, work } = useScreen();
  const own = useOwnWords()(question);
  const { given } = useReach()(question);
  const beside = useAmong(question, turn, among);
  const { answer, by, asked: at, title, id } = question;
  const said = answerText(question);
  // The records may hold an answer that this read did not bring.
  const never = !answer && work.boards.questions.includes(question);
  const name = whoOf(work, by) ?? say('anAgent');
  const goOn = () =>
    by &&
    open({
      kind: 'talk',
      write: true,
      talk: {
        ...({ kind: 'question', id, key: boxOf(question), agent: by, at, closed: isGone(work, question) } as const),
        name,
        said: question.question ?? title ?? id,
        answer: own ?? ([said?.picked, said?.words].filter(Boolean).join('。') || null),
      },
    });
  return (
    <PopView
      spaced
      title={title ?? question.question ?? id}
      meta={<QuestionMeta question={question} when={answer && say('youAnsweredAt', { time: clock(answer.at) })} />}
      foot={{
        unit: 'unitQuestion',
        beside,
        act: by && (
          <IconButton
            act="ask"
            testID="work-go-on"
            word={say('goOnDoes', { name })}
            short={say('goOn')}
            onPress={goOn}
          />
        ),
      }}
    >
      <OwnWords question={question} />
      {!answer && (
        <Words testID="work-waits-no-more" as="note" tone="muted">
          {say(never ? 'endedUnanswered' : 'waitsNoMore')}
        </Words>
      )}
      <Unsent question={question} held={given && neverOut.includes(given.state) ? given : undefined} />
      <Asking question={question} />
      <Pictures question={question} />
      <Background question={question} />
      <Options question={question} chosen={answer?.choice ?? null} />
      <Grounds question={question} />
    </PopView>
  );
}
