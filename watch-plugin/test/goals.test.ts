import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import contribute from '../index.server.ts';
import * as shared from '../shared/work.ts';
import { de, endpoint } from './fleet-harness.ts';
import { goalCells } from '../client/work/served.ts';
import { goalOf, piecesOf } from '../client/work/view.ts';
import { agent, projectWithBoard, stepOf, purposeOf, workOf } from './work-harness.ts';

async function garden(t: TestContext) {
  const project = await projectWithBoard(t, []);
  const path = join(project.root, 'docs/plan/.spacedock-state/blueprint/map.json');
  await mkdir(dirname(path), { recursive: true });
  const cards = [
    { id: 'o', type: 'outcome', text: 'Grow herbs' },
    { id: 'b', type: 'bet', text: 'Summer pots\nDetails' },
  ];
  await writeFile(path, JSON.stringify({ cards, placements: [{ board: 'o', card: 'b', rank: 1 }] }));
  return project;
}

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

test('linking requires a visible agent of this workspace and write access, then the same boards read sees the one act', async t => {
  const { root, home } = await garden(t);
  const calls = new Map<unknown, (body: object, context: object) => Promise<unknown>>();
  contribute({ handle: (rpc: unknown, fn: never) => calls.set(rpc, fn) } as never);
  const workspaceId = 'ws0';
  const input = { workspaceId, agent, card: 'b' };
  const ctx = (write = true, visible = true, id = workspaceId) => ({
    account: { permissions: write ? ['workspace.write'] : [] },
    paseo: {
      workspaces: { list: async () => ({ entries: [{ id: workspaceId, projectRootPath: root }] }) },
      agents: { ref: () => ({ refresh: async () => visible, workspaceId: id }) },
    },
  });
  const read = async () =>
    shared.workRead.output.parse(await calls.get(shared.workRead)!({ workspaceId, phase: 'boards' }, ctx())).work;
  await read();
  const press = calls.get(shared.linkBet);
  assert.ok(press);
  for (const session of [ctx(false), ctx(true, false), ctx(true, true, 'elsewhere')])
    assert.equal(await press(input, session), false);
  assert.equal(await press({ ...input, card: 'o' }, ctx()), false);
  assert.equal(await press(input, ctx()), true);
  assert.equal((await read())?.goals?.links[agent], 'b');
  const file = await readFile(join(home, '.local/state/delegated-engineering/bets.jsonl'), 'utf8');
  assert.equal(file.trim().split('\n').length, 1);
  assert.equal(JSON.parse(file).conversation, agent);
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
