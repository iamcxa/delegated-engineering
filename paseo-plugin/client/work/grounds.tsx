import { View } from 'react-native';
import type { Question, Work } from '../../shared/work.ts';
import { AttachedRow, attachedFiles } from './files.tsx';
import { backgroundOf, firstOf, nameOf, stepAt } from './model.ts';
import { Press, Words, faded, useScreen } from './parts.tsx';
import { Folded } from './rows.tsx';
import { useKept } from './stack.tsx';
import { isGone } from './whose.ts';
import { Meta, Way, Who } from './who.tsx';
import type { Say } from './words.ts';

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

// The question in full, where its title does not say it all. A command in it keeps its own look.
export const textOf = ({ question, title }: Question) => (question && question !== title ? question : '');
export function Asking({ question }: { question: Question }) {
  const { colors } = useScreen();
  const text = textOf(question).replace(/\n{3,}/g, '\n\n');
  if (!text) return null;
  const code = { fontFamily: 'monospace', backgroundColor: colors.surface1, borderRadius: 6 } as const;
  return (
    <View>
      {text.split(/\n*^(bash .+)$\n*/m).map((part, at) =>
        at % 2 ? (
          <Words
            key={part}
            as="small"
            tone="soft"
            style={{ ...code, padding: 6, paddingHorizontal: 8, marginVertical: 4 }}
          >
            {part}
          </Words>
        ) : (
          part && <Words key={part}>{part}</Words>
        ),
      )}
    </View>
  );
}

// Why he is asked: how it begins, and all of it when he wants it.
export function Background({ question }: { question: Question }) {
  const { colors, say } = useScreen();
  const [all, setAll] = useKept('background', false);
  const text = backgroundOf(question);
  if (!text) return null;
  const first = firstOf(text);
  const line = { textDecorationLine: 'underline', textDecorationColor: faded(colors.foregroundMuted, '66') } as const;
  return (
    <Words as="note" tone="muted">
      {all ? text : first}
      {first !== text && (
        <>
          {' '}
          <Press testID="work-background" open={all} onPress={() => setAll(!all)} hover="transparent">
            <Words as="note" tone="soft" style={line}>
              {say(all ? 'backgroundLess' : 'backgroundAll')}
            </Words>
          </Press>
        </>
      )}
    </Words>
  );
}

// What else a decision rests on, the same before he answers and after.
export function Grounds({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const files = attachedFiles(question).filter(({ file }) => !file.picture);
  const missing = [!backgroundOf(question) && say('background'), !question.files.length && say('files')];
  const without = missing.filter(Boolean).join(say('and'));
  return (
    <View style={{ marginTop: -4 }}>
      {question.waits && (
        <Folded label={say('whoWaits')} testID="work-holds">
          <Words as="note" tone="soft">
            {heldUp(work, question, say)}
          </Words>
        </Folded>
      )}
      {files.length > 0 && (
        <Folded testID="work-attached" label={say('seeFiles', { count: files.length })}>
          {files.map(row => (
            <AttachedRow key={row.key} question={question} attached={row} />
          ))}
        </Folded>
      )}
      {without !== '' && (
        <Words as="small" tone="muted" style={{ paddingVertical: 4 }}>
          {say('without', { what: without })}
        </Words>
      )}
    </View>
  );
}
