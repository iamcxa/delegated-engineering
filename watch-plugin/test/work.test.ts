import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  answerText,
  backgroundOf,
  byState,
  cardsOff,
  counted,
  doneAt,
  everyUnit,
  openUnits,
  stepAt,
  stepsOf,
  underWay,
  unitWord,
  unitsOff,
  whoOf,
} from '../client/work/model.ts';
import { standOf, madeIn, lineOfPiece, piecesOf } from '../client/work/view.ts';
import { Answers } from '../server/answers.ts';
import { dropFor, makeDrop, pressId } from '../server/replies.ts';
import { forScreen, WorkCommand } from '../server/work.ts';
import { askedRead } from '../shared/asked.ts';
import { deliverable, workRead, type Outcome, type Piece, type Step } from '../shared/work.ts';
import { de, endpoint, fleetTools } from './fleet-harness.ts';
import {
  agent,
  at,
  damaged,
  loneOf,
  projectWithBoard,
  purposeOf,
  question,
  stepOf,
  workOf,
  workspace,
  writeBoard,
} from './work-harness.ts';

const stopped: Piece = {
  ...{ key: 'dev/a', title: 'a', state: 'stopped', stage: null, stages: [], moved: null },
  ...{ owner: null, pr: null, name: null, why: null },
};

test('the screen gets every step and the waiting question', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint the shed' },
    { type: 'ticket.add', id: 'T01', title: 'Mix', estimateMin: 5, status: 'done' },
    { type: 'ticket.add', id: 'T02', title: 'Paint', estimateMin: 5, status: 'working' },
    { type: 'question.ask', id: 'Q1', title: 'Which red?', question: 'Which?', ticket: 'T02' },
  ]);
  const { work, why } = await endpoint([root])(workRead);
  assert.equal(why, null);
  const [shed] = work?.boards.purposes ?? [];
  assert.deepEqual([shed.title, shed.steps.map(row => row.state)], ['Paint the shed', ['done', 'waiting']]);
  assert.deepEqual(
    work?.boards.questions.map(row => [row.id, row.waits]),
    [['Q1', true]],
  );
});

test('the reader changes a started step to waiting, while the register or another active step can keep its piece doing', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint a gate' },
    { type: 'ticket.add', id: 'T1', title: 'Paint', status: 'working' },
    { type: 'ticket.add', id: 'T2', title: 'Oil hinges', status: 'not_started' },
    { type: 'question.ask', id: 'Q1', title: 'Which blue?', question: 'Which?', ticket: 'T1' },
  ]);
  const { work } = await endpoint([root])(workRead);
  assert.ok(work);
  const [gate] = work.boards.purposes;
  const [first, second] = gate.steps;
  assert.equal(first.state, 'waiting');
  assert.ok(first.started);
  const asks = new Set(work.boards.questions.map(q => q.key));
  const piece = () => piecesOf(work, { kind: 'all', missing: false }, { asks })[0];
  assert.equal(lineOfPiece(work, piece())?.line, 'waiting');
  second.state = 'working';
  assert.equal(lineOfPiece(work, piece())?.line, 'doing');
  second.state = 'todo';
  const registered = piece();
  registered.unit.record = {
    id: 'P1',
    owner: agent,
    title: 'Gate',
    at: at(1),
    order: 1,
    legacy: false,
    place: 'doing',
  };
  assert.equal(lineOfPiece(work, registered)?.line, 'doing');
});

test('registering other work never completes an ended run with an unfinished ticket', async t => {
  const ts = new Date().toISOString();
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint the gate', ts },
    { type: 'ticket.add', id: 'T1', title: 'Paint', status: 'working', ts },
    { type: 'run.finish', ts },
  ]);
  await fleetTools(t, [{ id: agent, name: 'Painter', cwd: root, status: 'idle', labels: {} }]);
  for (const registered of [false, true]) {
    if (registered)
      execFileSync(de, ['piece', 'add', 'Plant herbs', '--json'], {
        cwd: root,
        env: { ...process.env, PASEO_AGENT_ID: agent },
      });
    const { work } = await endpoint([root])(workRead);
    assert.ok(work);
    const gate = piecesOf(work, { kind: 'all', missing: false }, { asks: new Set() }).find(
      p => p.unit.row.title === 'Paint the gate',
    );
    assert.ok(gate);
    if (registered) assert.ok(gate.unit.record?.legacy);
    assert.equal(gate.unit.state, 'unfinished');
    assert.equal(doneAt(gate.unit), undefined);
    assert.equal(standOf(work, gate), undefined);
    assert.equal(lineOfPiece(work, gate), undefined);
  }
});

