import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import contribute from '../index.server.ts';
import type { Stopped } from '../client/work/stopped.ts';
import { at } from './work-harness.ts';

const minute = 60_000;
const base = Date.parse(at(0));
const turn = () => new Promise(resolve => setImmediate(resolve));
const parent = {
  id: 'p',
  title: 'Bakery',
  status: 'idle',
  workspaceId: 'w',
  archivedAt: null,
  updatedAt: at(0),
  pendingPermissions: [],
};
const child = {
  ...parent,
  id: 'c',
  title: 'Oven',
  status: 'running',
  labels: { 'paseo.parent-agent-id': parent.id, seat: 'build' },
  pendingPermissions: [{ id: 'r', name: 'shell', description: 'Read the oven log' }],
};

async function host(t: TestContext, initial: object[], fails = false) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: base });
  const sent: { id: string; message: string; options: object }[] = [];
  const hooks = new Map<string, (input: object, context: object) => Promise<void>>();
  let listen: (input: null, context: object) => void = () => assert.fail('missing server subscription');
  let update: (change: object) => void = () => assert.fail('missing agent stream');
  let agents = initial;
  let reads = 0;
  let lookups = 0;
  const changes = new Map<string, object>();
  const paseo = {
    agents: {
      list: async () => {
        reads++;
        return { entries: agents.map(agent => ({ agent })), pageInfo: { hasMore: false } };
      },
      subscribe: (hear: typeof update) => {
        update = hear;
        return () => {};
      },
      ref: (id: string) => ({
        refresh: async () => {
          lookups++;
          const agent = changes.get(id) ?? agents.find(row => 'id' in row && row.id === id);
          return agent ? { agent } : null;
        },
        send: async (message: string, options: object) => {
          sent.push({ id, message, options });
          if (fails) throw new Error('offline');
        },
      }),
    },
  };
  t.after(
    contribute({
      handle: ({ name }: { name: string }, handle: typeof listen) => {
        if (name === 'work.stops') listen = handle;
      },
      addHook: (name: string, hook: (input: object, context: object) => Promise<void>) => {
        hooks.set(name, hook);
        return () => hooks.delete(name);
      },
    } as never),
  );
  const wake = hooks.get('agent.permission.before');
  assert.ok(wake);
  await wake({ agent: child, request: child.pendingPermissions[0] }, { paseo });
  await turn();
  let rows: Stopped[] = [];
  return {
    sent,
    failedTurn: async (message: string) => {
      const after = hooks.get('agent.turn.after');
      assert.ok(after);
      await after({ agent: child, outcome: { kind: 'failed', error: { message } } }, { paseo });
      await turn();
    },
    resolve: async () => {
      const done = hooks.get('agent.permission.after');
      assert.ok(done);
      await done({ agent: child, requestId: 'r' }, { paseo });
    },
    reads: () => reads,
    lookups: () => lookups,
    missed: (agent: { id: string }) => changes.set(agent.id, agent),
    rows: () => rows,
    connect: async () => {
      const signal = new AbortController().signal;
      listen(null, {
        paseo,
        signal,
        push: async (value: { rows: Stopped[] }) => {
          rows = value.rows;
        },
      });
      await turn();
    },
    tick: async (ms: number) => {
      t.mock.timers.tick(ms);
      await turn();
    },
    change: async (agent: typeof parent | typeof child) => {
      agents = agents.map(row => ('id' in row && row.id === agent.id ? agent : row));
      update({ kind: 'upsert', agent });
      await turn();
    },
  };
}

test('one queued message at three minutes without a pane, then ten minutes for the parent', async t => {
  const h = await host(t, [child, parent]);
  await h.tick(3 * minute - 1000);
  assert.equal(h.sent.length, 0);
  await h.tick(1000);
  assert.equal(h.sent.length, 1);
  const [call] = h.sent;
  assert.equal(call.id, parent.id);
  assert.deepEqual(call.options, { activeTurnBehavior: 'queue' });
  for (const word of ['Oven', 'Read the oven log', at(0), 'answer the request or tell it what to do'])
    assert.ok(call.message.toLowerCase().includes(word.toLowerCase()));
  await h.connect();
  await h.tick(10 * minute - 1);
  assert.deepEqual(h.rows(), []);
  await h.tick(1);
  assert.deepEqual(
    h.rows().map(row => [row.id, row.name, row.parent?.name, row.parent?.detail]),
    [['c', 'Oven', 'Bakery', 'Read the oven log']],
  );
  await h.tick(minute);
  assert.equal(h.sent.length, 1);
});

test('resolving a request cancels its timer and a new request gets its own clock', async t => {
  const h = await host(t, [child, parent]);
  await h.connect();
  await h.tick(2 * minute);
  await h.change({ ...child, pendingPermissions: [] });
  await h.tick(minute);
  assert.equal(h.sent.length, 0);
  await h.change({ ...child, updatedAt: at(3), pendingPermissions: [{ ...child.pendingPermissions[0], id: 'next' }] });
  await h.tick(3 * minute);
  assert.equal(h.sent.length, 1);
  await h.change({ ...child, updatedAt: at(6), pendingPermissions: [{ ...child.pendingPermissions[0], id: 'third' }] });
  await h.tick(3 * minute);
  assert.equal(h.sent.length, 2);
  await h.change({ ...child, pendingPermissions: [] });
  await h.tick(12 * minute);
  assert.deepEqual(h.rows(), []);
});

