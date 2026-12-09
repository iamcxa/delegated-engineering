import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { BridgeReader, bridgeNumbers, buildBridge, isOpenCard, orphanNotices, parseAgents, prFingerprint, prNumber, projectNotices, readQuietMinutes, type Agent } from '../server/bridge.ts';
import { CardReader, type WorkflowCard } from '../server/council.ts';
import { detailUnknownNote, rowUnknownNote, sourceUnknownNote } from '../client/bridge-rows.ts';
import { messages } from '../client/messages.ts';
import { waitingUnknownCauses } from '../shared/bridge.ts';
import { readFile, writeFile as write } from 'node:fs/promises';
import { hydrateActivity, readNotices, readOldWatches, parseNotice, readWaitingDecisions, waitingUnknownFor } from '../server/reader.ts';

const now = Date.parse('2026-12-09T12:00:00Z');
const root = '/work/project';
const flags = { dev: [{ name: 'scope', initial: true as const, gate: true as const }, { name: 'build' }, { name: 'verify' }, { name: 'done', terminal: true as const }] };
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
  assert.deepEqual([b.missing.worker, b.missing.firstOfficer, b.missing.pr, b.missing.stageSince],
    ['noWorktreeNoTask', 'noWorker', 'noPrField', 'noCommit']);
  assert.equal(build([card('b')], undefined).cards[0].missing.worker, 'agentsUnreadable');
  assert.equal(c, undefined);
});