function slowBoards(t: TestContext) {
  const root = process.cwd();
  const work = new WorkCommand(async () => ({ de: 'true' }));
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  let starts = 0;
  let running = 0;
  let peak = 0;
  t.mock.method(work, 'command' as never, async (_root: string, part: string) => {
    if (part !== 'boards') return { ok: true, data: workOf() };
    const number = ++starts;
    peak = Math.max(peak, ++running);
    await held;
    running--;
    return { ok: true, data: workOf({}, { at: at(number) }) };
  });
  const poll = () => {
    work.lookAgain(root);
    return work.read(root);
  };
  return { root, work, release, poll, counts: () => ({ starts, peak }) };
}

test('polls after a reply share the running boards command', async t => {
  const { work, root, release, poll, counts } = slowBoards(t);
  const reads = [work.read(root), poll(), poll(), work.boards(root), poll()];
  release();
  await Promise.all(reads);
  assert.deepEqual(counts(), { starts: 1, peak: 1 });
  await work.boards(root);
  assert.equal(counts().starts, 2, 'the next poll rechecks immediately');
});

test('two polls and a fresh read wait for the running boards command', async t => {
  const { work, root, release, poll, counts } = slowBoards(t);
  const first = work.boards(root);
  const one = poll();
  const fresh = work.fresh(root);
  const two = poll();
  release();
  await Promise.all([first, one, two]);
  const next = await fresh;
  assert.deepEqual(counts(), { starts: 2, peak: 1 });
  assert.equal(next.ok && next.data.at, at(2));
});

test('a fresh read after a move waits for the earlier command and starts its own', async t => {
  const { work, root, release, counts } = slowBoards(t);
  const first = work.boards(root);
  await work.move(root, { act: 'first', owner: agent, id: 'P1', workspaceId: workspace });
  const next = work.fresh(root);
  assert.equal(work.fresh(root), next);
  await new Promise(resolve => setTimeout(resolve, 80));
  release();
  const [, result] = await Promise.all([first, next]);
  assert.deepEqual(counts(), { starts: 2, peak: 1 });
  assert.equal(result.ok && result.data.at, at(2));
});

test('a poll in the fresh read delay cannot start a competing command', async t => {
  const { work, root, release, counts } = slowBoards(t);
  const fresh = work.fresh(root);
  const poll = work.read(root);
  await new Promise(resolve => setTimeout(resolve, 80));
  release();
  await Promise.all([poll, fresh]);
  assert.deepEqual(counts(), { starts: 1, peak: 1 });
});

test('moving a piece invalidates the boards without losing a running command', async t => {
  const { work, root, release, counts } = slowBoards(t);
  const first = work.boards(root);
  await work.move(root, { act: 'first', owner: agent, id: 'P1', workspaceId: workspace });
  const second = work.boards(root);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(counts(), { starts: 1, peak: 1 });
  await work.boards(root);
  assert.equal(counts().starts, 2);
});

function countedWork() {
  let runs = 0;
  const work = new WorkCommand(async () => {
    runs += 1;
    return { de };
  });
  return { work, count: () => runs };
}

