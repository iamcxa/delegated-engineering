import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentOf } from '../client/work/open-agent-tab.ts';
import {
  inConversation,
  ownOf,
  asItIs,
  inOrder,
  isGone,
  nextIn,
  placed,
  roundOf,
  turnIn,
  whoseOf,
} from '../client/work/whose.ts';
import type { Maker, Question } from '../shared/work.ts';
import { agent, at, loneOf, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

const [worker, helper, stranger] = ['2', '3', '4'].map(digit => agent.replaceAll('1', digit));
const maker = (more: Partial<Maker> = {}): Maker => ({
  ...{ name: null, created: at(30), parent: null, task: null, ticket: null },
  ...more,
});
const line = (minute: number) => [{ at: at(minute), by: null, stage: 'working', notes: [] }];
const signedBy = (id: string, by: string, more = {}) => stepOf('working', { id, by, line: line(10), ...more });
const wait = (id: string, more: Partial<Question> = {}) => question({ id, key: `shed#${id}`, board: 'shed', ...more });
const shed = purposeOf('shed', [signedBy('T01', agent, { questions: ['shed#Q1'] }), signedBy('T02', agent)]);
const ids = (rows: Question[]) => rows.map(row => row.id);

test('an open agent shows what it signed and what its labels name, and recognises its own questions', () => {
  const door = loneOf('T07', 'todo', { by: agent, root: 'dev/door', card: 'dev/door', questions: ['shed#Q3'] });
  const roof = purposeOf('roof', [signedBy('T01', worker, { id: 'T01' })]);
  const questions = [wait('Q1'), wait('Q2', { by: worker }), wait('Q3'), wait('Q4', { by: null })];
  const agents = { [worker]: maker({ name: 'painter', task: 'door' }) };
  const whose = whoseOf(workOf({ purposes: [shed, roof], tickets: [door], questions, agents }), worker);
  assert.ok(whose.kind === 'own');
  assert.deepEqual(
    [whose.units.map(unit => unit.id), whose.signed, whose.name],
    [['roof', 'shared#T07'], true, 'painter'],
  );
  assert.deepEqual(ids(questions.filter(row => inConversation(whose, row.by))), ['Q2']);
});

test('a ticket label counts only on the board of the agent above, and only for a ticket that was there first', () => {
  const other = purposeOf('other', [signedBy('T02', stranger)]);
  const boards = { purposes: [shed, other], questions: [wait('Q1')] };
  const seen = (more: Partial<Maker>) => {
    const own = ownOf(workOf(boards), worker, maker({ ticket: 'T02', ...more }));
    return own ? [own.units.map(u => u.id), own.signed] : 'none';
  };
  assert.deepEqual(seen({ parent: agent }), [['shed'], false]);
  assert.equal(seen({ parent: null }), 'none');
  assert.equal(seen({ parent: agent, created: at(5) }), 'none');
});

test('a cyclic parent chain ends and a worker shows the owner by name', () => {
  const agents = {
    [worker]: maker({ parent: helper }),
    [helper]: maker({ parent: agent }),
    [agent]: maker({ name: 'first officer', parent: worker }),
  };
  const work = workOf({ purposes: [shed], questions: [wait('Q1')], agents });
  const whose = whoseOf(work, worker);
  assert.ok(whose.kind === 'above');
  assert.deepEqual([whose.id, whose.name], [agent, 'first officer']);
  assert.equal(whoseOf(work, stranger).kind, 'none');
  assert.equal(
    whoseOf(work, stranger, maker({ parent: helper })).kind,
    'above',
    'Paseo knows an agent the read does not',
  );
  assert.equal(whoseOf(workOf({ agents }), worker).kind, 'none', 'a circle of agents ends');
});

test('work that is over is named after what is open, the newest first', () => {
  const over = (id: string, minute: number) => purposeOf(id, [stepOf('done', { by: agent, updated: at(minute) })]);
  const whose = whoseOf(workOf({ purposes: [over('old', 5), shed, over('new', 20)] }), agent);
  assert.ok(whose.kind === 'own');
  assert.deepEqual([whose.units.map(unit => unit.id), whose.over], [['shed'], ['new', 'old']]);
});

test('the waiting question that holds most steps up stands first, then the oldest, then an idle one, and one nobody asks any more last', () => {
  const day = 24 * 60;
  const quiet = purposeOf('quiet', [stepOf('todo', { id: 'T09', updated: at(day * 2), questions: ['shed#moved'] })]);
  const none: Question['holds'] = [];
  const rows = [
    wait('new', { asked: at(day * 4), holds: none }),
    wait('unsaid', { asked: at(0) }),
    wait('holds', { asked: at(day), holds: [{ id: 'T02', title: 'Paint' }] }),
    wait('holds-two', {
      asked: at(day * 2),
      holds: [
        { id: 'T03', title: 'Roof' },
        { id: 'T04', title: 'Door' },
      ],
    }),
    wait('big', { asked: at(5), holds: none, big: 'All the rest is built on it' }),
    wait('gone', { by: stranger, holds: [{ id: 'T02', title: 'Paint' }] }),
    wait('nobody', { by: null }),
    wait('idle', { asked: at(1), holds: none }),
    wait('moved', { asked: at(2), holds: none }),
  ];
  const people = { [agent]: { name: null, seat: null } };
  const work = workOf({ purposes: [quiet], people, questions: rows }, { at: at(day * 3 + 60) });
  assert.deepEqual(ids(inOrder(work, rows, [])), [
    'holds-two',
    'holds',
    'unsaid',
    'moved',
    'big',
    'new',
    'idle',
    'gone',
    'nobody',
  ]);
});

test('going through the questions of a group meets each once, passes those he answered, and never enters the other group', () => {
  const day = 24 * 60;
  const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map(id =>
    wait(id, { asked: at(0), by: id === 'e' ? null : agent, holds: id === 'f' ? [] : null }),
  );
  const people = { [agent]: { name: null, seat: null } };
  const work = workOf({ people, questions: rows }, { at: at(day * 2) });
  const keyOf = (id: string) => rows.find(row => row.id === id)?.key ?? '';
  const round = roundOf(work, rows, new Set([keyOf('d')]), row => row.id !== 'c', []);
  assert.deepEqual(
    [round.waits, round.others, round.sent].map(ids),
    [['a', 'b', 'f', 'e'], ['c'], ['d']],
    'an old one and one whose asker is gone are open like the rest',
  );
  const answered = new Set<string>();
  const next = (id: string) => nextIn(round, keyOf(id), row => answered.has(row.id))?.id;
  assert.deepEqual([next('a'), next('f'), next('e')], ['b', 'e', 'a'], 'around to the one he passed');
  assert.equal(next('c'), undefined, 'the only one of the others');
  for (const id of ['a', 'b', 'f']) answered.add(id);
  assert.deepEqual([next('a'), next('f'), next('e')], ['e', 'e', undefined]);
  const place = (id: string) => {
    const turn = turnIn(round, keyOf(id), row => row.id === 'a');
    return turn && [turn.part, turn.at, turn.rows.length];
  };
  assert.deepEqual(
    [place('b'), place('a'), place('c')],
    [
      ['waits', 0, 3],
      ['waits', 0, 4],
      ['others', 0, 1],
    ],
  );
  assert.equal(place('d'), undefined, 'what he answered has no turn');
});

test('while the order is held a new one comes last, one that is open no more leaves, and one that counted down stays', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => wait(id));
  const before = { waits: [b, a], others: [c], sent: [] };
  const now = { waits: [d, a, b], others: [], sent: [c] };
  const seen = (stays?: Set<string>) => {
    const { waits, others, sent } = placed(now, before, stays);
    return [waits, others, sent].map(ids);
  };
  assert.deepEqual(seen(), [['b', 'a', 'd'], [], ['c']]);
  assert.deepEqual(seen(new Set([c.key])), [['b', 'a', 'd'], ['c'], []]);
  assert.deepEqual(ids(placed(now).waits), ['d', 'a', 'b'], 'nothing is held');
});

