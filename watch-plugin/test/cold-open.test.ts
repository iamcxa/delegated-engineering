import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { WorkCommand } from '../server/work.ts';
import { workRead } from '../shared/work.ts';
import { de, fleetTools, endpoint } from './fleet-harness.ts';
import { agent, at, projectWithBoard, workOf, workspace } from './work-harness.ts';

for (const first of ['boards', 'work']) {
  test(`show ${first} while the other part still runs, then reopen from the dated pair`, async t => {
    const command = new WorkCommand(async () => ({ de }));
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let calls = 0;
    t.mock.method(command, 'command' as never, async (_root: string, part: string) => {
      calls++;
      if (part !== first) await held;
      return { ok: true, data: workOf({}, { at: at(part === 'boards' ? 0 : 1) }) };
    });
    const part = await command.open('garden');
    assert.equal(part.pending, first === 'boards' ? 'work' : 'boards');
    release();
    const full = await command.read('garden');
    assert.ok(full.ok);
    assert.equal(calls, 2);
    const preview = await command.open('garden');
    assert.equal(preview.pending, 'refresh');
    assert.ok(preview.ok && preview.data.at === at(0));
  });
}

test('a memory read filters open questions again and checks workspace access', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'question.ask', id: 'Q1', question: 'Sow now?' },
    { type: 'question.answer', id: 'Q1', words: 'Sow now' },
  ]);
  const read = endpoint([root]);
  const all = await new WorkCommand(async () => ({ de })).boards(root);
  assert.ok(all.ok);
  const key = all.data.boards.questions[0].key;
  const a = await read(workRead, { workspaceId: 'ws0', open: [key] });
  assert.equal(a.work?.boards.questions.length, 1);
  const b = await read(workRead, { workspaceId: 'ws0', phase: 'open' }, 'second');
  assert.equal(b.pending, 'refresh');
  assert.deepEqual(b.work?.boards.questions, []);
  assert.equal((await read(workRead, { workspaceId: 'ws0', phase: 'open' }, 'denied', [])).work, null);
});

test('an archived worker leads back to its registered owner without listing the archive', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Sow beans', by: 'worker' },
    { type: 'ticket.add', id: 'T1', title: 'Prepare soil', status: 'working', by: 'worker' },
    { type: 'question.ask', id: 'Q1', question: 'Which bed?', by: 'worker' },
    { type: 'question.ask', id: 'Q2', question: 'Water?', by: 'missing' },
  ]);
  await fleetTools(t, [{ id: agent, name: 'Gardener', cwd: root, labels: {} }]);
  execFileSync(de, ['piece', 'add', 'Plant lettuce', '--json'], {
    cwd: root,
    env: { ...process.env, PASEO_AGENT_ID: agent },
  });
  const asked: string[] = [];
  const api = {
    list: async ({ page, includeBackground }: { page: { cursor?: string }; includeBackground: boolean }) => {
      assert.equal(includeBackground, true);
      const entries = page.cursor
        ? [{ agent: { id: agent, workspaceId: workspace, title: 'Grower', createdAt: at(0), labels: {} } }]
        : [];
      return { entries, pageInfo: { hasMore: !page.cursor, nextCursor: 'last' } };
    },
    ref: (id: string) => ({
      refresh: async () => {
        asked.push(id);
        if (id === 'missing') return null;
        return {
          agent: { id, archivedAt: at(4), labels: { 'paseo.parent-agent-id': id === 'worker' ? 'parent' : agent } },
        };
      },
    }),
  };
  const command = new WorkCommand(async () => ({ de }), api as never);
  const read = await command.read(root);
  assert.ok(read.ok);
  assert.equal(read.data.boards.agents[agent]?.name, 'Grower');
  assert.deepEqual(asked.sort(), ['missing', 'parent', 'worker']);
  assert.equal(read.data.boards.agents.worker, undefined);
  assert.equal(read.data.register?.pieces.find(row => row.legacy)?.owner, agent);
  const fresh = await command.fresh(root);
  assert.ok(fresh.ok);
  assert.equal(fresh.data.boards.agents[agent]?.name, 'Gardener');
});

