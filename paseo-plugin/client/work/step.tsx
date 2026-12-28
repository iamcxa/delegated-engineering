import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { Step, Work } from '../../shared/work.ts';
import { Button } from './writing.tsx';
import { FootBar, PopView, besideOf } from './frame.tsx';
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
import { Words, useScreen, type Tone } from './parts.tsx';
import { useMover } from './progress.tsx';
import { Moment, Pulse } from './pulse.tsx';
import { stepAsPop, useStepBits } from './purpose.tsx';
import { AskedRow } from './question.tsx';
import { Fact, Group } from './rows.tsx';
import { inTurn, type Row } from './view.ts';
import { Who } from './who.tsx';
import type { Say, Word } from './words.ts';

// What stands at the time of an entry: how long ago it began and how long it took; of the newest, how it stands now.
function EntryTime({ at, next, step }: { at: string; next?: string; step?: Step }) {
  const { old, say, work } = useScreen();
  const { state, state_since: since } = step ?? {};
  if (state === 'queued' || state === 'todo') return null;
  const time = since && ago(since, work.at, say);
  const now: Partial<Record<Step['state'], [Word, Tone]>> = {
    ...(!old && { working: ['soFar', 'plain'] }),
    stuck: ['stuckFor', 'danger'],
    waiting: ['waited', 'warning'],
  };
  const [word, tone] = (state && now[state]) ?? [];
  const told = word && say(word, { time: (state === 'working' ? lasted(at, work.at, say) : time) ?? '' });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 6, maxWidth: '55%' }}>
      <Moment at={at} />
      {(told || next) && (
        <Words as="small" tone={tone ?? 'muted'} style={{ lineHeight: 21 }}>
          {told ?? say('stageTook', { time: lasted(at, next ?? at, say) })}
        </Words>
      )}
    </View>
  );
}

function Timeline({ step }: { step: Step }) {
  const { colors, say, chinese } = useScreen();
  const known = { not_started: 'todo', working: 'working', blocked: 'stuck', done: 'done', skipped: 'done' } as const;
  const named = (stage: string) => (stage in known ? say(known[stage as 'done']) : stageName(stage, chinese));
  // What never began took no time.
  const began = !!(step.started ?? (step.state !== 'skipped' && step.ended));
  const rows = step.line.map((entry, index) => ({ ...entry, next: began ? step.line[index + 1]?.at : undefined }));
  return rows.reverse().map((entry, index) => (
    <View key={entry.at + entry.stage} style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 14, paddingTop: 4, alignItems: 'center' }}>
        <Pulse state={index ? 'skipped' : step.state} size={14} />
        {index < rows.length - 1 && (
          <View style={{ flex: 1, width: 1, marginTop: 4, backgroundColor: colors.border }} />
        )}
      </View>
      <View style={{ flex: 1, paddingBottom: 13 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Words bold style={{ flex: 1 }}>
            {named(entry.stage)}
          </Words>
          <EntryTime at={entry.at} next={entry.next} step={index ? undefined : step} />
        </View>
        {entry.notes.map(note => (
          <View key={note.at + note.text} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 14 }}>
            <Words as="note" tone="soft" style={{ flex: 1, minWidth: 0 }}>
              {note.text}
            </Words>
            {clock(note.at) !== clock(entry.at) && <Moment at={note.at} />}
          </View>
        ))}
      </View>
    </View>
  ));
}

function took({ started, ended, estimate, state }: Step, work: Work, say: Say) {
  const guess = estimate ? say('estimated', { estimate: long(estimate, say) }) : undefined;
  const used =
    started &&
    state !== 'unfinished' &&
    say(isOver(state) ? 'tookAll' : 'tookSoFar', { used: lasted(started, ended ?? work.at, say) });
  const none = ['queued', 'todo', 'unfinished'].includes(state) ? undefined : say('noTime');
  return [used ?? none, guess].filter(Boolean).join('，');
}

// Where the step's card is among the stages of its workflow.
function useFlow({ card, stage_of_card: at }: Step) {
  const { chinese, work } = useScreen();
  if (!at) return undefined;
  const stages = stagesOf(work, card);
  const here = stages.indexOf(at);
  if (here < 0) return stageName(at, chinese);
  return stages.map((stage, index) => `${stageName(stage, chinese)}${index < here ? ' ✓' : ''}`).join(' › ');
}

// What is known of a step, one line for each; what is not known leaves none.
function Facts({ step }: { step: Step }) {
  const { chinese, say, work } = useScreen();
  const mover = useMover();
  const flow = useFlow(step);
  const { detail, line, note, percent, stage, state, waits_for } = step;
  const doing = stage ? stageName(stage, chinese) : undefined;
  const facts: [Word, ReactNode][] = [
    ['stuck', state === 'stuck' && mover(step)],
    ['nowDoing', state === 'working' ? doing : ['announced', 'paused'].includes(state) && lastDoing(doing, say)],
    ['waitsWhat', ['queued', 'todo', 'paused'].includes(state) && waits_for],
    ['reported', percent !== null && [`${percent}%`, detail].filter(Boolean).join('　')],
    ['note', !line.some(entry => entry.notes.some(({ text }) => text === note)) && note],
    ['flow', flow],
    ['who', <Who key="who" by={step.by} gone={say(step.by ? 'moverGone' : 'notWritten')} />],
    ['took', took(step, work, say)],
  ];
  return facts.map(
    ([word, text]) =>
      text && (
        <Fact key={word} label={say(word)}>
          {text}
        </Fact>
      ),
  );
}

// All that is known of one step, as its pop-up and that of a piece of work without other steps show it.
export function StepBody({ found }: { found: Found }) {
  const { say, work } = useScreen();
  const { step, at } = found;
  const { board } = at.row;
  const questions = work.boards.questions
    .filter(row => step.questions.includes(row.key))
    .sort((a, b) => Date.parse(b.asked) - Date.parse(a.asked));
  const made = <Kept,>(rows: Kept[]): Row<Kept>[] => rows.map(row => ({ row, board, of: at.id }));
  const missing: Word[] = [
    !step.line.length && ('lineNone' as const),
    !questions.length && ('questionsNone' as const),
    !step.activity.length && ('activityNone' as const),
    !step.outputs.length && ('outputsNone' as const),
  ].filter(word => word !== false);
  return (
    <>
      <Facts step={step} />
      {step.line.length > 0 && (
        <Group text={say('line')}>
          <Timeline step={step} />
        </Group>
      )}
      {questions.length > 0 && (
        <Group text={say('askedCount', { count: questions.length })}>
          {questions.map(row => (
            <AskedRow key={row.key} question={row} />
          ))}
        </Group>
      )}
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
      <Words as="small" tone="muted" style={{ marginTop: 10 }}>
        {missing.map(word => say(word)).join(say('comma'))}
      </Words>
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
  const beside = besideOf(
    steps,
    steps.findIndex(row => row.id === step.id),
    row => stepAsPop(at.row.board, row),
  );
  return (
    <PopView
      title={nameOf(step)}
      bits={[step.id, ...bitsOf(step).slice(0, ['queued', 'paused'].includes(step.state) ? 2 : 1), begun]}
      foot={
        <FootBar unit="unitStep" beside={beside}>
          <Button testID="work-whole" label={say('seeWork')} onPress={() => open({ kind: 'work', id: at.id })} />
        </FootBar>
      }
    >
      <StepBody found={found} />
    </PopView>
  );
}
