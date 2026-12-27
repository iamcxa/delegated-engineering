import type { Question, Work } from '../../shared/work.ts';
import { FileRow, attachedFiles } from './files.tsx';
import { backgroundOf, nameOf, stepAt } from './model.ts';
import { Press, Words, useScreen } from './parts.tsx';
import { Fact, Folded } from './rows.tsx';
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
export function StepFact({ question }: { question: Question }) {
  const { colors, open, say, work } = useScreen();
  const step = stepIn(work, question);
  const { board, ticket, ticket_title: title } = question;
  if (!step) {
    const earlier = title && !ticket ? `${title}　${say('earlierRun')}` : title;
    return <Fact label={say('step')}>{earlier || say('noStepNamed')}</Fact>;
  }
  return (
    <Press
      testID={`work-of-step-${step.id}`}
      onPress={() => open({ kind: 'step', board, id: step.id })}
      hover={colors.surface2}
      style={{ marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 8 }}
    >
      <Fact label={say('step')}>{[step.id, nameOf(step), '›'].join(' ')}</Fact>
    </Press>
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
      {!question.answer && <Told word={say('waitsWhat')} fold={say('whoWaits')} text={heldUp(work, question, say)} />}
      {background !== '' && <Told word={say('background')} fold={say('seeBackground')} text={background} />}
      {files.length > 0 && (
        <Folded testID="work-attached" label={say('seeFiles', { count: files.length })} open={!!question.answer}>
          {files.map(({ file, key }) => (
            <FileRow
              key={key}
              testID={`work-file-${key}`}
              place={file}
              name={file.label ?? file.path ?? file.url ?? ''}
              about={question.title ?? question.id}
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
