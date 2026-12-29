import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import type { Step } from '../shared/work.ts';
import { compiled } from './compiled.ts';
import { agent, at, purposeOf, question, stepOf, workOf } from './work-harness.ts';

type Node = { type: unknown; props: { children?: unknown; testID?: string } };
// What stands on the screen, from top to bottom: the marks that say running or stuck, and the words.
const read = (node: unknown): string[] => {
  if (typeof node === 'string') return [node.replace(' · ', '')].filter(Boolean);
  if (Array.isArray(node)) return node.flatMap(read);
  const { type, props } = (node || {}) as Node;
  if (typeof type === 'function') return read(type(props));
  const mark = props?.testID === 'work-running' || props?.testID === 'work-stuck' ? [`<${props.testID.slice(5)}>`] : [];
  return [...mark, ...read(props?.children ?? [])];
};

// `answer`: how far his answer to the one question there is came.
async function timelineOf(step: Step, old?: string, answer?: 'told' | 'taking') {
  const work = workOf({ purposes: [purposeOf('shed', [step])], questions: [question()] });
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  const screen = {
    react: { useState: (value: unknown) => [value, () => {}] },
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View', Pressable: 'Pressable', ActivityIndicator: 'Spinner', Platform: { OS: 'web' } },
    '@getpaseo/plugin/client/ui': { Icon: 'Icon' },
    './parts.tsx': {
      Words: 'Words',
      Press: 'Press',
      his: {},
      faded: () => '',
      useScreen: () => ({ colors: {}, say, work, old }),
    },
    './model.ts': model,
  };
  const { StepBody } = (await compiled('step.tsx', {
    ...screen,
    './pulse.tsx': await compiled('pulse.tsx', screen),
    './progress.tsx': { useMover: () => () => 'mover' },
    './rows.tsx': { Fact: () => null, Group: 'Group' },
    './stack.tsx': { useKept: () => [false] },
    './waiting-list.tsx': {
      useAsked: () => ({
        asks: new Set(answer ? [] : [question().key]),
        isTold: () => answer === 'told',
        notedIn: () => (answer === 'taking' ? answer : undefined),
      }),
    },
  })) as { StepBody: (props: object) => unknown };
  const where = { id: 'shed', row: work.boards.purposes[0], whole: true };
  return read(StepBody({ found: { step, at: where } }));
}

const line = [
  { at: at(-180), stage: 'sand', notes: [] },
  { at: at(-30), stage: 'paint', notes: [{ at: at(48), text: 'first side done' }] },
];
const before = ['sand', 'ago hours 4', 'stageTook hoursMinutes 2 30'];
const paint = ['paint', 'ago hours 1'];
const note = ['first side done', 'ago minutes 12'];
const under = (state: Step['state'], more: Partial<Step> = {}) =>
  stepOf(state, { line, started: at(-180), by: agent, state_since: at(-60), ...more });

test('the newest stage turns only while the step runs, and stuck stands in its place', async () => {
  const shown = async (step: Step, old?: string) =>
    (await timelineOf(step, old)).filter(text => !text.includes('None'));
  assert.deepEqual(await shown(under('working')), [...['<running>', ...paint, ...note, ...before]]);
  assert.deepEqual(await shown(under('stuck')), ['<stuck>', ...paint, 'stuckFor hours 2', ...note, ...before]);
  assert.deepEqual(await shown(under('waiting')), [...paint, 'waiting', ...note, ...before]);
  assert.deepEqual(await shown(under('announced')), [...paint, ...note, ...before]);
  assert.deepEqual(await shown(under('paused')), [...paint, ...note, ...before]);
  assert.deepEqual(await shown(under('unfinished')), [...paint, ...note, ...before]);
  assert.deepEqual(await shown(under('working'), at(60)), [...paint, ...note, ...before]);
});

test('the newest stage leads to the question it waits for, until he has answered it; until the host has that, it says so', async () => {
  const waits = under('waiting', { questions: [question().key] });
  const link = 'waitsForAnswer Q1';
  assert.ok((await timelineOf(waits)).includes(link));
  const after = await timelineOf(waits, undefined, 'told');
  assert.deepEqual([after.includes(link), after.includes('waiting')], [false, false]);
  const between = await timelineOf(waits, undefined, 'taking');
  assert.deepEqual(
    ['taking', 'waiting', link].map(text => between.includes(text)),
    [true, false, false],
  );
});

