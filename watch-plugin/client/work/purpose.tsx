import { useHint } from './hints.tsx';
import { useLive } from './live.ts';
import { useNews } from './following.tsx';
import { View } from 'react-native';
import type { Purpose, Step } from '../../shared/work.ts';
import { Course, useWay, Since } from './course.tsx';
import { counted, day, nameOf, stageName, stepTiming } from './model.ts';
import { useShownState } from './needing.tsx';
import { Arrow, Press, Words, faded, isDark, useScreen, useSight, type Tone } from './parts.tsx';
import { WrappedBits, type Bit } from './rows.tsx';
import { reasonOf, wordsOf } from './halts.ts';
import { useKept, useLeft, leftAt } from './stack.tsx';
import { Section } from './section.tsx';
import { StepLine, Looked, type Links } from './step-line.tsx';
import { foldWords, stepDurations, stepList, stepMoment } from './step-times.ts';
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
type RowProps = { board: string; step: Step; number: number; links: Links; finished: Step[] };
type Shown = ReturnType<ReturnType<typeof useShownState>>;

function useStepBits({ board, step, finished }: RowProps, state: Shown, tone: Tone, asks: Set<string>) {
  const { say, work, chinese } = useScreen();
  const stands = useStepStands()(board, step);
  const ids = step.questions
    .filter(key => asks.has(key))
    .map(key => work.boards.questions.find(q => q.key === key)?.id)
    .filter(Boolean);
  const wait = ids.length > 0 && {
    text: say('stepAsks', { ids: ids.join(say('listSeparator')) }),
    tone: 'his' as const,
  };
  const stage = step.stage && stageName(step.stage, chinese);
  const status = state === 'stuck' ? { text: stepTiming(step, work.at, say), tone: 'danger' as const } : stands.state;
  const leading = state === 'waiting' && wait ? wait : status;
  const phase =
    stage &&
    (state === 'silent' ? say('quietStage', { stage }) : ['working', 'waiting', 'stuck'].includes(state) && stage);
  const bits: Bit[] = [
    useNews(board, undefined, step.id),
    leading && { ...(typeof leading === 'string' ? { text: leading, tone } : leading), bold: tone === 'plain' },
    state !== 'waiting' && wait,
    ...stepDurations(step, finished, work.boards.questions, work.at, say, phase),
    step.outputs.length > 0 && say('outputCount', { count: step.outputs.length }),
  ];
  return bits;
}

function StepButton({
  state,
  tone,
  sign,
  asks,
  ...row
}: RowProps & { state: Shown; tone: Tone; sign: React.ReactNode; asks: Set<string> }) {
  const { board, step, number, links } = row;
  const { colors, open, phone, work, say } = useScreen();
  const pop = stepAsPop(board, step);
  const see = useSight(useLeft() === leftAt(pop));
  const moment = stepMoment(step, work.at, say);
  const card = ['working', 'stuck', 'needs', 'halted'].includes(state) || tone === 'his';
  const closed = state === 'done' || state === 'skipped';
  const bold = !closed && state !== 'todo' && state !== 'queued';
  const bits = useStepBits(row, state, card ? 'plain' : tone, asks);
  const why = state === 'stuck' && wordsOf(step);
  const reason = why && why !== step.stage && reasonOf(step, say);
  const ground = isDark(colors.surface0) ? colors.surface2 : colors.surface1;
  return (
    <StepLine links={links} state={step.state} sign={sign} card={card}>
      <View ref={see}>
        <Press
          testID={`work-step-${step.id}`}
          onPress={() => open(pop)}
          hover={faded(colors.foregroundMuted, '26')}
          style={[
            {
              flexDirection: 'row',
              gap: 8,
              borderRadius: 8,
              minHeight: phone ? 44 : 32,
              paddingHorizontal: 8,
              paddingVertical: 4,
            },
            card && {
              borderWidth: 1,
              borderColor: faded(colors.foregroundMuted, '45'),
              backgroundColor: ground,
              paddingHorizontal: 7,
              paddingVertical: 7,
            },
          ]}
        >
          <Words bold tone="muted" style={{ width: 28, fontVariant: ['tabular-nums'] }}>
            {number}
          </Words>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Words bold={bold} tone={closed ? 'muted' : 'plain'} style={{ flex: 1, minWidth: 0 }}>
                {nameOf(step)}
              </Words>
              {moment && <When {...moment} />}
            </View>
            <WrappedBits bits={bits} />
            {!!reason && (
              <Words as="small" tone="danger">
                {reason}
              </Words>
            )}
          </View>
          <Arrow to="right" />
        </Press>
      </View>
    </StepLine>
  );
}

