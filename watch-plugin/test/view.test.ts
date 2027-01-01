import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  belongsTo,
  byLine,
  byAgent,
  groupedBy,
  homeOf,
  madeIn,
  movesIn,
  movesOf,
  namedOf,
  piecesOf,
  placeOf,
} from '../client/work/view.ts';
import { clock, everyUnit, lastDoing, overWord, signersOf, whenOf, whoOf } from '../client/work/model.ts';
import { blocksOf } from '../client/work/halts.ts';
import { pillOf } from '../client/work/pill-says.ts';
import { sayIn } from '../client/work/words.ts';
import { inOrder, whoseOf, lineOf, ownerOf } from '../client/work/whose.ts';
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
const seen = (work: Work, off: boolean, who = agent) => placeOf(whoseOf(work, who), off);

test('a filter he took off stays off for the next conversation, and no record is not the same as off', () => {
  const work = workOf({ purposes: [shed] });
  const off = seen(work, true);
  assert.ok(off.kind === 'all');
  assert.deepEqual([off.missing, off.back?.id], [false, agent]);
  const none = seen(work, false, stranger);
  assert.ok(none.kind === 'all');
  assert.deepEqual([none.missing, none.back], [true, undefined]);
  assert.equal(seen(work, false).kind, 'mine');
});