test('a question waits only as long as the records say so, and a read with gaps settles nothing', () => {
  const old = wait('Q1');
  const answer = { at: at(5), choice: 'A', words: null, by: agent };
  const waits = (questions: Question[], failed: string[] = [], opened = { ...old }) => {
    const { waits, answer } = asItIs(workOf({ questions }, { failed }), opened);
    return [waits, answer?.choice];
  };
  const unread = ['Progress, /project: unreadable'];
  assert.deepEqual(waits([wait('Q1')]), [true, undefined]);
  assert.deepEqual(waits([wait('Q1', { waits: false })]), [false, undefined], 'its run ended without an answer');
  assert.deepEqual(waits([wait('Q1', { waits: false, answer })]), [false, 'A']);
  assert.deepEqual(waits([wait('Q2')]), [false, undefined], 'the read is whole and does not hold it');
  assert.deepEqual(waits([], unread), [true, undefined], 'its board was not read');
  assert.deepEqual(waits([wait('Q2')], ['roof']), [false, undefined], 'its board was read, the gap is elsewhere');
  assert.deepEqual(
    waits([wait('Q2')], [`/project, ${workspace}, Q1: line 3: no usable options`]),
    [true, undefined],
    'it could not be read itself',
  );
  const later = wait('Q1', { asked: at(9) });
  for (const failed of [[], unread])
    assert.deepEqual(waits([later], failed), [false, undefined], 'its key has a new one');
  const open = { ...old };
  assert.deepEqual(waits([], [], open), [false, undefined]);
  assert.deepEqual(waits([], unread, open), [false, undefined], 'what no longer waited does not wait again');
  assert.deepEqual(waits([wait('Q1', { waits: false, answer })], [], open), [false, 'A']);
  assert.deepEqual(waits([], unread, open), [false, 'A'], 'the answer it showed stays');
  assert.deepEqual(waits([], [], open), [false, 'A']);
  assert.deepEqual(waits([wait('Q1')], [], open), [true, undefined], 'a read that holds it decides');
  const gone = (failed: string[], questions: Question[] = []) => isGone(workOf({ questions }, { failed }), old);
  assert.deepEqual([gone([]), gone(['shed']), gone(['shed'], [old])], [true, false, true]);
});

