import { useState } from 'react';
import { View } from 'react-native';
import type { Purpose, Step } from '../../shared/work.ts';
import { useNext } from './answering.tsx';
import { Course, useWay } from './course.tsx';
import { Card, Head } from './card.tsx';
import { PopView } from './frame.tsx';
import { ago, clock, counted, day, lasted, nameOf, stageName, underWay } from './model.ts';
import { Press, Words, useScreen, Arrow, type Tone } from './parts.tsx';
import { useIds, useMover } from './progress.tsx';
import { Pulse } from './pulse.tsx';
import { AllLine, Row, rowStyle, type Bit } from './rows.tsx';
import { useLeft } from './stack.tsx';
import { askedBy, firstOf, inTurn } from './view.ts';
import { useAsked } from './waiting-list.tsx';

export function Why({ why }: { why: Purpose['why'] }) {
  const { say } = useScreen();
  if (!why) {
    return (
      <Words as="note" tone="muted">
        {say('whyMissing')}
      </Words>
    );
  }
  return (
    <Words as="note">
      {why.why}
      <Words as="note" tone="muted">
        {`　${why.said ? say('said', { date: day(why.said) }) : say('saidUndated')}`}
      </Words>
    </Words>
  );
}

// The small line of a step: its state, and what goes with that.
export function useStepBits() {
  const { chinese, say, work } = useScreen();
  const { asks, isTold, notedIn } = useAsked();
  const [idsOf, mover, next] = [useIds(), useMover(), useNext()];
  const long = ({ state_since }: Step) => state_since && ago(state_since, work.at, say);
  const waits = (step: Step): Bit[] => {
    const asked = askedBy([step], asks);
    if (isTold(step)) return [say('youAnswered')];
    const noted = notedIn([step]);
    if (noted) return [say(noted)];
    const time = long(step);
    const text = asked.length ? say('waitsForAnswer', { id: idsOf(asked) }) : say('waiting');
    return [{ text, tone: 'his' }, time && say('waited', { time })];
  };
  const doing = ({ stage, note }: Step) => (stage ? stageName(stage, chinese) : (note ?? undefined));
  const over = ({ started, ended, outputs }: Step): Bit[] => [
    say('done'),
    started && ended && lasted(started, ended, say),
    outputs.length > 0 && say('outputCount', { count: outputs.length }),
  ];
  const ahead = ({ state, waits_for, waits_for_stuck }: Step): Bit[] => [
    waits_for ? say(state === 'paused' ? 'paused' : 'notYetBehind', { name: waits_for }) : say('todo'),
    waits_for_stuck && { text: say('thatIsStuck'), tone: 'danger' },
  ];
  return (step: Step): Bit[] => {
    const taken = next(step);
    if (taken) return [say('youAnswered'), say('nextIs', { name: taken })];
    return {
      waiting: () => waits(step),
      stuck: (): Bit[] => [{ text: say('stuckFor', { time: long(step) ?? '' }), tone: 'danger' }, mover(step)],
      working: () => [say('working'), doing(step)],
      announced: () => [say('announced', { time: clock(step.eta ?? step.updated) }), doing(step)],
      done: () => over(step),
      skipped: () => [say('skipped')],
      unfinished: () => [say('unfinished')],
      paused: () => ahead(step),
      queued: () => ahead(step),
      todo: () => ahead(step),
    }[step.state]();
  };
}

export const stepAsPop = (board: string, { id }: Step) => ({ kind: 'step', board, id }) as const;
// `told`: what holds it stands above the row already.
export function StepRow({ purpose, step, told }: { purpose: Purpose; step: Step; told?: boolean }) {
  const all = useStepBits()(step);
  const { state } = step;
  const { isTold, notedIn } = useAsked();
  const his = state === 'waiting' && !isTold(step) && !notedIn([step]);
  const isMarked = state === 'stuck' || state === 'working' || his;
  return (
    <Row
      testID={`work-step-${step.id}`}
      title={nameOf(step)}
      bits={told ? all.slice(0, 1) : all}
      sign={isMarked && <Pulse state={state} />}
      pop={stepAsPop(purpose.board, step)}
    />
  );
}

// In their order, as the blocks have it, and open at the one under way; coming back from one, at that one.
export function StepsView({ purpose }: { purpose: Purpose }) {
  const { say } = useScreen();
  const { steps } = purpose;
  const { all, done } = counted(steps);
  const left = useLeft();
  const [held] = useState(() => (left ? undefined : underWay(steps)[0]?.id));
  const [start, setStart] = useState<number>();
  const way = useWay(purpose.id, steps);
  const under = (
    <View>
      <Course still way={way} steps={steps} board={purpose.board} id={purpose.id} />
      <Standing way={way} />
    </View>
  );
  return (
    <PopView title={nameOf(purpose)} under={under} bits={[say('stepsOfDone', { all, done })]} start={start}>
      {steps.map(step => (
        <View
          key={step.id}
          onLayout={({ nativeEvent }) => {
            if (step.id === held) setStart(nativeEvent.layout.y);
          }}
        >
          <StepRow purpose={purpose} step={step} />
        </View>
      ))}
    </PopView>
  );
}

