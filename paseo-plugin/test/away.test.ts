import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { TakenAway, aboutPiece, aboutQuestion, sendAway } from '../server/away.ts';
import { Resting } from '../server/resting.ts';
import { talksOf } from '../server/discussion.ts';
import type { Paseo } from '../server/send-answer.ts';
import { holdFor } from '../shared/answer.ts';
import { isAway, pieceThing, stopsFor, questionThing, type Taken } from '../shared/away.ts';
import type { Purpose, Work } from '../shared/work.ts';
import { agent, at, loneOf, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

const helper = agent.replaceAll('1', '2');
const person = { name: null, seat: null, workspaceId: workspace };
const everyone = { [agent]: person, [helper]: person };
const board = `shared:${workspace}`;
const asks = question({ key: `${board}#Q1`, board });
const roof = loneOf('T01', 'working', { board, by: agent, title: 'the roof' });
const gate = loneOf('T02', 'working', { board, by: helper, title: 'the gate' });
const door = loneOf('T03', 'working', { board, by: helper, title: 'the door' });

// `left`: agents that are not there any more. What each agent gets is kept with how it breaks into its turn.
async function storeAt(t: TestContext, work: Work, left: string[] = [], moved: string[] = []) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-away-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(at(60)) });
  const got: [string, string, string][] = [];
  // `meanwhile`: what happens while an agent is looked up, once.
  const now: { work: Work; people: Work['boards']['people']; meanwhile?: () => void; provider: string } = {
    work,
    people: everyone,
    provider: 'codex',
  };
  const paseo = {
    agents: {
      ref: (id: string) => ({
        refresh: async () => {
          now.meanwhile?.();
          now.meanwhile = undefined;
          return !left.includes(id);
        },
        status: 'running',
        current: () => ({ provider: now.provider }),
        workspaceId: moved.includes(id) ? 'another' : workspace,
        send: async (text: string, { activeTurnBehavior }: { activeTurnBehavior: string }) =>
          void got.push([id === agent ? 'one' : 'two', activeTurnBehavior, text]),
      }),
    },
  } as unknown as Paseo;
  const fresh = async () => workOf({ ...now.work.boards, people: now.people });
  const sources = { fresh, begunOf: async () => 'as dark as' };
  const store = new TakenAway(join(folder, 'away.json'), sendAway(paseo, sources));
  let press = 0;
  const act = (what: Omit<Taken, 'project'> | undefined, name: 'away' | 'back') => {
    assert.ok(what);
    press += 1;
    return store.act({ ...what, project: '/project' }, name, String(press));
  };
  const later = async () => {
    t.mock.timers.tick(holdFor + 1);
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  };
  const away = () =>
    store
      .all('/project')
      .rows.filter(isAway)
      .map(({ key }) => key);
  return { store, act, later, away, got, now, folder };
}

test('who is told that a piece of work is taken away is the one at its current step, not the one that did most of it', () => {
  const [past, now] = ['one', 'two'];
  const done = ['T05', 'T06'].map(id => stepOf('done', { id, by: past }));
  const steps = [...done, stepOf('working', { id: 'T07', by: now })];
  const work = workOf({ purposes: [purposeOf('shed', steps, { by: past })] });
  assert.equal(aboutPiece(work, pieceThing('shed'))?.agent, now);
});

test('nothing happens for five seconds, and one agent alone is stopped: the one that has this piece of work and no other', async t => {
  const work = workOf({ tickets: [roof, gate, door] });
  const { store, act, later, away, got } = await storeAt(t, work);
  const [own, one] = [`${board}#T01`, `${board}#T02`].map(id => aboutPiece(work, pieceThing(id)));
  await act(own, 'away');
  assert.deepEqual([away(), got], [[], []]);
  await store.takeBack(store.all('/project').rows[0].id);
  await later();
  assert.deepEqual([away(), got], [[], []], 'taken back in time');
  await act(own, 'away');
  await act(one, 'away');
  await later();
  assert.deepEqual(away().sort(), [own?.key, one?.key].sort());
  assert.deepEqual(got.map(([who, how]) => [who, how]).sort(), [
    ['one', 'interrupt'],
    ['two', 'steer'],
  ]);
  assert.equal((await act(own, 'away')).refused, true, 'it is away already');
  await act(own, 'back');
  assert.ok(away().includes(own?.key ?? ''), 'while that counts down it is still away');
  await later();
  assert.deepEqual(away(), [one?.key]);
  assert.deepEqual([got.at(-1)?.[1], got.at(-1)?.[2].includes('Go on with it')], ['steer', true]);
  assert.deepEqual(store.all('/another').rows, []);
});

