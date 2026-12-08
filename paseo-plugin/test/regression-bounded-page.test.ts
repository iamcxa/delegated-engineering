import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rename, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';

type Handler = (input: any) => Promise<any>;
// Looked up by wire name, so the file loads on the base commit, which does not export the RPC.
const activityPage = { name: 'watcher.activity-page' };
// Cursor key of a returned row; the same wire format the panel sends back, kept local so this file loads on the base commit.
const rowKey = (event: { id: number | string }) => typeof event.id === 'number' ? String(event.id) : 'journal-' + event.id;

const stamp = (seconds: number) => new Date(Date.UTC(2026, 11, 2, 0, 0, seconds)).toISOString().replace('.000Z', 'Z');
const logLine = (seconds: number, name: string) => `${stamp(seconds)} CHANNEL-WAKE ${name}\n`;
const rows = (count: number) => Array.from({ length: count }, (_, i) => logLine(i, `row-${i}`));
const newestFirst = (from: number, count: number) => Array.from({ length: count }, (_, i) => `CHANNEL-WAKE row-${from - i}`);

// Starts the plugin's server contribution against a synthetic fixture directory and returns an RPC caller.
async function panel(t: TestContext, log: string) {
  const directory = await mkdtemp(join(tmpdir(), 'bounded-page-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(directory, 'alerts.log'), log);
  await writeFile(join(directory, 'service-notices.jsonl'), '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = directory;
  t.after(() => {
    if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES;
    else process.env.WATCHER_PREVIEW_FIXTURES = previous;
  });
  const handlers = new Map<string, Handler>();
  contribute({ handle: (rpc: { name: string }, handler: Handler) => handlers.set(rpc.name, handler) } as unknown as PluginServerContext);
  const call = (rpc: { name: string }, input: unknown) => {
    const handler = handlers.get(rpc.name);
    assert.ok(handler, `${rpc.name} is not registered by the plugin`);
    return handler(input);
  };
  return { directory, call };
}

test('AC-1: opening the panel returns exactly the newest 50 unique events and the true total', async (t) => {
  // Blocks: returning the whole history on open, or a first page taken from raw line order instead of event time.
  const shuffled = rows(120).slice(60).concat(rows(120).slice(0, 60)).join('');
  const { call } = await panel(t, shuffled);
  const page = await call(activityPage, { kind: 'newest' });
  assert.equal(page.total, 120);
  assert.deepEqual(page.events.map((event: { message: string }) => event.message), newestFirst(119, 50));
  assert.equal(page.hasOlder, true);
});

test('AC-2: an older-page request by the oldest-loaded cursor returns the next 50 with no overlap and reaches the oldest event', async (t) => {
  // Blocks: a page that repeats or skips a row at the page boundary, or exhaustion reported before the oldest event.
  const { call } = await panel(t, rows(120).join(''));
  const first = await call(activityPage, { kind: 'newest' });
  const second = await call(activityPage, { kind: 'older', generation: first.generation, cursor: first.tail });
  assert.deepEqual(second.events.map((event: { message: string }) => event.message), newestFirst(69, 50));
  assert.equal(second.hasOlder, true);
  const third = await call(activityPage, { kind: 'older', generation: second.generation, cursor: second.tail });
  assert.deepEqual(third.events.map((event: { message: string }) => event.message), newestFirst(19, 20));
  assert.equal(third.hasOlder, false);
  const seen = [first, second, third].flatMap(page => page.events.map(rowKey));
  assert.equal(new Set(seen).size, 120);
});

test('AC-3: a quiet poll returns no events and leaves the total and generation unchanged', async (t) => {
  // Blocks: a 10-second poll re-sending history when nothing new has been written.
  // The RPC does not expose bytes read; the byte count is checked only in the index-level test in activity-index.test.ts.
  const { call } = await panel(t, rows(80).join(''));
  const first = await call(activityPage, { kind: 'newest' });
  const quiet = await call(activityPage, {
    kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail,
  });
  assert.equal(quiet.events.length, 0);
  assert.equal(quiet.total, 80);
  assert.equal(quiet.generation, first.generation);
  assert.equal(quiet.replace, false);
});

test('AC-3: one appended event comes back alone and the total rises by one', async (t) => {
  // Blocks: an append re-sending the loaded page, or the total not moving with the file.
  const { directory, call } = await panel(t, rows(80).join(''));
  const first = await call(activityPage, { kind: 'newest' });
  await appendFile(join(directory, 'alerts.log'), logLine(500, 'appended'));
  const next = await call(activityPage, {
    kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail,
  });
  assert.deepEqual(next.events.map((event: { message: string }) => event.message), ['CHANNEL-WAKE appended']);
  assert.equal(next.total, 81);
  assert.equal(next.replace, false);
});

test('AC-3: a replaced file is re-indexed and a shrunk file resets the total', async (t) => {
  // Blocks: a cursor from the old file being applied to a replaced or truncated file.
  const { directory, call } = await panel(t, rows(80).join(''));
  const first = await call(activityPage, { kind: 'newest' });
  const log = join(directory, 'alerts.log');
  await writeFile(join(directory, 'replacement'), Array.from({ length: 80 }, (_, i) => logLine(i, `new-${i}`)).join(''));
  await rename(join(directory, 'replacement'), log);
  const replaced = await call(activityPage, {
    kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail,
  });
  assert.equal(replaced.replace, true);
  assert.notEqual(replaced.generation, first.generation);
  assert.match(replaced.events[0].message, /new-/);
  await truncate(log, Buffer.byteLength(logLine(0, 'new-0')) * 10);
  const shrunk = await call(activityPage, {
    kind: 'newer', generation: replaced.generation, since: replaced.seq, oldest: replaced.tail,
  });
  assert.equal(shrunk.replace, true);
  assert.equal(shrunk.total, 10);
});

test('corr-1: an append that sorts inside the loaded range is delivered by the poll, alone', async (t) => {
  // Blocks: a poll that returns only rows ahead of the loaded head, so a late-stamped event is counted but never shown.
  const { directory, call } = await panel(t, rows(120).map((_, i) => logLine(i * 2, `row-${i}`)).join(''));
  const first = await call(activityPage, { kind: 'newest' });
  const second = await call(activityPage, { kind: 'older', generation: first.generation, cursor: first.tail });
  await appendFile(join(directory, 'alerts.log'), logLine(200, 'late'));
  const poll = await call(activityPage, { kind: 'newer', generation: first.generation, since: first.seq, oldest: second.tail });
  assert.ok(Date.parse(poll.events[0].time) < Date.parse(first.events[0].time));
  assert.ok(Date.parse(poll.events[0].time) > Date.parse(second.events.at(-1).time));
  assert.deepEqual(poll.events.map((event: { message: string }) => event.message), ['CHANNEL-WAKE late']);
  assert.equal(poll.total, 121);
});

test('corr-2: a poll carries the current state of watches, and applying it stops an ended wait showing live', async (t) => {
  // Blocks: loaded rows keeping a wait as in progress after the watch file says the wait ended.
  const watch = 'w-abc123';
  const write = (state: object) => writeFile(join(directory, 'watches', watch + '.json'), JSON.stringify({
    id: watch, created_at: stamp(0), target: 'seat-a', host: 'h.invalid', alert_to: 'seat-b', alert_to_host: 'h.invalid', ...state,
  }));
  const { directory, call } = await panel(t, `${stamp(10)} WAIT watch=${watch} id=wait-1 for=x\n`);
  await mkdir(join(directory, 'watches'));
  await write({ status: 'active', wait: { id: 'wait-1', registered_at: stamp(5) } });
  const first = await call(activityPage, { kind: 'newest' });
  assert.equal(first.events[0].inProgress, true);
  await write({ status: 'stopped', stop_reason: 'done' });
  const poll = await call(activityPage, {
    kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail, watchVersions: { [watch]: 0 },
  });
  assert.equal(poll.events.length, 0);
  const { applyWatches } = await import('../client/events.ts');
  const [row] = applyWatches(first.events, poll.watches);
  assert.equal(row.inProgress, false);
  assert.equal(row.currentWatch?.status, 'stopped');
});
