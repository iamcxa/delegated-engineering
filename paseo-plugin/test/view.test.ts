import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  belongsTo,
  countedBy,
  firstOf,
  courseOf,
  homeOf,
  inTurn,
  madeIn,
  movesOf,
  namedOf,
  piecesOf,
  placeOf,
  underWayOf,
} from '../client/work/view.ts';
import { clock, everyUnit, lastDoing, overWord, whenOf, whoOf } from '../client/work/model.ts';
import { inOrder, whoseOf } from '../client/work/whose.ts';
import type { Maker, Question, Step, Work } from '../shared/work.ts';
import { agent, at, loneOf, purposeOf, question, stepOf, workOf } from './work-harness.ts';

const [worker, stranger] = ['2', '3'].map(digit => agent.replaceAll('1', digit));
const maker = (more: Partial<Maker> = {}): Maker => ({
  ...{ name: 'painter', created: at(30), parent: null, task: null, ticket: null },
  ...more,
});
const wait = (id: string, more: Partial<Question> = {}) => question({ id, key: `shed#${id}`, board: 'shed', ...more });
const signed = (state: Step['state'], id: string, more = {}) => stepOf(state, { id, by: agent, ...more });
const shed = purposeOf('shed', [signed('done', 'T01'), signed('working', 'T02')]);
const roof = purposeOf('roof', [signed('waiting', 'T01', { questions: ['shed#Q1'] })]);
const seen = (work: Work, off: boolean, who = agent, opened?: string) => placeOf(work, whoseOf(work, who), off, opened);

test('a filter he took off stays off for the next conversation, and no record is not the same as off', () => {
  const work = workOf({ purposes: [shed] });
  const off = seen(work, true);
  assert.ok(off.kind === 'all');
  assert.deepEqual([off.missing, off.back?.id], [false, agent]);
  const none = seen(work, false, stranger);
  assert.ok(none.kind === 'all');
  assert.deepEqual([none.missing, none.back], [true, undefined]);
  assert.equal(seen(work, false).kind, 'mine');
  assert.equal(seen(work, false, stranger, 'shed').kind, 'work');
  assert.equal(seen(work, false, agent, 'gone').kind, 'mine', 'work that left the records is closed');
});

test('the filter names the agent, or the work when only a label or finished work leads there', () => {
  const door = (state: Step['state']) => loneOf('T07', state, { by: agent, card: 'dev/door', name: 'the door' });
  const named = (work: Work, who: string) => {
    const whose = whoseOf(work, who);
    assert.ok(whose.kind !== 'none');
    return namedOf(work, whose);
  };
  const boards = {
    purposes: [shed],
    agents: { [worker]: maker({ task: 'door' }), [stranger]: maker({ parent: agent }) },
  };
  const people = { [agent]: { name: 'first officer', seat: null } };
  assert.deepEqual(named(workOf({ ...boards, tickets: [door('working')] }), worker), {
    name: 'the door',
    note: 'filterLabel',
  });
  assert.deepEqual(named(workOf({ ...boards, tickets: [door('done')] }), worker), {
    name: 'the door',
    note: 'filterOver',
  });
  assert.deepEqual(named(workOf({ ...boards, people }), agent), { name: 'first officer' });
  assert.equal(named(workOf({ ...boards, people }), stranger).note, 'filterAbove');
});

test('every waiting question is shown or counted with the others, also one another agent hung on this work', () => {
  const people = { [agent]: { name: null, seat: null }, [stranger]: { name: null, seat: null } };
  const questions = [
    wait('Q1', { by: stranger }),
    wait('Q2'),
    wait('Q3', { by: worker }),
    wait('Q4', { by: stranger }),
    wait('Q5', { by: null }),
  ];
  const work = workOf({ purposes: [shed, roof], questions, people });
  const place = seen(work, false);
  const mine = questions.filter(belongsTo(place));
  const others = questions.filter(row => !belongsTo(place)(row));
  assert.deepEqual(
    [inOrder(work, mine).map(({ row }) => row.id), others.map(row => row.id)],
    [
      ['Q1', 'Q2'],
      ['Q3', 'Q4', 'Q5'],
    ],
  );
  const asks = new Set(mine.map(row => row.key));
  assert.deepEqual(
    piecesOf(work, place, { asks }).map(({ unit, state }) => [unit.id, state]),
    [
      ['shed', 'moving'],
      ['roof', 'his'],
    ],
  );
  const opened = questions.filter(belongsTo(seen(work, false, agent, 'roof')));
  assert.deepEqual(
    opened.map(row => row.id),
    ['Q1'],
    'opened work has its own questions alone',
  );
});

