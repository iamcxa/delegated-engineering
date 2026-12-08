import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { cardEventLabel, councilRow } from '../client/council-rows.ts';
import { insertAppended, compareEvents, rowKey } from '../client/events.ts';
import { CardReader } from '../server/council.ts';
import { ActivityIndex } from '../server/activity-index.ts';
import { activityPage, type WatcherEvent } from '../shared/recent.ts';
import { councilCards } from '../shared/council.ts';
import { cardEvent } from '../shared/timeline.ts';
import { demoDay, seedCouncilDemo, seedGateDemo } from '../preview/council-fixture.ts';

async function scratch(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-cards-'));
  t.after(() => rm(folder, { force: true, recursive: true }));
  return folder;
}

const t = (key: string, args?: Record<string, string>) => args?.choice ?? key;
const cli = fileURLToPath(new URL('../scripts/timeline.py', import.meta.url));

test('reader uses the boot entity directory and recorded statuses in inline and split-root commits', async t => {
  const { local, other } = await seedCouncilDemo(await scratch(t));
  const reader = new CardReader();
  const [{ events }, fallback] = await Promise.all([reader.timeline(local, demoDay), reader.timeline(other, demoDay)]);
  assert.equal(events.some(event => event.card === 'stale' || event.detail === 'Uncommitted edit'), false);
  assert.deepEqual(events.filter(e => e.card === 'cache').map(e => [e.event, e.from, e.to, e.verdict]), [
    ['opened', undefined, undefined, undefined],
    ['stage', 'frame', 'done', undefined], ['council-ruled', undefined, undefined, 'ruled'],
    ['stage', 'done', 'deliberate', undefined],
    ['stage', 'deliberate', 'done', undefined], ['council-ruled', undefined, undefined, 'his'],
  ]);
  assert.deepEqual(fallback.events.map(e => e.event), ['opened', 'stage', 'council-ruled', 'closed']);
  assert.equal(new Set(events.map(e => e.id)).size, events.length);
  for (const e of events) assert.match(e.id, new RegExp(`^${e.workflow}/${e.card}/${e.ref}(?:/\\d+)?$`));
  assert.deepEqual((await new CardReader().timeline(local, demoDay)).events, events);
  assert.deepEqual(await reader.timeline(local, '2026-02-04'), { adopted: true, unreadable: 0, events: [] });
  assert.deepEqual(await reader.timeline(await scratch(t), demoDay), { adopted: false, unreadable: 0, events: [] });
  assert.deepEqual(JSON.parse(execFileSync('python3', [cli, other, '--day', demoDay, '--json'], { encoding: 'utf8' })), fallback);
});

test('reader gives each added attempt its own or enclosing stage, never status, and distinguishes deletion from archive', async t => {
  const folder = await scratch(t);
  await seedGateDemo(folder);
  const { events } = await new CardReader().timeline(folder, demoDay);
  assert.deepEqual(events.filter(e => e.event === 'asked').map(e => [e.card, e.gate]), [
    ['missing', undefined], ['record', 'scope'], ['record', 'build'],
  ]);
  assert.deepEqual(events.filter(e => e.event === 'answered').map(e => [e.gate, e.decision]), [
    [undefined, 'approve'], ['scope', 'approve'], ['build', 'approve'],
  ]);
  assert.deepEqual(events.filter(e => e.event === 'removed').map(e => e.card), ['remove']);
  assert.ok(!Object.hasOwn(events.find(e => e.event === 'asked' && e.card === 'missing')!, 'gate'));
});

test('council rows show three verdicts and running cards without inventing stages or write-back', async ctx => {
  const { local, other } = await seedCouncilDemo(await scratch(ctx));
  const reader = new CardReader();
  const [first, second] = await Promise.all([reader.council(local), reader.council(other)]);
  const cards = [...first.cards, ...second.cards];
  const row = (key: string) => councilRow(cards.find(card => card.slug === key)!, t);
  assert.deepEqual([row('retry').decision, row('retry').tone, row('retry').minutes], ['councilRuled B 改用新方案', 'ruled', 13]);
  assert.deepEqual([row('cache').decision, row('cache').tone, row('cache').minutes], ['councilHis A 保留原樣', 'his', 14]);
  assert.deepEqual([row('split').decision, row('split').appliedTo], ['councilUnavailable', 'councilAppliedMissing']);
  assert.deepEqual([row('logs').decision, row('logs').minutes], ['councilDeliberating', undefined]);
  const logs = cards.find(card => card.slug === 'logs')!;
  assert.equal(councilRow({ ...logs, steps: [] }, t).decision, 'councilRunning');
  const retry = cards.find(card => card.slug === 'retry')!;
  assert.ok(!retry.steps.map(e => cardEventLabel(e, t)).includes('councilDeliberating'));
  assert.equal(row('cache').askedBy, undefined);
});

