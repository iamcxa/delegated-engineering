import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { agentWatch } from '../server/stopped.ts';
import { WorkCommand } from '../server/work.ts';
import { blocksOf, stopsOf } from '../client/work/halts.ts';
import { waitingItems } from '../client/work/waiting-order.ts';
import { pillOf } from '../client/work/pill-says.ts';
import { sayIn } from '../client/work/words.ts';
import { at, workOf } from './work-harness.ts';

const minute = 60000;
const turn = () => new Promise(resolve => setImmediate(resolve));
function maker(id: string, parent?: string, asks = false) {
  return {
    id,
    workspaceId: 'garden',
    status: 'idle',
    archivedAt: null as string | null,
    updatedAt: at(0),
    title: id,
    labels: parent ? { 'paseo.parent-agent-id': parent } : {},
    pendingPermissions: asks ? [{ id: 'water', name: 'shell', input: { command: 'inspect watering' } }] : [],
  };
}
const lead = maker('Lead');
const officer = maker('Grower', lead.id);
const helper = maker('Planter', officer.id, true);
const records = (starters = [officer.id]) => workOf({ starters, starts: { 'shed:garden': at(0) } });

async function garden(
  t: TestContext,
  initial = [lead, officer, helper],
  data = records(),
  fail?: 'send' | 'timeout' | 'check',
) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(at(0)) });
  const agents = new Map(initial.map(a => [a.id, a]));
  const sent: string[] = [];
  let list = true;
  let lookups = 0;
  let update!: (row: object) => void;
  const watch = agentWatch();
  const reader = new WorkCommand(async () => ({ de: '' }), undefined, watch.records);
  let runs = 0;
  t.mock.method(reader, 'command' as never, async () => {
    runs++;
    return { ok: true, data };
  });
  const read = async (next: typeof data) => {
    data = next;
    reader.lookAgain('shed');
    await reader.boards('shed');
  };
  await read(data);
  await reader.boards('shed');
  assert.equal(runs, 1);
  t.after(
    watch.start({
      subscribe: (fn: typeof update) => {
        update = fn;
        return () => {};
      },
      list: async () => {
        if (!list) throw Error('unavailable');
        return { entries: [...agents.values()].map(agent => ({ agent })), pageInfo: {} };
      },
      ref: (id: string) => ({
        refresh: async () => {
          lookups++;
          if (fail === 'check') throw Error('unavailable');
          return { agent: agents.get(id) };
        },
        send: async (_text: string, options: object) => {
          assert.deepEqual(options, { activeTurnBehavior: 'queue' });
          sent.push(id);
          if (fail === 'send') throw Error('unavailable');
          if (fail === 'timeout') await new Promise(() => {});
        },
      }),
    } as never),
  );
  await turn();
  function count(expected: number) {
    const { agents, quiet } = stopsOf(data, watch.now());
    const blocks = blocksOf({ kind: 'all', missing: false }, agents, []);
    const items = waitingItems([], blocks.agents, [], new Set()).items;
    const first = blocks.agents[0];
    const agent = first && { id: first.id, name: first.name ?? '', why: first.why, here: false };
    const pill = pillOf(sayIn(false), {
      blocks: { stops: blocks.agents.length, pieces: 0, agent },
      questions: { mine: [], others: [] },
      needs: [],
    });
    assert.deepEqual([blocks.count, items.length, pill?.count ?? 0], [expected, expected, expected]);
    return { rows: blocks.agents, quiet };
  }
  return {
    watch,
    sent,
    count,
    read,
    agents,
    lookups: () => lookups,
    listing: (ok: boolean) => {
      list = ok;
    },
    change: (agent: typeof lead) => {
      agents.set(agent.id, agent);
      update({ kind: 'upsert', agent });
    },
    tick: async (n: number) => {
      t.mock.timers.tick(n * minute);
      await turn();
    },
  };
}

for (const by of ['run', 'register'])
  test(`a first officer opened by another asks the person immediately by ${by}`, async t => {
    const data = records(by === 'run' ? [officer.id] : []);
    if (by === 'register')
      data.register = {
        pieces: [
          { id: 'bed', title: 'Flowers', owner: officer.id, place: 'doing', order: 0, at: at(0), legacy: false },
        ],
        failed: [],
        events: [],
        cut: false,
      };
    const g = await garden(t, [lead, maker(officer.id, lead.id, true)], data);
    assert.equal(g.count(1).rows[0].parent, undefined);
    await g.tick(14);
    assert.deepEqual(g.sent, []);
  });

test('the judge is told once at three minutes and a reminder replaces the request at thirteen', async t => {
  const g = await garden(t);
  await g.tick(2);
  assert.equal(g.count(0).quiet.length, 1);
  assert.deepEqual(g.sent, []);
  await g.tick(1);
  assert.deepEqual(g.sent, [officer.id]);
  assert.equal(g.count(0).quiet[0].parent?.waiting, 'notified');
  await g.tick(10);
  const { rows, quiet } = g.count(1);
  assert.equal(rows[0].helpers, 1);
  assert.equal(quiet.length, 1);
  assert.ok(!JSON.stringify(rows).includes('inspect watering'));
  assert.equal(g.lookups(), 2);
  assert.deepEqual(g.sent, [officer.id]);
});

test('three helpers count once beside the officer’s own separate request', async t => {
  const g = await garden(t, [
    lead,
    maker(officer.id, lead.id, true),
    helper,
    maker('Seed', officer.id, true),
    maker('Pot', officer.id, true),
  ]);
  await g.tick(3);
  await g.tick(10);
  const { rows } = g.count(2);
  assert.equal(rows.find(row => row.helpers)?.helpers, 3);
  assert.equal(g.sent.length, 3);
  g.change(helperWithoutRequest());
  assert.equal(g.count(2).rows.find(row => row.helpers)?.helpers, 2);
});
function helperWithoutRequest() {
  return { ...helper, pendingPermissions: [] };
}