test('a worker is found by task label when the card has no worktree, and a worker without a parent label says so', () => {
  const { cards } = build([card('d')], [agent('w', { task: 'd', cwd: join(root, 'elsewhere') })]);
  assert.equal(cards[0].worker?.id, 'w');
  assert.equal(cards[0].missing.firstOfficer, 'noParentLabel');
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
  const id = '0123456789abcdef'.repeat(2);
  const at = (minutes: number) => new Date(Date.UTC(2031, 0, 1, 3, 0, 0) + minutes * 60_000).toISOString().replace('Z', '+00:00');
  const logged = {
    source: 'watcher', id, time: at(0), kind: 'stopped-work', recipient: 'r', recipient_host: 'local',
    message: 'm', status: 'logged', queued_at: at(0), notified_at: null, acknowledged_at: null,
    slug: 's', stage: 'review', workflow: join(root, 'docs/dev'), worktree: '.worktrees/s', wake_at: at(-1), root,
  };
  await writeFile(join(dir, 'service-notices.jsonl'), [
    logged,
    { source: 'watcher', id, time: at(9), status: 'notified', message_id: 'x' },
    { source: 'watcher', id, time: at(18), status: 'acknowledged' },
  ].map(row => JSON.stringify(row)).join('\n') + '\n');
  const [notice] = await readNotices(dir);
  assert.deepEqual([notice.slug, notice.stage, notice.notifiedAt, notice.acknowledgedAt],
    ['s', 'review', at(9), at(18)]);
  const event = parseNotice(JSON.stringify(logged));
  assert.ok(event && event !== 'invalid');
  assert.deepEqual(event.notice, { slug: 's', stage: 'review', workflow: join(root, 'docs/dev'), worktree: '.worktrees/s', wakeAt: at(-1) });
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
  await writeFile(join(project, 'docs/dev/one.md'), '---\ntitle: One\nstatus: build\npr: "#3"\nworktree: .worktrees/one\ncompleted: 2026-12-01\n---\n');
  await writeFile(join(project, 'docs/review/pr-9.md'), '---\ntitle: Review nine\nstatus: intake\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  await writeFile(join(project, 'docs/dev/two.md'), '---\ntitle: Two\nstatus: build\n---\n');
  await writeFile(join(project, 'docs/dev/bad.md'), 'no frontmatter here\n');
  const read = await new CardReader().cards(project);
  assert.deepEqual(read.unreadableCards, [{ workflow: 'dev', slug: 'bad', reason: 'noFrontmatter' }]);
  const rows = read.cards.map(entry => [entry.workflow, entry.slug, entry.status, entry.pr, entry.worktree]);
  assert.deepEqual(rows.sort(), [['dev', 'one', 'build', '#3', '.worktrees/one'], ['dev', 'two', 'build', undefined, undefined], ['review', 'pr-9', 'intake', undefined, undefined]]);
  assert.deepEqual(Object.keys(read.workflows).sort(), ['dev', 'review']);
  assert.ok(read.workflows.dev.some(state => state.name === 'done' && state.terminal));
  const one = read.cards.find(entry => entry.slug === 'one')!;
  assert.ok(one.updated);
  assert.equal(one.completed, '2026-12-01');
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

test('a completed review with a verdict is closed whatever its status, and a card with no status and no open stage is unclassified', () => {
  const result = build([
    card('closed-one', { status: 'build', verdict: 'PASSED', completed: '2026-12-08' }),
    card('blank-closed', { status: undefined, steps: [step('blank-closed', 'stage', '2026-12-09T10:00:00Z', 'done')] }),
    card('blank-none', { status: undefined }),
    card('blank-open', { status: undefined, steps: [step('blank-open', 'stage', '2026-12-09T10:00:00Z', 'build')] }),
    card('n', { steps: [step('n', 'opened', '2026-12-09T10:00:00Z')] }),
  ], []);
  assert.deepEqual(result.cards.map(entry => [entry.slug, entry.stage]), [['blank-open', 'build'], ['n', 'build']]);
  assert.deepEqual(result.unclassified.map(entry => entry.slug), ['blank-closed', 'blank-none']);
});

test('a status that is not a stage of the workflow never counts as open', () => {
  const result = build([card('legacy-done', { status: 'done-ish' }), card('real', { status: 'build' })], []);
  assert.deepEqual(result.cards.map(entry => entry.slug), ['real']);
  assert.deepEqual(result.unclassified.map(entry => [entry.slug, entry.reason]), [['legacy-done', 'stageUndefined']]);
});

test('a worker whose stage label differs from the card stage is not its current worker', () => {
  const result = build([card('m', { status: 'verify', worktree: 'w' })], [
    agent('w-old', { cwd: join(root, 'w'), stage: 'build', parent: 'fo', status: 'closed' }), agent('fo', { status: 'idle' }),
  ]);
  assert.equal(result.cards[0].worker, undefined);
  assert.equal(result.cards[0].missing.worker, 'stageMismatch');
  assert.equal(result.firstOfficers.size, 0);
});

test('notices of another project root are left out before the counters', () => {
  const notice = (id: string, noticeRoot: string | undefined) => ({ id, kind: 'stopped-work', queuedAt: '2026-12-09T07:00:00Z', notifiedAt: '2026-12-09T07:01:00Z', root: noticeRoot });
  const { scoped, unrooted } = projectNotices([notice('a', root), notice('b', '/other/project'), notice('c', undefined), notice('d', '/real/project')],
    new Map([[root, root], ['/real/project', root]]));
  assert.deepEqual(scoped.map(entry => [entry.id, entry.root]), [['a', root], ['d', root]]);
  assert.deepEqual(unrooted.map(entry => entry.id), ['c']);
  assert.deepEqual(projectNotices([{ id: 'e', kind: 'idle', queuedAt: '2026-12-09T07:00:00Z' }], new Map()).unrooted, []);
});

test('an open card committed as folder/index.md is listed with its timeline', async t => {
  const { project, git } = await workflows(t);
  await mkdir(join(project, 'docs/dev/folder'));
  await writeFile(join(project, 'docs/dev/folder/index.md'), '---\ntitle: Folder card\nstatus: build\n---\n');
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: build\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const read = await new CardReader().cards(project);
  assert.deepEqual(read.cards.map(entry => entry.slug).sort(), ['flat', 'folder']);
  assert.equal(read.cards.find(entry => entry.slug === 'folder')?.steps[0]?.event, 'opened');
});

test('the current stage comes from the card file on disk, ahead of the last commit', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: build\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record card');
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: verify\n---\n');
  const read = await new CardReader().cards(project);
  assert.equal(read.cards[0].status, 'verify');
});

test('a workflow whose state checkout is missing is listed as unreadable with its reason', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: build\n---\n');
  await writeFile(join(project, 'docs/review/README.md'), ['---', 'entity-type: review', 'id-style: slug', 'state: .spacedock-state', 'trunk: main', 'stages:', '  states:', '    - name: review', '---', ''].join('\n'));
  git('add', '.');
  git('commit', '-m', 'Record card');
  const read = await new CardReader().cards(project);
  assert.deepEqual(read.cards.map(entry => entry.slug), ['flat']);
  assert.deepEqual(read.unreadableCards, [{ workflow: 'review', slug: '', reason: 'noStateCheckout' }]);
  assert.equal(read.unreadable, 1);
});

test('activity is the newer of the card commit and the worktree commit, and the quiet time comes from the watcher settings', async t => {
  const old = '2026-12-09T11:10:00Z';
  const fresh = (workflow: string) => ({ ...card('fixture', { updated: old, worktree: 'trees/fixture' }), workflow });
  assert.equal(build([card('a', { updated: old })], []).cards[0].stalled, true);
  assert.equal(build([{ ...card('a', { updated: old }), treeUpdated: '2026-12-09T11:55:00Z' }], []).cards[0].stalled, false);
  assert.equal(build([fresh('dev')], [], { quietMinutes: 60 }).cards[0].stalled, false);
  assert.equal(build([fresh('dev')], [], { quietMinutes: 45 }).cards[0].stalled, true);
  const config = await mkdtemp(join(tmpdir(), 'bridge-config-'));
  t.after(() => rm(config, { recursive: true, force: true }));
  await write(join(config, 'projects.json'), JSON.stringify([{ root, stopped_minutes: 60 }, { root: '/other/project', stopped_minutes: 5 }]));
  assert.equal(await readQuietMinutes(root, config), 60);
  assert.equal(await readQuietMinutes('/unlisted/project', config), 30);
  assert.equal(await readQuietMinutes(root, join(config, 'absent')), 30);
});

test('the exact local worktree worker wins over a newer worker of the same slug in another project', () => {
  const local = agent('local-worker', { status: 'running', task: 'fixture', stage: 'build', updatedAt: '2026-12-09T11:55:00Z', cwd: join(root, 'trees/fixture'), parent: 'local-fo' });
  const foreign = agent('foreign-worker', { status: 'running', task: 'fixture', stage: 'build', updatedAt: '2026-12-09T11:59:00Z', cwd: '/another/project/trees/fixture', parent: 'foreign-fo' });
  const row = build([card('fixture', { worktree: 'trees/fixture' })], [foreign, local, agent('local-fo'), agent('foreign-fo')]).cards[0];
  assert.deepEqual([row.worker?.id, row.firstOfficer?.id], ['local-wo', 'local-fo']);
  const only = build([card('fixture', { worktree: 'trees/fixture' })], [foreign]).cards[0];
  assert.equal(only.worker, undefined);
});

test('the agent listing includes background workers', async t => {
  const bin = await mkdtemp(join(tmpdir(), 'bridge-bin-'));
  t.after(() => rm(bin, { recursive: true, force: true }));
  await write(join(bin, 'paseo'), '#!/bin/sh\ncase " $* " in *" --background "*) printf %s \'[{"id":"worker","status":"idle","labels":{"task":"fixture"}}]\';; *) printf %s \'[]\';; esac\n', { mode: 0o700 });
  const path = process.env.PATH;
  process.env.PATH = bin + ':' + path;
  t.after(() => { process.env.PATH = path; });
  const agents = await new BridgeReader().listAgents();
  assert.deepEqual(agents.map(entry => entry.id), ['worker']);
});

test('a pull request number the card records stays visible when the lookup fails', () => {
  const row = build([card('p', { pr: '#7' })], [], { prs: new Map([[7, 'prReadFailed']]) }).cards[0];
  assert.deepEqual([row.pr?.number, row.pr?.state, row.missing.pr], [7, undefined, 'prReadFailed']);
});

test('a delivered notice of a card that is no longer open is carried as an orphan row, so the tile and its filter count the same set', () => {
  const notice = { id: 'n1', kind: 'stopped-work', queuedAt: '2026-12-09T10:00:00Z', notifiedAt: '2026-12-09T10:01:00Z', root, workflow: join(root, 'docs/dev'), slug: 'closed' };
  const rows = build([card('open')], [], { notices: [notice] }).cards;
  const orphans = orphanNotices([notice], rows);
  assert.equal(bridgeNumbers(rows, 0, [notice], now).undelivered, rows.filter(row => row.undelivered > 0).length + orphans.length);
  assert.deepEqual(orphans.map(entry => [entry.id, entry.workflow, entry.slug]), [['n1', 'dev', 'closed']]);
});

test('every old watch record is returned, not only the first hundred', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-old-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'watches'));
  for (let n = 0; n < 101; n++) {
    const id = 'w-' + n.toString(16).padStart(6, '0');
    await write(join(dir, 'watches', id + '.json'), JSON.stringify({ id, created_at: '2026-12-08T00:00:00Z' }));
  }
  const result = await readOldWatches(dir, '2026-12-09');
  assert.deepEqual([result.count, result.rows.length], [101, 101]);
});