function When({ word, exact }: { word: string; exact: string }) {
  const { ref, onHoverIn, onHoverOut } = useHint({ word: exact });
  return (
    <View ref={ref} {...{ onPointerEnter: onHoverIn, onPointerLeave: onHoverOut }}>
      <Words as="small" tone="muted" style={{ lineHeight: 21 }}>
        {word}
      </Words>
    </View>
  );
}

export function StepRow(row: RowProps) {
  const { board, step } = row;
  const { asks, restIn, halted, isDropped, isTold, notedIn } = useAsked();
  const state = useShownState(halted)(board, step);
  const live = useLive();
  const resting = state === 'waiting' && !!restIn([step]);
  const settled = state === 'waiting' && (resting || isTold(step) || isDropped(step) || !!notedIn([step]));
  const his = state === 'needs' || (state === 'waiting' && !settled);
  const sign = resting ? signOf('resting', 16) : !settled && (state !== 'working' || live(step)) && signOf(state, 14);
  return <StepButton {...row} asks={asks} state={state} tone={his ? 'his' : 'muted'} sign={sign} />;
}

function Fold({
  finished,
  open,
  turn,
  dashed,
}: {
  finished: Step[];
  open: boolean;
  turn: (open: boolean) => void;
  dashed: boolean;
}) {
  const { say, phone, width, work } = useScreen();
  const { label, range, exact } = foldWords(finished, work.at, say, (width ?? 580) < 350);
  return (
    <StepLine fold links={{ below: dashed }} state="done">
      <Press
        testID="work-finished"
        open={open}
        onPress={() => turn(!open)}
        hint={exact ? { word: exact } : undefined}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 8,
          minHeight: phone ? 44 : 32,
          borderRadius: 8,
        }}
      >
        <Words tone="muted" style={{ flexShrink: 1 }}>
          {label}
        </Words>
        <Words as="small" tone="muted" style={{ flex: 1 }}>
          {range}
        </Words>
        <Arrow to={open ? 'up' : 'down'} />
      </Press>
    </StepLine>
  );
}

export function StepsPart({ purpose }: { purpose: Purpose }) {
  const { board, id, steps } = purpose;
  const { say, wide } = useScreen();
  const way = useWay(board, id, steps);
  const [expanded, turn] = useKept('finished', false);
  const { rows, finished, fold } = stepList(steps, wide, expanded);
  const fresh = new Set(way.rows.filter(row => row.fresh >= 0).map(row => row.step));
  const mark = rows.findIndex(row => fresh.has(row.step));
  const score = say('stepScore', { done: counted(steps).done, all: steps.length });
  return (
    <Section testID="work-steps" name={say('stepsTitle')} count={score} aside={<Since count={way.fresh} />}>
      <View testID="work-course">
        <Course way={way} steps={steps} board={board} id={id} />
      </View>
      {fold && <Fold finished={finished} open={expanded} turn={turn} dashed={rows[0].ahead} />}
      {rows.map(({ step, number, ahead }, i) => {
        const links = {
          above: fold || i > 0 ? ahead : undefined,
          below: rows[i + 1]?.ahead,
        };
        return (
          <View key={step.id}>
            {i === mark && <Looked />}
            <StepRow board={board} step={step} number={number} links={links} finished={finished} />
          </View>
        );
      })}
    </Section>
  );
}
