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

const brokenBoard = () => workOf({}, { failed: ['unavailable'], issues: [{ kind: 'board', name: 'shed' }] });

async function garden(
  t: TestContext,
  initial = [lead, officer, helper],
  firstRead: ReturnType<typeof records> | null = records(),
  fail?: 'send' | 'timeout' | 'check',
) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse(at(0)) });
  const agents = new Map(initial.map(a => [a.id, a]));
  const sent: string[] = [];
  let acceptance: Promise<void> | undefined;
  let check: Promise<void> | undefined;
  let list = true;
  let lookups = 0;
  let update!: (row: object) => void;
  const watch = agentWatch();
  let data = firstRead ?? records();
  let fresh: typeof lead | undefined;
  watch.scope('garden', 'shed');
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
    await turn();
  };
  if (firstRead) {
    await read(data);
    await reader.boards('shed');
    assert.equal(runs, 1);
  }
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
          if (check && id === officer.id) await check;
          return { agent: fresh?.id === id ? fresh : agents.get(id) };
        },
        send: async (_text: string, options: object) => {
          assert.deepEqual(options, { activeTurnBehavior: 'queue' });
          sent.push(id);
          if (fail === 'send') throw Error('unavailable');
          if (fail === 'timeout') await new Promise(() => {});
          await acceptance;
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
    holdCheck: () => {
      let finish!: () => void;
      check = new Promise<void>(resolve => {
        finish = resolve;
      });
      return finish;
    },
    holdSend: () => {
      let accept!: () => void;
      acceptance = new Promise<void>(resolve => {
        accept = resolve;
      });
      return accept;
    },
    recover: () => {
      fail = undefined;
    },
    onRefresh: (agent: typeof lead) => {
      fresh = agent;
    },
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
  assert.deepEqual(g.sent, [lead.id]);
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
    if (fault === 'boards') await g.read(brokenBoard());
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
  await g.read(brokenBoard());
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

type Garden = Awaited<ReturnType<typeof garden>>;
function told(g: Garden, judge: string, sent: string[]) {
  assert.deepEqual(g.sent, sent);
  const { quiet } = g.count(0);
  assert.equal(quiet[0].parent?.id, judge);
  assert.equal(quiet[0].parent?.waiting, 'notified');
}

async function reminder(g: Garden, judge: string, sent: string[]) {
  told(g, judge, sent);
  await g.tick(9);
  told(g, judge, sent);
  await g.tick(1);
  const [row] = g.count(1).rows;
  assert.equal(row.helpers, 1);
  assert.equal(row.parent?.id, judge);
  assert.equal(row.parent?.failed, false);
  assert.equal(row.since, at(0));
  assert.deepEqual(g.sent, sent);
}

function withPerson(g: Garden, sent: string[]) {
  const [row] = g.count(1).rows;
  assert.equal(row.helpers, undefined);
  assert.equal(row.command, 'inspect watering');
  assert.deepEqual(g.sent, sent);
}

for (const when of [2, 5, 14]) {
  test(`an unloaded judge after a failed board read recovers at minute ${when}`, async t => {
    const g = await garden(t, [lead, { ...officer, status: 'closed' }, helper]);
    await g.tick(1);
    await g.read(brokenBoard());
    withPerson(g, []);
    await g.tick(when - 1);
    await g.read(records());
    if (when < 3) {
      assert.deepEqual(g.sent, []);
      assert.equal(g.count(0).quiet[0].parent?.waiting, 'pending');
      await g.tick(3 - when);
    }
    await reminder(g, officer.id, [officer.id]);
  });
}

test('the first board read in the first minute restores the unloaded judge', async t => {
  const g = await garden(t, [lead, { ...officer, status: 'closed' }, helper], null);
  withPerson(g, []);
  await g.tick(0.5);
  await g.read(records());
  g.count(0);
  await g.tick(2.5);
  await reminder(g, officer.id, [officer.id]);
});

const middle = maker('Middle', officer.id);
const branch = [lead, officer, middle, maker('Leaf', middle.id, true)];
for (const when of [4, 5, 14]) {
  test(`the middle helper's notice leaves the judge a full ten minutes from minute ${when}`, async t => {
    const g = await garden(t, branch, when === 4 ? null : records());
    if (when !== 4) {
      await g.tick(1);
      await g.read(brokenBoard());
      await g.tick(2);
    } else await g.tick(3);
    told(g, middle.id, [middle.id]);
    await g.tick(when - 3);
    if (when >= 13) withPerson(g, [middle.id]);
    await g.read(records());
    await reminder(g, officer.id, [middle.id, officer.id]);
    await g.read(brokenBoard());
    withPerson(g, [middle.id, officer.id]);
    await g.read(records());
    assert.equal(g.count(1).rows[0].parent?.id, officer.id);
    assert.deepEqual(g.sent, [middle.id, officer.id]);
  });
}

for (const when of [4, 14]) {
  test(`archiving the judge at minute ${when} tells the next judge immediately`, async t => {
    const g = await garden(t);
    await g.tick(3);
    told(g, officer.id, [officer.id]);
    await g.tick(when - 3);
    g.change({ ...officer, archivedAt: at(when) });
    await turn();
    await reminder(g, lead.id, [officer.id, lead.id]);
    g.change(officer);
    assert.equal(g.count(1).rows[0].parent?.id, officer.id);
    assert.deepEqual(g.sent, [officer.id, lead.id]);
  });
}

for (const next of [true, false])
  test(`the final refresh finds the judge archived, another judge available: ${next}`, async t => {
    const g = await garden(t, next ? [lead, officer, helper] : [officer, helper]);
    const archived = { ...officer, archivedAt: at(3) };
    g.onRefresh(archived);
    await g.tick(3);
    if (next) told(g, lead.id, [lead.id]);
    else withPerson(g, []);
    g.change(archived);
    await turn();
    if (next) await reminder(g, lead.id, [lead.id]);
    else withPerson(g, []);
  });

test('unrelated card, map or history failures cannot hide an officer', async t => {
  const data = { ...records(), failed: ['garden.md: unreadable', 'map.json: unavailable', 'history missing'] };
  const g = await garden(t, [lead, maker(officer.id, lead.id, true)]);
  await g.read(data);
  withPerson(g, []);
  await g.tick(14);
  withPerson(g, []);
});

test('an earlier successful fallback to the same receiver counts only once', async t => {
  const g = await garden(t, undefined, null);
  await g.tick(3);
  told(g, officer.id, [officer.id]);
  await g.tick(2);
  await g.read(records());
  told(g, officer.id, [officer.id]);
  await g.tick(8);
  assert.equal(g.count(1).rows[0].parent?.id, officer.id);
  assert.deepEqual(g.sent, [officer.id]);
});

test('a failed fallback check cannot consume the real notice to the same judge', async t => {
  const g = await garden(t, undefined, null, 'check');
  await g.tick(3);
  withPerson(g, []);
  g.recover();
  await g.tick(1);
  await g.read(records());
  await reminder(g, officer.id, [officer.id]);
});

test('uncertain delivery in fallback must not send a second time to that officer', async t => {
  const g = await garden(t, undefined, null, 'send');
  await g.tick(3);
  withPerson(g, [officer.id]);
  g.recover();
  await g.read(records());
  const [row] = g.count(1).rows;
  assert.ok(row.helpers && row.parent?.uncertain);
  assert.deepEqual(g.sent, [officer.id]);
});

test('the judge has ten minutes from queue acceptance even if the send took time', async t => {
  const g = await garden(t);
  const accept = g.holdSend();
  await g.tick(3);
  await g.tick(0.5);
  accept();
  await turn();
  await g.tick(9.5);
  told(g, officer.id, [officer.id]);
  await g.tick(0.5);
  const [row] = g.count(1).rows;
  assert.equal(row.parent?.id, officer.id);
  assert.equal(row.helpers, 1);
  assert.deepEqual(g.sent, [officer.id]);
});

test('a board line or register failure can hide an officer and requires the fallback', async t => {
  const g = await garden(t, branch);
  await g.read({ ...records(), issues: [{ kind: 'lines', name: 'shed', count: 1 }] });
  await g.tick(3);
  told(g, middle.id, [middle.id]);
  await g.read({ ...records(), register: { pieces: [], events: [], cut: false, failed: ['unavailable'] } });
  told(g, middle.id, [middle.id]);
  await g.read(records());
  await reminder(g, officer.id, [middle.id, officer.id]);
});

test('a failed officer check leaves the direct parent due in fallback, then the judge on recovery', async t => {
  const g = await garden(t, branch, records(), 'check');
  await g.tick(3);
  assert.equal(g.count(1).rows[0].parent?.failed, true);
  assert.deepEqual(g.sent, []);
  g.recover();
  await g.tick(2);
  await g.read(brokenBoard());
  told(g, middle.id, [middle.id]);
  await g.tick(5);
  told(g, middle.id, [middle.id]);
  await g.read(records());
  await reminder(g, officer.id, [middle.id, officer.id]);
});

test('an uncertain officer send stays visible through fallback without another send', async t => {
  const g = await garden(t, branch, records(), 'send');
  await g.tick(3);
  assert.ok(g.count(1).rows[0].parent?.uncertain);
  g.recover();
  await g.tick(2);
  await g.read(brokenBoard());
  for (const minutes of [0, 5, 3]) {
    await g.tick(minutes);
    const [row] = g.count(1).rows;
    assert.ok(row.parent?.uncertain);
    assert.equal(row.parent.id, officer.id);
    assert.deepEqual(g.sent, [officer.id]);
  }
  await g.read(records());
  assert.ok(g.count(1).rows[0].parent?.uncertain);
  assert.deepEqual(g.sent, [officer.id]);
});

test('an accepted officer notice keeps fallback quiet until minute thirteen', async t => {
  const g = await garden(t, branch);
  await g.tick(3);
  told(g, officer.id, [officer.id]);
  await g.tick(2);
  await g.read(brokenBoard());
  assert.equal(g.count(0).quiet[0].parent?.waiting, 'pending');
  await g.tick(7);
  g.count(0);
  await g.tick(1);
  withPerson(g, [officer.id]);
});

test('a board failure during the officer check leaves one send per receiver possible', async t => {
  const g = await garden(t, branch);
  const finish = g.holdCheck();
  await g.tick(3);
  assert.equal(g.lookups(), 2);
  await g.read(brokenBoard());
  finish();
  await turn();
  told(g, middle.id, [middle.id]);
  await g.read(records());
  await reminder(g, officer.id, [middle.id, officer.id]);
});
