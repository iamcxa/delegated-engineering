import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { WorkCommand } from '../server/work.ts';
import contribute from '../index.server.ts';
import * as shared from '../shared/work.ts';
import { de, endpoint } from './fleet-harness.ts';
import { goalCells } from '../client/work/served.ts';
import { goalOf, piecesOf } from '../client/work/view.ts';
import { agent, projectWithBoard, stepOf, purposeOf, workOf } from './work-harness.ts';

async function garden(t: TestContext, states: string[] = []) {
  const project = await projectWithBoard(t, []);
  const path = join(project.root, 'docs/plan/.spacedock-state/blueprint/map.json');
  await mkdir(dirname(path), { recursive: true });
  const slices = states.map((state, i) => ({ id: `pot${i}`, type: 'slice', text: `Pot ${i}`, state }));
  const cards = [
    { id: 'o', type: 'outcome', text: 'Grow herbs' },
    { id: 'b', type: 'bet', text: 'Summer pots\nDetails' },
    ...slices,
  ];
  const placements = [
    { board: 'o', card: 'b', rank: 1 },
    ...slices.map(({ id }, rank) => ({ board: 'b', card: id, rank })),
  ];
  await writeFile(path, JSON.stringify({ cards, placements }));
  return project;
}

test('map slices without tasks show done, idle and untouched cells from the work read', async t => {
  const { root } = await garden(t, ['not-started', 'in-progress', 'done']);
  const { work } = await endpoint([root])(shared.workRead, { workspaceId: 'ws0', phase: 'work' });
  assert.ok(work);
  const cells = goalCells(
    work.outcomes[0].bets[0].pieces,
    work,
    () => false,
    () => false,
  );
  assert.deepEqual(cells, [
    { key: 'pot2', look: 'done' },
    { key: 'pot1', look: 'idle' },
    { key: 'pot0', look: 'none' },
  ]);
});

test('the first boards reply names the linked bet and outcome without history or changing the fleet reply', async t => {
  const { root } = await garden(t);
  const env = { ...process.env, PASEO_AGENT_ID: agent };
  execFileSync(de, ['bet', 'work', 'b'], { cwd: root, env });
  const plain = JSON.parse(
    execFileSync(de, ['fleet', 'progress', '--json', '--only', 'boards', '--root', root], { env, encoding: 'utf8' }),
  );
  assert.ok(!('goals' in plain));
  const { work } = await endpoint([root])(shared.workRead, { workspaceId: 'ws0', phase: 'boards' });
  assert.deepEqual(work?.outcomes, []);
  assert.deepEqual(work?.goals, {
    links: { [agent]: 'b' },
    bets: [{ id: 'b', title: 'Summer pots', outcome: 'o', goal: 'Grow herbs' }],
    failed: false,
  });
});

function links(roots: Record<string, string>) {
  const calls = new Map<unknown, (body: object, context: object) => Promise<unknown>>();
  contribute({ handle: (rpc: unknown, fn: never) => calls.set(rpc, fn) } as never);
  const entries = Object.entries(roots).map(([id, projectRootPath]) => ({ id, projectRootPath }));
  const ctx = (id: string | null, write = true, visible = true) => ({
    account: { permissions: write ? ['workspace.write'] : [] },
    paseo: {
      workspaces: { list: async () => ({ entries }) },
      agents: { ref: () => ({ refresh: async () => visible, workspaceId: id }) },
    },
  });
  const read = async (workspaceId: string) =>
    shared.workRead.output.parse(await calls.get(shared.workRead)!({ workspaceId, phase: 'boards' }, ctx(workspaceId)))
      .work;
  const press = (session: ReturnType<typeof ctx>, card = 'b') =>
    calls.get(shared.linkBet)!({ workspaceId: 'page', agent, card }, session);
  return { read, press, ctx };
}

test('linking requires write access and a visible agent with a known workspace in the project', async t => {
  const { root, home } = await garden(t);
  const { read, press, ctx } = links({ page: root, sibling: root });
  const boards = t.mock.method(WorkCommand.prototype, 'boards');
  await read('page');
  for (const session of [ctx('page', false), ctx('page', true, false), ctx(null), ctx('unknown')])
    assert.equal(await press(session), false);
  assert.equal(await press(ctx('page'), 'o'), false);
  assert.equal(await press(ctx('sibling')), true);
  assert.equal(boards.mock.callCount(), 0);
  assert.equal((await read('page'))?.goals?.links[agent], 'b');
  const file = await readFile(join(home, '.local/state/delegated-engineering/bets.jsonl'), 'utf8');
  assert.equal(file.trim().split('\n').length, 1);
  assert.equal(JSON.parse(file).conversation, agent);
});