test('work is told by what it does now: moving, stuck, not begun, left alone, or over', () => {
  const day = 24 * 60;
  const last = { last: at(day * 3) };
  const states = (work: Work) =>
    Object.fromEntries(
      piecesOf(work, { kind: 'all', missing: false }, { asks: new Set() }).map(row => [row.unit.id, row.state]),
    );
  const purposes = [
    purposeOf('moves', [signed('working', 'T01'), signed('stuck', 'T02')], last),
    purposeOf('stuck', [signed('stuck', 'T01', { state_since: at(61) }), signed('todo', 'T02')], { last: at(61) }),
    purposeOf('long', [signed('stuck', 'T01'), signed('todo', 'T02')], { last: at(0) }),
    purposeOf('word', [signed('stuck', 'T01', { state_since: at(day) }), signed('todo', 'T02')], { last: at(0) }),
    purposeOf('next', [signed('queued', 'T01')], last),
    purposeOf('left', [signed('todo', 'T01')], { last: at(0) }),
    purposeOf('over', [signed('done', 'T01')], last),
    purposeOf('closed', [signed('unfinished', 'T01')], { ...last, finished: at(1) }),
    purposeOf('empty', [], last),
  ];
  const work = workOf({ purposes, tickets: [loneOf('T9', 'skipped')] }, { at: at(day * 3 + 60) });
  assert.deepEqual(everyUnit(work).slice(-4).map(overWord), ['done', 'unfinished', 'done', 'notDoing']);
  assert.deepEqual(states(work), {
    ...{ moves: 'moving', stuck: 'stuck', long: 'old', word: 'stuck', next: 'next', left: 'old' },
    ...{ over: 'done', closed: 'done' },
    'shared#T9': 'done',
  });
});

test('stuck work stands first, then what moves with a stuck step in it, then the rest, and what does not show is counted', () => {
  const people = { [agent]: { name: 'first officer', seat: null }, [worker]: { name: 'painter', seat: null } };
  const day = 24 * 60;
  const last = (minute: number) => ({ last: at(day * 4 + minute) });
  const purposes = [
    purposeOf('new', [signed('working', 'T01')], { by: agent, ...last(4) }),
    purposeOf('partly', [signed('working', 'T01'), signed('stuck', 'T02')], { by: worker, ...last(3) }),
    purposeOf('promised', [signed('announced', 'T01')], { by: worker, last: at(0) }),
    purposeOf('stuck', [signed('stuck', 'T01')], { by: worker, ...last(1) }),
    purposeOf('asks', [signed('waiting', 'T01', { questions: ['shed#Q1'] })], { by: agent, ...last(2) }),
    purposeOf('paused', [signed('paused', 'T01')], { by: agent, ...last(0) }),
    purposeOf('left', [signed('todo', 'T01')], { by: agent, last: at(0) }),
  ];
  const work = workOf({ purposes, people }, { at: at(day * 4 + 5) });
  const pieces = piecesOf(work, { kind: 'all', missing: false }, { asks: new Set(['shed#Q1']) });
  const ids = (rows: typeof pieces) => rows.map(({ unit }) => unit.id);
  assert.deepEqual(ids(underWayOf(pieces)), ['stuck', 'partly', 'new', 'promised', 'paused', 'asks']);
  assert.deepEqual(countedBy(pieces.filter(({ unit }) => unit.id !== 'stuck')), [
    { state: 'moving', count: 2 },
    { state: 'announced', count: 1 },
    { state: 'paused', count: 1 },
    { state: 'his', count: 1 },
    { state: 'old', count: 1 },
  ]);
});