test('a missing, closed or archived parent makes the stop visible immediately', async t => {
  const h = await host(t, [child, parent]);
  await h.connect();
  assert.deepEqual(h.rows(), []);
  await h.change({ ...parent, status: 'closed' });
  assert.equal(h.rows()[0].parent?.failed, true);
  await h.tick(4 * minute);
  assert.equal(h.sent.length, 0);
});

test('a failed send hands the stop to the person once and never retries it', async t => {
  const h = await host(t, [child, parent], true);
  await h.connect();
  await h.tick(3 * minute);
  assert.equal(h.rows()[0].parent?.failed, true);
  await h.tick(10 * minute);
  assert.equal(h.sent.length, 1);
});

test('an error has its own clock, while a direct agent never waits for a parent', async t => {
  const broken = { ...child, status: 'error', pendingPermissions: [], lastError: 'No power' };
  const direct = { ...child, id: 'direct', labels: {} };
  const h = await host(t, [broken, parent, direct]);
  await h.connect();
  assert.deepEqual(
    h.rows().map(row => row.id),
    ['direct'],
  );
  await h.tick(3 * minute);
  assert.ok(h.sent[0].message.includes(JSON.stringify(broken.lastError)));
  await h.change({ ...broken, updatedAt: at(4) });
  await h.tick(4 * minute);
  assert.equal(h.sent.length, 1);
  await h.change({ ...broken, status: 'running' });
  await h.change({ ...broken, updatedAt: at(7) });
  await h.tick(3 * minute);
  assert.equal(h.sent.length, 2);
});

test('fifty agents and two screens share one list read per minute', async t => {
  const h = await host(
    t,
    Array.from({ length: 50 }, (_, n) => ({ ...parent, id: String(n) })),
  );
  await h.connect();
  await h.connect();
  assert.equal(h.reads(), 1);
  await h.tick(minute - 1);
  assert.equal(h.reads(), 1);
  await h.tick(1);
  assert.equal(h.reads(), 2);
  assert.equal(h.lookups(), 0);
  assert.equal(h.sent.length, 0);
});

test('the final check catches a missed answer or an archived parent before sending', async t => {
  const other = { ...child, id: 'other', pendingPermissions: [{ ...child.pendingPermissions[0], id: 's' }] };
  const h = await host(t, [child, parent, other]);
  await h.connect();
  const answered = { ...child, pendingPermissions: [] };
  const archived = { ...parent, archivedAt: at(2) };
  h.missed(answered);
  h.missed(archived);
  await h.tick(3 * minute);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(
    h.rows().map(row => [row.id, row.parent?.failed]),
    [['other', true]],
  );
});

test('a child whose parent is missing is never held back', async t => {
  const h = await host(t, [child]);
  await h.connect();
  assert.equal(h.rows()[0].parent?.failed, true);
  await h.tick(4 * minute);
  assert.equal(h.sent.length, 0);
});

test('a new permission starts its own clock even when the agent timestamp is older', async t => {
  const h = await host(t, [{ ...child, updatedAt: at(-45) }, parent]);
  await h.tick(3 * minute - 1);
  assert.equal(h.sent.length, 0);
  await h.tick(1);
  assert.equal(h.sent.length, 1);
  assert.ok(h.sent[0].message.includes(at(0)));
});

test('a permission resolution hook cancels the send before the next snapshot', async t => {
  const h = await host(t, [child, parent]);
  await h.tick(2 * minute);
  await h.resolve();
  await h.tick(2 * minute);
  assert.equal(h.sent.length, 0);
});

test('a failed turn supplies its time and error when the next snapshot carries neither', async t => {
  const h = await host(t, [{ ...child, pendingPermissions: [] }, parent]);
  await h.tick(minute);
  const detail = 'Lights out';
  await h.failedTurn(detail);
  await h.change({ ...child, pendingPermissions: [], status: 'error' });
  await h.tick(3 * minute - 1);
  assert.equal(h.sent.length, 0);
  await h.tick(1);
  assert.ok(h.sent[0].message.includes(JSON.stringify(detail)));
  assert.ok(h.sent[0].message.includes(at(1)));
});

test('the pane and pill receive only the server rows for their project and release the stream', async () => {
  const { compiled } = await import('./compiled.ts');
  const contract = await import('../shared/stops.ts');
  const { watch, useStopped: read } = (await compiled('stopped.ts', {
    '../../shared/stops.ts': contract,
    react: { useSyncExternalStore: (_: unknown, now: () => Stopped[]) => now() },
    '@getpaseo/plugin/client': {
      useWorkspace: () => 'project',
      useWorkspaces: () => [{ id: 'w' }],
    },
  })) as typeof import('../client/work/stopped.ts');
  let released = false;
  const got = { id: 'a', workspaceId: 'w', why: 'error', name: 'Oven', since: at(0) };
  const stop = watch.start({
    subscribe: (stream: unknown, input: unknown, event: (value: unknown) => void) => {
      assert.equal(stream, contract.stopUpdates);
      assert.equal(input, null);
      event(
        contract.stopUpdates.event.parse({ rows: [got, { ...got, workspaceId: 'far' }], running: ['b'], stand: 'one' }),
      );
      return Object.assign(
        () => {
          released = true;
        },
        { ready: Promise.resolve() },
      );
    },
  } as never);
  assert.deepEqual(read('w'), [got]);
  assert.ok(watch.isRunning('b'));
  assert.equal(watch.stand(), 'one');
  stop();
  assert.ok(released);
});