test('an asker that moved to another workspace is not there to read an answer', () => {
  const gone = (workspaceId?: string | null) =>
    isGone(workOf({ people: { [agent]: { name: null, seat: null, workspaceId } } }), question());
  assert.deepEqual([gone(workspace), gone(null), gone(), gone('another')], [false, false, false, true]);
  assert.equal(isGone(workOf(), question()), true);
});

test('the open agent is read from the tab, also for a helper inside it, and not from another panel', () => {
  const tab = (panelId: string, params: object) => agentOf({ id: 't', panelId, params: { ...params } });
  assert.equal(tab('paseo/agent', { agentId: worker }), worker);
  assert.equal(tab('paseo/subagent', { parentAgentId: agent, subagentId: 'x' }), agent);
  assert.equal(tab('paseo/file', { path: 'a.md' }), undefined);
  assert.equal(tab('other/panel', { agentId: worker }), undefined);
  assert.equal(agentOf(undefined), undefined);
});

test('an unsigned parent still sees a worker question and a worker stop', () => {
  const agents = { [worker]: maker({ parent: agent }) };
  const asked = whoseOf(
    workOf({ agents, questions: [wait('mine', { by: worker }), wait('other', { by: stranger })] }),
    agent,
  );
  assert.ok(asked.kind === 'own');
  assert.ok(inConversation(asked, worker));
  const halted = whoseOf(workOf({}), agent, undefined, [
    {
      id: worker,
      name: null,
      since: at(1),
      why: 'permission',
      workspaceId: workspace,
      parent: { id: agent, name: null, detail: '', failed: false },
    },
  ]);
  assert.ok(halted.kind === 'own' && halted.workers?.has(worker));
});

test('a signed worker sees its owner, the task it helps with and sibling questions', () => {
  const agents = {
    [agent]: maker({ name: 'Builder' }),
    [worker]: maker({ parent: agent, name: 'Painter' }),
    [helper]: maker({ parent: agent }),
  };
  const board = workOf({
    agents,
    purposes: [shed, purposeOf('roof', [signedBy('T03', worker)])],
    questions: [wait('a'), wait('b', { by: helper }), wait('c', { by: stranger })],
  });
  const page = whoseOf(board, worker);
  assert.ok(page.kind === 'above');
  assert.deepEqual(
    [page.id, page.worker, ids(board.boards.questions.filter(row => inConversation(page, row.by)))],
    [agent, { name: 'Painter', unit: 'roof' }, ['a', 'b']],
  );
  assert.deepEqual(page.units.map(u => u.id).sort(), ['roof', 'shed']);
});
