import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Step, Work } from '../../shared/work.ts';
import { PopView, besideOf } from './frame.tsx';
import { ActivityRow, OutputRow } from './lists.tsx';
import {
  ago,
  clock,
  isOver,
  lastDoing,
  lasted,
  long,
  nameOf,
  stageName,
  stagesOf,
  whenOf,
  type Found,
} from './model.ts';
import { Press, Words, faded, useScreen, type Tone } from './parts.tsx';
import { useMover } from './progress.tsx';
import { Moment, Pulse } from './pulse.tsx';
import { stepAsPop, useStepBits } from './purpose.tsx';
import { AskedRow } from './question.tsx';
import { AllLine, Fact, Group } from './rows.tsx';
import { useKept } from './stack.tsx';
import { inTurn, type Row } from './view.ts';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { Way, Who } from './who.tsx';
import type { Say, Word } from './words.ts';

// What stands at the time of an entry: how long ago it began and how long it took; of the newest, what holds it.
function EntryTime({ at, next, step }: { at: string; next?: string; step?: Step }) {
  const { say } = useScreen();
  if (step?.state === 'queued' || step?.state === 'todo') return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', maxWidth: '100%' }}>
      <Moment at={at} />
      {next && (
        <Words as="small" tone="muted">
          {` · ${say('stageTook', { time: lasted(at, next, say) })}`}
        </Words>
      )}
      {step && <Holds step={step} />}
    </View>
  );
}
// It waits for his answer, with the way to it; or it is stuck, and for how long.
function Holds({ step }: { step: Step }) {
  const { open, say, work } = useScreen();
  const { asks, isTold, notedIn } = useAsked();
  const { questions, state, state_since: since } = step;
  const waits = work.boards.questions.filter(({ key }) => questions.includes(key) && asks.has(key));
  const small = (text: string, tone: Tone) => (
    <Words as="small" tone={tone}>
      {text}
    </Words>
  );
  const dot = small(' · ', 'muted');
  if (state === 'stuck') {
    const time = since && ago(since, work.at, say);
    return (
      <>
        {dot}
        {small(time ? say('stuckFor', { time }) : say('stuck'), 'danger')}
      </>
    );
  }
  if (state !== 'waiting' || isTold(step)) return null;
  if (!waits.length) {
    const noted = notedIn([step]);
    return (
      <>
        {dot}
        {noted ? small(say(noted), 'muted') : small(say('waiting'), 'his')}
      </>
    );
  }
  return waits.map(question => (
    <Fragment key={question.key}>
      {dot}
      <Press
        testID={`work-line-${question.id}`}
        reach={10}
        onPress={() => open({ kind: 'question', question })}
        hover="transparent"
      >
        {small(say('waitsForAnswer', { id: question.id }), 'his')}
      </Press>
    </Fragment>
  ));
}