test('what has not begun has neither a time nor a length', async () => {
  const waiting = stepOf('queued', { line: [{ at: at(-3000), stage: 'not_started', notes: [] }] });
  assert.deepEqual(
    (await timelineOf(waiting)).filter(text => !text.includes('None')),
    ['todo'],
  );
  const early = stepOf('queued', { line: [{ at: at(-3000), stage: 'not_started', notes: [] }, line[1]] });
  assert.deepEqual(
    (await timelineOf(early)).filter(text => text.startsWith('stageTook')),
    [],
  );
  const never = [
    { at: at(-240), stage: 'not_started', notes: [] },
    { at: at(-60), stage: 'skipped', notes: [] },
  ];
  const lengths = async (started: string | null) =>
    (await timelineOf(stepOf('skipped', { line: never, started, ended: at(-60) }))).filter(text =>
      text.startsWith('stageTook'),
    );
  assert.deepEqual([await lengths(null), await lengths(at(-240))], [[], ['stageTook hours 3']]);
});

test('a step behind another says what it waits for, and that it is stuck when it is', async () => {
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  const { useStepBits } = (await compiled('purpose.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': {},
    './answering.tsx': { useNext: () => () => undefined },
    './card.tsx': {},
    './frame.tsx': {},
    './model.ts': model,
    './parts.tsx': { useScreen: () => ({ say, work: workOf() }) },
    './progress.tsx': { useIds: () => () => '', useMover: () => () => '' },
    './pulse.tsx': {},
    './rows.tsx': {},
    './view.ts': {},
    './waiting-list.tsx': { useAsked: () => ({ asks: new Set() }) },
  })) as { useStepBits: () => (step: Step) => unknown[] };
  const told = (state: Step['state'], stuck: boolean) =>
    useStepBits()(stepOf(state, { waits_for: 'sand', waits_for_stuck: stuck })).filter(Boolean);
  const stuck = { text: 'thatIsStuck', tone: 'danger' };
  assert.deepEqual(
    [told('queued', false), told('queued', true)],
    [['notYetBehind sand'], ['notYetBehind sand', stuck]],
  );
  assert.deepEqual([told('paused', false), told('paused', true)], [['paused sand'], ['paused sand', stuck]]);
});

test('a read that fails leaves the last answer in place, and after two minutes the panel says since when', async () => {
  const work = workOf();
  let answer: object = { work, why: null };
  type Query = { queryFn: () => Promise<unknown> };
  let asked: Query | undefined;
  let [readAt, error] = [0, false];
  const { WorkPanel } = (await compiled('panel.tsx', {
    react: {
      useState: (value: unknown) => [typeof value === 'function' ? 500_000 : value, () => {}],
      useEffect: () => {},
      useRef: (current: unknown) => ({ current }),
    },
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View', ScrollView: 'ScrollView' },
    '@tanstack/react-query': {
      useQuery: (query: Query) => {
        asked = query;
        return { data: { work, why: null }, dataUpdatedAt: readAt, isError: error };
      },
    },
    '@getpaseo/plugin/client': { useRpc: () => async () => answer, useTranslation: () => ({ locale: 'en' }) },
    './model.ts': model,
    './open-agent.ts': { useOpenAgent: () => ({}) },
    './parts.tsx': { ScreenProvider: 'Screen' },
    './stack.tsx': { useStack: () => ({ stack: [] }) },
    './view.ts': { placeOf: () => ({ kind: 'all', missing: false }) },
    './words.ts': { isChinese: () => false, sayIn: () => (word: string) => word },
  })) as { WorkPanel: (props: object) => Node };
  const old = () => {
    const page = WorkPanel({ host: { id: 'here' }, theme: { colors: {} }, layout: {}, workspaceId: 'ws0' });
    const screen = [page.props.children].flat().find(child => (child as Node)?.type === 'Screen') as
      | { props: { value: { old?: string } } }
      | undefined;
    return screen && (screen.props.value.old ?? 'fresh');
  };
  [readAt, error] = [400_000, true];
  assert.equal(old(), 'fresh');
  assert.deepEqual(await asked?.queryFn(), answer);
  answer = { work: null, why: 'broken' };
  await assert.rejects(async () => asked?.queryFn(), /broken/);
  readAt = 379_000;
  assert.equal(old(), work.at);
});