test('the boards are read anew only when a file or an agent changed, and now and then', async t => {
  const start = { type: 'run.start', title: 'Paint the shed' };
  const step = (id: string) => ({ type: 'ticket.add', id, title: id, status: 'done' });
  const { home, root } = await projectWithBoard(t, [start, step('T1')]);
  const { work, count } = countedWork();
  // A second after the board was written.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 1000 });
  const read = async (seconds: number, agents = 'one') => {
    t.mock.timers.setTime(Date.now() + seconds * 1000);
    const before = count();
    const found = await work.read(root, agents);
    assert.ok(found.ok);
    const { at, boards } = found.data;
    const ran = count() - before;
    // The command has the real clock, so only what was kept says how old it is here.
    return { ran, late: ran ? 0 : (Date.now() - Date.parse(at)) / 1000, steps: boards.purposes[0].steps.length };
  };
  assert.deepEqual(await read(0), { ran: 2, late: 0, steps: 1 }, 'the boards and the history');
  assert.deepEqual(await read(20), { ran: 0, late: 0, steps: 1 }, 'nothing changed, and that is known now');
  await writeBoard(home, root, [start, step('T1'), step('T2')]);
  assert.deepEqual(await read(5), { ran: 0, late: 5, steps: 1 }, 'not twice in ten seconds');
  assert.deepEqual(await read(20), { ran: 1, late: 0, steps: 2 });
  await writeBoard(home, root, [start, step('T1')]);
  work.lookAgain(root);
  assert.deepEqual(await read(1), { ran: 1, late: 0, steps: 1 }, 'at once when something is expected');
  assert.equal((await read(20, 'two')).ran, 1, 'another agent');
  assert.equal((await read(20, 'two')).ran, 0);
  assert.equal((await read(101, 'two')).ran, 1, 'after two minutes');
  await work.fresh(root);
  assert.equal((await read(20, 'two')).ran, 1, 'a read that did not know the agents');
  assert.equal((await read(800, 'two')).ran, 2, 'both parts');
});

test('what may have been read too early, and who could not be read, is read again the next time', async t => {
  const start = { type: 'run.start', title: 'Paint the shed' };
  const { home, root } = await projectWithBoard(t, [start]);
  let runs = 0;
  // A disk may date a file some milliseconds before the clock says, so its time is set here.
  let meanwhile = async () => {
    const soon = new Date(Date.now() + 1000);
    await utimes(await writeBoard(home, root, [start]), soon, soon);
  };
  const work = new WorkCommand(async () => {
    runs += 1;
    await meanwhile();
    return { de };
  });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const ran = async () => {
    const before = runs;
    assert.ok((await work.read(root)).ok);
    t.mock.timers.setTime(Date.now() + 20_000);
    return runs - before;
  };
  assert.equal(await ran(), 2);
  meanwhile = async () => {};
  assert.deepEqual([await ran(), await ran()], [1, 0], 'a board that was written while it was read');
  await writeFile(join(dirname(process.env.PASEO_CLI!), 'agents.json'), 'no list');
  await writeBoard(home, root, [start, start]);
  assert.deepEqual([await ran(), await ran()], [1, 1], 'Paseo did not say who is there');
});

test('an unreadable board is retried after repair without any size or time change', async t => {
  const { root, home } = await projectWithBoard(t, []);
  const file = await writeBoard(home, root, [{ type: 'ticket.add', id: 'T1', title: 'Sand' }]);
  const { work } = countedWork();
  await chmod(file, 0);
  try {
    const first = await work.boards(root);
    assert.ok(first.ok && first.data.failed.length);
  } finally {
    await chmod(file, 0o600);
  }
  const next = await work.boards(root);
  assert.ok(next.ok && next.data.boards.purposes.length === 1);
});
test('while a file cannot be checked each look reads again, and what was read is kept once it can be', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint the shed' },
    { type: 'ticket.add', id: 'T1', title: 'Sand it', status: 'done' },
  ]);
  const map = join(root, 'docs/plan/.spacedock-state/blueprint/map.json');
  await mkdir(dirname(map), { recursive: true });
  await symlink(map, map);
  const { work, count } = countedWork();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 });
  const ran = async (seconds: number) => {
    t.mock.timers.setTime(Date.now() + seconds * 1000);
    const before = count();
    const found = await work.read(root);
    assert.equal(found.ok && found.data.boards.purposes.length, 1);
    return count() - before;
  };
  assert.deepEqual([await ran(0), await ran(1)], [2, 2]);
  await rm(map);
  assert.deepEqual([await ran(1), await ran(1), await ran(20)], [2, 0, 0], 'as soon as it can be looked at');
  await symlink(map, map);
  assert.equal(await ran(20), 1, 'and when it no longer can');
});