const few = 4;
function Timeline({ step }: { step: Step }) {
  const { colors, say, chinese } = useScreen();
  const { isTold, notedIn } = useAsked();
  const [all, setAll] = useKept('line', false);
  const known = { not_started: 'todo', working: 'working', blocked: 'stuck', done: 'done', skipped: 'done' } as const;
  const named = (stage: string) => (stage in known ? say(known[stage as 'done']) : stageName(stage, chinese));
  // What never began took no time.
  const began = !!(step.started ?? (step.state !== 'skipped' && step.ended));
  const rows = step.line
    .map((entry, index) => ({ ...entry, next: began ? step.line[index + 1]?.at : undefined }))
    .reverse();
  const shown = all ? rows : rows.slice(0, few);
  const mark = step.state === 'waiting' && (isTold(step) || notedIn([step])) ? 'skipped' : step.state;
  return (
    <>
      {shown.map((entry, index) => {
        const last = index === shown.length - 1;
        return (
          <View key={entry.at + entry.stage} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ width: 14, paddingTop: 4, alignItems: 'center' }}>
              <Pulse state={index ? 'skipped' : mark} size={14} />
              {!last && (
                <View
                  style={{ flex: 1, width: 1, marginTop: 4, backgroundColor: faded(colors.foregroundMuted, '66') }}
                />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : 16 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}>
                <Words bold style={{ flexShrink: 1 }}>
                  {named(entry.stage)}
                </Words>
                <EntryTime at={entry.at} next={entry.next} step={index ? undefined : step} />
              </View>
              {entry.notes.map(note => (
                <View
                  key={note.at + note.text}
                  style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 14, marginTop: 4 }}
                >
                  <Words as="note" tone="soft" style={{ flex: 1, minWidth: 0 }}>
                    {note.text}
                  </Words>
                  {clock(note.at) !== clock(entry.at) && <Moment at={note.at} />}
                </View>
              ))}
            </View>
          </View>
        );
      })}
      {rows.length > few && (
        <View style={{ marginTop: 8 }}>
          <AllLine
            testID="work-line-all"
            to={all ? 'up' : 'down'}
            text={all ? say('lineLess') : say('lineEarlier', { count: rows.length - few })}
            onPress={() => setAll(!all)}
          />
        </View>
      )}
    </>
  );
}

function took({ started, ended, estimate, state }: Step, work: Work, say: Say) {
  const guess = estimate ? say('estimated', { estimate: long(estimate, say) }) : undefined;
  const used =
    started &&
    state !== 'unfinished' &&
    say(isOver(state) ? 'tookAll' : 'tookSoFar', { used: lasted(started, ended ?? work.at, say) });
  const none = ['queued', 'todo', 'unfinished'].includes(state) ? undefined : say('noTime');
  return [used ?? none, guess].filter(Boolean).join(say('comma'));
}

// Where the step's card is among the stages of its workflow: those behind it, where it is, and what comes.
function Flow({ step: { card, stage_of_card: at } }: { step: Step }) {
  const { chinese, say, work } = useScreen();
  if (!at) return null;
  const stages = stagesOf(work, card);
  const here = stages.indexOf(at);
  const line = here < 0 ? [at] : stages;
  return (
    <Fact label={say('flow')}>
      <Words as="note">
        {line.map((stage, index) => (
          <Words key={stage} as="note" bold={index === here} tone={here >= 0 && index > here ? 'muted' : 'plain'}>
            {`${index ? ' › ' : ''}${stageName(stage, chinese)}${index < here ? ' ✓' : ''}`}
          </Words>
        ))}
      </Words>
    </Fact>
  );
}

export function Known({ children }: { children: ReactNode }) {
  return <View style={{ marginTop: 16 }}>{children}</View>;
}
// What is known of a step, one line for each; what is not known leaves none. `stands`: how it stands is said above.
export function Facts({ step, stands }: { step: Step; stands?: boolean }) {
  const { chinese, say, work } = useScreen();
  const mover = useMover();
  const { detail, line, note, percent, stage, state, waits_for } = step;
  const doing = stage ? stageName(stage, chinese) : undefined;
  const now = state === 'working' ? doing : ['announced', 'paused'].includes(state) && lastDoing(doing, say);
  const facts: [Word, string | false | null | undefined][] = [
    ['stuck', !stands && state === 'stuck' && mover(step)],
    ['nowDoing', !(stands && state === 'working') && now],
    ['waitsWhat', ['queued', 'todo', 'paused'].includes(state) && waits_for],
    ['reported', percent !== null && [`${percent}%`, detail].filter(Boolean).join('　')],
    ['note', !line.some(entry => entry.notes.some(({ text }) => text === note)) && note],
  ];
  return (
    <>
      {facts.map(
        ([word, text]) =>
          text && (
            <Fact key={word} label={say(word)}>
              {text}
            </Fact>
          ),
      )}
      <Flow step={step} />
      <Fact label={say('who')}>
        <Who side="right" by={step.by} gone={say(step.by ? 'moverGone' : 'notWritten')} />
      </Fact>
      <Fact label={say('took')}>{took(step, work, say)}</Fact>
    </>
  );
}

