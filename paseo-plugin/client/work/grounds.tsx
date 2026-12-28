import type { Question, Work } from '../../shared/work.ts';
import { FileRow, attachedFiles } from './files.tsx';
import { askedName, backgroundOf, nameOf, stepAt } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { Fact, Folded } from './rows.tsx';
import { isGone } from './whose.ts';
import { Meta, Way, Who } from './who.tsx';
import type { Say } from './words.ts';

const isLong = (text: string) => text.length > 60 || text.includes('\n');
// Short, it stands there; long, its name does and a press shows it.
function Told({ word, fold, text }: { word: string; fold: string; text: string }) {
  if (!isLong(text)) return <Fact label={word}>{text}</Fact>;
  return (
    <Folded label={fold} testID={`work-told-${word}`}>
      <Words as="note" tone="soft">
        {text}
      </Words>
    </Folded>
  );
}

const stepIn = (work: Work, { board, ticket }: Question) => stepAt(work, board, ticket)?.step;
// What waits for his answer, as recorded.
function heldUp(work: Work, question: Question, say: Say) {
  const { holds, big, ticket_title } = question;
  const step = stepIn(work, question);
  const alone = say('onlyThisStep', { name: step ? nameOf(step) : (ticket_title ?? say('noStepNamed')) });
  const steps = holds?.length ? holds.map(({ title }) => (holds.length > 1 ? `・${title}` : title)).join('\n') : alone;
  return [holds ? steps : say('holdsUnknown'), big && say('bigFor', { why: big })].filter(Boolean).join('\n');
}

// The step a question belongs to, and the way to it; an earlier run of the board may have held it.
function OfStep({ question }: { question: Question }) {
  const { open, say, work } = useScreen();
  const step = stepIn(work, question);
  const { board, ticket, ticket_title: title } = question;
  if (step) {
    const go = () => open({ kind: 'step', board, id: step.id });
    return <Way testID={`work-of-step-${step.id}`} to="right" text={`${step.id} ${nameOf(step)}`} onPress={go} />;
  }
  const earlier = title && !ticket ? `${title}　${say('earlierRun')}` : title;
  return (
    <Words as="note" tone="muted" style={{ flexShrink: 1 }}>
      {earlier || say('noStepNamed')}
    </Words>
  );
}

// Who asked, how long ago or when he answered (`when`), and the step it belongs to.
export function QuestionMeta({ question, when }: { question: Question; when?: string | false | null }) {
  const { say, work } = useScreen();
  const { by } = question;
  const gone = say(by ? 'askedGone' : 'askedByNobody');
  return (
    <Meta>
      {isGone(work, question) ? (
        <Words as="note" tone="muted">
          {gone}
        </Words>
      ) : (
        <Who by={by} gone={gone} />
      )}
      {when && (
        <Words as="note" tone="muted">
          {when}
        </Words>
      )}
      <OfStep question={question} />
    </Meta>
  );
}

// What a decision rests on, the same before he answers and after.
export function Grounds({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const background = backgroundOf(question);
  const files = attachedFiles(question);
  const missing = [!background && say('background'), !files.length && say('files')].filter(Boolean);
  return (
    <>
      {question.waits && <Told word={say('waitsWhat')} fold={say('whoWaits')} text={heldUp(work, question, say)} />}
      {background !== '' && <Told word={say('background')} fold={say('seeBackground')} text={background} />}
      {files.length > 0 && (
        <Folded testID="work-attached" label={say('seeFiles', { count: files.length })} open={!question.waits}>
          {files.map(({ file, key }) => (
            <FileRow
              key={key}
              testID={`work-file-${key}`}
              place={file}
              name={file.label ?? file.path ?? file.url ?? ''}
              about={askedName(question)}
              from={question.key}
            />
          ))}
        </Folded>
      )}
      {missing.length > 0 && (
        <Words as="note" tone="muted" style={{ paddingVertical: 7 }}>
          {say('without', { what: missing.join(say('and')) })}
        </Words>
      )}
    </>
  );
}