test('work left with nothing but his answer and what stands behind it is his to move', () => {
  const asks = signed('waiting', 'T01', { title: 'pick a red', questions: ['shed#Q1'] });
  const behind = signed('queued', 'T02', { title: 'paint', waits_for_id: 'T01' });
  const last = signed('paused', 'T03', { title: 'dry', waits_for_id: 'T02' });
  const state = (...steps: Step[]) =>
    piecesOf(
      workOf({ purposes: [purposeOf('shed', steps)] }),
      { kind: 'all', missing: false },
      { asks: new Set(['shed#Q1']) },
    )[0].state;
  assert.equal(state(asks, behind, last), 'his');
  assert.equal(state(asks, behind, signed('todo', 'T04')), 'next');
  assert.equal(state(asks, signed('stuck', 'T02', { waits_for_id: 'T01' })), 'stuck');
  const namesake = signed('todo', 'T04', { title: 'pick a red' });
  assert.equal(state(asks, namesake, signed('paused', 'T05', { waits_for_id: 'T04' })), 'paused');
  const ring = [signed('queued', 'T06', { waits_for_id: 'T07' }), signed('queued', 'T07', { waits_for_id: 'T06' })];
  assert.equal(state(asks, ...ring), 'next');
});

test('of the first rows one runs when anything does, and the order stays', () => {
  const runs = (row: string) => row.startsWith('run');
  const first = (...rows: string[]) => firstOf(rows, 3, runs);
  assert.deepEqual(first('stuck1', 'stuck2', 'stuck3', 'run1', 'run2'), ['stuck1', 'stuck2', 'run1']);
  assert.deepEqual(first('stuck1', 'run1', 'run2', 'run3'), ['stuck1', 'run1', 'run2']);
  assert.deepEqual(first('stuck1', 'stuck2', 'stuck3', 'asks'), ['stuck1', 'stuck2', 'stuck3']);
  assert.deepEqual(first('run1'), ['run1']);
});

test('work that waits for an agent that is gone alone is not his to move, and with another question it is', () => {
  const asks = (...ids: string[]) => purposeOf('roof', [signed('waiting', 'T01', { questions: ids })]);
  const state = (row: ReturnType<typeof asks>) =>
    piecesOf(
      workOf({ purposes: [row] }),
      { kind: 'all', missing: false },
      { asks: new Set(['q1', 'q2']), gone: new Set(['q1']) },
    )[0].state;
  assert.deepEqual([state(asks('q1')), state(asks('q1', 'q2')), state(asks('q2'))], ['lost', 'his', 'his']);
});

test('once he has answered, the work no longer waits for him, whoever has read the answer', () => {
  const roof = purposeOf('roof', [
    signed('waiting', 'T01', { questions: ['q1', 'q2'] }),
    signed('todo', 'T02', { waits_for_id: 'T01' }),
  ]);
  const state = (asks: string[], told: string[]) =>
    piecesOf(
      workOf({ purposes: [roof] }),
      { kind: 'all', missing: false },
      { asks: new Set(asks), told: new Set(told) },
    )[0]?.state;
  assert.deepEqual([state(['q1'], ['q2']), state([], ['q1', 'q2']), state(['q1', 'q2'], [])], ['his', 'told', 'his']);
});

test('the steps of a piece of work begin with what is stuck and end with what was done first', () => {
  const steps = [
    signed('done', 'T01', { ended: at(1) }),
    signed('todo', 'T02'),
    signed('done', 'T03', { ended: at(2) }),
    signed('working', 'T04'),
    signed('waiting', 'T05'),
    signed('stuck', 'T06'),
  ];
  assert.deepEqual(
    inTurn(steps).map(({ id }) => id),
    ['T06', 'T05', 'T04', 'T02', 'T03', 'T01'],
  );
});

