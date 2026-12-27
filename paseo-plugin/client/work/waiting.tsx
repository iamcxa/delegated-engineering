import type { Question } from '../../shared/work.ts';
import { Earlier } from './earlier.tsx';
import { Close, FootBar, PopView, besideOf } from './frame.tsx';
import { Grounds, StepFact } from './grounds.tsx';
import { ago } from './model.ts';
import { Options } from './options.tsx';
import { Words, useScreen, type Pop } from './parts.tsx';
import { useAsker, useRound } from './waiting-list.tsx';
import { isGone, turnIn } from './whose.ts';

export const asPop = (question: Question): Pop => ({ kind: 'question', question });

export const textOf = ({ question, title }: Question) => (question && question !== title ? question : '');

// A question that waits for him, to read: one at a time, in the order of the list. He answers it in Progress.
export function WaitingView({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const turn = turnIn(useRound(), question.key);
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
        <FootBar unit="unitQuestion" beside={turn && besideOf(turn.rows, turn.at, asPop)} list={{ kind: 'asks' }}>
          <Close />
        </FootBar>
      }
    >
      {textOf(question) !== '' && <Words tone="soft">{textOf(question)}</Words>}
      <Options question={question} />
      {!gone && (
        <Words testID="work-answer-where" as="note" tone="warning" style={{ marginTop: 12, marginBottom: 10 }}>
          {say('answerWhere')}
        </Words>
      )}
      <Earlier question={question} />
      <Grounds question={question} />
      <StepFact question={question} />
    </PopView>
  );
}
