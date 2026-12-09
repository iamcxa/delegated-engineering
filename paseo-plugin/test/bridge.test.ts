import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { BridgeReader, buildBridge, isOpenCard, parseAgents, prFingerprint, prNumber, readQuietMinutes, unrootedNotices, type Agent } from '../server/bridge.ts';
import { CardReader, type WorkflowCard } from '../server/council.ts';
import { rowUnknownNote, sourceUnknownNote } from '../client/bridge-rows.ts';
import { messages } from '../client/messages.ts';
import { waitingUnknownCauses } from '../shared/bridge.ts';
import { readWaitingDecisions, waitingUnknownFor } from '../server/reader.ts';
import { readFile, writeFile as write } from 'node:fs/promises';

const now = Date.parse('2026-12-09T12:00:00Z');
const root = '/work/project';
const flags = { dev: [{ name: 'scope', initial: true as const, gate: true as const }, { name: 'build' }, { name: 'verify' }, { name: 'done', terminal: true as const }] };
const card = (slug: string, extra: Partial<WorkflowCard> = {}): WorkflowCard => ({
  slug, workflow: 'dev', status: 'build', title: 'Title ' + slug, options: [], steps: [], ...extra,
});
const step = (slug: string, event: 'opened' | 'stage', time: string, to?: string) =>
  ({ id: slug + time, time, workflow: 'dev', card: slug, event, to });
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, status: 'idle', ...extra });
const build = (cards: WorkflowCard[], agents: Agent[] | undefined, extra = {}) => ({ cards: buildBridge({
  projectKey: 'k', root, cards, workflows: flags, agents, prs: new Map(), now, ...extra,
}) });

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
  assert.equal(entry.prMissing, undefined);
});

test('a card whose worker, first officer and pull request the records do not hold is still listed, with those left empty', () => {
  const [b] = build([card('b')], [agent('x', { task: 'other' })]).cards;
  assert.deepEqual([b.worker, b.firstOfficer, b.pr, b.prMissing, b.stageSince], [undefined, undefined, undefined, undefined, undefined]);
  assert.equal(build([card('b')], undefined).cards[0].worker, undefined);
  assert.deepEqual(build([card('c', { status: undefined })], []).cards, []);
});