type Way = ReturnType<typeof useWay>;
// The step that holds the work, and how it stands there.
function useStanding() {
  const { say, work } = useScreen();
  const { asks, isTold, notedIn } = useAsked();
  const idsOf = useIds();
  // Nobody is at it, or nobody has said for a while whether one is.
  const rest = (step: Step) => {
    if (step.state === 'working') return say('working');
    if (step.state === 'announced') return say('announced', { time: clock(step.eta ?? step.updated) });
    return say(notedIn([step]) ?? (isTold(step) ? 'youAnswered' : 'stopped'));
  };
  const at = {
    stuck: ({ state_since, updated }: Step) => say('stuckFor', { time: ago(state_since ?? updated, work.at, say) }),
    his: (step: Step) => say('waitsForAnswer', { id: idsOf(askedBy([step], asks)) }),
    moving: (_: Step, count: number) => (count > 1 ? say('atWorkOf', { count }) : say('atWork')),
    rest,
  };
  const tones: Partial<Record<string, Tone>> = { stuck: 'danger', his: 'his' };
  return (rows: Way['rows']) => {
    const [row] = (['stuck', 'his', 'moving', 'rest'] as const).flatMap(look => rows.filter(row => row.look === look));
    if (!row) return { text: say(rows.some(({ look }) => look === 'done') ? 'idleNever' : 'todo') };
    const count = rows.filter(({ look }) => look === 'moving').length;
    return { step: row.step, tone: tones[row.look], text: at[row.look as 'moving'](row.step, count) };
  };
}
// What he has to know of it at once: how it stands and at which step, and how far it came since he last looked.
function Standing({ way: { rows, fresh, there } }: { way: Way }) {
  const { say, wide } = useScreen();
  const { step, tone, text } = { step: undefined, tone: undefined, ...useStanding()(rows) };
  return (
    <View style={{ flexDirection: 'row', flexWrap: wide ? 'nowrap' : 'wrap', alignItems: 'center', columnGap: 12 }}>
      <Words testID="work-standing" as="note" tone="muted" lines={1} style={{ flexShrink: 1, flexGrow: 1 }}>
        <Words as="note" tone={tone} bold>
          {there ? say('arrived', { count: rows.length }) : text}
        </Words>
        {step && `  ${step.id} ${nameOf(step)}`}
      </Words>
      {fresh > 0 && (
        <Words testID="work-since" as="small" tone="success" style={{ flexShrink: 0 }}>
          {say('stepsSince', { count: fresh })}
        </Words>
      )}
    </View>
  );
}

const few = 3;
// How far the one piece of work is that the page shows.
export function PurposeCard({ purpose, first }: { purpose: Purpose; first: boolean }) {
  const { colors, open, say } = useScreen();
  const { all, done } = counted(purpose.steps);
  const way = useWay(purpose.id, purpose.steps);
  const why = purpose.why?.why;
  const steps = inTurn(purpose.steps);
  return (
    <Card testID="work-progress" first={first}>
      <Head name={say('progress')} counts={[[`${done}/${all}`, say('stepsDone')]]} large={first} />
      <Words testID="work-title" bold style={{ marginTop: 4 }}>
        {nameOf(purpose)}
      </Words>
      <Course way={way} steps={purpose.steps} board={purpose.board} id={purpose.id} />
      <Standing way={way} />
      <Press
        testID="work-why"
        onPress={() => open({ kind: 'work', id: purpose.id })}
        hover={colors.surface2}
        style={{ ...rowStyle, alignItems: 'center', paddingVertical: 4, marginTop: 6, marginBottom: 4 }}
      >
        <Words as="small" tone="muted" lines={1} style={{ flex: 1 }}>
          {why ? say('serves', { name: why }) : say('whyNone')}
        </Words>
        <Arrow to="right" style={{ height: 18 }} />
      </Press>
      {firstOf(steps, few, step => step.state === 'working').map(step => (
        <StepRow key={step.id} purpose={purpose} step={step} />
      ))}
      {steps.length > few && (
        <AllLine
          testID="work-steps-all"
          text={say('stepsAll', { count: steps.length })}
          pop={{ kind: 'steps', id: purpose.id }}
        />
      )}
    </Card>
  );
}
