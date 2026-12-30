import assert from 'node:assert/strict';
import { test } from 'node:test';
import { work, type Registered } from '../shared/work.ts';
import { byAgent, byLine, groupedBy, piecesOf, placeOf, belongsTo } from '../client/work/view.ts';
import { whoseOf } from '../client/work/whose.ts';
import { agent, at, workOf, stepOf, purposeOf, loneOf, question } from './work-harness.ts';

const maker = { name: 'Painter', created: at(0), parent: null, task: null, ticket: null };
const agents = { [agent]: maker, assistant: { ...maker, parent: agent }, owner: { ...maker, parent: agent } };
const entry = (id: string, place: Registered['place'], more: Partial<Registered> = {}) => ({
  id,
  place,
  title: `Gate ${id}`,
  owner: 'owner',
  order: 1,
  at: at(5),
  legacy: false,
  ...more,
});
const gate = purposeOf('gate', [stepOf('working', { id: 'T1', by: 'assistant', piece_id: 'P1' })]);
const read = (pieces: ReturnType<typeof entry>[]) =>
  work.parse({
    ...workOf({
      agents,
      starters: [agent],
      purposes: [gate],
      starts: { gate: at(0) },
      questions: [question({ by: 'assistant', board: 'gate', ticket: 'T1' })],
    }),
    register: { pieces, events: [], failed: [], cut: false },
  });
const linked = entry('P1', 'doing', { link: { board: 'gate', run: at(0), ticket: 'T1' }, order: 2 });
test('a registered owner takes precedence for a step, its question and the worker page', () => {
  const w = read([linked]);
  assert.equal(w.boards.purposes[0].steps[0].piece_id, 'P1');
  const mine = placeOf(w, whoseOf(w, 'assistant'), false);
  assert.ok(mine.kind === 'mine');
  assert.equal(mine.whose.id, 'owner');
  assert.equal(mine.whose.units[0].id, 'gate');
  assert.ok(belongsTo(mine)(w.boards.questions[0]));
  assert.equal(whoseOf(w, agent).kind, 'none');
  const rows = piecesOf(w, mine, { asks: new Set() });
  assert.deepEqual([...byAgent(w, rows).keys()], ['owner']);
  w.boards.tickets.push(loneOf('T2', 'working', { by: agent }));
  const all = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual([...byAgent(w, all, 'assistant').keys()], ['owner', agent]);
});
test('all five lines use the recorded order and local completion day even without a board', () => {
  const w = read([
    linked,
    entry('P2', 'doing'),
    entry('P3', 'next'),
    entry('P4', 'waiting', { wait: { piece: 'P7' } }),
    entry('P5', 'paused', { until: '2026-06-01' }),
    entry('P6', 'done'),
    entry('P7', 'done', { at: at(-2880) }),
  ]);
  const place = placeOf(w, whoseOf(w, 'owner'), false);
  const { open, today } = groupedBy(w, piecesOf(w, place, { asks: new Set() }));
  assert.deepEqual(
    [...byLine(w, [...open, ...today]).values()].map(group => group.map(p => p.unit.record?.id)),
    [['P2', 'P1'], ['P3'], ['P4'], ['P5'], ['P6']],
  );
});
test('a legacy-only read keeps the board and does not change its owner or expose remote records', () => {
  const w = read([entry('old', 'doing', { legacy: true })]);
  assert.deepEqual(whoseOf(w, 'assistant').kind, 'above');
  const rows = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual(
    rows.map(p => p.unit.id),
    ['gate'],
  );
  assert.equal(rows[0].unit.record, undefined);
});
test('a link to an earlier run does not take the new ticket of the same number', () => {
  const w = read([linked]);
  w.boards.purposes = [];
  w.boards.tickets = [loneOf('T1', 'working', { board: 'gate' })];
  w.boards.starts = { gate: at(3) };
  const rows = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual(rows.map(p => p.unit.id).sort(), ['P1', 'gate#T1']);
});
