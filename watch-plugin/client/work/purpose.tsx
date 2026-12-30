import { useLive } from './live.ts';
import { useNews } from './following.tsx';
import { View } from 'react-native';
import type { Purpose, Step } from '../../shared/work.ts';
import { Course, useWay } from './course.tsx';
import { counted, day, nameOf } from './model.ts';
import { useShownState } from './needing.tsx';
import { Words, useScreen } from './parts.tsx';
import { Row } from './rows.tsx';
import { asBits, signOf, useStepStands } from './stands.tsx';
import { useAsked } from './waiting-list.tsx';

export function Why({ why }: { why: NonNullable<Purpose['why']> }) {
  const { say } = useScreen();
  return (
    <Words as="note">
      {why.why}
      <Words as="note" tone="muted">
        {`　${why.said ? say('said', { date: day(why.said) }) : say('saidUndated')}`}
      </Words>
    </Words>
  );
}

export const stepAsPop = (board: string, { id }: Step) => ({ kind: 'step', board, id }) as const;
export function StepRow({ board, step, number }: { board: string; step: Step; number?: number }) {
  const { restIn, halted, isDropped, isTold, notedIn } = useAsked();
  const state = useShownState(halted)(board, step);
  const live = useLive();
  const resting = state === 'waiting' && !!restIn([step]);
  const settled = state === 'waiting' && (resting || isTold(step) || isDropped(step) || !!notedIn([step]));
  return (
    <Row
      testID={`work-step-${step.id}`}
      id={number ? String(number) : step.id}
      tone={state === 'needs' || (state === 'waiting' && !settled) ? 'his' : 'muted'}
      title={nameOf(step)}
      bits={[useNews(board, undefined, step.id), ...asBits(useStepStands()(board, step))]}
      sign={resting ? signOf('resting') : !settled && (state !== 'working' || live(step)) && signOf(state)}
      pop={stepAsPop(board, step)}
    />
  );
}

// The way of one piece of work, and in one line how many of its steps are done, at which one it is, and how far it came
// since he last looked. `onAll`: what shows all its steps, on the page that has them.
export function CoursePart({ purpose, onAll }: { purpose: Purpose; onAll?: () => void }) {
  const { say, wide } = useScreen();
  const { board, id, steps } = purpose;
  const { all, done } = counted(steps);
  const way = useWay(board, id, steps);
  const at = (['stuck', 'his', 'moving', 'idle', 'rest'] as const).flatMap(look =>
    way.rows.filter(row => row.look === look),
  )[0];
  return (
    <View testID="work-course" style={{ marginTop: 6, marginBottom: 6 }}>
      <Course way={way} steps={steps} board={board} id={id} onAll={onAll} />
      <View style={{ flexDirection: 'row', flexWrap: wide ? 'nowrap' : 'wrap', alignItems: 'center', columnGap: 12 }}>
        <Words testID="work-standing" as="note" tone="muted" lines={1} style={{ flexShrink: 1, flexGrow: 1 }}>
          <Words as="note" bold>
            {way.there ? say('arrived', { count: all }) : say('stepsOfDone', { all, done })}
          </Words>
          {at && `\u00a0\u00a0 ${say('nowAt', { name: `${at.step.id} ${nameOf(at.step)}` })}`}
        </Words>
        {way.fresh > 0 && (
          <Words testID="work-since" as="small" tone="success" style={{ flexShrink: 0 }}>
            {say('stepsSince', { count: way.fresh })}
          </Words>
        )}
      </View>
    </View>
  );
}