test('of two folders with one name, each step, question and note opens in its own', async t => {
  const { home, root } = await projectWithBoard(t, []);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', ...args]);
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Records');
  const trees = ['left', 'right'].map(side => join(home, side, 'shed'));
  for (const [index, tree] of trees.entries()) {
    git('worktree', 'add', '-q', '--detach', tree);
    await writeBoard(home, tree, [
      { type: 'run.start', title: tree },
      { type: 'ticket.add', id: 'T01', title: tree, status: index ? 'blocked' : 'done' },
      { type: 'question.ask', id: 'Q1', title: tree, question: '?' },
      { type: 'question.answer', id: 'Q1', words: tree },
      { type: 'activity.add', id: 'A1', text: tree },
    ]);
  }
  const read = endpoint([root]);
  const { work } = await read(workRead);
  assert.ok(work);
  const units = everyUnit(work);
  assert.deepEqual([units.length, new Set(units.map(({ id }) => id)).size], [2, 2]);
  for (const { id, row } of units) {
    assert.ok('steps' in row);
    assert.equal(stepAt(work, row.board, 'T01')?.step.title, row.title);
    const { rows } = await read(askedRead, { workspaceId: 'ws0', of: id, find: '', limit: 5 });
    assert.deepEqual(
      rows.map(({ title }) => title),
      [row.title],
    );
  }
  const notes = madeIn(work, { kind: 'all', missing: false }).activity;
  assert.equal(new Set(notes.map(({ board, row }) => `${board}#${row.id}`)).size, 2);
});

test('the first read brings the questions that wait or stand on a step, and leaves the other answered ones to the list', () => {
  const answer = { at: at(5), choice: 'A', words: null, by: agent };
  const row = (id: string, waits: boolean) => question({ id, key: id, waits, answer: waits ? null : answer });
  const work = workOf({
    purposes: [purposeOf('shed', [stepOf('done', { questions: ['Q2'] })])],
    questions: [row('Q1', true), row('Q2', false), row('Q3', false)],
  });
  assert.deepEqual(
    forScreen(work).boards.questions.map(({ id }) => id),
    ['Q1', 'Q2'],
  );
});

test('a question he has open comes along when it no longer waits, with its answer if it has one', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Before' },
    { type: 'question.ask', id: 'Q1', title: 'Which roof?', question: '?' },
    { type: 'run.finish' },
    { type: 'run.start', title: 'Paint the shed' },
    { type: 'question.ask', id: 'Q2', title: 'Which red?', question: '?' },
    { type: 'question.answer', id: 'Q2', words: 'the dark one' },
    { type: 'question.ask', id: 'Q3', title: 'Which door?', question: '?' },
  ]);
  const read = endpoint([root]);
  const { rows } = await read(askedRead, { workspaceId: 'ws0', of: null, find: '', limit: 5 });
  const keys = ['Q1', 'Q2'].map(id => rows[0].key.replace('Q2', id));
  const seen = async (open?: string[]) =>
    (await read(workRead, { workspaceId: 'ws0', open })).work?.boards.questions.map(row => [
      row.id,
      row.waits,
      row.answer?.words,
    ]);
  assert.deepEqual(await seen(), [['Q3', true, undefined]]);
  assert.deepEqual(await seen(keys), [
    ['Q1', false, undefined],
    ['Q2', false, 'the dark one'],
    ['Q3', true, undefined],
  ]);
});