test('a removed council keeps its committed detail without becoming a current list row', async t => {
  const { other } = await seedCouncilDemo(await scratch(t));
  await rm(join(other, 'docs/council/_archive/split.md'));
  execFileSync('git', ['-C', other, 'add', '-u']);
  execFileSync('git', ['-C', other, 'commit', '-m', 'Remove demo card'], { env: {
    ...process.env, GIT_AUTHOR_DATE: '2026-02-04T08:00:00+08:00', GIT_COMMITTER_DATE: '2026-02-04T08:00:00+08:00',
  } });
  const [removed] = (await new CardReader().council(other)).cards;
  assert.equal(removed.removed, true);
  assert.equal(removed.verdict, 'unavailable');
  assert.equal(removed.options.length, 2);
  assert.deepEqual(removed.steps.map(e => e.event), ['opened', 'stage', 'council-ruled', 'closed', 'removed']);
});

test('server resolves project roots through the workspace list and joins both sources only for the selected day', async t => {
  const directory = await scratch(t);
  const { local, other } = await seedCouncilDemo(directory);
  await writeFile(join(directory, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(directory, 'alerts.log'), '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = directory;
  t.after(() => { if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES; else process.env.WATCHER_PREVIEW_FIXTURES = previous; });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({ handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn) } as unknown as PluginServerContext);
  const entries = [{ id: 'one', projectRootPath: local }, { id: 'two', projectRootPath: other }, { id: 'copy', projectRootPath: local }];
  const context = { paseo: { workspaces: { list: async () => ({ entries }) }, agents: { list: async () => ({ entries: [], pageInfo: {} }) } } };
  const query = async (choice: 'workspace' | 'all') => activityPage.output.parse(await handlers.get(activityPage)!({
    kind: 'newest', day: demoDay, scope: { choice, workspaceId: 'one', archived: true, self: [] },
  }, context));
  assert.equal((await query('workspace')).events.length, 11);
  const all = await query('all');
  assert.equal(all.events.length, 15);
  assert.deepEqual(all.days, [{ day: demoDay, count: 15 }]);
  assert.ok(all.events.some(e => e.cardEvent?.verdict === 'unavailable'));
  const council = async (all: boolean) => councilCards.output.parse(await handlers.get(councilCards)!({ workspaceId: 'one', all }, context));
  assert.deepEqual((await council(false)).cards.map(c => c.slug), ['logs', 'cache', 'retry']);
  assert.deepEqual((await council(true)).cards.map(c => c.slug), ['logs', 'cache', 'retry', 'split']);
});

test('50 + 5 journal rows and all seven card event kinds share one ordered, deduplicated page and day count', async t => {
  const dir = await scratch(t);
  const stamp = (second: number) => new Date(Date.UTC(2026, 1, 3, 0, 0, second)).toISOString().replace('.000Z', 'Z');
  await writeFile(join(dir, 'alerts.log'), Array.from({ length: 55 }, (_, i) => `${stamp(2 * i)} ACK demo\n`).join(''));
  const extras: WatcherEvent[] = cardEvent.shape.event.options.map((event, i) => {
    const time = stamp(1 + 2 * i * 8), id = 'council/demo/abc/' + i;
    return { id, time, raw: '', message: '', subject: null, registrar: null, recipient: null,
      cardEvent: { id, time, workflow: 'council', card: 'demo', event } };
  });
  const index = new ActivityIndex(dir);
  const injected = async () => ({ events: [...extras, extras[0]], incomplete: false });
  const first = activityPage.output.parse({ ...await index.read({ kind: 'newest', day: demoDay }, undefined, injected), catalog: [] });
  const older = await index.read({ kind: 'older', day: demoDay, generation: first.generation, cursor: first.tail }, undefined, injected);
  assert.deepEqual([first.events.length, older.events.length, older.hasOlder], [50, 12, false]);
  assert.deepEqual(first.days, [{ day: demoDay, count: 62 }]);
  const merged = insertAppended(first.events, [...older.events, ...extras, extras[0]]);
  assert.equal(merged.length, 62);
  assert.equal(new Set(merged.map(rowKey)).size, 62);
  assert.deepEqual(merged, [...merged].sort(compareEvents));
  assert.deepEqual(new Set(merged.flatMap(e => e.cardEvent ? [e.cardEvent.event] : [])), new Set(cardEvent.shape.event.options));
  assert.equal(insertAppended([], [extras[0], extras[0]]).length, 1);
});
