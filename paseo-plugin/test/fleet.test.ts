import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FleetCommand, failureText, type Fleet } from '../server/fleet.ts';
import { bridgeCards } from '../shared/bridge.ts';
import { councilCards } from '../shared/council.ts';
import { fleetLedger } from '../shared/ledger.ts';
import { recent } from '../shared/recent.ts';
import { de, endpoint, fleetTools, project, setEnv, watcherState } from './fleet-harness.ts';

const cards = [
  { slug: 'stopped', stage: 'build', quiet: 300, fields: ['title: A stopped card', "pr: '#7'"], tree: true as const },
  { slug: 'moving', stage: 'build', quiet: 1, tree: true as const },
  { slug: 'vague', stage: 'build', quiet: 2, fields: ['waiting: soon'] },
  { slug: 'gated', stage: 'intake', quiet: 300 },
  {
    slug: 'shipped',
    stage: 'done',
    quiet: 400,
    fields: ['title: Shipped', 'owner: seat-a', 'completed: 2026-01-02T03:00:00Z', 'verdict: PASSED'],
  },
  { slug: 'orphan', stage: 'done', quiet: 500, fields: ['completed: 2026-01-01T03:00:00Z'] },
];
const identities = (rows: { workflow: string; slug: string }[]) =>
  rows.map(row => row.workflow + '/' + row.slug).sort();

test('the Stopped tab and `de fleet status --only open` name the same stopped cards on one fixture, and a card nobody judged stays null', async t => {
  const watched = await project(t, cards);
  const unwatched = await project(t, [{ slug: 'far', stage: 'build', quiet: 300 }]);
  await fleetTools(
    t,
    [
      { id: 'notifyagent', name: 'Officer', status: 'idle', cwd: watched, labels: {} },
      {
        id: 'workeragent-long-id',
        name: 'Worker',
        status: 'running',
        cwd: join(watched, 'trees', 'stopped'),
        labels: {},
      },
    ],
    { '7': { number: 7, state: 'OPEN', isDraft: true } },
  );
  const state = await watcherState(t, [watched]);
  const read = await endpoint([watched, unwatched])(bridgeCards, { workspaceId: 'ws0', all: true });

  const printed = JSON.parse(
    execFileSync(de, ['fleet', 'status', '--json', '--only', 'open'], {
      encoding: 'utf8',
      env: { ...process.env, WATCHER_INSTALL_STATE: state, WATCHER_CONFIG_DIR: join(state, 'config') },
    }),
  ) as Fleet;
  const judged = printed.projects.flatMap(entry => entry.open!.filter(row => row.stopped));
  assert.deepEqual(identities(read.cards.filter(card => card.stalled)), identities(judged));
  assert.deepEqual(identities(judged), ['dev/stopped']);

  const card = (slug: string) => read.cards.find(entry => entry.slug === slug)!;
  assert.deepEqual([card('moving').stalled, card('gated').stalled, card('far').stalled], [false, null, null]);
  const row = judged[0];
  assert.deepEqual(
    [
      card('stopped').title,
      card('stopped').quietMinutes,
      card('stopped').pr,
      card('stopped').firstOfficer,
      card('stopped').worker,
    ],
    [
      'A stopped card',
      row.quiet_minutes,
      { number: 7, state: 'open', draft: true },
      { id: 'notifyag', name: 'Officer', status: 'idle' },
      { id: 'workerag', name: 'Worker', status: 'running' },
    ],
  );
  assert.equal(card('stopped').stageSince, row.stage_since);
  assert.deepEqual(card('vague').waitingProblem, { cause: 'noUntil', value: 'soon' });
  assert.deepEqual([read.state, read.quietMinutes, read.failed, read.missing.agents], ['found', 30, [], undefined]);
});

