import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Icon } from '@getpaseo/plugin/client/ui';
import { Small, type Bit } from './rows.tsx';
import { Words, useScreen, type Tone } from './parts.tsx';
import { lasted, long } from './model.ts';
import { useLive } from './live.ts';
import { useWorkBox } from './work-box.tsx';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { PopView, besideOf } from './frame.tsx';
import { isOver, nameOf, pieceTitle, type Found } from './model.ts';
import { HeldBy } from './page-parts.tsx';
import { NeedPart } from './need.tsx';
import { useNeedIn, useShownState } from './needing.tsx';
import { stepAsPop } from './purpose.tsx';
import { signOf, useStepStands } from './stands.tsx';
import { TimelinePart } from './timeline.tsx';
import { Mild, Quiet } from './who.tsx';

// What an agent reported of how far a step is.
export const reportOf = ({ detail, percent }: Found['step']) =>
  percent !== null && [`${percent}%`, detail].filter(Boolean).join(' ');

function StepState({
  sign,
  state,
  running,
  words,
}: {
  sign: ReactNode;
  state: Parameters<typeof signOf>[0];
  running: boolean;
  words: Bit;
}) {
  const { colors, say } = useScreen();
  const tone: Tone = running || state === 'done' ? 'success' : 'plain';
  const borderColor =
    tone === 'success' ? colors.statusSuccess : state === 'stuck' ? colors.statusDanger : colors.foregroundMuted;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 5,
        borderRadius: 14,
        borderColor,
        borderWidth: 1,
        paddingHorizontal: 9,
        paddingVertical: 1,
      }}
    >
      {state === 'done' ? <Icon name="Check" size={14} color={borderColor} /> : sign}
      <View style={{ flexShrink: 1 }}>
        <Small bits={[running ? say('runningNow') : words]} as="note" tone={tone} />
      </View>
    </View>
  );
}

function stepDetails(step: Found['step'], at: string, say: ReturnType<typeof useScreen>['say'], more: Bit[]) {
  const over = isOver(step.state);
  const result = step.line.at(-1)?.notes.at(-1)?.text ?? step.note ?? step.news;
  const time = step.started && lasted(step.started, step.ended ?? at, say);
  const duration = time && say(over ? 'stageTook' : 'elapsedNow', { time });
  const estimate = step.estimate != null && say('stepEstimate', { time: long(step.estimate, say) });
  const timing = [duration, estimate].filter(Boolean).join(' · ');
  const reported = result && say('reported', { what: result });
  const details = more.filter(b => b !== result && b !== reported && b !== duration);

  return { timing, result: reported && more.includes(reported) ? reported : result, details };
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
  const running = shown === 'working' && live(step);
  const state = shown === 'waiting' && restIn([step]) ? 'resting' : shown;
  const sign = state === 'working' && !running ? null : signOf(state, 14);
  const { timing, result, details } = stepDetails(step, work.at, say, stands.more);
  return (
    <PopView
      title={nameOf(step)}
      quiet={
        <View style={{ gap: 8, marginTop: 8 }}>
          <StepState sign={sign} running={running} state={state} words={stands.state} />
          {result && <Words tone={state === 'stuck' ? 'danger' : 'plain'}>{result}</Words>}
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
            {timing && <Mild mark="clock" after={timing} />}
          </Quiet>
          <Small bits={[reportOf(step), ...details]} />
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
