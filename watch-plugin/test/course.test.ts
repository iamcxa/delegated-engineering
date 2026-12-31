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
import { sayIn } from '../client/work/words.ts';
import { stepList, stepDurations, waitMinutes, stepMoment, foldWords } from '../client/work/step-times.ts';
import { at, purposeOf, question, stepOf, workOf } from './work-harness.ts';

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
          awaitsAnswer: () => false,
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

test('a step counts only its own waits inside its span, once even when they overlap', () => {
  const ask = (key: string, from: number, to?: number) =>
    question({
      key,
      asked: at(from),
      waits: to === undefined,
      answer: to === undefined ? null : { at: at(to), choice: null, words: 'yes', by: null },
    });
  const rows = [ask('a', 20, 40), ask('b', 0, 25), ask('c', 15, 18), ask('d', 50), ask('other', 0, 100)];
  const step = stepOf('working', { started: at(10), questions: ['a', 'b', 'c', 'd'] });
  assert.equal(waitMinutes(step, rows, at(80)), 60);
  assert.equal(waitMinutes({ ...step, state: 'done', ended: at(55) }, rows, at(80)), 35);
  assert.equal(waitMinutes({ ...step, started: null }, rows, at(80)), 0);
  assert.equal(waitMinutes({ ...step, state: 'done', ended: null }, rows, at(80)), 0);
});

test('finished steps fold by width except when there is nothing left to do', () => {
  const done = (['done', 'skipped', 'done', 'done'] as const).map((state, i) =>
    stepOf(state, { id: String(i), ended: at(5 - i) }),
  );
  const next = stepOf('queued');
  for (const wide of [true, false]) {
    const limit = wide ? 3 : 1;
    const list = (count: number) => stepList([...done.slice(0, count), next], wide, false);
    assert.equal(list(limit).rows.length, limit + 1);
    assert.equal(list(limit + 1).rows.length, 1);
    assert.deepEqual(
      stepList(done, wide, false).rows.map(row => row.number),
      [4, 3, 2, 1],
    );
    assert.equal(stepList([...done, next], wide, true).rows.length, 5);
  }
});

test('the row distinguishes elapsed and finished time and keeps the estimate', () => {
  const say = sayIn(true);
  const ask = question({ asked: at(20), waits: false, answer: { at: at(45), choice: null, words: 'red', by: null } });
  const step = stepOf('working', { started: at(10), questions: [ask.key] });
  const done = { ...step, state: 'done' as const, ended: at(35) };
  const times = (row: Step) => stepDurations(row, [], [ask], at(70), say).filter(Boolean);
  assert.deepEqual(times(step), ['開始 1 小時了', '其中等你 25 分鐘', '原本估 30 分鐘']);
  assert.deepEqual(times(done), ['花了 25 分鐘', '其中等你 15 分鐘', '原本估 30 分鐘']);
  assert.deepEqual(times({ ...done, started: null }), ['沒有記什麼時候開始', '原本估 30 分鐘']);
  assert.equal(stepMoment(done, at(70), say)?.word, '35 分鐘前');
  assert.equal(stepMoment({ ...done, started: null }, at(1510), say)?.word, '昨天');
  assert.equal(stepMoment(step, at(70), say)?.word, model.timeOf(at(10)) + ' 起');
  const range = foldWords([done, stepOf('skipped', { ended: at(42) })], at(70), say, false);
  assert.equal(range.label, '做完 1 步，跳過 1 步');
  assert.equal(range.range, model.clock(at(10)).split(' ')[0] + ' 到今天 ' + model.timeOf(at(42)));
});

test('the folded range ends at the last recorded finish even with undated steps', () => {
  const say = sayIn(true);
  const undated = stepOf('done', { id: 'soil', started: at(2) });
  const steps = [stepOf('done', { id: 'plant', ended: at(40) }), undated, stepOf('skipped', { ended: at(10) })];
  const { finished } = stepList([...steps, stepOf('working')], false, false);
  const end = `到今天 ${model.timeOf(at(40))}`;
  assert.equal(foldWords(finished, at(60), say, false).exact, `今天 ${model.timeOf(at(2))} ${end}`);
  assert.equal(foldWords(finished, at(60), say, true).range, end);
  assert.deepEqual(foldWords([undated, stepOf('done')], at(60), say, false), { label: '做完 2 步' });
});

for (const chinese of [true, false]) {
  const say = sayIn(chinese);
  test(`yesterday as the start of a step in ${say('stepsTitle')}`, () => {
    const step = stepOf('working', { started: at(5) });
    assert.equal(stepMoment(step, at(1445), say)?.word, chinese ? '昨天起' : 'Since yesterday');
  });

  test(`each wrapped part carries its own clipped separator in ${say('stepsTitle')}`, () => {
    const { WrappedBits } = compiled('rows.tsx', {
      'react/jsx-runtime': jsx,
      'react-native': { ...native, View: 'View' },
      './parts.tsx': { Words: 'Words', useScreen: () => ({ width: 580 }) },
    }) as { WrappedBits: (props: object) => jsx.JSX.Element };
    const bits = [say('waiting'), null, say('working'), say('waiting')];
    const clip = WrappedBits({ bits }).props as { style: { overflow: string }; children: jsx.JSX.Element };
    assert.equal(clip.style.overflow, 'hidden');
    type Part = {
      key: string;
      props: {
        style: { paddingLeft: number };
        children: [
          { props: { 'aria-hidden': boolean; style: { width: number; position: string }; children: jsx.JSX.Element } },
          { props: { children: string } },
        ];
      };
    };
    const row = clip.children.props as {
      style: { flexDirection: string; flexWrap: string; marginLeft: number };
      children: Part[];
    };
    assert.equal(row.style.flexDirection, 'row');
    assert.equal(row.style.flexWrap, 'wrap');
    const gap = -row.style.marginLeft;
    assert.ok(gap > 0);
    assert.deepEqual(
      row.children.map(part => part.props.children[1].props.children),
      bits.filter(Boolean),
    );
    assert.equal(new Set(row.children.map(part => part.key)).size, 3);
    for (const part of row.children) {
      const dot = part.props.children[0].props;
      assert.equal(dot['aria-hidden'], true);
      assert.equal((dot.children.props as { children: string }).children, '·');
      assert.equal(dot.style.position, 'absolute');
      assert.equal(dot.style.width, gap);
      assert.equal(part.props.style.paddingLeft, gap);
    }
  });
}

test('the gaps leave space for every block beside the date, including a narrow bar', () => {
  const { CardBar } = compiled('course.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { ...native, View: 'View' },
    react: { useState: () => [64, () => {}] },
    './parts.tsx': { useScreen: () => ({ phone: false }) },
  }) as { CardBar: (props: object) => jsx.JSX.Element };
  const gap = (length: number) => {
    const bar = CardBar({ way: { rows: Array.from({ length }, () => ({ look: 'done' })) }, board: 'garden' });
    const props = bar.props as { role?: string; style: { columnGap: number } };
    assert.equal(props.role, length > 2 ? undefined : 'toolbar');
    return props.style.columnGap;
  };
  assert.equal(gap(2), 3);
  assert.equal(gap(4), 3);
  assert.ok(gap(32) * 31 <= 32);
});