test('the Ledger, Council and health reads carry what their sections print', async t => {
  const watched = await project(t, cards);
  await fleetTools(t);
  const gap = {
    from: '2026-01-01T00:00:00Z',
    to: '2026-01-01T00:09:00Z',
    minutes: 9,
    retired_at: '2026-01-01T00:10:00Z',
    send_failures: 1,
  };
  const state = await watcherState(t, [watched], {
    'heartbeat.json': {
      started: '2026-01-01T01:00:00Z',
      finished: '2026-01-01T01:00:05Z',
      result: 'ok',
      program: '/demo/watcher',
    },
    'gap.json': gap,
  });
  const home = join(state, 'paseo');
  await mkdir(join(home, 'schedules'), { recursive: true });
  await writeFile(
    join(home, 'schedules', 'one.json'),
    JSON.stringify({
      id: 's1',
      prompt: 'run',
      target: { type: 'agent', agentId: 'a1' },
      cadence: { type: 'every', everyMs: 60_000 },
      status: 'active',
      runs: [{ startedAt: '2026-01-01T00:00:00Z', status: 'failed' }],
      owner: 'someone',
    }),
  );
  await writeFile(join(home, 'schedules', 'bad.json'), '{');
  setEnv(t, { PASEO_HOME: home });
  const call = endpoint([watched]);

  const ledger = await call(fleetLedger);
  assert.deepEqual(
    ledger.rows.map(row => [row.slug, row.goal, row.seat, row.verdict]),
    [
      ['shipped', 'Shipped', 'seat-a', 'PASSED'],
      ['orphan', 'orphan', undefined, undefined],
    ],
  );
  assert.deepEqual([ledger.noSeat, ledger.failed], [1, []]);

  const council = await call(councilCards);
  assert.deepEqual([council.state, council.cards, council.failed], ['not-adopted', [], []]);

  const page = await call(recent, { schedules: true });
  assert.deepEqual(page.health, {
    state: 'complete',
    finished: '2026-01-01T01:00:05Z',
    result: 'ok',
    gap: { from: gap.from, to: gap.to, minutes: 9 },
  });
  assert.deepEqual(
    [
      page.schedules?.state,
      page.schedules?.source,
      page.schedules?.incomplete,
      page.schedules?.items.map(item => [item.id, item.runs.length]),
    ],
    ['complete', 'configured', true, [['s1', 1]]],
  );
  assert.deepEqual(page.failed, []);
});

test("a card row the schema refuses is that card's failure and the other rows are read", async t => {
  const row = {
    workflow: 'dev',
    slug: 'kept',
    stage: 'build',
    owner: null,
    quiet_minutes: 90,
    stopped: true,
    waiting: false,
    title: null,
    stage_since: null,
    worker: null,
    first_officer: null,
    pr: null,
    pr_missing: null,
    waiting_problem: null,
    waiting_unreadable: null,
  };
  const fleet = await fakeDe(
    t,
    JSON.stringify({
      projects: [
        {
          root: '/demo',
          stopped_minutes: 30,
          workflows: ['dev'],
          closed: null,
          no_seat: null,
          council: null,
          failed: [],
          open: [row, { ...row, slug: 'refused', quiet_minutes: -10 }],
        },
      ],
      tick: null,
      schedules: null,
      failed: [],
    }),
  );
  const result = await fleet.read('open');
  assert.ok('fleet' in result, JSON.stringify(result));
  assert.deepEqual(
    result.fleet.projects[0].open?.map(entry => entry.slug),
    ['kept'],
  );
  assert.deepEqual(
    result.fleet.projects[0].failed.map(entry => entry.where),
    ['dev:refused'],
  );
});

