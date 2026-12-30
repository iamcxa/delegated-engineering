import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { isApart as Apart, stepTo as To } from '../client/work/course.tsx';
import type { Pop } from '../client/work/parts.tsx';
import type { leftAt as Left, opened as Opened } from '../client/work/stack.tsx';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import * as view from '../client/work/view.ts';
import type { Step } from '../shared/work.ts';
import { nameOfNeed, needOf } from '../shared/need.ts';
import { compiled } from './compiled.ts';
import { at, purposeOf, stepOf, workOf } from './work-harness.ts';

const react = { createContext: () => ({}) };
const native = { Platform: {}, StyleSheet: { create: (all: object) => all } };
const { isApart, stepTo } = (await compiled('course.tsx', {
  react,
  'react-native': native,
})) as { isApart: typeof Apart; stepTo: typeof To };

test('a step is a place to press of its own while its stretch is at least 20 wide', () => {
  const most = (width: number) => [...Array(40).keys()].map(index => index + 1).filter(count => isApart(width, count));
  assert.deepEqual([most(527).at(-1), most(273).at(-1), most(0)], [23, 11, []]);
});

test('the arrow keys stay in the row and leave every other key alone', () => {
  const to = (key: string, at: number) => stepTo(key, at, 5);
  assert.deepEqual(
    [to('ArrowRight', 1), to('ArrowRight', 4), to('ArrowLeft', 0), to('Home', 3), to('End', 1)],
    [2, 4, 0, 0, 4],
  );
  assert.equal(to('Tab', 2), undefined);
});

test('closing a step leads back to the block or to the row he pressed for it', async () => {
  const keyOf = (pop: Pop) => `${pop.kind} ${'id' in pop ? pop.id : ''}`;
  const { leftAt, opened } = (await compiled('stack.tsx', { react, './parts.tsx': { keyOf } })) as {
    leftAt: typeof Left;
    opened: typeof Opened;
  };
  const row = { kind: 'step', board: 'b', id: 'T01' } as const;
  const block = { ...row, block: true };
  const left = (pop: Pop) => opened([{ id: 1, pop: { kind: 'work', id: 'w' }, kept: {} }], pop)[0].kept.row;
  assert.notEqual(left(row), left(block));
  assert.deepEqual([left(row), left(block)], [leftAt(row), leftAt(block)]);
});

// The needs of him that he told an agent to ask about.
const needing = async (...told: Step[]) => {
  const names = told.flatMap(step => needOf('shed', step) ?? []).map(nameOfNeed);
  const { useShownState } = (await compiled('needing.tsx', {
    react: { ...react, useContext: () => ({ told: new Set(names) }) },
    ...{ 'react/jsx-runtime': jsx, '../../shared/need.ts': { nameOfNeed, needOf }, './view.ts': view },
  })) as { useShownState: (halted?: Map<Step, unknown>) => (board: string, step: Step) => string };
  return { useShownState, useNeedIn: () => () => undefined };
};

test('the course says of each step who has it, and moves only while an agent is at one', async () => {
  const steps = [
    stepOf('done', { id: 'T1' }),
    stepOf('skipped', { id: 'T2' }),
    stepOf('working', { id: 'T3' }),
    stepOf('stuck', { id: 'T4' }),
    stepOf('waiting', { id: 'T5' }),
    stepOf('paused', { id: 'T6' }),
    stepOf('todo', { id: 'T7' }),
    stepOf('silent', { id: 'T8' }),
  ];
  type Way = { rows: { look: string }[]; there: boolean };
  type Stands = { later?: boolean; told?: boolean; noted?: string; old?: string; dropped?: boolean } & {
    asked?: Step[];
    halted?: Map<Step, unknown>;
  };
  const wayOf = async (of: Step[], stands: Stands = {}) => {
    const { useWay } = (await compiled('course.tsx', {
      ...{ react, 'react/jsx-runtime': jsx, 'react-native': native, './model.ts': model },
      './parts.tsx': { useScreen: () => ({ old: stands.old }) },
      './needing.tsx': await needing(...(stands.asked ?? [])),
      './waiting-list.tsx': {
        useAsked: () => ({
          ...{ halted: stands.halted, isTold: () => !!stands.told, isDropped: () => !!stands.dropped },
          restIn: () => stands.later,
          notedIn: () => stands.noted,
        }),
      },
      './looks.ts': { useSince: () => [] },
      './live.ts': { useLive: () => () => true },
    })) as { useWay: (board: string, id: string, steps: Step[]) => Way };
    const { rows, there } = useWay('shed', 'shed', of);
    return [rows.map(({ look }) => look).join(' '), there];
  };
  assert.deepEqual(await wayOf(steps), ['done moving stuck his rest none idle', false]);
  const waits = steps.slice(4, 5);
  assert.deepEqual(await wayOf(waits, { later: true }), ['rest', false]);
  assert.deepEqual(await wayOf(waits, { told: true }), ['rest', false]);
  assert.deepEqual(await wayOf(waits, { noted: 'going' }), ['rest', false]);
  assert.deepEqual(
    await wayOf(waits, { noted: 'asking' }),
    ['rest', false],
    'asking back alone does not prove anyone is running',
  );
  assert.deepEqual(await wayOf(steps.slice(2, 3), { old: at(1) }), ['idle', false], 'nobody knows any more');
  assert.deepEqual(await wayOf(steps.slice(2, 3), { halted: new Map([[steps[2], { why: 'error' }]]) }), ['his', false]);
  assert.deepEqual(await wayOf(steps.slice(0, 2)), ['done', true]);
  const needs = { needs: { what: 'pick a red', since: at(0) } };
  const his = (['stuck', 'working', 'queued'] as const).map(state => stepOf(state, needs));
  assert.deepEqual(await wayOf(his), ['his his his', false], 'the record says that it needs him');
  assert.deepEqual(await wayOf(his, { halted: new Map(his.map(step => [step, true])) }), ['his his his', false]);
  assert.deepEqual(await wayOf(his, { asked: his.slice(1) }), ['his rest rest', false], 'he told the agents to ask');
  assert.deepEqual(await wayOf(waits, { dropped: true }), ['rest', false], 'he took the question away');
});

