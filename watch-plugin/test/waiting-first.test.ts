import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compiled, paneHooks } from './compiled.ts';
import { inOrder, roundOf } from '../client/work/whose.ts';
import { piecesOf } from '../client/work/view.ts';
import { stopsOf } from '../client/work/halts.ts';
import { agent, at, question, workOf, stepOf, purposeOf, loneOf } from './work-harness.ts';

const waiting = () => import('../client/work/waiting-order.ts');
const early = question({ id: 'Q2', key: 'garden#Q2', asked: at(1) });
const late = question({ id: 'Q3', key: 'shared#Q3', asked: at(8) });
const free = question({ asked: at(0) });
const work = workOf({
  tickets: [loneOf('T5', 'waiting', { questions: [late.key] }), loneOf('T6', 'working', { by: 'a' })],
  purposes: [purposeOf('garden', [stepOf('waiting', { questions: [early.key] }), stepOf('working')])],
});
const { agents, halted } = stopsOf(work, [
  { id: 'a', workspaceId: 'garden', name: 'Painter', since: at(4), why: 'error' },
  { id: 'b', workspaceId: 'garden', name: 'Potter', since: at(2), why: 'permission' },
]);
const pieces = piecesOf(
  work,
  { kind: 'all', missing: false },
  { asks: new Set([late.key, early.key]), agents, halted },
);

test('only whole pieces that are stopped move their questions and agents ahead of older rows', async () => {
  const { waitingItems } = await waiting();
  const { items, targets } = waitingItems(inOrder(work, [early, late, free], pieces), agents, pieces);
  assert.deepEqual(
    items.map(item => item.key),
    ['a', late.key, free.key, early.key, 'b'],
  );
  assert.equal(targets.get('shared#T5')?.key, late.key);
  assert.equal(targets.has('garden'), false);
  assert.equal(items[1].piece?.unit.row.id, 'T5');
  assert.equal(items[4].piece, undefined);
});

test('a stop without a piece follows older questions even when a younger one frees more', async () => {
  const { waitingItems } = await waiting();
  const many = question({ id: 'Q4', key: 'garden#Q4', asked: at(6), holds: [{ id: 'T4', title: 'Paint' }] });
  const gone = question({ id: 'Q5', key: 'garden#Q5', asked: at(1), by: null });
  const stops = agents.filter(stop => stop.id === 'b');
  const data = workOf({ people: { [agent]: { name: null, seat: null } } });
  const order = (rows: (typeof free)[]) => {
    const round = roundOf(data, rows, new Set(), () => true, []);
    return waitingItems(round.waits, stops, [], new Set(), round.late).items.map(item => item.key);
  };
  assert.deepEqual(order([free, many, late]), [many.key, free.key, 'b', late.key]);
  assert.deepEqual(order([many, gone]), [many.key, 'b', gone.key]);
});

test('a registered wait names the question and its occurrence, even on a piece with no steps', async () => {
  const { waitingItems } = await waiting();
  const row = { id: 'T7', title: 'Bake', order: 1, legacy: false, place: 'waiting' as const, at: at(5), owner: 'a' };
  const base = pieces[0];
  const only = (asked: string) => ({
    ...base,
    steps: [],
    unit: { ...base.unit, id: row.id, record: { ...row, wait: { question: early.key, asked } } },
  });
  assert.equal(waitingItems([free, early], [], [only(at(0))]).targets.size, 0);
  const stopped = [only(early.asked)];
  const queue = waitingItems(inOrder(work, [free, early], stopped), [], stopped);
  assert.equal(queue.targets.get(row.id), early);
  assert.equal(queue.items[0].key, early.key);
});

async function scrollFixture() {
  const hooks = paneHooks();
  const { useWaitScroll } = (await compiled('waiting-scroll.ts', {
    react: hooks.react,
    'react-native': { Platform: { OS: 'ios' } },
    './calm.ts': { useCalm: () => true },
  })) as typeof import('../client/work/waiting-scroll.ts');
  return { hooks, useWaitScroll };
}

test('the header follows the bottom of the section and a jump uses the measured row on the main scroll', async () => {
  const { hooks, useWaitScroll } = await scrollFixture();
  const draw = () => {
    hooks.begin();
    return useWaitScroll();
  };
  const view = draw();
  const positions: number[] = [];
  Object.assign(view.scroll, { current: { scrollTo: ({ y }: { y: number }) => positions.push(y) } });
  view.section(10, 500);
  const group = {};
  Object.assign(view.group, { current: group });
  let top = 300;
  view.rows.set(late.key, {
    measureLayout(parent: object, measured: (x: number, y: number) => void) {
      assert.equal(parent, group);
      measured(0, top);
    },
  } as unknown as import('react-native').View);
  view.move(509);
  assert.equal(draw().hidden, false);
  view.move(510);
  assert.equal(draw().hidden, true);
  view.go(late.key);
  assert.equal(draw().lit, late.key);
  top -= 70;
  view.go(late.key);
  view.go();
  assert.deepEqual(positions, [258, 188, 0]);
});

