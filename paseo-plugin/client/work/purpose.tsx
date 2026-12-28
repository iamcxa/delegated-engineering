import { View } from 'react-native';
import type { Purpose, Step } from '../../shared/work.ts';
import { useNext } from './answering.tsx';
import { Card, Head } from './card.tsx';
import { Close, FootBar, PopView } from './frame.tsx';
import { ago, clock, counted, day, isActive, lasted, nameOf, stageName } from './model.ts';
import { Press, Words, faded, useScreen, Arrow, type Pop, type Tone } from './parts.tsx';
import { marks, useEdge, useIds, useMover } from './progress.tsx';
import { Pulse } from './pulse.tsx';
import { AllLine, Row, rowStyle, type Bit } from './rows.tsx';
import { askedBy, firstOf, inTurn, movesOf, type State } from './view.ts';
import { useAsked } from './waiting-list.tsx';
import type { Say, Word } from './words.ts';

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

const states: Partial<Record<Step['state'], State>> = {
  stuck: 'stuck',
  waiting: 'his',
  announced: 'announced',
  paused: 'paused',
};
// One part for each step: filled for done, hollow for under way, dark for not begun.
export function Bar({ steps }: { steps: Step[] }) {
  const { colors, say } = useScreen();
  const edgeOf = useEdge();
  const { isTold, notedIn } = useAsked();
  const { all, done, kept } = counted(steps);
  const order = ['done', 'stuck', 'waiting', 'working', 'announced', 'paused', 'queued', 'todo'];
  const look = (step: Step) => {
    const { state } = step;
    if (state === 'done') return { backgroundColor: colors.statusSuccess };
    if (!isActive({ state }) || (state === 'waiting' && (isTold(step) || notedIn([step]))))
      return { backgroundColor: faded(colors.foregroundMuted, '40') };
    return { borderWidth: 1.5, borderColor: edgeOf(states[state] ?? 'moving') };
  };
  return (
    <View
      testID="work-bar"
      accessibilityRole="image"
      accessibilityLabel={say('steps', { all, done })}
      style={{ flexDirection: 'row', gap: 3, height: 8 }}
    >
      {[...kept]
        .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
        .map(step => (
          <View key={step.id} style={{ flex: 1, height: 8, borderRadius: 3, ...look(step) }} />
        ))}
    </View>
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

export const stepAsPop = (board: string, { id }: Step): Pop => ({ kind: 'step', board, id });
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
      mark={isMarked && <Pulse state={state} />}
      pop={stepAsPop(purpose.board, step)}
    />
  );
}

export function StepsView({ purpose }: { purpose: Purpose }) {
  const { say } = useScreen();
  const { all, done } = counted(purpose.steps);
  return (
    <PopView
      title={nameOf(purpose)}
      bits={[say('stepsOfDone', { all, done })]}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
    >
      {inTurn(purpose.steps).map(step => (
        <StepRow key={step.id} purpose={purpose} step={step} />
      ))}
    </PopView>
  );
}

// What he has to know of it at once, in one line, and in which tone.
function standing(
  purpose: Purpose,
  mine: Step[],
  ids: string,
  told: Word | undefined,
  say: Say,
): { text: string; tone: Tone; state: State } {
  const { stuck } = movesOf(mine, new Set());
  const count = mine.filter(step => step.state === 'working').length;
  if (stuck) return { text: say('stuckAt', { name: nameOf(stuck) }), tone: 'danger', state: 'stuck' };
  if (count) return { text: say('stepsMoving', { count }), tone: 'soft', state: 'moving' };
  if (ids) return { text: say('waitsForAnswer', { id: ids }), tone: 'his', state: 'his' };
  if (told) return { text: say(told), tone: 'soft', state: 'told' };
  const [last] = purpose.steps.flatMap(step => step.ended ?? []).sort((a, b) => Date.parse(b) - Date.parse(a));
  return { text: last ? say('idle', { time: clock(last) }) : say('idleNever'), tone: 'muted', state: 'next' };
}

const few = 3;
// How far the one piece of work is that the page shows.
export function PurposeCard({ purpose, first }: { purpose: Purpose; first: boolean }) {
  const { colors, open, say } = useScreen();
  const { asks, noted, notedIn, told: answered } = useAsked();
  const idsOf = useIds();
  const { all, done } = counted(purpose.steps);
  const mine = purpose.steps.filter(
    step => isActive(step) && !step.questions.some(key => asks.has(key) || answered.has(key) || noted.has(key)),
  );
  const told = askedBy(purpose.steps, answered).length > 0 ? ('youAnswered' as const) : undefined;
  const { text, tone, state } = standing(
    purpose,
    mine,
    idsOf(askedBy(purpose.steps, asks)),
    notedIn(purpose.steps) ?? told,
    say,
  );
  const mark = marks[state];
  const why = purpose.why?.why;
  const steps = inTurn(purpose.steps);
  return (
    <Card testID="work-progress" first={first}>
      <Head name={say('progress')} counts={[[`${done}/${all}`, say('stepsDone')]]} large={first} />
      <Words testID="work-title" bold style={{ marginTop: 4, marginBottom: 8 }}>
        {nameOf(purpose)}
      </Words>
      <Bar steps={purpose.steps} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
        {mark && <Pulse state={mark} />}
        <Words testID="work-standing" as="note" tone={tone} style={{ flex: 1 }}>
          {text}
        </Words>
      </View>
      <Press
        testID="work-why"
        onPress={() => open({ kind: 'work', id: purpose.id })}
        hover={colors.surface2}
        style={{ ...rowStyle, alignItems: 'center', paddingVertical: 4, marginBottom: 4 }}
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