test('a step that needs him has his sign on its row and on its page, whatever its state on the board', async () => {
  const signs: string[] = [];
  const nothing = () => null;
  const needs = stepOf('stuck', { needs: { what: 'pick a red', since: at(0) } });
  const row = purposeOf('shed', [needs]);
  const sharedBy = async (...told: Step[]) => ({
    ...{ react, 'react/jsx-runtime': jsx, 'react-native': native, './model.ts': model },
    './work-box.tsx': { useWorkBox: () => ({}) },
    './live.ts': { useLive: () => () => false },
    './following.tsx': { useNews: nothing },
    './needing.tsx': await needing(...told),
    './parts.tsx': { useScreen: () => ({ say: (word: string) => word, work: workOf(), open: nothing }) },
    './waiting-list.tsx': {
      useAsked: () => ({
        restIn: nothing,
        isTold: () => false,
        isDropped: () => false,
        notedIn: nothing,
        rowsOf: () => [],
      }),
    },
    './stands.tsx': {
      ...{ asBits: () => [], useStepStands: () => () => ({ more: [] }) },
      signOf: (state: string) => signs.push(state),
    },
    './frame.tsx': { besideOf: nothing, usePrevious: nothing },
    './page-parts.tsx': { useFlow: () => nothing },
  });
  const toneOf = async (...told: Step[]) => {
    const { StepRow } = (await compiled('purpose.tsx', await sharedBy(...told))) as {
      StepRow: (props: object) => { props: { tone: string } };
    };
    return StepRow({ board: 'shed', step: needs }).props.tone;
  };
  assert.deepEqual([await toneOf(), await toneOf(needs)], ['his', 'muted']);
  const shared = await sharedBy();
  const { StepView } = (await compiled('step.tsx', { ...shared, './purpose.tsx': { stepAsPop: nothing } })) as {
    StepView: (props: object) => unknown;
  };
  StepView({ found: { step: needs, at: { id: 'shed', row, whole: true } } });
  assert.deepEqual(signs, ['needs', 'asking', 'needs']);
});

test('a step row shows the reminder clock only while the step is waiting', async () => {
  const { StepRow } = (await compiled('purpose.tsx', {
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './live.ts': { useLive: () => () => true },
    './needing.tsx': await needing(),
    './parts.tsx': { useScreen: () => ({ work: workOf(), say: (word: string) => word }) },
    './following.tsx': { useNews: () => undefined },
    './waiting-list.tsx': { useAsked: () => ({ restIn: () => ({ until: 5000 }) }) },
    './stands.tsx': { asBits: () => [], useStepStands: () => () => ({}), signOf: (state: string) => state },
  })) as { StepRow: (props: object) => { props: { sign: string } } };
  const states = ['working', 'stuck', 'done', 'waiting'] as const;
  const signs = states.map(state => StepRow({ board: 'shed', step: stepOf(state) }).props.sign);
  assert.deepEqual(signs, ['working', 'stuck', 'done', 'resting']);
});