test('a helper of a helper reaches the nearest officer even across an archived helper', async t => {
  const g = await garden(t, [
    lead,
    officer,
    { ...maker('Away', officer.id), archivedAt: at(0) },
    maker('Middle', 'Away'),
    maker('Leaf', 'Middle', true),
  ]);
  await g.tick(3);
  assert.deepEqual(g.sent, [officer.id]);
  g.count(0);
});

test('a closed process still receives the notice, an archived judge yields the request', async t => {
  const g = await garden(t, [{ ...lead, status: 'closed' }, maker(helper.id, lead.id, true)]);
  g.count(0);
  await g.tick(3);
  assert.deepEqual(g.sent, [lead.id]);
  await g.tick(10);
  assert.equal(g.count(1).rows[0].helpers, 1);
  g.change({ ...lead, archivedAt: at(13) });
  const [stop] = g.count(1).rows;
  assert.ok(stop.parent?.failed && !stop.helpers);
  assert.equal(stop.command, 'inspect watering');
});

test('an archived judge before the reminder returns the permission immediately', async t => {
  const g = await garden(t, [lead, maker(helper.id, lead.id, true)]);
  assert.equal(g.count(0).quiet[0].parent?.officer, true);
  g.change({ ...lead, archivedAt: at(1) });
  assert.equal(g.count(1).rows[0].parent?.failed, true);
});

test('a request answered at twelve minutes never produces a reminder', async t => {
  const g = await garden(t);
  await g.tick(3);
  await g.tick(9);
  assert.equal(g.count(0).quiet[0].parent?.officer, true);
  g.watch.permission(helper.id, 'water', false);
  await g.tick(4);
  assert.deepEqual(g.count(0).quiet, []);
});

for (const reason of ['send', 'timeout'] as const)
  test(`notice ${reason} failure shows only the judge without waiting thirteen minutes`, async t => {
    const g = await garden(t, undefined, undefined, reason);
    await g.tick(3);
    if (reason === 'timeout') await g.tick(1);
    const [row] = g.count(1).rows;
    assert.ok(row.helpers && row.parent?.uncertain);
    assert.ok(!row.command && !row.parent.command);
  });

for (const fault of ['boards', 'agents'])
  test(`losing and recovering ${fault} preserves the receipt and the clock`, async t => {
    const g = await garden(t, [lead, officer, maker('Middle', officer.id), maker('Leaf', 'Middle', true)]);
    await g.tick(3);
    if (fault === 'boards') await g.read({ ...records(), failed: ['unavailable'] });
    else g.listing(false);
    await g.tick(2);
    assert.equal(g.watch.now()[0].parent?.id, 'Middle');
    g.listing(true);
    await g.read(records());
    await g.tick(7);
    g.count(0);
    await g.tick(1);
    assert.equal(g.count(1).rows[0].helpers, 1);
    assert.deepEqual(g.sent, [officer.id]);
  });

for (const end of ['missing link', 'circle'])
  test(`a ${end} in the chain leaves the request to the person`, async t => {
    const g = await garden(t, [helper, maker(officer.id, end === 'circle' ? helper.id : 'Away')], records([]));
    assert.equal(g.count(1).rows[0].parent?.failed, true);
    await g.tick(3);
    assert.deepEqual(g.sent, []);
  });

test('a short recent event list does not invalidate the current register', async t => {
  const data = records();
  data.register = { pieces: [], failed: [], events: [], cut: true };
  const g = await garden(t, [lead, officer, helper], data);
  assert.ok(g.count(0).quiet[0].parent?.officer);
});

test('a worker error still goes to the direct parent even with readable records', async t => {
  const middle = maker('Middle', officer.id);
  const g = await garden(t, [lead, officer, middle, { ...maker('Seed', middle.id), status: 'error' }]);
  await g.tick(3);
  assert.deepEqual(g.sent, [middle.id]);
  await g.tick(10);
  const [row] = g.count(1).rows;
  assert.ok(!row.helpers && row.why === 'error');
});

test('a temporary record failure cannot turn a successful notice to an unloaded officer into a failed one', async t => {
  const g = await garden(t, [{ ...lead, status: 'closed' }, maker(helper.id, lead.id, true)]);
  await g.tick(3);
  await g.read({ ...records(), failed: ['unavailable'] });
  assert.equal(g.count(1).rows[0].helpers, undefined);
  await g.read(records());
  g.count(0);
  await g.tick(10);
  assert.equal(g.count(1).rows[0].parent?.failed, false);
  assert.deepEqual(g.sent, [lead.id]);
});

test('a helper in a new workspace can reach the officer on a known board', async t => {
  const g = await garden(t, [lead, officer, { ...helper, workspaceId: 'new' }, maker('Other', lead.id, true)]);
  await g.tick(3);
  await g.tick(10);
  const { rows } = g.count(2);
  assert.deepEqual(
    rows.map(row => row.helpers),
    [1, 1],
  );
  assert.deepEqual(g.sent.sort(), [lead.id, officer.id].sort());
});

test('a rejected check shows only the officer and a definite failure', async t => {
  const g = await garden(t, undefined, undefined, 'check');
  await g.tick(3);
  const [row] = g.count(1).rows;
  assert.ok(row.helpers && row.parent?.failed && !row.parent.uncertain);
  assert.deepEqual(g.sent, []);
});