test('a sent answer gives the next still-open question the piece, and the last receipt gives it back', async () => {
  const { waitingItems } = await waiting();
  const piece = pieces.find(p => p.unit.id === 'shared#T5')!;
  const both = { ...piece, steps: [{ ...piece.steps[0], questions: [early.key, late.key] }] };
  const order = (sent: Set<string>) =>
    waitingItems(inOrder(work, [late, early], [both]), [], [both], sent).targets.get(both.unit.id);
  assert.equal(order(new Set()), early);
  assert.equal(order(new Set([early.key])), late);
  assert.equal(order(new Set([early.key, late.key])), undefined);
});

test('a card moving between sections above the reader leaves the next row in place', async () => {
  const { useWaitScroll: makeScroll } = await scrollFixture();
  for (const start of [1010, 1200]) {
    const view = makeScroll();
    const positions: number[] = [];
    Object.assign(view.scroll, {
      current: { scrollTo: ({ y }: { y: number }) => positions.push(y) },
    });
    view.move(start);
    view.resize(600, -150);
    view.resize(1000, 150);
    assert.deepEqual(positions, [start - 150, start]);
  }
});

test('a receipt leaving above the viewport keeps the same line of progress in view', async () => {
  const { useWaitScroll } = await scrollFixture();
  const view = useWaitScroll();
  const positions: number[] = [];
  Object.assign(view.scroll, { current: { scrollTo: ({ y }: { y: number }) => positions.push(y) } });
  view.section(10, 240);
  view.move(370);
  view.section(10, 140);
  view.section(10, 0);
  assert.deepEqual(positions, [270, 118]);
  view.section(10, 140);
  assert.equal(positions.at(-1), 270);
});

test('a later unstarted step keeps the wait through delivery and the receipt lights its piece once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hooks = paneHooks();
  const data = workOf({
    purposes: [
      purposeOf('garden', [stepOf('waiting', { questions: [early.key] }), stepOf('todo')], { piece_id: 'P6' }),
    ],
  });
  let state = 'held';
  const counted = new Set([early.key]);
  const open = piecesOf(data, { kind: 'all', missing: false }, { asks: new Set(), told: new Set([early.key]) });
  const waits = inOrder(data, [free, early], open);
  const { useQueue } = compiled('waiting-list.tsx', {
    react: { ...hooks.react, useEffect: (fn: () => void) => fn(), useContext: () => ({ waits, counted }) },
    './pieces.ts': { usePieces: () => ({ blocks: { agents: [] }, open }) },
    './waiting-order.ts': await waiting(),
    './reach.ts': await import('../client/work/reach.ts'),
    './answering.tsx': {
      useReach: () => (q: typeof early) => (q === free ? { reach: 'open' } : { reach: state, given: { state } }),
    },
  }) as typeof import('../client/work/waiting-list.tsx');
  const draw = () => {
    hooks.begin();
    return useQueue();
  };
  assert.equal(draw().items[0].key, early.key);
  assert.equal(draw().targets.get('garden')?.key, early.key);
  state = 'sent';
  assert.equal(draw().items[0].piece?.unit.id, 'garden');
  counted.clear();
  waits.shift();
  draw();
  assert.deepEqual([...draw().bright], ['garden']);
  t.mock.timers.tick(1200);
  assert.equal(draw().bright.size, 0);
});

test('only the web scroll opts out of automatic browser anchoring', () => {
  const style = (OS: string) =>
    (
      compiled('waiting-scroll.ts', { 'react-native': { Platform: { OS } } }) as {
        waitScrollStyle?: { overflowAnchor?: string };
      }
    ).waitScrollStyle;
  assert.equal(style('web')?.overflowAnchor, 'none');
  assert.equal(style('ios')?.overflowAnchor, undefined);
});

test('progress corrects both growth and shrinkage above the reader and lights the matching rows together', async () => {
  const { hooks, useWaitScroll } = await scrollFixture();
  const view = useWaitScroll();
  const positions: number[] = [];
  Object.assign(view.scroll, { current: { scrollTo: ({ y }: { y: number }) => positions.push(y) } });
  view.section(10, 300);
  view.move(600);
  view.resize(520, 65);
  view.resize(710, 25);
  view.resize(585, -50);
  assert.deepEqual(positions, [665, 615]);
  Object.assign(view.group, { current: {} });
  let focused = false;
  view.rows.set(early.key, {
    focus() {
      focused = true;
    },
    measureLayout(_: object, measured: (x: number, y: number) => void) {
      measured(0, 80);
    },
  } as unknown as import('react-native').View);
  const keys = [early.key, late.key];
  view.go(keys[0], keys);
  hooks.begin();
  assert.deepEqual(useWaitScroll().lights, keys);
  assert.equal(focused, true);
  assert.equal(positions.at(-1), 38);
});
