import { useLive } from './live.ts';
import { useNews } from './following.tsx';
import { View } from 'react-native';
import type { Purpose, Step } from '../../shared/work.ts';
import { Course, useWay, Since } from './course.tsx';
import { day, nameOf, stepTiming } from './model.ts';
import { useShownState } from './needing.tsx';
import { Words, useScreen } from './parts.tsx';
import { Row } from './rows.tsx';
import { signOf, useStepStands } from './stands.tsx';
import { useAsked } from './waiting-list.tsx';

export function Why({ why }: { why: NonNullable<Purpose['why']> }) {
  const { say } = useScreen();
  return (
    <Words>
      {say('quotedReason', { why: why.why.replace(/^「(.*)」$/su, '$1') })}
      <Words as="small" tone="muted">
        {` ${why.said ? say('said', { date: day(why.said) }) : say('saidUndated')}`}
      </Words>
    </Words>
  );
}

export const stepAsPop = (board: string, { id }: Step) => ({ kind: 'step', board, id }) as const;
function useStepBits(board: string, step: Step) {
  const { say, work } = useScreen();
  const { asks } = useAsked();
  const stands = useStepStands()(board, step);
  const questions = step.questions
    .filter(key => asks.has(key))
    .map(key => work.boards.questions.find(q => q.key === key)?.id)
    .filter(Boolean);
  const count = step.outputs.length;
  const timing = stepTiming(step, work.at, say);
  const waiting = questions.length && step.state === 'waiting';
  return [
    useNews(board, undefined, step.id),
    !waiting && step.state !== 'stuck' && stands.state,
    step.state === 'stuck' ? { text: timing, tone: 'danger' as const } : timing,
    !!questions.length && { text: `${questions.join('、')} ${say('waiting')}`, tone: 'his' as const },
    count > 0 && say('outputCount', { count }),
  ];
}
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
      bits={useStepBits(board, step)}
      sign={resting ? signOf('resting') : !settled && (state !== 'working' || live(step)) && signOf(state)}
      pop={stepAsPop(board, step)}
    />
  );
}

export function CoursePart({ purpose }: { purpose: Purpose }) {
  const { board, id, steps } = purpose;
  const way = useWay(board, id, steps);
  return (
    <View testID="work-course" style={{ marginVertical: 6 }}>
      <Course way={way} steps={steps} board={board} id={id} />
      <Since count={way.fresh} />
    </View>
  );
}