test('a failed lookup and unreadable full list never establish absence', async t => {
  const { root } = await projectWithBoard(t, [{ type: 'question.ask', id: 'Q1', question: 'Ready?' }]);
  await fleetTools(t, [{ id: 42 }]);
  let asked = false;
  const api = {
    list: async () => ({ entries: [], pageInfo: { hasMore: false } }),
    ref: () => ({
      refresh: async () => {
        asked = true;
        throw Error('offline');
      },
    }),
  };
  const read = await new WorkCommand(async () => ({ de }), api as never).read(root);
  assert.ok(asked);
  assert.ok(read.ok && !read.data.boards.agents_read);
});

test('a failed part cannot turn a good board into an empty page or replace the last complete pair', async t => {
  const command = new WorkCommand(async () => ({ de }));
  t.mock.method(command, 'command' as never, async (_root: string, part: string) => {
    if (part === 'work') throw Error('unavailable');
    return { ok: true, data: workOf({ starters: [agent] }) };
  });
  const key = 'garden';
  for (let attempt = 0; attempt < 2; attempt++) {
    const opened = await command.open(key);
    assert.ok(opened.ok && opened.data.boards.starters?.includes(agent));
    assert.equal(opened.pending, 'work');
    assert.equal((await command.read(key, undefined, 'work')).ok, false);
  }
});

for (const pending of ['boards', 'work', 'refresh'] as const) {
  test(`one query publishes the first result while waiting for ${pending}`, async t => {
    const { QueryClient, QueryObserver } = await import('@tanstack/react-query');
    const { compiled } = await import('./compiled.ts');
    const client = new QueryClient();
    const history = workOf(
      {},
      {
        outcomes: [
          { id: 'garden', title: 'Flowers', state: 'moving', name: null, why: null, moved: null, pieces: [], bets: [] },
        ],
      },
    );
    const board = workOf({ starters: [agent] });
    const first = pending === 'boards' ? history : board;
    const phases: unknown[] = [];
    let solve!: () => void;
    const held = new Promise<void>(ok => {
      solve = ok;
    });
    let observer: import('@tanstack/react-query').QueryObserver | undefined;
    t.after(() => {
      solve();
      observer?.destroy();
      client.clear();
    });
    const read = async ({ phase }: { phase: string }) => {
      phases.push(phase);
      if (phase !== 'open') await held;
      return phase === 'open'
        ? { work: first, why: null, pending }
        : { work: pending === 'work' ? history : board, why: null };
    };
    const { useWork: render } = compiled('reading.ts', {
      react: { useRef: () => ({ current: {} }), useEffect: () => {}, useState: () => [0, () => {}] },
      './stopped.ts': { watch: { stand: () => undefined } },
      '../../shared/work.ts': await import('../shared/work.ts'),
      '@getpaseo/plugin/client': { useRpc: () => read },
      '@tanstack/react-query': {
        useQuery: (options: import('@tanstack/react-query').QueryObserverOptions) => {
          if (!observer) {
            observer = new QueryObserver(client, options);
            observer.subscribe(() => {});
          }
          return observer.getCurrentResult();
        },
      },
    }) as typeof import('../client/work/reading.ts');
    const show = () => render('here', 'beds');
    show();
    await new Promise(ok => setImmediate(ok));
    const partial = show();
    assert.deepEqual(phases, ['open', pending]);
    assert.equal(partial.work, pending === 'boards' ? undefined : first);
    assert.equal(partial.query.isFetching, true);
    solve();
    await new Promise(ok => setImmediate(ok));
    assert.deepEqual(show().work?.boards.starters, [agent]);
    if (pending !== 'refresh') assert.equal(show().work?.outcomes.length, 1);
    assert.equal(show().query.isFetching, false);
  });
}
