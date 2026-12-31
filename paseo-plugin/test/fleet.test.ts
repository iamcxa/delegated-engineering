import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FleetCommand } from '../server/fleet.ts';
import { bridgeCards } from '../shared/bridge.ts';
import { de, endpoint, fleetTools, project, watcherState } from './fleet-harness.ts';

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

test('workflow stage marks follow the open cards of this workspace and the watcher verdict', async t => {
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
  await watcherState(t, [watched]);
  const call = endpoint([watched, unwatched]);
  const read = await call(bridgeCards);
  const printed = JSON.parse(
    execFileSync(de, ['fleet', 'status', '--json', '--only', 'open', '--root', watched], { encoding: 'utf8' }),
  );
  const judged = printed.projects[0].open.filter((row: { stopped: boolean | null }) => row.stopped);
  assert.deepEqual(identities(read.cards.filter(card => card.stalled)), identities(judged));
  assert.deepEqual(identities(judged), ['dev/stopped']);
  const card = (slug: string) => read.cards.find(entry => entry.slug === slug)!;
  assert.deepEqual([card('stopped').stage, card('stopped').title], ['build', 'A stopped card']);
  assert.deepEqual([card('moving').stalled, card('gated').stalled], [false, null]);
  assert.equal(card('far'), undefined);
  assert.equal(card('shipped'), undefined);
  const other = await call(bridgeCards, { workspaceId: 'ws1' });
  assert.deepEqual(
    other.cards.map(entry => [entry.slug, entry.stalled]),
    [['far', null]],
  );
});

test('one malformed card leaves the other stage marks intact', async t => {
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
  const result = await fleet.read(tmpdir());
  assert.deepEqual(
    result.map(entry => entry.slug),
    ['kept'],
  );
});

async function fakeDe(t: TestContext, stdout: string, exit = 0) {
  const folder = await mkdtemp(join(tmpdir(), 'fleet-fake-de-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'out'), stdout);
  await writeFile(join(folder, 'de'), `#!/bin/sh\ncat "${join(folder, 'out')}"\nexit ${exit}\n`, { mode: 0o700 });
  return new FleetCommand(async () => ({ de: join(folder, 'de') }));
}

const empty = { projects: [], tick: null, schedules: null, failed: [] };

test('the editor accepts only the open section and skips marks if the command fails', async t => {
  for (const stdout of ['usage', JSON.stringify({ ...empty, extra: 4 }), JSON.stringify({ ...empty, schedules: [] })]) {
    const fleet = await fakeDe(t, stdout);
    await assert.rejects(fleet.read(tmpdir()));
  }
  const failed = await fakeDe(t, 'usage', 1);
  assert.deepEqual(await failed.read(tmpdir()), []);
});

test('the editor shares in-flight reads and caches marks for 30 seconds per root', async t => {
  const fleet = await fakeDe(t, JSON.stringify(empty));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = fleet.read(tmpdir());
  assert.equal(fleet.read(tmpdir()), first);
  await first;
  assert.equal(fleet.read(tmpdir()), first);
  const other = fleet.read(process.cwd());
  assert.notEqual(other, first);
  await other;
  now += 30_001;
  const next = fleet.read(tmpdir());
  assert.notEqual(next, first);
  now += 30_001;
  assert.equal(fleet.read(tmpdir()), next);
  await next;
});
