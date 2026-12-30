import { useWorkBox } from './work-box.tsx';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { PopView, besideOf } from './frame.tsx';
import { isOver, nameOf, type Found } from './model.ts';
import { HeldBy, NowPart, Took, WhyPart, useFlow } from './page-parts.tsx';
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

// All that is known of one step of a piece of work.
export function StepView({ found }: { found: Found }) {
  const { open, phone, say } = useScreen();
  const { step, at } = found;
  const { row } = at;
  const { restIn, halted, rowsOf } = useAsked();
  const waits = rowsOf([step]);
  const stands = useStepStands()(row.board, step);
  const flow = useFlow();
  const needIn = useNeedIn();
  const shown = useShownState(halted)(row.board, step);
  const unit = 'steps' in row ? ({ kind: 'purpose', id: at.id, row, state: step.state } as const) : undefined;
  const ask = useWorkBox(row, step);
  if (!unit) return null;
  const name = nameOf(row);
  const inNeed = needIn({ unit, steps: [step] });
  const index = unit.row.steps.findIndex(({ id }) => id === step.id);
  const over = isOver(step.state);
  return (
    <PopView
      title={nameOf(step)}
      quiet={
        <Quiet>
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
          <Took from={step.started} to={step.ended} over={over} />
        </Quiet>
      }
      above={ask.above}
      foot={{
        act: ask.act,
        unit: 'unitStep',
        beside: besideOf(unit.row.steps, index, entry => stepAsPop(row.board, entry)),
      }}
    >
      <NowPart
        stands={stands}
        sign={signOf(shown === 'waiting' && restIn([step]) ? 'resting' : shown, 14)}
        done={step.state === 'done'}
        more={[reportOf(step), flow(step)]}
      >
        {inNeed && <NeedPart inNeed={inNeed} />}
      </NowPart>
      <AskBlock questions={waits} />
      <WhyPart row={{ ...row, why: null }} />
      <TimelinePart place={{ kind: 'work', unit }} step={step} />
    </PopView>
  );
}