test('the filter names the agent, or the work when only a label or finished work leads there', () => {
  const door = (state: Step['state']) => loneOf('T07', state, { by: agent, card: 'dev/door', name: 'the door' });
  const named = (work: Work, who: string) => {
    const whose = whoseOf(work, who);
    assert.ok(whose.kind !== 'none');
    return namedOf(work, whose, (word, args) => [word, args?.name].filter(Boolean).join(' '));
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
  assert.deepEqual(
    named(workOf({ ...boards, people }), agent),
    { name: 'first officer' },
    'the title of its conversation',
  );
  assert.equal(named(workOf({ ...boards, people }), stranger).note, 'filterAbove');
});

test('with one agent in view a question stands with who asked it, and with one piece of work with that work', () => {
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
    [inOrder(work, mine, []).map(row => row.id), others.map(row => row.id)],
    [['Q2'], ['Q1', 'Q3', 'Q4', 'Q5']],
  );
  const asks = new Set(questions.map(row => row.key));
  assert.deepEqual(
    piecesOf(work, place, { asks }).map(({ unit, state }) => [unit.id, state]),
    [
      ['shed', 'moving'],
      ['roof', 'his'],
    ],
  );
  const opened = questions.filter(belongsTo({ kind: 'work', unit: everyUnit(work).find(unit => unit.id === 'roof')! }));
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

test('every piece of work stands in one group of the bar, what is his first, and what was done counts on its own day', () => {
  const day = 24 * 60;
  const last = (minute: number) => ({ last: at(day * 4 + minute) });
  const done = (id: string, minute: number) => loneOf(id, 'done', { ended: at(minute), updated: at(minute) });
  const purposes = [
    purposeOf('new', [signed('working', 'T01')], last(4)),
    purposeOf('partly', [signed('working', 'T01'), signed('stuck', 'T02')], last(3)),
    purposeOf('promised', [signed('announced', 'T01')], { last: at(0) }),
    purposeOf('stuck', [signed('stuck', 'T01')], last(1)),
    purposeOf('asks', [signed('waiting', 'T01', { questions: ['shed#Q1'] })], last(2)),
    purposeOf('lost', [signed('waiting', 'T01', { questions: ['shed#Q2'] })], last(0)),
    purposeOf('paused', [signed('paused', 'T01')], last(0)),
    purposeOf('left', [signed('todo', 'T01')], { last: at(0) }),
    purposeOf('closed', [signed('unfinished', 'T01')], { ...last(2), finished: at(day * 4 + 2) }),
    purposeOf('all dropped', [signed('skipped', 'T01', { ended: at(day * 4 + 1) })], last(1)),
    purposeOf(
      'rest dropped',
      [signed('done', 'T01', { ended: at(day) }), signed('skipped', 'T02', { ended: at(day * 4 + 1) })],
      last(1),
    ),
  ];
  const tickets = [
    done('today', day * 4 + 1),
    done('before', day * 2),
    loneOf('dropped', 'skipped', { ended: at(day * 4) }),
    done('a year ago', day * 4 + 1 - 365 * day),
  ];
  const work = workOf({ purposes, tickets }, { at: at(day * 4 + 5) });
  const asked = { asks: new Set(['shed#Q1', 'shed#Q2']), gone: new Set(['shed#Q2']) };
  const groups = groupedBy(work, piecesOf(work, { kind: 'all', missing: false }, asked));
  const ids = Object.fromEntries(Object.entries(groups).map(([name, rows]) => [name, rows.map(({ unit }) => unit.id)]));
  assert.deepEqual(ids, {
    today: ['shared#today'],
    moving: ['partly', 'new'],
    his: ['asks', 'lost'],
    waits: ['paused', 'promised', 'left'],
    stuck: ['stuck'],
    open: ['asks', 'lost', 'stuck', 'partly', 'new', 'paused', 'promised', 'left'],
  });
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
  assert.equal(state(asks, behind, signed('todo', 'T04')), 'his');
  assert.equal(state(asks, signed('stuck', 'T02', { waits_for_id: 'T01' })), 'stuck');
  const namesake = signed('todo', 'T04', { title: 'pick a red' });
  assert.equal(state(asks, namesake, signed('paused', 'T05', { waits_for_id: 'T04' })), 'paused');
  const ring = [signed('queued', 'T06', { waits_for_id: 'T07' }), signed('queued', 'T07', { waits_for_id: 'T06' })];
  assert.equal(state(asks, ...ring), 'next');
});

test('work stands as stuck once every agent at it has stopped, and not before; his own part of it stays his', () => {
  const by = (id: string, name: string) => signed('working', name, { by: id });
  const state = (halted: string[], ...steps: Step[]) => {
    const work = workOf({ purposes: [purposeOf('shed', steps)] });
    const asked = {
      asks: new Set(['shed#Q1']),
      halted: new Map(
        work.boards.purposes[0].steps.filter(step => halted.includes(step.by ?? '')).map(step => [step, true]),
      ),
    };
    const groups = groupedBy(work, piecesOf(work, { kind: 'all', missing: false }, asked));
    return [groups.open[0].state, groups.stuck.length, groups.moving.length];
  };
  const [one, two] = [by('a', 'T01'), by('b', 'T02')];
  assert.deepEqual(state([], one, two), ['moving', 0, 1]);
  assert.deepEqual(state(['a'], one, two), ['moving', 0, 1]);
  assert.deepEqual(state(['a', 'b'], one, two), ['halted', 1, 0]);
  const held = signed('stuck', 'T04', { by: 'c' });
  assert.deepEqual(state(['c'], held), ['halted', 1, 0], 'whatever else holds it');
  assert.deepEqual(
    [state(['a'], held), state(['a'], one, held)],
    [
      ['stuck', 1, 0],
      ['halted', 1, 0],
    ],
  );
  assert.deepEqual(state(['a'], signed('waiting', 'T03', { by: 'a', questions: ['shed#Q1'] })), ['his', 0, 0]);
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

test('what nobody is at any more is told as past', () => {
  const said = (what?: string) => lastDoing(what, (word, args) => `${word} ${args?.what}`);
  assert.deepEqual([said('正在畫圖'), said('畫圖'), said()], ['lastDoing 畫圖', 'lastDoing 畫圖', undefined]);
});

test('a time is told as how long ago until it is seven days old', () => {
  const day = 24 * 60;
  const told = (minutes: number) =>
    whenOf(at(0), at(minutes), (word, args) => [word, args?.count ?? args?.time].join(' '));
  assert.deepEqual([told(0), told(12), told(200)], ['justNow ', 'ago minutes 12', 'ago hours 3']);
  assert.deepEqual([told(6 * day), told(7 * day)], ['ago days 6', clock(at(0))]);
});

test('one conversation keeps its title when the seat or agent has an alias', () => {
  const people = { [agent]: { name: 'Painter FO: paints', seat: 'paint-fo' } };
  const named = (names: Work['names']) => whoOf(workOf({ people }, { names }), agent);
  assert.equal(named({}), 'Painter FO: paints');
  assert.equal(named({ 'paint-fo': 'painter' }), 'Painter FO: paints');
  assert.equal(named({ 'paint-fo': 'painter', [agent]: 'first painter' }), 'Painter FO: paints');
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
  assert.equal(homeOf(seen(over, false)), undefined);
});

test('an agent’s page tells what its own steps did and what it signed itself, everybody’s tells all, once', () => {
  const noted = (id: string, by: string | null, ticket: string | null = null) => ({
    id,
    at: at(1),
    by,
    text: 'Painted',
    ticket,
  });
  const line = (stage: string) => [{ at: at(2), by: null, stage, notes: [] }];
  const steps = [
    signed('done', 'T01', { line: line('mine') }),
    stepOf('working', { id: 'T02', by: worker, line: line('its') }),
  ];
  const activity = [
    noted('on mine', worker, 'T01'),
    noted('by me', agent, 'T02'),
    noted('no word of whose', null),
    noted('its', worker, 'T02'),
  ];
  const board = purposeOf('barn', steps, { activity });
  const again = purposeOf('copy', steps, { same_as: 'barn', activity });
  const door = purposeOf('door', [signed('working', 'T09', { line: line('door') })]);
  const work = workOf({ purposes: [board, again, door] });
  const told = (place: ReturnType<typeof seen>, of = work) => [
    madeIn(of, place).activity.map(({ row }) => row.id),
    movesIn(of, place).map(({ stage }) => stage),
  ];
  assert.deepEqual(told(seen(work, false)), [
    ['on mine', 'by me'],
    ['mine', 'door'],
  ]);
  assert.deepEqual(told(seen(work, true)), [activity.map(({ id }) => id), ['mine', 'its', 'door']]);
  const alone = workOf({ purposes: [board] });
  assert.deepEqual(
    told(seen(alone, false), alone),
    [activity.map(({ id }) => id), ['mine', 'its']],
    'its one piece of work is shown whole',
  );
});

test('a piece of work is held by who is at the step it is at, and by nobody where two are or it is over', () => {
  const by = (state: Step['state'], who: string | null, minute: number, more = {}) =>
    stepOf(state, { id: `T${minute}`, by: who, updated: at(minute), ...more });
  const past = [by('done', agent, 1), by('done', agent, 2)];
  const of = (...steps: Step[]) => {
    const { holds, signers } = signersOf(purposeOf('shed', steps));
    return [holds, signers];
  };
  assert.deepEqual(of(...past, by('working', worker, 3)), [worker, [worker, agent]]);
  assert.deepEqual(of(...past, by('working', worker, 3), by('stuck', agent, 4)), [undefined, [agent, worker]]);
  assert.deepEqual(of(...past, by('working', null, 3)), [undefined, [agent]]);
  assert.deepEqual(of(...past, by('todo', worker, 3), by('todo', stranger, 4)), [worker, [stranger, worker, agent]]);
  const needs = { needs: { what: null, since: at(0) } };
  assert.deepEqual(of(...past, by('todo', stranger, 3), by('queued', worker, 4, needs))[0], worker);
  assert.deepEqual(of(...past), [undefined, [agent]]);
  assert.deepEqual(of(), [undefined, []]);
  const alone = (state: Step['state']) => {
    const { holds, signers } = signersOf(loneOf('T1', state, { by: agent }));
    return [holds, signers];
  };
  assert.deepEqual(
    [alone('working'), alone('todo')],
    [
      [agent, [agent]],
      [agent, [agent]],
    ],
  );
  for (const state of ['done', 'skipped', 'unfinished'] as const) assert.deepEqual(alone(state), [undefined, [agent]]);
});

test('piece paging follows each agent and the displayed lines', async () => {
  const { pageOrder } = await import('../client/work/view.ts');
  const work = workOf({
    tickets: [
      loneOf('T3', 'todo', { by: worker }),
      loneOf('T2', 'working', { by: agent }),
      loneOf('T1', 'todo', { by: agent }),
    ],
  });
  const place = seen(work, true);
  const rows = piecesOf(work, place, { asks: new Set() });
  assert.deepEqual(
    pageOrder(work, place, rows).map(p => p.unit.row.id),
    ['T2', 'T1', 'T3'],
  );
  const mine = seen(work, false);
  assert.deepEqual(
    pageOrder(work, mine, rows.slice().reverse()).map(p => p.unit.row.id),
    ['T2', 'T1', 'T3'],
  );
});

test('a worker taking over a stuck piece keeps it on the owner page and in the pill until work resumes', () => {
  const agents = { [worker]: maker({ parent: agent }), [stranger]: maker() };
  const mark = { by: agent, text: 'The paint is wet' };
  const other = loneOf('T2', 'stuck', { by: stranger });
  const line = [{ at: at(1), by: agent, stage: 'blocked', notes: [] }];
  for (const [by, state] of [
    [agent, 'stuck'],
    [worker, 'stuck'],
    [worker, 'working'],
  ] as const) {
    const ticket = loneOf('T1', state, { by, line, mark: state === 'stuck' ? mark : null });
    const work = workOf({ agents, tickets: [ticket, other] });
    const place = seen(work, false);
    assert.equal(place.kind, 'mine');
    const { open } = groupedBy(work, piecesOf(work, place, { asks: new Set() }));
    const doing = byLine(work, open).get('doing');
    assert.deepEqual(
      doing?.map(piece => piece.unit.id),
      ['shared#T1'],
    );
    const blocks = blocksOf(place, [], open);
    assert.equal(blocks.count, state === 'stuck' ? 1 : 0);
    const blocked = blocks.pieces.map(({ unit }) => ({ id: unit.id, name: unit.row.title }));
    const pill = pillOf(sayIn(true), {
      needs: [],
      questions: { mine: [], others: [] },
      blocks: { pieces: blocked.length, stops: 0, work: blocked[0] },
    });
    assert.equal(pill?.to.id, state === 'stuck' ? 'shared#T1' : undefined);
    if (state === 'stuck') assert.equal(blocks.pieces[0].unit.id, doing?.[0].unit.id);
  }
});

test('run starters own separate pages, questions, stops and groups below a common parent', () => {
  const ids = [agent, worker, stranger, 'joiner', 'mixer'];
  const parents = [null, agent, agent, worker, stranger];
  const agents = Object.fromEntries(ids.map((id, i) => [id, maker({ parent: parents[i] })]));
  const tickets = ids.map((by, i) => loneOf(`T${i}`, 'working', { by }));
  const questions = ids.map((by, i) => wait(`Q${i}`, { by }));
  const stopped = ids.map(id => ({ id, name: id, workspaceId: 'w', why: 'permission' as const, since: at(0) }));
  const work = workOf({ agents, tickets, questions, starters: ids.slice(0, 3) });
  const groups = byAgent(work, piecesOf(work, seen(work, true), { asks: new Set() }));
  assert.equal(groups.size, 3);
  for (const [id, team] of [
    [agent, [agent]],
    [worker, [worker, 'joiner']],
    [stranger, [stranger, 'mixer']],
  ] as const) {
    assert.deepEqual(
      groups.get(id)?.map(p => p.unit.row.by),
      team,
    );
    for (const open of team) {
      const place = seen(work, false, open);
      assert.ok(place.kind === 'mine');
      assert.equal(place.whose.id, id);
      assert.deepEqual(
        lineOf(work, open).map(a => a.id),
        open === id ? [id] : [open, id],
      );
      assert.deepEqual(
        questions.filter(belongsTo(place)).map(q => q.by),
        team,
      );
      assert.deepEqual(
        blocksOf(place, stopped, []).agents.map(a => a.id),
        team,
      );
      assert.deepEqual(
        place.whose.units.map(u => u.row.by),
        team,
      );
    }
  }
});

test('two agents cannot inherit a shared unknown parent even without starter history', () => {
  const agents = { [worker]: maker({ parent: agent }), [stranger]: maker({ parent: agent }) };
  for (const id of [worker, stranger]) assert.equal(ownerOf(workOf({ agents }), id).id, id);
});

test('midnight preserves recent minutes and hours before switching to calendar days', () => {
  const time = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute).toISOString();
  const when = (now: string) =>
    whenOf(time(1, 23, 57), now, (key, args) => [key, args?.count ?? args?.time].join(' ').trim());
  assert.deepEqual([time(2, 0, 3), time(2, 5, 56), time(2, 5, 57), time(3, 0)].map(when), [
    'ago minutes 6',
    'ago hours 5',
    'yesterdayShort',
    'ago days 2',
  ]);
});

test('working with an open question stays in doing with later, dependent or no other steps', () => {
  const current = signed('working', 'T1', { questions: ['shed#Q1'] });
  for (const later of [[signed('todo', 'T2')], [signed('queued', 'T2', { waits_for_id: 'T1' })], []]) {
    const work = workOf({ purposes: [purposeOf('shed', [current, ...later])] });
    const rows = piecesOf(work, seen(work, false), { asks: new Set(['shed#Q1']) });
    assert.deepEqual(
      byLine(work, rows)
        .get('doing')
        ?.map(p => p.state),
      ['moving'],
    );
  }
});

test('the progress list and piece paging share bet groups, register order and the idle fold', async () => {
  const { pageOrder, progressOrder } = await import('../client/work/view.ts');
  const old = at(60 - 3 * 1440);
  const item = (id: string, bet: string | null, last = at(0)) =>
    purposeOf(id, [signed('working', id, { updated: last })], { outcome: 'yard', bet, last });
  const work = workOf({
    agents: { [agent]: maker() },
    purposes: [
      item('loose', null),
      item('water', 'herbs'),
      item('lime', 'trees'),
      item('sow', 'herbs'),
      item('old', null, old),
      item('live', null, old),
      item('near', null, at(61 - 3 * 1440)),
      item('blocked', null, old),
      item('asked', null, old),
      item('halt', null, old),
      item('asking', null, old),
    ],
  });
  const node = { state: 'moving' as const, moved: null, pieces: [], name: null, why: null };
  work.outcomes = [
    { ...node, id: 'yard', title: 'Yard', bets: ['trees', 'herbs'].map(id => ({ ...node, id, title: id })) },
  ];
  const place = seen(work, true);
  const pieces = piecesOf(work, place, { asks: new Set() });
  const piece = (id: string) => pieces.find(p => p.unit.id === id)!;
  piece('blocked').steps[0].state = 'stuck';
  piece('asked').waiting = true;
  piece('halt').state = 'halted';
  piece('asking').state = 'asking';
  const record = { at: at(0), title: 'Pot', place: 'doing' as const, owner: agent, legacy: false };
  piece('water').unit.record = { ...record, id: 'P1', order: 3 };
  piece('sow').unit.record = { ...record, id: 'P2', order: 1 };
  piece('lime').unit.record = { ...record, id: 'P3', order: 2 };
  const live = (s: Step) => s.id === 'live';
  const { active, stale, check } = progressOrder(work, pieces, live);
  const names = (rows: typeof pieces) => rows.map(p => p.unit.id);
  assert.deepEqual(names(stale), ['old']);
  assert.deepEqual(
    active.map(group => names(group)),
    [['sow', 'water'], ['lime'], ['loose', 'live', 'near', 'asked', 'asking']],
  );
  assert.deepEqual(names(pageOrder(work, place, pieces, live)), names([...check, ...active.flat(), ...stale]));
});

test('a hand request or swap yields the front of the queue', () => {
  const work = workOf({ tickets: ['a', 'b', 'c'].map(id => loneOf(id, 'todo')) });
  const pieces = piecesOf(work, seen(work, true), { asks: new Set() });
  for (const [i, p] of pieces.entries()) {
    p.unit.record = {
      id: p.unit.row.id,
      title: 'Pot',
      place: 'next',
      at: at(0),
      owner: agent,
      legacy: false,
      order: i + 1,
    };
  }
  pieces[0].unit.record!.requested = { at: at(1), to: agent };
  work.register = {
    pieces: [],
    failed: [],
    cut: false,
    events: [{ kind: 'first', swap: 'b', id: 'd', at: at(0), by: agent, v: 1 }],
  };
  assert.deepEqual(
    byLine(work, pieces)
      .get('next')
      ?.map(p => p.unit.row.id),
    ['c', 'a', 'b'],
  );
});

test('the linked bet comes first in progress and paging and a bet label without a matching card stays loose', async () => {
  const { pageOrder, progressOrder } = await import('../client/work/view.ts');
  const work = workOf({
    tickets: ['loose', 'first', 'second'].map((id, i) =>
      loneOf(id, 'working', { by: agent, card: id, outcome: 'yard', bet: 'first', updated: at(45 - i) }),
    ),
  });
  const node = { state: 'moving' as const, moved: null, name: null, why: null };
  const bets = ['first', 'second'].map(id => ({
    ...node,
    id,
    title: id,
    pieces: [{ ...node, key: id, title: id, stages: [], stage: null, owner: null, pr: null }],
  }));
  work.outcomes = [{ ...node, id: 'yard', title: 'Yard', pieces: [], bets }];
  work.goals = {
    bets: bets.map(b => ({ ...b, outcome: 'yard', goal: 'Yard' })),
    links: { [agent]: 'second' },
    failed: false,
  };
  const place = seen(work, false);
  const pieces = piecesOf(work, place, { asks: new Set() });
  const order = progressOrder(work, pieces, () => false, place);
  assert.deepEqual(
    order.active.flat().map(p => p.steps[0].card),
    ['second', 'first', 'loose'],
  );
  assert.deepEqual(pageOrder(work, place, pieces), order.active.flat());
  const front = order.active[0][0];
  const arrival = { ...front, unit: { ...front.unit, id: 'arrival' } };
  const held = progressOrder(work, [...pieces, arrival], () => false, place, undefined, [], {
    hold: true,
    before: order.positions,
  });
  assert.deepEqual(
    held.active.map(rows => rows.map(p => p.unit.id)),
    [[front.unit.id, 'arrival'], ...order.active.slice(1).map(rows => rows.map(p => p.unit.id))],
  );
  work.boards.agents[worker] = maker({ parent: agent });
  work.boards.agents[agent] = maker();
  work.goals.links[worker] = 'first';
  const missing = { kind: 'all', missing: true } as const;
  const viaWorker = progressOrder(work, pieces, () => false, missing, worker);
  assert.deepEqual(viaWorker.active, order.active);
  assert.deepEqual(
    pageOrder(work, missing, pieces, () => false, worker),
    order.active.flat(),
  );
  delete work.boards.agents[worker];
  const line = lineOf(work, worker, maker({ parent: agent })).map(row => row.id);
  assert.deepEqual(progressOrder(work, pieces, () => false, missing, worker, line).active, order.active);
  assert.deepEqual(
    pageOrder(work, missing, pieces, () => false, worker, line),
    order.active.flat(),
  );
});

test('each doing piece has one place and counts once for a conversation and for everyone', async () => {
  const { progressOrder, pageOrder } = await import('../client/work/view.ts');
  type Piece = import('../client/work/view.ts').Piece;
  type RecordRow = import('../shared/work.ts').Registered;
  const work = workOf({ agents: { [agent]: maker() }, purposes: [shed] });
  const yesterday = at(60 - 30 * 60);
  const old = at(60 - 4 * 1440);
  const link = { board: 'missing', ticket: null, run: old };
  const helper = { id: worker, name: 'Helper', workspaceId: 'garden', why: 'permission' as const, since: yesterday };
  type Sample = [string, string, Piece['state'], Step['state'] | null, Partial<RecordRow>?, Partial<Piece>?];
  const table: Sample[] = [
    ['question here', 'yours', 'his', 'waiting'],
    ['stop here', 'yours', 'halted', 'working'],
    ['needs', 'needs', 'needs', 'working'],
    ['other asker', 'his', 'his', 'waiting'],
    ['lost asker', 'lost', 'lost', 'waiting'],
    ['other stop', 'halted', 'halted', 'working'],
    ['stuck', 'stuck', 'stuck', 'stuck'],
    ['stuck for days', 'stuck', 'old', 'stuck', { at: old }],
    ['stuck and gone', 'stuck', 'stuck', 'stuck', { owner: stranger }],
    ['gone', 'gone', 'silent', 'silent', { owner: stranger }],
    ['quiet', 'silent', 'silent', 'silent'],
    ['not begun', 'late', 'next', 'todo'],
    ['no board', 'late', 'moving', null],
    ['answered', 'late', 'told', 'waiting'],
    ['asked', 'late', 'asking', 'waiting'],
    ['removed', 'late', 'dropped', 'waiting'],
    ['requested', 'late', 'next', null, { requested: { at: yesterday, to: agent } }],
    ['working', 'active', 'moving', 'working'],
    ['live', 'active', 'moving', 'todo', { owner: stranger }],
    ['promised tomorrow', 'active', 'announced', 'announced'],
    ['paused step', 'active', 'paused', 'paused'],
    ['dependent', 'active', 'old', 'queued'],
    ['put off', 'active', 'resting', 'waiting'],
    ['noted', 'active', 'noting', 'waiting'],
    ['helper', 'active', 'moving', 'todo', {}, { quiet: [helper] }],
    ['missing board', 'active', 'moving', null, { link }],
    ['recent record', 'active', 'next', 'todo', { at: at(59) }],
    ['recent board', 'active', 'moving', 'todo'],
    ['one day', 'late', 'next', 'todo', { at: at(60 - 1440) }],
    ['three days', 'stale', 'silent', 'silent', { at: old }],
    ['paused two days', 'paused', 'moving', null, { place: 'paused', at: at(60 - 2880), until: at(60 + 1440) }],
    ['wait piece', 'waiting', 'moving', null, { place: 'waiting', wait: { piece: 'P8' } }],
    ['wait day', 'waiting', 'moving', null, { place: 'waiting', wait: { day: at(60 + 1440) } }],
  ];
  const targets = new Set(['question here', 'stop here']);
  const sample = ([id, , state, step, more, flags]: Sample) => {
    const last = id === 'recent board' ? at(10) : id === 'recent record' ? yesterday : (more?.at ?? yesterday);
    const record: RecordRow = {
      id,
      title: id,
      at: yesterday,
      owner: agent,
      place: 'doing',
      legacy: false,
      order: 1,
      ...more,
    };
    const steps = step ? [signed(step, id, { updated: last, eta: step === 'announced' ? at(1500) : null })] : [];
    const row = purposeOf(id, steps, { board: step ? id : '', last });
    const piece: Piece = { unit: { kind: 'purpose', id, row, state: 'working', record }, state, steps, ...flags };
    return piece;
  };
  for (const row of table) {
    const [id, expected] = row;
    const piece = sample(row);
    const live = (s: Step) => s.id === 'live';
    for (const place of [seen(work, false), seen(work, true)]) {
      const order = progressOrder(work, [piece], live, place, agent, [], { targets });
      const { check, active, yours, rest, count, stuck } = order;
      const slots = [...check, ...active.flat(), ...yours, ...rest.flatMap(s => s.rows)];
      assert.deepEqual(slots, [piece], id);
      assert.equal(order.positions.get(id)?.reason ?? order.positions.get(id)?.section, expected, id);
      assert.equal(count, check.length + active.flat().length + yours.length, id);
      assert.equal(stuck, Number(expected === 'stuck'), id);
      if (expected === 'stuck') assert.equal(blocksOf(place, [], [piece]).pieces.length, stuck, id);
      assert.deepEqual(pageOrder(work, place, [piece], live, agent, [], { targets }), slots, id);
    }
  }
});

test('a pop-up holds places and counts, then releases each changed section once', async () => {
  const { progressOrder, pageOrder } = await import('../client/work/view.ts');
  const work = workOf({ tickets: [loneOf('T3', 'working'), loneOf('T4', 'stuck'), loneOf('T5', 'working')] });
  const place = seen(work, true);
  const [first, second, arrival] = piecesOf(work, place, { asks: new Set() });
  const live = () => false;
  const initial = progressOrder(work, [first, second], live);
  assert.deepEqual(initial.ordered, [second, first]);
  assert.deepEqual(initial.moved, []);
  second.steps[0].state = 'working';
  second.state = 'moving';
  first.steps[0].state = 'stuck';
  first.state = 'stuck';
  const rows = [arrival, second, first];
  const hold = { before: initial.positions, hold: true };
  const held = progressOrder(work, rows, live, place, undefined, [], hold);
  assert.deepEqual(held.ordered, [second, first, arrival]);
  assert.deepEqual(held.check, [second]);
  assert.equal(held.current.get(first.unit.id)?.reason, 'stuck');
  assert.deepEqual([held.stuck, held.count], [1, 3]);
  assert.deepEqual(held.moved, []);
  assert.deepEqual(pageOrder(work, place, rows, live, undefined, [], hold), held.ordered);
  const released = progressOrder(work, rows, live, place, undefined, [], { before: held.positions });
  assert.deepEqual(released.check, [first]);
  assert.deepEqual(released.moved, [first, second]);
  second.steps[0].updated = at(52);
  const reread = progressOrder(work, rows, live, place, undefined, [], { before: released.positions, ungrouped: true });
  assert.deepEqual(reread.ordered, released.ordered);
  assert.deepEqual(reread.moved, []);
});
