import { useEffect } from 'react';
import { View } from 'react-native';
import type { Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { useAskedOf } from './asked.tsx';
import { useOwnWords, useReach } from './answering.tsx';
import { Close, FootBar, PopView, besideOf } from './frame.tsx';
import { useFiles } from './files.tsx';
import { Grounds, StepFact } from './grounds.tsx';
import { answerText, clock } from './model.ts';
import { Options } from './options.tsx';
import { Words, useScreen, type AskedOf, type Pop } from './parts.tsx';
import { Row } from './rows.tsx';
import { useKept } from './stack.tsx';
import { useAsker, useWaitBit } from './waiting-list.tsx';
import { Unsent, Unsure, asPop, textOf } from './waiting.tsx';
import type { Turn } from './whose.ts';

// A question he was asked, in one line: what he answered, or how far his answer is. `numbered`: by its number too.
export function AskedRow({ question, among, numbered }: { question: Question; among?: AskedOf; numbered?: boolean }) {
  const { say } = useScreen();
  const own = useOwnWords()(question);
  const waits = useWaitBit()(question);
  const file = useFiles().openOf(question.key);
  const answer = answerText(question);
  const said = answer && (answer.picked || own || answer.words || '');
  return (
    <Row
      testID={`work-question-${question.id}`}
      title={question.title ?? question.question ?? question.id}
      bits={[
        numbered && question.id,
        file && { text: say('attachedOpen'), tone: 'success' },
        said === undefined ? waits : say('youSaid', { answer: said.split('\n')[0] }),
      ]}
      pop={{ kind: 'question', question, among }}
    />
  );
}

// His own words with an answer: exactly, when the panel itself has them; else as the agent noted them, under what he sent
// from here when that is something else.
function OwnWords({ question }: { question: Question }) {
  const { colors, say } = useScreen();
  const own = useOwnWords()(question);
  const { given, reach } = useReach()(question);
  const sent = reach === 'otherwise' ? [given?.said, given?.words].flatMap(text => text ?? []) : [];
  const { answer, options } = question;
  const picked = options.some(({ letter }) => letter !== null && letter === answer?.choice);
  const noted = [picked ? undefined : answer?.choice, answerText(question)?.words];
  const texts = own ? [own] : [...new Set(noted.flatMap(text => text ?? []))];
  if (!texts.length && !sent.length) return null;
  const said = (title: 'youSent' | 'youWrote' | 'youWroteNoted', lines: string[]) =>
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
    <View
      style={{ backgroundColor: colors.surface2, borderRadius: 10, padding: 14, paddingVertical: 12, marginBottom: 12 }}
    >
      {said('youSent', sent)}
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

const neverOut: Given['state'][] = ['closed', 'gone'];
// A question that does not wait for him: as he was asked it, and what he answered, if anything.
export function AskedView({ question, turn, among }: { question: Question; turn?: Turn; among?: AskedOf }) {
  const { say, work } = useScreen();
  const { given } = useReach()(question);
  const beside = useAmong(question, turn, among);
  const asker = useAsker()(question);
  const { answer, title, id } = question;
  // The records may hold an answer that this read did not bring.
  const never = !answer && work.boards.questions.includes(question);
  return (
    <PopView
      title={title ?? question.question ?? id}
      bits={[id, asker ?? say('askedByNobody'), answer && say('youAnsweredAt', { time: clock(answer.at) })]}
      foot={
        <FootBar unit="unitQuestion" beside={beside}>
          <Close />
        </FootBar>
      }
    >
      <OwnWords question={question} />
      {!answer && (
        <Words testID="work-waits-no-more" as="note" tone="muted" style={{ marginBottom: 8 }}>
          {say(never ? 'endedUnanswered' : 'waitsNoMore')}
        </Words>
      )}
      <Unsent question={question} held={given && neverOut.includes(given.state) ? given : undefined} />
      {textOf(question) !== '' && <Words tone="soft">{textOf(question)}</Words>}
      <Options question={question} chosen={answer?.choice ?? null} />
      <View style={{ height: 10 }} />
      <Grounds question={question} />
      <StepFact question={question} />
    </PopView>
  );
}