test('whatever a record or an agent holds in any part, the others reach the screen and the bad ones are named', async t => {
  const id = { ts: at(0), ws: 'ws0', by: agent, v: 1 };
  const step = { ...id, title: 'Mix', stage: 'a', status: 'working', note: 'n', estimateMin: 5, waitsFor: 'T0' };
  const said = { ...step, source: { path: 'a.md' }, progress: 3, eta: at(90), detail: 'd' };
  const file = { label: 'a', path: 'a.md', url: 'https://example.invalid' };
  const option = { letter: 'A', label: 'Dark', consequence: 'c' };
  const asked = {
    ...id,
    title: 'Which?',
    question: 'Which red?',
    background: 'b',
    recommend: 'A',
    big: 'b',
    ticket: 'T1',
  };
  const parts = (kind: string, more: object) => damaged({ type: kind, ...more });
  const { root } = await projectWithBoard(t, [
    ...parts('run.start', { ...id, title: 'Before' }),
    { type: 'run.start', ws: 'ws0', title: 'Paint the shed' },
    ...['T0', 'T1'].map(name => ({ type: 'ticket.add', id: name, ...said })),
    ...['Q0', 'Q1'].map(name => ({ type: 'question.ask', id: name, ...asked })),
    ...['ticket.add', 'ticket.update'].flatMap(kind => parts(kind, { id: 'T1', ...said })),
    ...damaged({ path: 'a' }).map(source => ({ type: 'ticket.update', id: 'T1', ...id, source })),
    ...['question.ask', 'question.update'].flatMap(kind => parts(kind, { id: 'Q1', ...asked, options: [], files: [] })),
    ...damaged(option).map(row => ({ type: 'question.ask', id: 'Q1', ...asked, options: [row] })),
    ...damaged(file).map(row => ({ type: 'question.update', id: 'Q1', ...id, files: [row] })),
    ...parts('question.answer', { ...id, id: 'Q1', choice: 'A', words: 'w' }),
    ...['activity.add', 'activity.update', 'stuck.set', 'ticker.set'].flatMap(kind =>
      parts(kind, { ...id, id: 'a1', text: 'w', ticket: 'T1' }),
    ),
    ...parts('deliverable.add', { ...id, id: 'd1', title: 't', ticket: 'T1', ...file }),
  ]);
  const label = { seat: 's', task: 't', ticket: 'T1', 'paseo.parent-agent-id': 'made' };
  const row = { name: 'n', cwd: root, status: 'running', createdAt: at(0), archivedAt: null, workspaceId: 'ws0' };
  await fleetTools(t, [
    ...damaged({ id: 'x', ...row, labels: label }),
    ...damaged(label).map((labels, index) => ({ id: `y${index}`, ...row, labels })),
    ...['row', null, 7, [], { id: agent, ...row, name: 'The painter', labels: label }],
  ]);
  const { work, why } = await endpoint([root])(workRead);
  assert.equal(why, null);
  const steps = work?.boards.purposes.flatMap(entry => entry.steps) ?? [];
  assert.ok(steps.some(entry => entry.id === 'T0' && entry.title === 'Mix'));
  assert.ok(work?.boards.questions.some(entry => entry.id === 'Q0' && entry.waits));
  assert.equal(work?.boards.people[agent]?.name, 'The painter');
  assert.match(work?.failed.join('\n') ?? '', /agents left out.*lines left out/s);
});

test('an update that would leave a step without a state changes nothing of it', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'ticket.add', id: 'T01', title: 'Mix', status: 'working' },
    { type: 'ticket.update', id: 'T01', title: 'Lost', status: null },
  ]);
  const { work } = await endpoint([root])(workRead);
  const [step] = work?.boards.purposes[0].steps ?? [];
  assert.deepEqual([step.title, step.state, step.line.length, work?.failed.length], ['Mix', 'silent', 1, 1]);
});

test('a question brings what he was shown, an output its step and a note its own time', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint the shed' },
    { type: 'ticket.add', id: 'T01', title: 'Paint', estimateMin: 5, status: 'working' },
    { type: 'ticket.update', id: 'T01', note: 'first coat' },
    { type: 'deliverable.add', id: 'D1', title: 'Photo', path: 'photo.png', ticket: 'T01' },
    {
      ...{ type: 'question.ask', id: 'Q1', title: 'Which red?', question: 'Which?', ticket: 'T01' },
      ...{ recommend: 'A', background: 'Two are left.', files: [{ label: 'The reds', path: '.git' }] },
    },
  ]);
  const { work } = await endpoint([root])(workRead);
  const [shed] = work?.boards.purposes ?? [];
  assert.deepEqual(shed.steps[0].line[0].notes, [{ at: at(2), text: 'first coat' }]);
  assert.deepEqual([shed.outputs[0].ticket, shed.outputs[0].open, shed.outputs[0].gone], ['T01', null, true]);
  const [asked] = work?.boards.questions ?? [];
  assert.deepEqual([asked.recommend, asked.background], ['A', 'Two are left.']);
  assert.deepEqual(asked.files, [
    { label: 'The reds', path: '.git', url: null, open: null, gone: false, too_big: false },
  ]);
});

test('a project whose records cannot be read says why', async t => {
  const { home } = await projectWithBoard(t, []);
  const { work, why } = await endpoint([`${home}/absent`])(workRead);
  assert.deepEqual([work, !!why], [null, true]);
});

test('skipped steps do not count, and the step that waits for him stands first', () => {
  const steps = ['done', 'skipped', 'working', 'stuck', 'waiting', 'todo'].map(state => stepOf(state as Step['state']));
  const { all, done } = counted(steps);
  assert.deepEqual([all, done], [5, 1]);
  assert.deepEqual(
    underWay(steps).map(row => row.state),
    ['waiting', 'stuck', 'working'],
  );
});

