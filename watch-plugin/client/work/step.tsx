import { View } from 'react-native';
import { Small } from './rows.tsx';
import { Words } from './parts.tsx';
import { lasted, long } from './model.ts';
import { useLive } from './live.ts';
import { useWorkBox } from './work-box.tsx';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { PopView, besideOf } from './frame.tsx';
import { isOver, nameOf, pieceTitle, type Found } from './model.ts';
import { HeldBy } from './page-parts.tsx';
import { NeedPart } from './need.tsx';
import { useNeedIn, useShownState } from './needing.tsx';
import { useScreen } from './parts.tsx';
import { stepAsPop } from './purpose.tsx';
import { signOf, useStepStands } from './stands.tsx';
import { TimelinePart } from './timeline.tsx';
import { Mild, Quiet } from './who.tsx';

// What an agent reported of how far a step is.
export const reportOf = ({ detail, percent }: Found['step']) =>
  percent !== null && [`${percent}%`, detail].filter(Boolean).join(' ');

function timeOfStep(step: Found['step'], at: string, say: ReturnType<typeof useScreen>['say']) {
  return step.started && lasted(step.started, step.ended ?? at, say);
}
function resultOf(step: Found['step']) {
  return step.note ?? step.line.at(-1)?.notes.at(-1)?.text ?? step.news;
}

// All that is known of one step of a piece of work.
export function StepView({ found }: { found: Found }) {
  const { open, phone, say, work } = useScreen();
  const { step, at } = found;
  const { row } = at;
  const { restIn, halted, rowsOf } = useAsked();
  const waits = rowsOf([step]);
  const stands = useStepStands()(row.board, step);
  const live = useLive();
  const needIn = useNeedIn();
  const shown = useShownState(halted)(row.board, step);
  const unit = 'steps' in row ? ({ kind: 'purpose', id: at.id, row, state: step.state } as const) : undefined;
  const ask = useWorkBox(row, step);
  if (!unit) return null;
  const name = pieceTitle(row);
  const inNeed = needIn({ unit, steps: [step] });
  const index = unit.row.steps.findIndex(({ id }) => id === step.id);
  const over = isOver(step.state);
  const result = resultOf(step);
  const state = shown === 'waiting' && restIn([step]) ? 'resting' : shown;
  const sign = state === 'working' && !live(step) ? null : signOf(state, 14);
  const time = timeOfStep(step, work.at, say);
  return (
    <PopView
      title={nameOf(step)}
      quiet={
        <View style={{ gap: 8, marginTop: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {sign}
            <Small bits={[live(step) ? say('runningNow') : stands.state, reportOf(step)]} as="note" tone="plain" />
          </View>
          {result && <Words>{result}</Words>}
          <Quiet wrap>
            <HeldBy by={step.by} />
            <Mild
              mark="step"
              before={phone ? undefined : `${say('ofWhole')}\u00a0`}
              name={name}
              go={{
                ...{ testID: 'work-whole', hint: say('openNamed', { name }) },
                press: () => open({ kind: 'work', id: at.id }),
              }}
              style={{ flexShrink: 9, minWidth: phone ? 64 : 104 }}
            />
          </Quiet>
          <Small
            bits={[
              time && say(over ? 'stageTook' : 'elapsedNow', { time }),
              step.estimate != null && say('stepEstimate', { time: long(step.estimate, say) }),
              ...stands.more.filter(b => b !== result && b !== (over && time && say('stageTook', { time }))),
            ]}
          />
        </View>
      }
      above={ask.above}
      foot={{
        act: ask.act,
        unit: 'unitStep',
        beside: besideOf(unit.row.steps, index, entry => stepAsPop(row.board, entry)),
      }}
    >
      {inNeed && <NeedPart inNeed={inNeed} />}
      <AskBlock questions={waits} />

      <TimelinePart place={{ kind: 'work', unit }} step={step} />
    </PopView>
  );
}
