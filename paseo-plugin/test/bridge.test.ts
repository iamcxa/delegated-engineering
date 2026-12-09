import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { bridgeNumbers, buildBridge, parseAgents, prNumber, type Agent } from '../server/bridge.ts';
import { CardReader, type WorkflowCard } from '../server/council.ts';
import { readFile } from 'node:fs/promises';
import { hydrateActivity, readNotices, parseNotice } from '../server/reader.ts';

const now = Date.parse('2026-12-09T12:00:00Z');
const root = '/work/project';
const flags = { dev: [{ name: 'scope', initial: true as const, gate: true as const }, { name: 'build' }, { name: 'done', terminal: true as const }] };
const card = (slug: string, extra: Partial<WorkflowCard> = {}): WorkflowCard => ({
  slug, workflow: 'dev', status: 'build', title: 'Title ' + slug, options: [], steps: [], ...extra,
});
const step = (slug: string, event: 'opened' | 'stage', time: string, to?: string) =>
  ({ id: slug + time, time, workflow: 'dev', card: slug, event, to });
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, status: 'idle', ...extra });
const build = (cards: WorkflowCard[], agents: Agent[] | undefined, extra = {}) => buildBridge({
  projectKey: 'k', root, cards, workflows: flags, agents, notices: [], prs: new Map(), now, ...extra,
});

test('a card line carries its stage time, worker, first officer and pull request, and terminal or archived cards are not open', () => {
  const { cards } = build([
    card('a', { worktree: '.worktrees/a', pr: '#7', steps: [step('a', 'opened', '2026-12-09T10:00:00Z'), step('a', 'stage', '2026-12-09T11:00:00Z', 'build')] }),
    card('done-one', { status: 'done' }), card('old', { archived: true }), card('gone', { removed: true }),
  ], [agent('worker-1', { cwd: join(root, '.worktrees/a'), parent: 'officer-1', status: 'running' }), agent('officer-1', { status: 'idle' })],
  { prs: new Map([[7, { number: 7, state: 'open', draft: true }]]) });
  assert.deepEqual(cards.map(entry => entry.slug), ['a']);
  const [entry] = cards;
  assert.equal(entry.stageSince, '2026-12-09T11:00:00Z');
  assert.deepEqual([entry.worker?.id, entry.worker?.status, entry.firstOfficer?.id, entry.firstOfficer?.status], ['worker-1', 'running', 'officer-', 'idle']);
  assert.deepEqual(entry.pr, { number: 7, state: 'open', draft: true });
  assert.deepEqual(entry.missing, {});
});

test('a value the records do not hold names the record that is missing', () => {
  const { cards } = build([card('b'), card('c', { status: undefined })], [agent('x', { task: 'other' })]);
  const [b, c] = cards;
  assert.match(b.missing.worker!, /no worktree/u);
  assert.match(b.missing.firstOfficer!, /no worker/u);
  assert.match(b.missing.pr!, /no pr field/u);
  assert.match(b.missing.stageSince!, /no committed stage change/u);
  assert.match(c.missing.stage!, /no status line/u);
  assert.match(build([card('e', { status: 'legacy' })], []).cards[0].missing.stage!, /does not define this stage/u);
  assert.match(build([card('b')], undefined, { agentsMissing: 'paseo ls failed' }).cards[0].missing.worker!, /paseo ls failed/u);
});

test('a worker is found by task label when the card has no worktree, and a worker without a parent label says so', () => {
  const { cards } = build([card('d')], [agent('w', { task: 'd' })]);
  assert.equal(cards[0].worker?.id, 'w');
  assert.match(cards[0].missing.firstOfficer!, /no paseo\.parent-agent-id/u);
});

test('the four numbers count stalled cards, undelivered notices, idle first officers with a finished worker, and notices delivered today', () => {
  const quiet = '2026-12-09T11:00:00Z';
  const fresh = '2026-12-09T11:50:00Z';
  const built = build([
    card('s', { worktree: 'w1', updated: quiet }), card('f', { worktree: 'w2', updated: fresh }),
    card('gate', { status: 'scope', updated: quiet }),
  ], [
    agent('w-s', { cwd: join(root, 'w1'), parent: 'fo', status: 'idle' }), agent('w-f', { cwd: join(root, 'w2'), parent: 'fo', status: 'closed' }),
    agent('fo', { status: 'idle' }),
  ]);
  const notices = [
    { id: '1', kind: 'stopped-work', queuedAt: quiet, notifiedAt: '2026-12-09T11:05:00Z' },
    { id: '2', kind: 'stopped-work', queuedAt: quiet, notifiedAt: '2026-12-09T11:06:00Z', acknowledgedAt: '2026-12-09T11:07:00Z' },
    { id: '3', kind: 'idle', queuedAt: quiet },
    { id: '4', kind: 'idle', queuedAt: quiet, notifiedAt: '2026-12-08T10:00:00Z' },
  ];
  const result = bridgeNumbers(built.cards, new Set(built.firstOfficers.keys()).size, notices, now);
  const startOfDay = new Date(now).setHours(0, 0, 0, 0);
  const todayCount = notices.filter(notice => notice.notifiedAt && Date.parse(notice.notifiedAt) >= startOfDay).length;
  assert.deepEqual(result, { stalled: 1, undelivered: 2, idleFirstOfficers: 1, deliveredToday: todayCount });
});