test('a purpose is listed once: its own board wins over the shared one, and a finished one is not listed', () => {
  const work = workOf({
    purposes: [
      purposeOf('own', [stepOf('working')], { outcome: 'o' }),
      purposeOf('copy', [stepOf('working')], { same_as: 'own' }),
      purposeOf('over', [stepOf('done')]),
    ],
    tickets: [
      loneOf('T1', 'working', { outcome: 'o' }),
      loneOf('T2', 'working', { same_as: 'own' }),
      loneOf('T3', 'todo'),
    ],
  });
  assert.deepEqual(
    openUnits(work).map(unit => unit.id),
    ['own', 'shared#T3'],
  );
});

test('work under no outcome splits into under way, behind other work, and untouched for three days', () => {
  const old = new Date(Date.parse(at(60)) - 4 * 86_400_000).toISOString();
  const work = workOf({
    tickets: [
      loneOf('T1', 'stuck'),
      loneOf('T2', 'queued'),
      loneOf('T3', 'todo', { updated: old }),
      loneOf('T4', 'stuck', { updated: old }),
      loneOf('T5', 'working', { updated: old }),
    ],
  });
  const { active, queued, left } = unitsOff(work);
  assert.deepEqual(
    [active, queued, left].map(rows => rows.map(unit => unit.row.id)),
    [['T1', 'T5'], ['T2'], ['T4', 'T3']],
  );
});

test('a purpose with finished steps and none under way reads stopped, not "not started"', () => {
  const [half, fresh] = openUnits(
    workOf({ purposes: [purposeOf('half', [stepOf('done'), stepOf('todo')]), purposeOf('fresh', [stepOf('todo')])] }),
  );
  assert.deepEqual([unitWord(half), unitWord(fresh)], ['stopped', 'todo']);
});

test('outcomes are numbered by state and then by their newest move', () => {
  const pieces: Piece[] = [];
  const outcome = (id: string, state: Piece['state'], minute = 0): Outcome => ({
    ...{ id, title: id, state, moved: at(minute), pieces, name: null, why: null, bets: [] },
  });
  const work = workOf(
    { purposes: [purposeOf('p', [stepOf('working')], { outcome: 'a', now: { at: at(1), text: 'mixing paint' } })] },
    {
      outcomes: [
        { ...outcome('e', 'moving'), moved: null },
        outcome('a', 'moving'),
        outcome('b', 'todo'),
        outcome('c', 'done', 1),
        outcome('d', 'done', 2),
      ],
    },
  );
  assert.deepEqual(
    byState(work.outcomes).map(({ state, rows }) => [state, ...rows.map(row => `${row.number} ${row.outcome.id}`)]),
    [['done', '1 d', '2 c'], ['untried'], ['moving', '3 a', '4 e'], ['stopped'], ['todo', '5 b']],
  );
});

test('an answer shows the option it picked, and his words only when they say more', () => {
  const answered = (words: string | null, choice = 'A') =>
    answerText(question({ waits: false, answer: { at: at(5), choice, words, by: agent } }));
  assert.deepEqual(answered('Q1 A'), { picked: 'Dark red', words: undefined });
  assert.deepEqual(answered('Dark red'), { picked: 'Dark red', words: undefined });
  assert.deepEqual(answered('A, but thinner'), { picked: 'Dark red', words: 'A, but thinner' });
  assert.deepEqual(answered(null, 'neither (yet'), { picked: 'neither (yet', words: undefined });
});

test('only a web address of an output becomes a link', () => {
  const row = { id: 'D1', at: at(0), title: 'x', ticket: null, path: null, open: null, gone: false };
  const url = (value: string) => deliverable.parse({ ...row, url: value }).url;
  assert.deepEqual(
    [url('https://example.invalid/a'), url('javascript:alert(1)'), url('file:///etc')],
    ['https://example.invalid/a', null, null],
  );
});

test('a step names its agent by title even when the seat has a name', () => {
  const people = { [agent]: { name: 'painter agent', seat: 'paint-fo' }, other: { name: 'helper', seat: null } };
  const work = workOf({ people }, { names: { 'paint-fo': 'The painter' } });
  assert.deepEqual(
    [whoOf(work, agent), whoOf(work, 'other'), whoOf(work, 'gone'), whoOf(work, null, 'roof-fo')],
    ['painter agent', 'helper', undefined, 'roof-fo'],
  );
});