test('what nobody is at any more is told as past', () => {
  const said = (what?: string) => lastDoing(what, (word, args) => `${word} ${args?.what}`);
  assert.deepEqual([said('正在畫圖'), said('畫圖'), said()], ['lastDoing 畫圖', 'lastDoing 畫圖', undefined]);
});

test('a time is told as how long ago until it is seven days old', () => {
  const day = 24 * 60;
  const told = (minutes: number) =>
    whenOf(at(0), at(minutes), (word, args) => [word, args?.count ?? args?.time].join(' '));
  assert.deepEqual([told(0), told(12), told(200)], ['justNow ', 'ago minutes 12', 'ago hours 3']);
  assert.deepEqual([told(7 * day - 1), told(7 * day)], ['ago days 6', clock(at(0))]);
});

test('a name written for one agent stands before its seat and its own title', () => {
  const people = { [agent]: { name: 'Painter FO: paints', seat: 'paint-fo' } };
  const named = (names: Work['names']) => whoOf(workOf({ people }, { names }), agent);
  assert.equal(named({}), 'paint-fo');
  assert.equal(named({ 'paint-fo': 'painter' }), 'painter');
  assert.equal(named({ 'paint-fo': 'painter', [agent]: 'first painter' }), 'first painter');
});

test('work with several steps under way says what is stuck, what waits for him, the newest move and how many more', () => {
  const steps = [
    signed('working', 'T01', { updated: at(1) }),
    signed('working', 'T02', { updated: at(9) }),
    signed('waiting', 'T03', { questions: ['shed#Q1', 'shed#Q2'] }),
    signed('stuck', 'T04', { state_since: at(8) }),
    signed('stuck', 'T06', { state_since: at(3) }),
    signed('done', 'T05', { questions: ['shed#Q3'] }),
  ];
  const { stuck, held, asked, newest, others } = movesOf(steps, new Set(['shed#Q1', 'shed#Q3']));
  assert.deepEqual([stuck?.id, held, asked, newest?.id, others], ['T06', 2, ['shed#Q1'], 'T02', 1]);
});

test('one open piece of work with steps of its own fills the panel', () => {
  const work = workOf({ purposes: [shed], tickets: [loneOf('T7', 'working', { by: stranger })] });
  assert.equal(homeOf(seen(work, false))?.id, 'shed');
  assert.equal(homeOf(seen(work, false, stranger)), undefined, 'a lone ticket has no steps');
  assert.equal(homeOf(seen(work, true)), undefined);
  const finished = { finished: at(2), steps: [signed('done', 'T01')] };
  const over = workOf({ purposes: [{ ...shed, ...finished }] });
  const courses = (work: Work) => courseOf(work, seen(work, false))?.id;
  assert.deepEqual([courses(work), courses(over), homeOf(seen(over, false))], ['shed', 'shed', undefined]);
  const two = workOf({ purposes: ['shed', 'gate'].map(id => ({ ...shed, ...finished, id })) });
  assert.equal(courses(two), undefined, 'of several that are finished none is shown whole');
});

test('the lists of an agent hold what its own steps did and made, and those of everybody hold all, once', () => {
  const made = (id: string) => ({ activity: [{ id, at: at(1), text: 'Painted' }] });
  const steps = [signed('done', 'T01', made('a1')), stepOf('working', { id: 'T02', by: worker, ...made('a2') })];
  const board = purposeOf('barn', steps, { activity: [...made('a1').activity, ...made('a2').activity] });
  const again = purposeOf('copy', steps, { same_as: 'barn', activity: made('a1').activity });
  const door = purposeOf('door', [signed('working', 'T09')]);
  const work = workOf({ purposes: [board, again, door] });
  const ids = (off: boolean) => madeIn(work, seen(work, off)).activity.map(({ row }) => row.id);
  assert.deepEqual([ids(false), ids(true)], [['a1'], ['a1', 'a2']]);
  const alone = workOf({ purposes: [board] });
  assert.equal(madeIn(alone, seen(alone, false)).activity.length, 2, 'its one piece of work is shown whole');
});