test('linking from a worktree project to the main checkout refreshes both pages and excludes another repository', async t => {
  const { root, home } = await garden(t);
  const page = join(home, 'garden');
  const other = join(home, 'other');
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=Gardener', '-c', 'user.email=garden@example.test', ...args]);
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Garden');
  git('worktree', 'add', '-q', '--detach', page);
  git('init', '-q', other);
  const { read, press, ctx } = links({ page, main: root, other });
  for (const id of ['page', 'main']) assert.equal((await read(id))?.goals?.links[agent], undefined);
  assert.equal(await press(ctx('other')), false);
  const file = join(home, '.local/state/delegated-engineering/bets.jsonl');
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.equal(await press(ctx('main')), true);
  for (const id of ['page', 'main']) assert.equal((await read(id))?.goals?.links[agent], 'b', id);
  assert.equal((await readFile(file, 'utf8')).trim().split('\n').length, 1);
});

test('both record roots must be known before linking across projects', async t => {
  const { root, home } = await garden(t);
  const { press, ctx } = links({ page: root, main: home });
  const link = t.mock.method(WorkCommand.prototype, 'link', async () => true);
  for (const failed of [root, home]) {
    const boards = t.mock.method(WorkCommand.prototype, 'boards', async (path: string) =>
      path === failed ? { ok: false, why: 'unavailable' } : { ok: true, root, data: workOf() },
    );
    assert.equal(await press(ctx('main')), false);
    boards.mock.restore();
  }
  t.mock.method(WorkCommand.prototype, 'boards', async () => ({ ok: true, root: '', data: workOf() }));
  assert.equal(await press(ctx('main')), false);
  assert.equal(link.mock.callCount(), 0);
});

test('each map piece gets one cell, only a matching ticket can light it or hold it for an answer', () => {
  const pieces = Array.from({ length: 29 }, (_, i) => ({
    key: String(i),
    state: (['todo', 'stopped', 'todo', 'todo', 'todo', 'untried', 'done'] as const)[i] ?? ('todo' as const),
  }));
  const steps = ['2', '3', '4', 'other'].map((card, i) =>
    stepOf(i === 0 ? 'stuck' : i === 1 ? 'waiting' : 'working', { card }),
  );
  const cells = goalCells(
    pieces,
    workOf({ purposes: [purposeOf('pot', steps)] }),
    s => s.state === 'working',
    s => s.state === 'waiting',
  );
  assert.deepEqual(
    cells.slice(0, 6).map(c => c.look),
    ['done', 'done', 'moving', 'his', 'stuck', 'idle'],
  );
  assert.equal(cells.filter(c => c.look === 'none').length, 23);
  assert.deepEqual(new Set(cells.map(c => c.key)), new Set(pieces.map(p => p.key)));
  assert.equal(
    goalCells(
      pieces,
      workOf({ purposes: [purposeOf('pot', steps.slice(-1))] }),
      () => true,
      () => true,
    ).filter(c => ['his', 'moving'].includes(c.look)).length,
    0,
  );
});

for (const [name, states, expected, linked] of [
  ['waiting', ['waiting'], ['his', 'idle'], true],
  ['live', ['working'], ['moving', 'idle'], true],
  ['complete', ['done', 'done'], ['done', 'idle'], true],
  ['mixed', ['waiting', 'working'], ['his', 'moving'], true],
  ['absent', ['waiting'], ['idle', 'idle'], false],
] as const) {
  test(`a board card and a step's own card in the goal and progress: ${name}`, () => {
    const steps = states.map((state, i) =>
      stepOf(state, { id: `T${i + 1}`, card: name === 'mixed' && i === 1 ? 'pots' : null }),
    );
    const row = purposeOf('yard', steps, { pieces: linked ? ['herbs'] : [] });
    const work = workOf({ purposes: [row] });
    const node = { state: 'moving' as const, moved: null, name: null, why: null };
    const cells: shared.Piece[] = ['herbs', 'pots'].map(key => ({
      ...node,
      key,
      title: key,
      stages: [],
      stage: null,
      owner: null,
      pr: null,
    }));
    if (name === 'complete') cells[0].state = 'done';
    const bet = { ...node, id: 'summer', title: 'Summer', pieces: cells };
    work.outcomes = [{ ...node, id: 'garden', title: 'Garden', pieces: cells, bets: [bet] }];
    work.goals = {
      bets: [{ id: bet.id, title: bet.title, outcome: 'garden', goal: 'Garden' }],
      links: { [agent]: bet.id },
      failed: false,
    };
    const [piece] = piecesOf(work, { kind: 'all', missing: false }, { asks: new Set() });
    const looks = goalCells(
      cells,
      work,
      s => s.state === 'working',
      s => s.state === 'waiting',
    );
    const actual = cells.map(c => looks.find(l => l.key === c.key)?.look);
    assert.deepEqual([goalOf(work, piece).bet?.id, ...actual], [linked ? bet.id : undefined, ...expected]);
  });
}