test('a worker is found by task label when the card has no worktree, and a worker without a parent label has no first officer', () => {
  const { cards } = build([card('d')], [agent('w', { task: 'd', cwd: join(root, 'elsewhere') })]);
  assert.equal(cards[0].worker?.id, 'w');
  assert.equal(cards[0].firstOfficer, undefined);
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

test('a completed review with a verdict is closed whatever its status, and a card with no status and no open stage is not listed', () => {
  const result = build([
    card('closed-one', { status: 'build', verdict: 'PASSED', completed: '2026-12-08' }),
    card('blank-closed', { status: undefined, steps: [step('blank-closed', 'stage', '2026-12-09T10:00:00Z', 'done')] }),
    card('blank-none', { status: undefined }),
    card('blank-open', { status: undefined, steps: [step('blank-open', 'stage', '2026-12-09T10:00:00Z', 'build')] }),
    card('n', { steps: [step('n', 'opened', '2026-12-09T10:00:00Z')] }),
  ], []);
  assert.deepEqual(result.cards.map(entry => [entry.slug, entry.stage]), [['blank-open', 'build'], ['n', 'build']]);
});

test('a status that is not a stage of the workflow never counts as open', () => {
  const result = build([card('legacy-done', { status: 'done-ish' }), card('real', { status: 'build' })], []);
  assert.deepEqual(result.cards.map(entry => entry.slug), ['real']);
});

test('a worker whose stage label differs from the card stage is not its current worker', () => {
  const result = build([card('m', { status: 'verify', worktree: 'w' })], [
    agent('w-old', { cwd: join(root, 'w'), stage: 'build', parent: 'fo', status: 'closed' }), agent('fo', { status: 'idle' }),
  ]);
  assert.equal(result.cards[0].worker, undefined);
  assert.equal(result.cards[0].firstOfficer, undefined);
});

test('only a delivered notice that names no project root is unrooted', () => {
  const notice = (id: string, noticeRoot: string | undefined, notifiedAt: string | undefined) => ({ id, kind: 'stopped-work', queuedAt: '2026-12-09T07:00:00Z', notifiedAt, root: noticeRoot });
  assert.deepEqual(unrootedNotices([notice('a', root, '2026-12-09T07:01:00Z'), notice('c', undefined, '2026-12-09T07:01:00Z'), notice('d', undefined, undefined)]).map(entry => entry.id), ['c']);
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
  assert.deepEqual([row.pr?.number, row.pr?.state, row.prMissing], [7, undefined, 'prReadFailed']);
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

test('a card moved to a new stage on disk but not committed starts that stage at the file time', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: intake\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record card');
  await writeFile(join(project, 'docs/dev/flat.md'), '---\ntitle: Flat card\nstatus: build\n---\n');
  const read = await new CardReader().cards(project);
  const [entry] = build(read.cards, []).cards;
  assert.equal(entry.stage, 'build');
  assert.ok(read.cards[0].fileUpdated);
  assert.equal(entry.stageSince, read.cards[0].fileUpdated);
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

test('a card the watcher decided is waiting is not stopped until its time passes, and a malformed or missing decision does not hold it back', () => {
  const quiet = '2026-12-09T08:00:00Z';
  const row = (decision?: ReturnType<typeof decide>) => build([card('w', { updated: quiet })], [], { waitingDecisions: decision }).cards[0];
  assert.equal(row(decide('waiting', { reason: 'a decision from the captain', until: '2026-12-09T15:00:00.000Z' })).stalled, false);
  assert.equal(row(decide('waiting', { reason: 'x', until: '2026-12-09T11:00:00.000Z' })).stalled, true);
  assert.equal(row(decide('none')).stalled, true);
  assert.equal(row().stalled, true);
  const malformed = row(decide('malformed', { problem: { cause: 'multiline', value: 'a\nuntil T' } }));
  assert.deepEqual(malformed.waitingProblem, { cause: 'multiline', value: 'a\nuntil T' });
  assert.equal(malformed.stalled, true);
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

test('the card reader hands the panel only whether a card has a waiting key, never its value, whatever its key quoting', async t => {
  const { project, git } = await workflows(t);
  await writeFile(join(project, 'docs/review/pr-9.md'), '---\ntitle: Nine\nstatus: build\n"waiting": a reply until 2099-01-01T00:00:00Z\n---\n');
  await writeFile(join(project, 'docs/review/pr-8.md'), '---\ntitle: Eight\nstatus: build\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record cards');
  const entries = (await new CardReader().cards(project)).cards;
  assert.deepEqual(entries.map(entry => [entry.slug, entry.hasWaiting]).sort(), [['pr-8', undefined], ['pr-9', true]]);
  assert.equal(entries.some(entry => 'waiting' in entry), false);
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

test('an unknown waiting state is named on the row and in the source line, each with a message in both languages', () => {
  const [entry] = build([card('w', { updated: '2026-12-09T08:00:00Z', hasWaiting: true })], [], { waitingUnknown: { cause: 'stale' } }).cards;
  assert.deepEqual(rowUnknownNote(entry), { testID: 'bridge-waiting-unknown-w', whyKey: 'bridgeWaitingWhy_stale', detail: undefined });
  assert.deepEqual(sourceUnknownNote({ waiting: { cause: 'notWritten' } }), { testID: 'bridge-source-waiting-unknown', whyKey: 'bridgeWaitingWhy_notWritten', detail: undefined });
  assert.equal(rowUnknownNote({ slug: 'x' }), undefined);
  assert.equal(sourceUnknownNote({}), undefined);
  const resources = (messages as unknown as { resources: Record<string, Record<string, string>> }).resources;
  for (const cause of waitingUnknownCauses) for (const language of ['en', 'zh-Hant']) {
    assert.equal(typeof resources[language]?.['bridgeWaitingWhy_' + cause], 'string', `${language} ${cause}`);
  }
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

test('a waiting value that is not a line of text is read from the decision file and named on the row', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bridge-decisions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cards = [{ root: '/work/project', workflow: 'dev', slug: 'w', state: 'malformed', problem: { cause: 'notString', value: '' } }];
  await writeFile(join(dir, 'waiting-decisions.json'), JSON.stringify({ decided_at: '2026-12-09T11:59:00+00:00', projects: [], cards }));
  const read = await readWaitingDecisions(dir, now) as { cards: typeof cards };
  assert.deepEqual(read.cards, cards);
  const [entry] = build([card('w')], [], { waitingDecisions: decide('malformed', { problem: cards[0].problem }) }).cards;
  assert.equal(entry.waitingProblem?.cause, 'notString');
  const resources = (messages as unknown as { resources: Record<string, Record<string, string>> }).resources;
  for (const language of ['en', 'zh-Hant']) assert.equal(typeof resources[language]?.bridgeWaitingProblem_notString, 'string', language);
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
});

test('only an open card needs its pull request read', () => {
  const states = flags.dev;
  assert.deepEqual([card('a'), card('b', { archived: true }), card('c', { status: 'done' }), card('d', { removed: true }),
    card('e', { verdict: 'PASSED', completed: '2026-12-08' })].map(entry => isOpenCard(entry, states)), [true, false, false, false, false]);
});


