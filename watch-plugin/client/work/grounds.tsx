import { useState } from 'react';
import { View } from 'react-native';
import type { Question, Work } from '../../shared/work.ts';
import { backgroundOf, clock, nameOf, pieceTitle, stepAt } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { Section } from './section.tsx';
import { withAddresses } from './addresses.tsx';
import { useKept } from './stack.tsx';
import { isGone } from './whose.ts';
import { Mild, Quiet, Who } from './who.tsx';

const stepIn = (work: Work, { board, ticket }: Question) => stepAt(work, board, ticket)?.step;

// The step something belongs to, and the way to it; an earlier run of the board may have held it.
export function OfStep({ board, ticket, title }: { board: string; ticket?: string | null; title?: string | null }) {
  const { open, phone, say, work } = useScreen();
  const found = stepAt(work, board, ticket);
  const step = found?.step;
  const room = { flexShrink: 9, minWidth: phone ? 64 : 104 };
  if (step) {
    const number = 'steps' in found.at.row ? String(found.at.row.steps.indexOf(step) + 1) : step.id;
    const name = `${number} ${nameOf(step)}`;
    const go = {
      ...{ testID: `work-of-step-${step.id}`, hint: say('openNamed', { name }) },
      press: () => open({ kind: 'step', board, id: step.id }),
    };
    const before = `${phone ? '' : say('ofStep')}${number}\u00a0`;
    return <Mild mark="step" before={before} name={nameOf(step)} go={go} style={room} />;
  }
  const earlier = title && !ticket ? `${title} · ${say('earlierRun')}` : title;
  return <Mild mark="step" name={earlier || say('noStepNamed')} style={earlier ? room : undefined} />;
}

// The signer of a board entry, its step and time. A question attachment has no separate signer.
export function EntryQuiet({
  board,
  ticket,
  at,
  by,
  as,
}: {
  board: string;
  ticket?: string | null;
  at: string;
  by?: string | null;
  as: 'handedInBy' | 'notedBy';
}) {
  const { say } = useScreen();
  return (
    <Quiet>
      {by !== undefined && <Who by={by} as={as} gone={say(by ? 'moverGone' : 'noSigner')} style={{ maxWidth: 262 }} />}
      <OfStep board={board} ticket={ticket} />
      <Mild mark="clock" after={clock(at)} style={{ flexShrink: 0 }} />
    </Quiet>
  );
}

// Who asked, the step it belongs to, and how long ago or when he answered (`when`).
export function QuestionQuiet({
  question,
  when,
  card,
}: {
  card?: boolean;
  question: Question;
  when?: string | false | null;
}) {
  const { say, work, conversation, open } = useScreen();
  const { board, by, ticket, ticket_title: title } = question;
  const whole = card ? undefined : stepAt(work, board, ticket)?.at;
  return (
    <Quiet wrap={!card}>
      {isGone(work, question) ? (
        <Mild mark="agent" name={say(by ? 'askedGone' : 'askedByNobody')} />
      ) : card && by === conversation ? (
        <Mild mark="agent" name={say('askedByName', { name: work.boards.agents[by ?? '']?.name ?? say('anAgent') })} />
      ) : (
        <Who by={by} as="askedByName" gone={say(by ? 'askedGone' : 'askedByNobody')} style={{ maxWidth: 262 }} />
      )}
      {whole?.whole ? (
        <Mild
          mark="step"
          before={`${say('ofWhole')}\u00a0`}
          name={pieceTitle(whole.row)}
          go={{
            testID: 'work-of-piece',
            hint: say('openNamed', { name: nameOf(whole.row) }),
            press: () => open({ kind: 'work', id: whole.id }),
          }}
          style={{ flexShrink: 1 }}
        />
      ) : (
        <OfStep board={board} ticket={ticket} title={title} />
      )}
      {when && <Mild mark="clock" after={when} style={{ flexShrink: 0 }} />}
    </Quiet>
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
    <View style={{ marginTop: 4 }}>
      {text.split(/\n*^(bash .+)$\n*/m).map((part, at) =>
        at % 2 ? (
          <Words
            key={part}
            as="small"
            tone="soft"
            style={{ ...code, padding: 6, paddingHorizontal: 8, marginVertical: 4 }}
          >
            {withAddresses(part)}
          </Words>
        ) : (
          part && (
            <Words as="note" key={part}>
              {withAddresses(part)}
            </Words>
          )
        ),
      )}
    </View>
  );
}

const line = 20;
// Why he is asked: its first two lines, and all of it when he wants it. What is no longer than that has nothing to unfold.
export function Background({ question }: { question: Question }) {
  const { say } = useScreen();
  const [all, setAll] = useKept('background', false);
  const [high, setHigh] = useState(0);
  const text = backgroundOf(question);
  if (!text) return null;
  const long = Math.round(high / line) > 2;
  const style = { lineHeight: line } as const;
  return (
    <Section
      stays
      testID="work-background"
      name={say('background')}
      folds={long ? { open: all, turn: setAll, more: say('allText') } : undefined}
    >
      <View
        aria-hidden
        pointerEvents="none"
        onLayout={({ nativeEvent }) => setHigh(nativeEvent.layout.height)}
        style={{ position: 'absolute', left: 0, right: 0, opacity: 0 }}
      >
        <Words as="note" style={style}>
          {text}
        </Words>
      </View>
      <Words testID="work-background-text" as="note" tone="soft" lines={all || !long ? undefined : 2} style={style}>
        {all || !long ? text : text.replace(/\n\s*\n/g, '\n')}
      </Words>
    </Section>
  );
}

// What waits for his answer, as recorded; nothing where the agent did not write it.
export function Holds({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const [open, setOpen] = useKept('holds', false);
  const { big, holds } = question;
  if (!question.waits || !(holds || big)) return null;
  const step = stepIn(work, question);
  const lines = [
    big,
    holds && holds.length > 0 && say('holdsThese'),
    ...(holds ?? []).map(({ title }) => `・${title}`),
    holds?.length === 0 && say('holdsAlone', { id: step?.id ?? '' }),
  ].filter(text => !!text);
  return (
    <Section name={say('ifUnanswered')} testID="work-holds" folds={{ open, turn: setOpen, more: say('openShort') }}>
      {open && (
        <Words as="note" tone="soft">
          {lines.join('\n')}
        </Words>
      )}
    </Section>
  );
}
