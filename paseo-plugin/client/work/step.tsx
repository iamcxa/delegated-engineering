import { View } from 'react-native';
import type { Step, Work } from '../../shared/work.ts';
import { Button } from './writing.tsx';
import { FootBar, PopView, besideOf } from './frame.tsx';
import { ActivityRow, OutputRow } from './lists.tsx';
import {
  clock,
  isOver,
  lasted,
  lately,
  long,
  nameOf,
  sameDay,
  stageName,
  stagesOf,
  timeOf,
  whoOf,
  type Found,
} from './model.ts';
import { Words, his, useScreen } from './parts.tsx';
import { useMover } from './progress.tsx';
import { stepAsPop, useStepBits } from './purpose.tsx';
import { AskedRow } from './question.tsx';
import { Fact, Group } from './rows.tsx';
import { inTurn, type Row } from './view.ts';
import type { Say, Word } from './words.ts';

function Timeline({ step }: { step: Step }) {
  const { colors, say, work, chinese } = useScreen();
  const over = isOver(step.state);
  const known = { not_started: 'todo', working: 'working', blocked: 'stuck', done: 'done', skipped: 'done' } as const;
  const named = (stage: string) => (stage in known ? say(known[stage as 'done']) : stageName(stage, chinese));
  const rows = step.line.map((entry, index) => ({ ...entry, next: step.line[index + 1]?.at }));
  return rows.reverse().map((entry, index) => (
    <View key={entry.at + entry.stage} style={{ flexDirection: 'row', gap: 12 }}>
      <View aria-hidden style={{ width: 10, alignItems: 'center' }}>
        <View
          style={{
            width: 9,
            height: 9,
            marginTop: 6,
            borderRadius: 5,
            backgroundColor: index ? colors.foregroundMuted : over ? colors.statusSuccess : his.fill,
          }}
        />
        {index < rows.length - 1 && (
          <View style={{ flex: 1, width: 1, marginTop: 4, backgroundColor: colors.border }} />
        )}
      </View>
      <View style={{ flex: 1, paddingBottom: 13 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Words bold style={{ flex: 1 }}>
            {named(entry.stage)}
          </Words>
          <Words as="small" tone="muted" style={{ lineHeight: 21 }}>
            {clock(entry.at)}
            {!index && over ? '' : ` · ${lasted(entry.at, entry.next ?? work.at, say)}`}
          </Words>
        </View>
        {entry.notes.map(note => (
          <View key={note.at + note.text} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 14 }}>
            <Words as="note" tone="soft" style={{ flex: 1, minWidth: 0 }}>
              {note.text}
            </Words>
            <Words as="small" tone="muted" style={{ lineHeight: 20, fontVariant: ['tabular-nums'] }}>
              {clock(note.at) !== clock(entry.at) && (sameDay(note.at, entry.at) ? timeOf(note.at) : clock(note.at))}
            </Words>
          </View>
        ))}
      </View>
    </View>
  ));
}

function took({ started, ended, estimate, state }: Step, work: Work, say: Say) {
  const guess = estimate ? say('estimated', { estimate: long(estimate, say) }) : undefined;
  const used =
    started && say(isOver(state) ? 'tookAll' : 'tookSoFar', { used: lasted(started, ended ?? work.at, say) });
  return [used ?? say('noTime'), guess].filter(Boolean).join('，');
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
function Facts({ found: { step, at } }: { found: Found }) {
  const { chinese, say, work } = useScreen();
  const mover = useMover();
  const flow = useFlow(step);
  const { detail, line, note, percent, stage, state, waits_for } = step;
  const facts: [Word, string | null | false | undefined][] = [
    ['stuck', state === 'stuck' && mover(step)],
    ['nowDoing', state === 'working' && stage && lately(at.row, stageName(stage, chinese), say)],
    ['waitsWhat', (state === 'queued' || state === 'todo') && waits_for],
    ['reported', percent !== null && [`${percent}%`, detail].filter(Boolean).join('　')],
    ['note', !line.some(entry => entry.notes.some(({ text }) => text === note)) && note],
    ['flow', flow],
    ['who', whoOf(work, step.by) ?? say('notWritten')],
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
      <Facts found={found} />
      {step.line.length > 0 && (
        <Group text={say('line')}>
          <Timeline step={step} />
        </Group>
      )}
      {questions.length > 0 && (
        <Group text={say('askedCount', { count: questions.length })}>
          {questions.map(row => (
            <AskedRow key={row.key} question={row} numbered />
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
  const { open, say } = useScreen();
  const { step, at } = found;
  const purpose = 'steps' in at.row ? at.row : undefined;
  const bitsOf = useStepBits();
  const steps = purpose ? inTurn(purpose.steps) : [];
  const beside = besideOf(
    steps,
    steps.findIndex(row => row.id === step.id),
    row => stepAsPop(at.row.board, row),
  );
  return (
    <PopView
      title={nameOf(step)}
      bits={[step.id, purpose ? bitsOf(step, purpose)[0] : say(step.state), say('from', { time: clock(step.since) })]}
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