// What he was asked for these steps and has answered, or that waits no more; what waits stands on top.
function useAskedOf(steps: Step[]) {
  const { work } = useScreen();
  const { asks } = useAsked();
  const keys = new Set(steps.flatMap(step => step.questions));
  return work.boards.questions
    .filter(({ key }) => keys.has(key) && !asks.has(key))
    .sort((a, b) => Date.parse(b.asked) - Date.parse(a.asked));
}
export function AskedOf({ steps }: { steps: Step[] }) {
  const { say } = useScreen();
  const questions = useAskedOf(steps);
  if (!questions.length) return null;
  return (
    <Group text={say('askedCount', { count: questions.length })}>
      {questions.map(row => (
        <AskedRow key={row.key} question={row} />
      ))}
    </Group>
  );
}

// All that is known of one step, as its pop-up and that of a piece of work without other steps show it; `children`: its
// facts.
export function StepBody({ found, children }: { found: Found; children: ReactNode }) {
  const { say } = useScreen();
  const { step, at } = found;
  const { board } = at.row;
  const made = <Kept,>(rows: Kept[]): Row<Kept>[] => rows.map(row => ({ row, board, of: at.id }));
  const missing: Word[] = [
    !step.line.length && ('lineNone' as const),
    !step.questions.length && ('questionsNone' as const),
    !step.activity.length && ('activityNone' as const),
    !step.outputs.length && ('outputsNone' as const),
  ].filter(word => word !== false);
  return (
    <>
      {children}
      {step.line.length > 0 && (
        <Group text={say('line')}>
          <Timeline step={step} />
        </Group>
      )}
      <AskedOf steps={[step]} />
      {step.activity.length > 0 && (
        <Group text={say('activity')}>
          {made(step.activity).map(row => (
            <ActivityRow key={row.row.id} {...row} />
          ))}
        </Group>
      )}
      {step.outputs.length > 0 && (
        <Group text={say('outputs')}>
          {made(step.outputs).map(row => (
            <OutputRow key={row.row.id} {...row} />
          ))}
        </Group>
      )}
      {missing.length > 0 && (
        <Words as="small" tone="muted" style={{ marginTop: 28 }}>
          {missing.map(word => say(word)).join(say('comma'))}
        </Words>
      )}
    </>
  );
}

export function StepView({ found }: { found: Found }) {
  const { open, say, work } = useScreen();
  const { step, at } = found;
  const purpose = 'steps' in at.row ? at.row : undefined;
  const bitsOf = useStepBits();
  const begun = step.started && say('from', { time: whenOf(step.started, work.at, say) });
  const steps = purpose ? inTurn(purpose.steps) : [];
  const { asks } = useAsked();
  const waits = work.boards.questions.filter(({ key }) => step.questions.includes(key) && asks.has(key));
  const beside = besideOf(
    steps,
    steps.findIndex(row => row.id === step.id),
    row => stepAsPop(at.row.board, row),
  );
  return (
    <PopView
      title={nameOf(step)}
      bits={[step.id, ...bitsOf(step).slice(0, ['queued', 'paused'].includes(step.state) ? 2 : 1), begun]}
      foot={{
        unit: 'unitStep',
        beside,
        act: (
          <View style={{ flexShrink: 1, paddingHorizontal: 6 }}>
            <Way
              testID="work-whole"
              to="right"
              text={say('seeWork')}
              onPress={() => open({ kind: 'work', id: at.id })}
            />
          </View>
        ),
      }}
    >
      <AskBlock questions={waits} />
      <StepBody found={found}>
        <Known>
          <Facts step={step} />
        </Known>
      </StepBody>
    </PopView>
  );
}