test('a piece leads to all steps recorded for it, to its one step under a plan, or nowhere', () => {
  const work = workOf({
    purposes: [
      purposeOf('copy', [stepOf('done', { card: 'dev/roof' })], { same_as: 'plan' }),
      purposeOf('plan', [stepOf('done', { card: 'dev/roof' }), stepOf('todo', { card: 'dev/door' })]),
      purposeOf('fence', [stepOf('done'), stepOf('skipped'), stepOf('todo')], { pieces: ['dev/fence'] }),
    ],
  });
  const way = (piece: string) => {
    const found = stepsOf(work, piece);
    return found && [found.purpose.id, found.count, found.step];
  };
  assert.deepEqual(way('dev/fence'), ['fence', 2, undefined]);
  assert.deepEqual(way('dev/roof'), ['plan', undefined, 'done']);
  assert.equal(way('dev/shed'), undefined);
});

test('a step is found by its board and number, also a finished ticket that stands alone', () => {
  const work = workOf({ purposes: [purposeOf('own', [stepOf('done')])], tickets: [loneOf('T9', 'done')] });
  const where = (board: string, id: string | null) => {
    const found = stepAt(work, board, id);
    return found && [found.at.id, found.at.whole];
  };
  assert.deepEqual(where('own', 'done'), ['own', true]);
  assert.deepEqual(where('shared', 'T9'), ['shared#T9', false]);
  assert.deepEqual([where('shared', 'done'), where('own', null)], [undefined, undefined]);
  assert.deepEqual(openUnits(work), []);
});

test('a card under no outcome is told by its board row only while that row is open', () => {
  const loose = ['dev/a', 'dev/b'].map(key => ({ ...stopped, key, title: key }));
  const tickets = [loneOf('T1', 'done', { root: 'dev/a' }), loneOf('T2', 'todo', { root: 'dev/b' })];
  assert.deepEqual(
    cardsOff(workOf({ tickets }, { loose })).map(card => card.key),
    ['dev/a'],
  );
});

test('the background leaves out the lines the agent keeps for itself', () => {
  const background = 'Two reds are left.\nHis: the dark one\nBefore: Q3\nBoth dry in a day.';
  assert.equal(backgroundOf(question({ background })), 'Two reds are left.\nBoth dry in a day.');
});

test('late clarifications join their own rounds and leave the Fleet question open', async t => {
  const { home, root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint' },
    { type: 'question.ask', id: 'Q1', title: 'Which red?' },
  ]);
  const { work } = countedWork();
  const before = await work.boards(root);
  assert.ok(before.ok);
  const [{ key, asked, id, title }] = before.data.boards.questions;
  const pane = join(home, '.local/state/delegated-engineering/pane');
  const path = join(pane, 'answers.json');
  await mkdir(pane, { recursive: true });
  const given = [1, 2].map(index => {
    const press = pressId();
    const drop = dropFor(press);
    makeDrop(drop);
    t.after(() => rm(drop, { recursive: true, force: true }));
    const target = { key, asked, id, title, folder: root, project: root, agent, drop, workspace: 'garden' };
    return {
      key,
      asked,
      target,
      press,
      state: 'sent',
      kind: 'ask',
      choice: null,
      said: 'Will it dry?',
      at: at(index + 1),
      due: index,
      to: null,
    };
  });
  await writeFile(path, JSON.stringify({ version: 1, given, drafts: {} }));
  const store = new Answers(path, async () => 'sent');
  t.after(() => store.stop());
  const respond = (index: number, input: string) =>
    execFileSync(de, ['fleet', 'reply', given[index].press], {
      cwd: root,
      input,
      env: { ...process.env, PASEO_AGENT_ID: agent },
    });
  respond(1, 'Later');
  assert.deepEqual(
    (await store.read()).history?.map(r => r.linked?.answer),
    [undefined, 'Later'],
  );
  respond(0, 'Soon');
  assert.deepEqual(
    (await store.read()).history?.map(r => r.linked?.answer),
    ['Soon', 'Later'],
  );
  const after = await work.fresh(root);
  assert.ok(after.ok);
  const [q] = after.data.boards.questions;
  assert.equal(q.waits, true);
  assert.equal(q.answer, null);
});