test('a council read that fails is not reported as a project with no council', async t => {
  const root = await project(t, []);
  const folder = await mkdtemp(join(tmpdir(), 'fleet-council-fails-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'paseo-plugin'));
  await mkdir(join(folder, 'bin'));
  await writeFile(join(folder, 'paseo-plugin', 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  await writeFile(join(folder, 'bin', 'de'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  await fleetTools(t);
  setEnv(t, { FLEET_TEST_PLUGIN: join(folder, 'paseo-plugin') });
  const council = await endpoint([root])(councilCards);
  assert.deepEqual([council.state, council.cards, council.failed.length], ['found', [], 1]);
});

async function fakeDe(t: TestContext, stdout: string, exit = 0, stderr = '') {
  const folder = await mkdtemp(join(tmpdir(), 'fleet-fake-de-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'out'), stdout);
  await writeFile(
    join(folder, 'de'),
    `#!/bin/sh\ncat "${join(folder, 'out')}"\nprintf '%s' '${stderr}' >&2\nexit ${exit}\n`,
    { mode: 0o700 },
  );
  return new FleetCommand(async () => ({ de: join(folder, 'de') }));
}

test('a command that fails, or prints anything outside the named keys, is a failure that names it and carries no rows', async t => {
  const health: Fleet = {
    projects: [
      {
        root: '/demo',
        stopped_minutes: 30,
        workflows: ['dev'],
        open: null,
        closed: null,
        no_seat: null,
        council: null,
        failed: [],
      },
    ],
    tick: { finished: null, result: null, state: 'missing', gap: null },
    schedules: null,
    failed: [],
  };
  const read = async (value: unknown, exit = 0, stderr = '') =>
    (await fakeDe(t, typeof value === 'string' ? value : JSON.stringify(value), exit, stderr)).read('health');
  assert.deepEqual(await read(health), { fleet: health });

  const command = ['fleet', 'status', '--json', '--only', 'health'];
  const failed = async (...args: Parameters<typeof read>) => {
    const result = await read(...args);
    assert.ok('failed' in result, JSON.stringify(result));
    return result.failed;
  };
  const line = 'Unknown subcommand. Run de --help.';
  assert.deepEqual(await failed('', 1, line), { command, why: 'exit', exit: 1, detail: line });
  assert.deepEqual(await failed('usage', 0), { command, why: 'json', exit: 0 });
  assert.deepEqual(await failed('usage', 0, 'first\nsecond'), { command, why: 'json', exit: 0, stderr: 'first' });
  // The line shown on the tab changes with the exit code and with the tool's own first error line.
  const shown = async (stderr: string, exit = 0) => failureText({ ...(await failed('usage', 0, stderr)), exit });
  assert.equal(
    new Set([await shown(''), await shown('first'), await shown('second'), await shown('first', 3)]).size,
    4,
  );
  const outside = async (value: unknown) => {
    const { why, detail } = await failed(value);
    return [why, detail?.split(':')[0]];
  };
  assert.deepEqual(await outside({ ...health, mood: 'fine' }), ['keys', 'the top']);
  assert.deepEqual(await outside({ ...health, tick: { ...health.tick, mood: 'fine' } }), ['keys', 'tick']);
  assert.deepEqual(await outside({ ...health, projects: [{ ...health.projects[0], workflows: undefined }] }), [
    'keys',
    'projects.0.workflows',
  ]);
  assert.deepEqual(
    await failed(
      { ...health, schedules: { state: 'missing', source: 'default', zone: 'UTC', incomplete: false, items: [] } },
      0,
      'note',
    ),
    { command, why: 'unasked', detail: 'schedules', exit: 0, stderr: 'note' },
  );
  assert.deepEqual(await failed({ ...health, projects: [{ ...health.projects[0], open: [] }] }), {
    command,
    why: 'unasked',
    detail: 'open',
    exit: 0,
  });
  assert.deepEqual(await failed({ ...health, tick: null }), { command, why: 'missing', detail: 'health', exit: 0 });
  assert.deepEqual(await new FleetCommand(async () => ({ why: 'absent' })).read('health'), {
    failed: { command, why: 'tool', detail: 'absent' },
  });
});

test('a `de` with no fleet verb shows as a failed read on the tab, not as an empty fleet', async t => {
  const root = await project(t, cards);
  const folder = await mkdtemp(join(tmpdir(), 'fleet-old-plugin-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'paseo-plugin'));
  await mkdir(join(folder, 'bin'));
  await writeFile(join(folder, 'paseo-plugin', 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const line = 'Unknown subcommand. Run de --help.';
  await writeFile(join(folder, 'bin', 'de'), `#!/bin/sh\necho "${line}" >&2\nexit 1\n`, { mode: 0o700 });
  await fleetTools(t);
  setEnv(t, { FLEET_TEST_PLUGIN: join(folder, 'paseo-plugin') });
  const read = await endpoint([root])(bridgeCards);
  assert.deepEqual([read.state, read.cards], ['found', []]);
  assert.deepEqual(read.failed, [
    failureText({
      command: ['fleet', 'status', '--json', '--only', 'open', '--root', root],
      why: 'exit',
      exit: 1,
      detail: line,
    }),
  ]);
  const ledger = await endpoint([root])(fleetLedger);
  assert.deepEqual([ledger.rows, ledger.failed.length], [[], 1]);
});

test('one section of one root runs the command once in 30 seconds, however many reads ask', async t => {
  const fleet = await fakeDe(
    t,
    JSON.stringify({
      projects: [],
      tick: { finished: null, result: null, state: 'missing', gap: null },
      schedules: null,
      failed: [],
    }),
  );
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  await Promise.all([fleet.read('health'), fleet.read('health')]);
  await fleet.read('health');
  assert.equal(fleet.runs, 1);
  await fleet.read('health', '/demo');
  assert.equal(fleet.runs, 2);
  now += 30_001;
  await fleet.read('health');
  assert.equal(fleet.runs, 3);
});

test('a command still running after 30 seconds is not started again', async t => {
  const fleet = await fakeDe(t, '{}');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = fleet.read('health');
  now += 30_001;
  const second = fleet.read('health');
  await Promise.all([first, second]);
  assert.equal(fleet.runs, 1);
});

test('a host with a schedules folder and no watcher state folder gets the schedules the command prints', async t => {
  await fleetTools(t);
  const home = await mkdtemp(join(tmpdir(), 'fleet-no-watcher-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, {
    HOME: home,
    PASEO_HOME: join(home, 'paseo'),
    WATCHER_PREVIEW_FIXTURES: undefined,
    WATCHER_CONFIG_DIR: join(home, 'config'),
    WATCHER_INSTALL_STATE: join(home, 'state'),
  });
  await mkdir(join(home, 'paseo', 'schedules'), { recursive: true });
  await writeFile(
    join(home, 'paseo', 'schedules', 'one.json'),
    JSON.stringify({
      id: 's1',
      prompt: 'run',
      target: { type: 'agent', agentId: 'a1' },
      cadence: { type: 'every', everyMs: 60_000 },
      status: 'active',
      runs: [],
    }),
  );
  const page = await endpoint([])(recent, { schedules: true });
  // With no settings folder either, the command also names the missing project list, and the tab carries it.
  assert.deepEqual(
    [
      page.source,
      page.schedules?.items.map(item => item.id),
      page.failed?.map(entry => entry.includes('projects.json')),
    ],
    ['not-found', ['s1'], [true]],
  );
});

async function fleetPrinting(t: TestContext, root: string, row: Record<string, unknown>) {
  const folder = await mkdtemp(join(tmpdir(), 'fleet-printing-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'paseo-plugin'));
  await mkdir(join(folder, 'bin'));
  await writeFile(join(folder, 'paseo-plugin', 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const printed = {
    projects: [
      {
        root,
        stopped_minutes: 30,
        workflows: ['dev'],
        open: null,
        closed: null,
        no_seat: null,
        council: null,
        failed: [],
        ...row,
      },
    ],
    tick: null,
    schedules: null,
    failed: [],
  };
  await writeFile(join(folder, 'bin', 'de'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(printed)}\nEOF\n`, {
    mode: 0o700,
  });
  await fleetTools(t);
  setEnv(t, { FLEET_TEST_PLUGIN: join(folder, 'paseo-plugin') });
  return endpoint([root]);
}

test("a council container of the wrong type is that command's named failure, not a TypeError", async t => {
  const root = await project(t, []);
  const call = await fleetPrinting(t, root, { council: 'unreadable' });
  const council = await call(councilCards);
  assert.deepEqual([council.state, council.cards, council.failed.length], ['found', [], 1]);
});

test('no_seat counts only the closed rows that were accepted', async t => {
  const root = await project(t, []);
  const good = {
    workflow: 'dev',
    slug: 'first',
    owner: null,
    completed: '2025-01-01',
    pr: '',
    verdict: '',
    title: 'Good',
  };
  const bad = { ...good, slug: 'second', title: 77 };
  const seat = (row: { workflow: string; slug: string }) => ({ workflow: row.workflow, slug: row.slug });
  const call = await fleetPrinting(t, root, { closed: [good, bad], no_seat: [good, bad].map(seat) });
  const ledger = await call(fleetLedger);
  assert.equal(ledger.failed.length, 1);
  assert.deepEqual([ledger.rows.length, ledger.noSeat], [1, 1]);
});

test("a rejected seated closure that shares an accepted ownerless closure's identity leaves that closure counted", async t => {
  const root = await project(t, []);
  const good = {
    workflow: 'dev',
    slug: 'first',
    owner: null,
    completed: '2025-01-01',
    pr: '',
    verdict: '',
    title: 'Good',
  };
  const bad = { ...good, owner: 'reviewer', title: 77 };
  const call = await fleetPrinting(t, root, { closed: [good, bad], no_seat: [{ workflow: 'dev', slug: 'first' }] });
  const ledger = await call(fleetLedger);
  assert.equal(ledger.failed.length, 1);
  assert.deepEqual([ledger.rows.map(row => row.slug), ledger.noSeat], [['first'], 1]);
});

test('an unknown key in a no_seat entry refuses the read even when that entry names a rejected closed row', async t => {
  const root = await project(t, []);
  const good = {
    workflow: 'dev',
    slug: 'first',
    owner: null,
    completed: '2025-01-01',
    pr: '',
    verdict: '',
    title: 'Good',
  };
  const bad = { ...good, slug: 'second', title: 77 };
  const call = await fleetPrinting(t, root, {
    closed: [good, bad],
    no_seat: [
      { workflow: 'dev', slug: 'first' },
      { workflow: 'dev', slug: 'second', unexpected: true },
    ],
  });
  const ledger = await call(fleetLedger);
  assert.deepEqual([ledger.rows.length, ledger.noSeat], [0, 0]);
  assert.equal(ledger.failed.length, 1);
});