test('a stopped-work notice joins its notified and acknowledged rows by event id and keeps slug, stage, workflow and worktree', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-notice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const id = 'c387b25307fd48dd8cdd96b37c0fa429';
  const logged = {
    source: 'watcher', id, time: '2026-12-09T07:22:41.989918+00:00', kind: 'stopped-work', recipient: 'r', recipient_host: 'local',
    message: 'm', status: 'logged', queued_at: '2026-12-09T07:22:41.989918+00:00', notified_at: null, acknowledged_at: null,
    slug: 's', stage: 'review', workflow: join(root, 'docs/dev'), worktree: '.worktrees/s', wake_at: '2026-12-09T07:22:39.004051+00:00', root,
  };
  await writeFile(join(dir, 'service-notices.jsonl'), [
    logged,
    { source: 'watcher', id, time: '2026-12-09T07:31:08.573626+00:00', status: 'notified', message_id: 'x' },
    { source: 'watcher', id, time: '2026-12-09T07:40:00.000000+00:00', status: 'acknowledged' },
  ].map(row => JSON.stringify(row)).join('\n') + '\n');
  const [notice] = await readNotices(dir);
  assert.deepEqual([notice.slug, notice.stage, notice.notifiedAt, notice.acknowledgedAt],
    ['s', 'review', '2026-12-09T07:31:08.573626+00:00', '2026-12-09T07:40:00.000000+00:00']);
  const event = parseNotice(JSON.stringify(logged));
  assert.ok(event && event !== 'invalid');
  assert.deepEqual(event.notice, { slug: 's', stage: 'review', workflow: join(root, 'docs/dev'), worktree: '.worktrees/s', wakeAt: '2026-12-09T07:22:39.004051+00:00' });
  const joined = build([card('s')], [], { notices: [notice] }).cards[0].notices;
  assert.deepEqual(joined.map(entry => entry.id), [id]);
});

test('parseAgents expands a home-relative cwd, drops archived agents and reads the parent label', () => {
  const rows = [
    { id: 'a', status: 'idle', cwd: '~/p', labels: { task: 't', 'paseo.parent-agent-id': 'fo' } },
    { id: 'b', status: 'closed', archivedAt: '2026-12-01T00:00:00Z' },
  ];
  assert.deepEqual(parseAgents(JSON.stringify(rows), '/home/x'), [
    { id: 'a', name: undefined, status: 'idle', updatedAt: undefined, cwd: '/home/x/p', task: 't', stage: undefined, parent: 'fo' },
  ]);
  assert.equal(prNumber('#95'), 95);
  assert.equal(prNumber('https://github.com/o/r/pull/115'), 115);
  assert.equal(prNumber(''), undefined);
});

async function workflows(t: TestContext) {
  const project = await mkdtemp(join(tmpdir(), 'bridge-cards-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', ['-C', project, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  for (const name of ['dev', 'review']) {
    await mkdir(join(project, 'docs', name), { recursive: true });
    await writeFile(join(project, 'docs', name, 'README.md'), ['---', 'entity-type: demo', 'id-style: slug', 'trunk: main', 'stages:', '  states:',
      '    - name: intake', '      initial: true', '    - name: build', '    - name: done', '      terminal: true', '---', ''].join('\n'));
  }
  return { project, git };
}

test('the card reader lists dev and review cards by folder, including a card that is not committed yet', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/one.md'), '---\ntitle: One\nstatus: build\npr: "#3"\nworktree: .worktrees/one\n---\n');
  await writeFile(join(project, 'docs/review/pr-9.md'), '---\ntitle: Review nine\nstatus: intake\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  await writeFile(join(project, 'docs/dev/two.md'), '---\ntitle: Two\nstatus: build\n---\n');
  const read = await new CardReader().cards(project);
  const rows = read.cards.map(entry => [entry.workflow, entry.slug, entry.status, entry.pr, entry.worktree]);
  assert.deepEqual(rows.sort(), [['dev', 'one', 'build', '#3', '.worktrees/one'], ['dev', 'two', 'build', undefined, undefined], ['review', 'pr-9', 'intake', undefined, undefined]]);
  assert.deepEqual(Object.keys(read.workflows).sort(), ['dev', 'review']);
  assert.ok(read.workflows.dev.some(state => state.name === 'done' && state.terminal));
  const one = read.cards.find(entry => entry.slug === 'one')!;
  assert.ok(one.updated);
  assert.equal(one.steps[0]?.event, 'opened');
});

test('a watch addressed to the seat is marked as the seat instead of an unknown registrar', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-seat-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'watches'));
  await writeFile(join(dir, 'watches', 'w-abcdef.json'), JSON.stringify({
    id: 'w-abcdef', target: 'agent-1', host: 'local', status: 'stopped', created_at: '2026-12-04T01:00:00Z', alert_to: 'seat', alert_to_host: 'local',
  }));
  const event = await hydrateActivity(dir, 0, '2026-12-04T02:00:00Z WAIT watch=w-abcdef id=x for=y');
  assert.equal(event.registrar, null);
  assert.equal(event.registrarSeat, true);
  assert.equal(event.subject?.id, 'agent-1');
});

test('the panel opens on the card list', async () => {
  const source = await readFile(new URL('../client/panel.tsx', import.meta.url), 'utf8');
  assert.match(source, /useState<PanelView>\('cards'\)/u);
  assert.match(source, /panelViews = \[\s*\{ key: 'cards', hasContent: true \}/u);
});