test('a card worktree value outside the project or not a registered worktree is never handed to git', async t => {
  const { project, git } = await workflows(t);
  const evil = await mkdtemp(join(tmpdir(), 'bridge-evil-'));
  t.after(() => rm(evil, { recursive: true, force: true }));
  const marker = join(evil, 'ran');
  const identity = ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false'];
  const inside = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, ...identity, ...args], { encoding: 'utf8' });
  inside(evil, 'init', '-b', 'main');
  inside(evil, 'commit', '--allow-empty', '-m', 'x');
  await write(join(evil, 'hook.sh'), `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o700 });
  inside(evil, 'config', 'core.fsmonitor', join(evil, 'hook.sh'));
  const unregistered = join(project, 'unregistered');
  await mkdir(unregistered);
  inside(unregistered, 'init', '-b', 'main');
  inside(unregistered, 'commit', '--allow-empty', '-m', 'x');
  git('commit', '--allow-empty', '-m', 'base');
  git('worktree', 'add', '-q', '-b', 'real', join(project, '.worktrees', 'real'));
  const card = (slug: string, worktree: string) => writeFile(join(project, 'docs/dev', slug + '.md'), `---\ntitle: ${slug}\nstatus: build\nworktree: ${worktree}\n---\n`);
  await card('absolute', evil);
  await card('parent', '../' + evil.split('/').pop());
  await card('dotted', '.worktrees/../unregistered');
  await card('plain', 'unregistered');
  await card('real', '.worktrees/real');
  const read = await new CardReader().cards(project);
  const stamps = Object.fromEntries(read.cards.map(entry => [entry.slug, entry.treeUpdated]));
  assert.deepEqual([stamps.absolute, stamps.parent, stamps.dotted, stamps.plain], [undefined, undefined, undefined, undefined]);
  assert.ok(stamps.real);
  await assert.rejects(readFile(marker));
});

test('a card moved to a new stage on disk but not committed starts at the file time and the current marker is on that stage', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: intake\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record card');
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: build\n---\n');
  const read = await new CardReader().cards(project);
  const [entry] = build(read.cards, []).cards;
  assert.equal(entry.stage, 'build');
  const last = entry.steps.at(-1)!;
  assert.deepEqual([last.event, last.to, last.detail], ['stage', 'build', 'uncommitted']);
  assert.equal(entry.stageSince, last.time);
  assert.notEqual(entry.stageSince, read.cards[0].steps.at(-1)?.time);
});

test('a quiet time below one minute is accepted as the watcher accepts it', async t => {
  const config = await mkdtemp(join(tmpdir(), 'bridge-config-'));
  t.after(() => rm(config, { recursive: true, force: true }));
  await write(join(config, 'projects.json'), JSON.stringify([{ root, stopped_minutes: 0.5 }]));
  assert.equal(await readQuietMinutes(root, config), 0.5);
  const old = '2026-12-09T11:58:00Z';
  assert.equal(build([card('a', { updated: old })], [], { quietMinutes: 0.5 }).cards[0].stalled, true);
});

test('the card reader carries a card owner', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/review/pr-9.md'), '---\ntitle: Review nine\nstatus: build\nowner: seat-a\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const [entry] = (await new CardReader().cards(project)).cards;
  assert.equal(entry.owner, 'seat-a');
});

const decide = (state: 'waiting' | 'malformed' | 'none' | 'unreadable', extra = {}) => new Map([['dev/w', { state, ...extra }]]);

test('a card shows the waiting the watcher decided, and is not stalled until its time passes', () => {
  const quiet = '2026-12-09T08:00:00Z';
  const row = (decision?: ReturnType<typeof decide>) =>
    build([card('w', { updated: quiet })], [], { waitingDecisions: decision }).cards[0];
  const held = row(decide('waiting', { reason: 'a decision from the captain', until: '2026-12-09T15:00:00.000Z' }));
  assert.equal(held.stalled, false);
  assert.deepEqual(held.waiting, { reason: 'a decision from the captain', until: '2026-12-09T15:00:00.000Z' });
  const expired = row(decide('waiting', { reason: 'x', until: '2026-12-09T11:00:00.000Z' }));
  assert.equal(expired.waiting, undefined);
  assert.equal(expired.stalled, true);
  assert.equal(row(decide('none')).stalled, true);
  assert.equal(row().stalled, true);
});

test('a malformed decision from the watcher names its cause on the row and does not hold the card back', () => {
  const [entry] = build([card('w', { updated: '2026-12-09T08:00:00Z' })], [], {
    waitingDecisions: decide('malformed', { problem: { cause: 'multiline', value: 'a\nuntil T' } }),
  }).cards;
  assert.equal(entry.waiting, undefined);
  assert.deepEqual(entry.waitingProblem, { cause: 'multiline', value: 'a\nuntil T' });
  assert.equal(entry.stalled, true);
});

test('a worker-less dispatched card shows no alarm while the watcher decided waiting, and shows it again otherwise', async () => {
  const source = await readFile(new URL('../client/bridge.tsx', import.meta.url), 'utf8');
  assert.match(source, /entry\.dispatched && !entry\.waiting \?/u);
  const dispatched = (decision?: ReturnType<typeof decide>) => build([card('w')], [], { waitingDecisions: decision }).cards[0];
  assert.equal(dispatched().dispatched, true);
  assert.ok(dispatched(decide('waiting', { reason: 'x', until: '2026-12-10T08:00:00.000Z' })).waiting);
  assert.equal(dispatched(decide('waiting', { reason: 'x', until: '2026-12-01T08:00:00.000Z' })).waiting, undefined);
  assert.equal(dispatched(decide('malformed', { problem: { cause: 'impossibleDate', value: 'v' } })).waiting, undefined);
});

test('the panel reads the watcher decision file, and says the waiting state is unknown when it is missing, stale or unreadable', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-decisions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const at = Date.parse('2026-12-09T12:00:00Z');
  const file = join(dir, 'waiting-decisions.json');
  assert.deepEqual(await readWaitingDecisions(dir, at), { failed: 'notWritten' });
  const projects = [{ root: '/work/project', listed: true }];
  const cards = [{ root: '/work/project', workflow: 'dev', slug: 'w', state: 'waiting', reason: 'r', until: '2026-12-10T08:00:00+00:00' }];
  await writeFile(file, JSON.stringify({ decided_at: '2026-12-09T11:58:00+00:00', projects, cards }));
  assert.deepEqual(await readWaitingDecisions(dir, at), { cards, projects });
  await writeFile(file, JSON.stringify({ decided_at: '2026-12-09T11:50:00+00:00', projects, cards }));
  assert.deepEqual(await readWaitingDecisions(dir, at), { failed: 'stale' });
  await writeFile(file, '{not json');
  assert.deepEqual(await readWaitingDecisions(dir, at), { failed: 'unreadableFile' });
  await writeFile(file, JSON.stringify({ decided_at: '2026-12-09T11:59:00+00:00', projects, cards: [{ slug: 'w', state: 'maybe' }] }));
  assert.deepEqual(await readWaitingDecisions(dir, at), { failed: 'unreadableFile' });
});

test('the card reader hands the panel only whether a card has a waiting key, never its value', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/held.md'), '---\ntitle: H\nstatus: build\nwaiting: a reply until 2099-01-01T00:00:00Z\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const [entry] = (await new CardReader().cards(project)).cards;
  assert.equal(entry.hasWaiting, true);
  assert.equal('waiting' in entry, false);
});

test('a notice the watcher journaled as acted on is read with how, and no longer counts as delivered and not acted on', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-acted-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const at = (minute: number) => new Date(now + minute * 60_000).toISOString();
  const logged = (id: string, slug: string) => ({ source: 'watcher', id, time: at(-30), status: 'logged', kind: 'stopped-work', slug, stage: 'build', workflow: join(root, 'docs/dev'), root, message: 'm', recipient: 'r', recipient_host: 'local' });
  const a = 'a'.repeat(32);
  const b = 'b'.repeat(32);
  await writeFile(join(dir, 'service-notices.jsonl'), [
    logged(a, 'one'), logged(b, 'two'),
    { source: 'watcher', id: a, time: at(-20), status: 'notified', message_id: 'x' },
    { source: 'watcher', id: b, time: at(-20), status: 'notified', message_id: 'x' },
    { source: 'watcher', id: a, time: at(-5), status: 'acted', slug: 'one', how: 'commit' },
  ].map(row => JSON.stringify(row)).join('\n') + '\n');
  const notices = await readNotices(dir);
  assert.deepEqual(notices.map(entry => [entry.slug, entry.actedAt, entry.actedHow]), [['one', at(-5), 'commit'], ['two', undefined, undefined]]);
  const built = build([card('one'), card('two')], [], { notices });
  assert.deepEqual(built.cards.map(entry => [entry.slug, entry.undelivered, entry.notices[0].actedHow]), [['one', 0, 'commit'], ['two', 1, undefined]]);
  assert.equal(bridgeNumbers(built.cards, 0, notices, now).undelivered, 1);
  assert.deepEqual(orphanNotices(notices, []).map(entry => entry.slug), ['two']);
});

test('pull request state is read once per card change and not again on later refreshes', async () => {
  const seen: string[] = [];
  const reader = new BridgeReader(async args => {
    seen.push(args[2]!);
    return { stdout: JSON.stringify({ number: Number(args[2]), state: 'OPEN', isDraft: false }) };
  });
  const cards = [card('a', { pr: '#7', updated: '2026-12-09T10:00:00Z' }), card('b', { pr: '#8', updated: '2026-12-09T10:00:00Z' })];
  const refresh = () => Promise.all(cards.map(entry => reader.pullRequest(root, prNumber(entry.pr)!, prFingerprint(entry))));
  for (let index = 0; index < 5; index++) assert.deepEqual((await refresh()).map(read => typeof read === 'string' ? read : read.state), ['open', 'open']);
  assert.deepEqual(seen, ['7', '8']);
  assert.equal(reader.ghCalls, 2);
  cards[0] = card('a', { pr: '#7', updated: '2026-12-09T11:00:00Z' });
  await refresh();
  assert.deepEqual(seen, ['7', '8', '7']);
});

test('a failed pull request read is kept until its card changes, and the row says the state is unavailable', async t => {
  const reader = new BridgeReader(async () => { throw new Error('offline'); });
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  assert.equal(await reader.pullRequest(root, 7, 'f'), 'prReadFailed');
  clock += 3_600_000;
  assert.equal(await reader.pullRequest(root, 7, 'f'), 'prReadFailed');
  assert.equal(reader.ghCalls, 1);
  await reader.pullRequest(root, 7, 'changed');
  assert.equal(reader.ghCalls, 2);
  const source = await readFile(new URL('../client/bridge.tsx', import.meta.url), 'utf8');
  assert.match(source, /bridgePrUnavailable/u);
});

test('only an open card needs its pull request read', () => {
  const states = flags.dev;
  assert.deepEqual([card('a'), card('b', { archived: true }), card('c', { status: 'done' }), card('d', { removed: true }),
    card('e', { verdict: 'PASSED', completed: '2026-12-08' })].map(entry => isOpenCard(entry, states)), [true, false, false, false, false]);
});

test('a waiting card line shows the reason and an acted-on notice shows how', async () => {
  const source = await readFile(new URL('../client/bridge.tsx', import.meta.url), 'utf8');
  assert.match(source, /testID=\{`bridge-waiting-\$\{entry\.slug\}`\}/u);
  assert.match(source, /notice\.actedHow/u);
  assert.match(source, /bridge-waiting-problem-/u);
  assert.match(source, /bridge-chip-waiting-/u);
  assert.doesNotMatch(source, /bridgeNoOwner|noowner/u);
});

test('an acted record is applied only when its reason, card and time fit the delivered notice', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-acted-bad-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const at = (minute: number) => new Date(now + minute * 60_000).toISOString();
  const id = 'c'.repeat(32);
  const logged = { source: 'watcher', id, time: at(-30), status: 'logged', kind: 'stopped-work', slug: 'one', stage: 'build', workflow: join(root, 'docs/dev'), root, message: 'm', recipient: 'r', recipient_host: 'local' };
  const rows = (...extra: object[]) => [logged, { source: 'watcher', id, time: at(-10), status: 'notified', message_id: 'x' }, ...extra]
    .map(row => JSON.stringify(row)).join('\n') + '\n';
  const acted = (extra: object) => ({ source: 'watcher', id, time: at(-5), status: 'acted', slug: 'one', how: 'commit', ...extra });
  const read = async (...extra: object[]) => { await writeFile(join(dir, 'service-notices.jsonl'), rows(...extra)); return (await readNotices(dir))[0]!; };
  assert.equal((await read(acted({ how: 'magic' }))).actedAt, undefined);
  assert.equal((await read(acted({ slug: 'another' }))).actedAt, undefined);
  assert.equal((await read(acted({ slug: undefined }))).actedAt, undefined);
  assert.equal((await read(acted({ time: '2026-12-09T12:00:00' }))).actedAt, undefined);
  assert.equal((await read(acted({ time: 'soon' }))).actedAt, undefined);
  assert.equal((await read(acted({ time: '2027-02-30T10:02:00Z' }))).actedAt, undefined);
  assert.equal((await read(acted({ time: '2026-13-01T00:00:00Z' }))).actedAt, undefined);
  assert.equal((await read(acted({ time: at(-20) }))).actedAt, undefined);
  await writeFile(join(dir, 'service-notices.jsonl'), [JSON.stringify(acted({ time: at(-20) })), rows(acted({}))].join('\n'));
  assert.equal((await readNotices(dir))[0]!.actedAt, at(-5));
  assert.equal((await read(acted({}))).actedHow, 'commit');
});

test('a card with a waiting key is unknown, not stopped, when the watcher decision is missing, stale or lacks its project', () => {
  const quiet = '2026-12-09T08:00:00Z';
  const rows = (unknown: { cause: 'notWritten' | 'stale' | 'noFolder' } | undefined) =>
    build([card('w', { updated: quiet, hasWaiting: true }), card('x', { updated: quiet })], [], { waitingUnknown: unknown }).cards;
  for (const cause of ['notWritten', 'stale', 'noFolder'] as const) {
    const [keyed, plain] = rows({ cause });
    assert.deepEqual(keyed.waitingUnknown, { cause }, cause);
    assert.equal(keyed.stalled, false, cause);
    assert.equal(plain.waitingUnknown, undefined, cause);
    assert.equal(plain.stalled, true, cause);
  }
  assert.deepEqual(rows(undefined)[0].waitingUnknown, { cause: 'noDecision' });
  assert.equal(bridgeNumbers(rows({ cause: 'stale' }), 0, [], now).stalled, 1);
});

test('the project listing failure reaches the card row with its error, and an absent project is told apart from an unlisted one', () => {
  const roots = new Map([['/work/project', '/work/project'], ['/work/other', '/work/other'], ['/work/absent', '/work/absent']]);
  const read = { cards: [], projects: [{ root: '/work/project', listed: true }, { root: '/work/other', listed: false, error: 'status failed' }] };
  assert.equal(waitingUnknownFor(read, roots, '/work/project'), undefined);
  assert.deepEqual(waitingUnknownFor(read, roots, '/work/other'), { cause: 'notListed', detail: 'status failed' });
  assert.deepEqual(waitingUnknownFor(read, roots, '/work/absent'), { cause: 'absent' });
  assert.deepEqual(waitingUnknownFor({ failed: 'stale' }, roots, '/work/project'), { cause: 'stale' });
  const [entry] = build([card('w', { updated: '2026-12-09T08:00:00Z', hasWaiting: true })], [], { waitingUnknown: waitingUnknownFor(read, roots, '/work/other') }).cards;
  assert.deepEqual(rowUnknownNote(entry), { testID: 'bridge-waiting-unknown-w', whyKey: 'bridgeWaitingWhy_notListed', detail: 'status failed' });
});

test('the card reader marks a card that has a waiting key, whatever its value or key quoting', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/review/pr-9.md'), '---\ntitle: Nine\nstatus: build\n"waiting": nonsense\n---\n');
  await writeFile(join(project, 'docs/review/pr-8.md'), '---\ntitle: Eight\nstatus: build\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const entries = (await new CardReader().cards(project)).cards;
  assert.deepEqual(entries.map(entry => [entry.slug, entry.hasWaiting]).sort(), [['pr-8', undefined], ['pr-9', true]]);
});

test('a card with a waiting key and no decision entry of its own is unknown whatever the reason, and an unreadable entry keeps its category and its reason as detail', () => {
  const quiet = '2026-12-09T08:00:00Z';
  const row = (decisions: ReturnType<typeof decide>) => build([card('w', { updated: quiet, hasWaiting: true })], [], { waitingDecisions: decisions }).cards[0];
  const omitted = row(new Map());
  assert.deepEqual(omitted.waitingUnknown, { cause: 'noDecision' });
  assert.equal(omitted.stalled, false);
  for (const cause of ['read', 'containment', 'size', 'parse', 'missing'] as const) {
    const unreadable = row(decide('unreadable', { cause, reason: 'the watcher reason, carried as detail' }));
    assert.deepEqual(unreadable.waitingUnknown, { cause, detail: 'the watcher reason, carried as detail' }, cause);
    assert.equal(unreadable.stalled, false, cause);
  }
  for (const state of ['none', 'malformed'] as const) assert.equal(row(decide(state)).waitingUnknown, undefined, state);
  assert.equal(row(decide('none')).stalled, true);
});

test('an unknown waiting state is rendered on the row, in the detail view and in the source line, each with a message in both languages', () => {
  const [entry] = build([card('w', { updated: '2026-12-09T08:00:00Z', hasWaiting: true })], [], { waitingUnknown: { cause: 'stale' } }).cards;
  assert.deepEqual(rowUnknownNote(entry), { testID: 'bridge-waiting-unknown-w', whyKey: 'bridgeWaitingWhy_stale', detail: undefined });
  assert.deepEqual(detailUnknownNote(entry), { testID: 'bridge-detail-waiting-unknown', whyKey: 'bridgeWaitingWhy_stale', detail: undefined });
  assert.deepEqual(sourceUnknownNote({ waiting: { cause: 'notWritten' } }), { testID: 'bridge-source-waiting-unknown', whyKey: 'bridgeWaitingWhy_notWritten', detail: undefined });
  assert.equal(rowUnknownNote({ slug: 'x' }), undefined);
  assert.equal(sourceUnknownNote({}), undefined);
  const resources = (messages as unknown as { resources: Record<string, Record<string, string>> }).resources;
  for (const cause of waitingUnknownCauses) for (const language of ['en', 'zh-Hant']) {
    assert.equal(typeof resources[language]?.['bridgeWaitingWhy_' + cause], 'string', `${language} ${cause}`);
  }
});

test('a waiting value that is not a line of text is read from the decision file and named on the row', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-decisions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cards = [{ root: '/work/project', workflow: 'dev', slug: 'w', state: 'malformed', problem: { cause: 'notString', value: '' } }];
  await writeFile(join(dir, 'waiting-decisions.json'), JSON.stringify({ decided_at: '2026-12-09T11:59:00+00:00', projects: [], cards }));
  const read = await readWaitingDecisions(dir, now) as { cards: typeof cards };
  assert.deepEqual(read.cards, cards);
  const [entry] = build([card('w')], [], { waitingDecisions: decide('malformed', { problem: cards[0].problem }) }).cards;
  assert.equal(entry.waitingProblem?.cause, 'notString');
  const messages = await readFile(new URL('../client/messages.ts', import.meta.url), 'utf8');
  assert.equal(messages.match(/bridgeWaitingProblem_notString/gu)?.length, 2);
});

test('the card reader splits frontmatter as the watcher does: every delimiter variant Spacedock reads is listed, the ones it does not read are unreadable', async t => {
  const { project, git } = await workflows(t);
  const body = 'title: T\nstatus: build\n';
  const readable: Record<string, string> = {
    plain: '---\n' + body + '---\n', closeSpaces: '---\n' + body + '---  \n', closeTab: '---\n' + body + '---\t\n',
    closeComment: '---\n' + body + '--- # end of fields\n', closeWord: '---\n' + body + '--- x\n', closeDots: '---\n' + body + '...\n',
    closeDotsComment: '---\n' + body + '... # end\n', closeEof: '---\n' + body + '---', blankFirst: '\n\n---\n' + body + '---\n',
    bom: '\ufeff---\n' + body + '---\n', crlf: '---\r\n' + body.replaceAll('\n', '\r\n') + '---  \r\n',
  };
  const refused: Record<string, string> = {
    fourDashes: '---\n' + body + '----\n', closeText: '---\n' + body + '---x\n', indentClose: '---\n' + body + ' ---\n',
    openSpaces: '---  \n' + body + '---\n', openComment: '--- # c\n' + body + '---\n', textFirst: 'text\n---\n' + body + '---\n',
  };
  for (const [name, text] of Object.entries({ ...readable, ...refused })) await writeFile(join(project, 'docs/dev', name + '.md'), text);
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const read = await new CardReader().cards(project);
  assert.deepEqual(read.cards.map(card => card.slug).sort(), Object.keys(readable).sort());
  assert.deepEqual(read.unreadableCards.map(card => card.slug).sort(), Object.keys(refused).sort());
});
