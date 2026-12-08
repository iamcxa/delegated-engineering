import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import contribute from '../index.server.ts';
import { ActivityIndex } from '../server/activity-index.ts';
import { compareEvents, rowKey } from '../shared/event-order.ts';
import { addedLine, seedBounded, stamp } from './bounded-fixture.mjs';

const root = await mkdtemp(join(process.cwd(), '.bounded-measure-'));
const source = join(root, 'fixtures');
const log = join(source, 'alerts.log');
const journal = join(source, 'service-notices.jsonl');
const measured = (value, ms) => ({ events: value.events.length, payloadBytes: Buffer.byteLength(JSON.stringify(value)), readMs: ms });
async function timed(read, request, count = 1) {
  const elapsed = [];
  let value;
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    value = await read(request);
    elapsed.push(performance.now() - start);
  }
  return { value, metric: { ...measured(value, elapsed.toSorted((a, b) => a - b)[Math.floor(count / 2)]), count } };
}
try {
  await mkdir(join(root, 'paseo-home'));
  await seedBounded(source);
  const lines = (await readFile(journal, 'utf8')).trimEnd().split('\n');
  const lateAtStart = { ...JSON.parse(lines[0]), time: stamp(5500) };
  lines[0] = JSON.stringify(lateAtStart);
  lines.push(lines[0], JSON.stringify({ source: 'watcher', id: lateAtStart.id, status: 'acknowledged' }));
  await writeFile(journal, lines.join('\n') + '\n');
  process.env.PASEO_HOME = join(root, 'paseo-home');
  process.env.WATCHER_PREVIEW_FIXTURES = source;
  const handlers = new Map();
  contribute({ handle(rpc, handler) { handlers.set(rpc.name, handler); } });
  const old = handlers.get('watcher.recent');
  const page = handlers.get('watcher.activity-page');
  const baseline = await timed(old, {}, 9);
  const first = await timed(page, { kind: 'newest' });
  const keys = rows => rows.map(rowKey);
  assert.deepEqual(keys(first.value.events), keys(baseline.value.events.sort(compareEvents).slice(0, 50)));
  assert.equal(first.value.total, 5500);
  assert.equal(first.value.events[0].id, lateAtStart.id);
  const gen = first.value.generation;
  const older = await timed(page, { kind: 'older', generation: gen, cursor: first.value.tail });
  assert.deepEqual(keys(older.value.events), keys(baseline.value.events.slice(50, 100)));
  const poll = { kind: 'newer', generation: gen, since: first.value.seq, oldest: older.value.tail };
  const quiet = await timed(page, poll, 9);
  assert.equal(quiet.value.events.length, 0);

  const reads = [];
  const index = new ActivityIndex(source, (...entry) => reads.push(entry));
  const indexedFirst = await index.read({ kind: 'newest' });
  assert.equal(indexedFirst.total, 5500);
  assert.equal(reads.filter(r => r[3] === 'index').reduce((n, r) => n + r[2], 0), (await stat(log)).size + (await stat(journal)).size);
  const oldLength = (await stat(log)).size;
  const headRequest = { kind: 'newer', generation: indexedFirst.generation, since: indexedFirst.seq };
  reads.length = 0;
  assert.equal((await index.read(headRequest)).events.length, 0);
  assert.deepEqual(reads, []);
  await appendFile(log, addedLine());
  const update = await timed(page, poll);
  assert.equal(update.value.total, 5501);
  assert.equal(update.value.events.length, 1);
  assert.match(update.value.events[0].message, /synthetic-live-poll-row/u);
  const indexedUpdate = await index.read(headRequest);
  const baselineWithAppend = await timed(old, {}, 9);
  assert.deepEqual(reads, [['alerts.log', oldLength, Buffer.byteLength(addedLine()), 'index']]);
  const third = await page({ kind: 'older', generation: gen, cursor: older.value.tail });
  assert.deepEqual(keys(third.events), keys(baseline.value.events.slice(100, 150)));
  const oldInode = (await stat(log)).ino;
  const oldSize = (await stat(log)).size;
  const replacement = await readFile(log);
  await rename(log, log + '.previous');
  await writeFile(log, replacement);
  assert.equal((await stat(log)).size, oldSize);
  assert.notEqual((await stat(log)).ino, oldInode);
  const replacementPage = await index.read(headRequest);
  assert.equal(replacementPage.replace, true);
  assert.notEqual(replacementPage.generation, indexedUpdate.generation);
  await writeFile(log, stamp(1) + ' CHANNEL-WAKE after shrink\n');
  const shrinkPage = await index.read({ kind: 'newer', generation: replacementPage.generation, since: replacementPage.seq });
  assert.equal(shrinkPage.replace, true);
  assert.equal(shrinkPage.total, 1501);
  assert.notEqual(shrinkPage.generation, replacementPage.generation);
  const backdated = join(root, 'backdated');
  await seedBounded(backdated, 2);
  const backdatedIndex = new ActivityIndex(backdated);
  const beforeOldAppend = await backdatedIndex.read({ kind: 'newest' });
  assert.equal(beforeOldAppend.hasOlder, false);
  await appendFile(join(backdated, 'alerts.log'), stamp(-60) + ' CHANNEL-WAKE backdated notice\n');
  const afterOldAppend = await backdatedIndex.read({
    kind: 'newer', generation: beforeOldAppend.generation, since: beforeOldAppend.seq, oldest: beforeOldAppend.tail,
  });
  assert.equal(afterOldAppend.total, 3);
  assert.deepEqual(afterOldAppend.events, []);
  assert.equal(afterOldAppend.hasOlder, true);
  const oldPage = await backdatedIndex.read({ kind: 'older', generation: afterOldAppend.generation, cursor: beforeOldAppend.tail });
  assert.deepEqual(keys(oldPage.events), ['2']);
  assert.equal(oldPage.hasOlder, false);
  console.log(JSON.stringify({
    fixtureEvents: 5500, cold: first.metric, older: older.metric,
    quietBefore: baseline.metric, quietAfter: quiet.metric, appendBefore: baselineWithAppend.metric, appendAfter: update.metric,
    quietHistoryBytesRead: 0, appendHistoryBytesRead: Buffer.byteLength(addedLine()),
    matchedFullReadOrder: true, appendPreservedOlderCursor: true, sameSizeReplacementAndShrinkRebuilt: true, backdatedAppendReopenedHistory: true,
  }, null, 2));
} finally {
  delete process.env.WATCHER_PREVIEW_FIXTURES;
  delete process.env.PASEO_HOME;
  await rm(root, { recursive: true });
}