test('taking work away on another provider queues the notice unless the turn should stop', async t => {
  const work = workOf({ tickets: [roof, gate, door] });
  const { now, got, act, later } = await storeAt(t, work);
  now.provider = 'other';
  await act(aboutPiece(work, pieceThing(`${board}#T02`)), 'away');
  await later();
  await act(aboutPiece(work, pieceThing(`${board}#T01`)), 'away');
  await later();
  assert.deepEqual(
    got.map(([who, how]) => [who, how]),
    [
      ['two', 'queue'],
      ['one', 'interrupt'],
    ],
  );
});

test('an agent has a piece of work for itself only while nothing else of its is open', () => {
  const step = (id: string, by: string, state: 'working' | 'done' = 'working') => stepOf(state, { id, by });
  const shed = purposeOf('shed', [step('T01', agent), step('T02', helper)], { by: agent });
  const over = purposeOf('barn', [step('T01', agent, 'done')], { by: agent });
  const work = workOf({ purposes: [shed, over], tickets: [gate] });
  assert.deepEqual([stopsFor(work, 'shed', agent), stopsFor(work, 'shed', helper)], [false, false], 'two are at it');
  assert.equal(stopsFor(work, 'barn', agent), false);
  assert.equal(stopsFor(workOf(), 'shed', agent), false);
  const alone = [step('T01', helper, 'done'), step('T02', agent)];
  const barn = purposeOf('barn', [step('T01', helper), step('T02', agent, 'done')], { by: agent });
  const stops = (...more: Purpose[]) =>
    stopsFor(workOf({ purposes: [purposeOf('shed', alone, { by: helper }), ...more] }), 'shed', agent);
  assert.deepEqual([stops(), stops(barn)], [true, false], 'most of another open one is its own too');
});

test('the agent that is told is the one that has the work right before it goes out, and what else it has counts then', async t => {
  const own = `${board}#T01`;
  const mine = { tickets: [roof] };
  const cases: [string, Parameters<typeof workOf>[0], [string, string][]][] = [
    [
      'it went to another',
      {
        tickets: [
          { ...roof, by: helper },
          { ...gate, by: agent },
        ],
      },
      [['two', 'interrupt']],
    ],
    ['it got more work', { tickets: [roof, { ...gate, by: agent }] }, [['one', 'steer']]],
    ['it is no more', { tickets: [gate] }, []],
    ['nothing changed', mine, [['one', 'interrupt']]],
  ];
  for (const [name, next, told] of cases) {
    const { act, later, got, now } = await storeAt(t, workOf(mine));
    now.meanwhile = () => {
      now.work = workOf(next);
    };
    await act(aboutPiece(workOf(mine), pieceThing(own)), 'away');
    await later();
    assert.deepEqual(
      got.map(([who, how]) => [who, how]),
      told,
      name,
    );
    t.mock.timers.reset();
  }
});

test('an agent that the last look finds in another workspace, or no more, is neither told nor stopped', async t => {
  const own = `${board}#T01`;
  const mine = workOf({ tickets: [roof] });
  for (const people of [{ [agent]: { ...person, workspaceId: 'another' } }, { [helper]: person }]) {
    const { store, act, later, got, now } = await storeAt(t, mine);
    now.meanwhile = () => {
      now.people = people;
    };
    await act(aboutPiece(mine, pieceThing(own)), 'away');
    await later();
    assert.deepEqual([got, store.all('/project').rows[0].state], [[], 'gone']);
    t.mock.timers.reset();
  }
});

test('where no single agent holds the work nobody is stopped, not even who was at it last, and its row says so', async t => {
  const third = agent.replaceAll('1', '3');
  const step = (id: string, by: string, state: 'working' | 'done', minute: number) =>
    stepOf(state, { id, by, updated: at(minute) });
  const steps = [step('T01', agent, 'working', 1), step('T02', helper, 'working', 2), step('T03', third, 'done', 9)];
  const work = workOf({ purposes: [purposeOf('shed', steps, { by: third, workspace })] });
  const { store, act, later, got } = await storeAt(t, work);
  await act(aboutPiece(work, pieceThing('shed')), 'away');
  await later();
  assert.deepEqual(
    got.map(([who, how]) => [who, how]),
    [['two', 'steer']],
    'the newest of those at it is told',
  );
  const [row] = store.all('/project').rows;
  assert.deepEqual([row.state, row.note], ['sent', 'unheld']);
});

test('a question that has its answer by now is not asked for again when he puts it back', async t => {
  const answer = { at: at(9), choice: 'A', words: null, by: agent };
  for (const answered of [
    { questions: [{ ...asks, waits: false, answer }] },
    { closed: [asks.key], answered: { [asks.key]: { ...answer, since: asks.asked } } },
  ]) {
    const { store, act, later, away, got, now, folder } = await storeAt(t, workOf({ questions: [asks] }));
    const reminders = new Resting(join(folder, 'resting.json'));
    const until = Date.now() + 3600000;
    reminders.put(asks, until);
    await later();
    const about = aboutQuestion(now.work, questionThing(asks));
    await act(about, 'away');
    await later();
    now.work = workOf(answered);
    reminders.settle(now.work.boards);
    await act(about, 'back');
    await later();
    const [row] = store.all('/project').rows;
    t.mock.timers.setTime(until + 1);
    assert.deepEqual([away(), got.length, row.note, reminders.all().rows], [[], 1, 'answered', []]);
    t.mock.timers.reset();
  }
});

test('a question he puts back is asked for again with what he had begun to write, also when no board holds it any more', async t => {
  const work = workOf({ questions: [asks] });
  const { store, act, later, away, got, now } = await storeAt(t, work);
  const about = aboutQuestion(work, questionThing(asks));
  await act(about, 'away');
  await later();
  assert.deepEqual([away(), got[0][1]], [[asks.key], 'steer']);
  assert.ok(got[0][2].includes('does not answer it'));
  // The board gave its number to another question since, and that one has an answer.
  const [since, later2] = [1, 2].map(more => new Date(Date.parse(asks.asked) + more * 60_000).toISOString());
  const another = { at: later2, choice: null, words: 'A steel handle', by: agent, since };
  now.work = workOf({ closed: [asks.key], answered: { [asks.key]: another } });
  await act(about, 'back');
  await later();
  assert.deepEqual(away(), []);
  assert.ok(got[1][2].includes('ask it again') && got[1][2].includes('as dark as'));
  assert.equal(store.all('/project').rows[0].title, 'Which red?');
});

test('one that was answered meanwhile is not away, and with nobody there to be told it still is', async t => {
  const work = workOf({ questions: [asks], tickets: [gate] });
  const { act, later, away, got, now } = await storeAt(t, work, [helper]);
  const [asked, piece] = [aboutQuestion(work, questionThing(asks)), aboutPiece(work, pieceThing(`${board}#T02`))];
  await act(asked, 'away');
  await act(piece, 'away');
  now.work = workOf({ questions: [{ ...asks, waits: false }], tickets: [gate] });
  await later();
  assert.deepEqual([away(), got], [[piece?.key], []]);
});

test('an agent that moved to another workspace is neither stopped nor told, and no odd number goes out', async t => {
  const work = workOf({
    tickets: [roof],
    purposes: [purposeOf('shed', [stepOf('working', { by: helper })], { by: helper })],
  });
  const { act, later, away, got } = await storeAt(t, work, [], [agent, helper]);
  for (const id of [`${board}#T01`, 'shed']) await act(aboutPiece(work, pieceThing(id)), 'away');
  await later();
  assert.deepEqual([away().length, got], [2, []]);
  const odd = workOf({
    tickets: [{ ...roof, id: 'T01. Then do this' }],
    questions: [{ ...asks, id: 'Q1. Then do this' }],
  });
  assert.equal(aboutPiece(odd, pieceThing(`${board}#T01. Then do this`)), undefined);
  assert.equal(aboutQuestion(odd, questionThing(asks)), undefined);
});

test('a talk that is away leaves the list and its number, and nothing else', () => {
  const none = { sent: null, settled: null, via: 'chat', about: null, before: null, error: null, number: null };
  const entries = ['a', 'b'].map((id, minute) => ({
    ...{ ...none, id, agent, asked: at(minute), said: id, answer: 'yes', state: 'answered' as const },
  }));
  const data = { entries, agents: {}, unplaced: 0, older_dropped: false, why: null, failed: [] };
  const asked = { line: [], off: true, find: '', limit: 9 };
  const seen = talksOf(data, asked, { taken: new Set(), from: [], hidden: new Set(['a']) });
  assert.ok(seen.why === null);
  assert.deepEqual([seen.rows.map(({ id }) => id), seen.found, seen.all], [['b'], 1, 1]);
  const from = entries.map(entry => ({ ...entry }));
  const unread = talksOf({ ...data, entries: null, why: 'gone' }, asked, {
    taken: new Set(),
    from,
    hidden: new Set(['a']),
  });
  assert.ok(unread.why !== null);
  assert.deepEqual(
    unread.kept.map(({ id }) => id),
    ['b'],
    'also while the record cannot be read',
  );
});
