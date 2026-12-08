import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rename, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { ActivityIndex } from '../server/activity-index.ts';
import { rowKey } from '../shared/event-order.ts';

const stamp = (seconds: number) => new Date(Date.UTC(2026, 11, 2, 0, 0, seconds)).toISOString().replace('.000Z', 'Z');
const logLine = (seconds: number, name: string) => `${stamp(seconds)} CHANNEL-WAKE ${name}\n`;
const notice = (n: number, seconds: number) => JSON.stringify({
  source: 'watcher', id: n.toString(16).padStart(32, '0'), status: 'logged', time: stamp(seconds), kind: 'waiting', message: `notice ${n}`,
  recipient: 'synthetic', recipient_host: 'synthetic.invalid',
}) + '\n';

async function workspace(t: TestContext, log: string, journal = '') {
  const directory = await mkdtemp(join(tmpdir(), 'activity-index-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'alerts.log'), log);
  await writeFile(join(directory, 'service-notices.jsonl'), journal);
  return directory;
}

test('AC-1: the first page is the newest 50 by event time with an exact total, whatever the line order or copies', async (t) => {
  // Blocks: returning the last 50 lines, or counting raw lines, when the log is out of order and a notice is copied.
  const lines = Array.from({ length: 120 }, (_, i) => logLine(i, `row-${i}`));
  const log = lines.slice(60).concat(lines.slice(0, 60)).join('');
  const journal = notice(1, 500) + notice(1, 500) + notice(2, 1);
  const index = new ActivityIndex(await workspace(t, log, journal));
  const page = await index.read({ kind: 'newest' });
  assert.equal(page.total, 122);
  assert.equal(page.events.length, 50);
  assert.deepEqual(page.events.map(event => event.time), page.events.map(event => event.time).sort().reverse());
  assert.equal(page.events[0].message, 'notice 1');
  assert.equal(page.hasOlder, true);
});

test('AC-2: older pages continue from the oldest loaded cursor without overlap and end exactly at the oldest event', async (t) => {
  // Blocks: a page that repeats or skips a row across the log/notice boundary, or reports exhaustion early or never.
  const log = Array.from({ length: 70 }, (_, i) => logLine(i * 2, `row-${i}`)).join('');
  const journal = Array.from({ length: 40 }, (_, i) => notice(i + 1, i * 2 + 1)).join('');
  const index = new ActivityIndex(await workspace(t, log, journal));
  const seen: string[] = [];
  let page = await index.read({ kind: 'newest' });
  seen.push(...page.events.map(rowKey));
  while (page.hasOlder) {
    page = await index.read({ kind: 'older', generation: page.generation, cursor: page.tail });
    assert(page.events.length <= 50);
    seen.push(...page.events.map(rowKey));
  }
  assert.equal(seen.length, 110);
  assert.equal(new Set(seen).size, 110);
  assert.equal(page.total, 110);
});

test('AC-3: a poll reads only appended bytes and returns only rows newer than the loaded head', async (t) => {
  // Blocks: re-reading or re-sending history on every 10-second poll.
  const directory = await workspace(t, Array.from({ length: 80 }, (_, i) => logLine(i, `row-${i}`)).join(''));
  const reads: [string, number, number, string][] = [];
  const index = new ActivityIndex(directory, (file, offset, bytes, phase) => reads.push([file, offset, bytes, phase]));
  const first = await index.read({ kind: 'newest' });
  reads.length = 0;
  const quiet = await index.read({ kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail });
  assert.deepEqual([quiet.events.length, quiet.total, reads.length], [0, 80, 0]);
  const added = logLine(500, 'appended');
  await appendFile(join(directory, 'alerts.log'), added);
  const next = await index.read({ kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail });
  assert.deepEqual(next.events.map(event => event.message), ['CHANNEL-WAKE appended']);
  assert.equal(next.total, 81);
  assert.equal(next.replace, false);
  assert.equal(next.generation, first.generation);
  assert.equal(reads.reduce((sum, read) => sum + read[2], 0), Buffer.byteLength(added));
  assert(reads.every(read => read[1] >= first.total));
});

test('AC-3: replacing the file or shrinking it re-indexes and invalidates old cursors', async (t) => {
  // Blocks: a cursor from the old file being applied to a replaced or truncated file.
  const directory = await workspace(t, Array.from({ length: 80 }, (_, i) => logLine(i, `row-${i}`)).join(''));
  const index = new ActivityIndex(directory);
  const first = await index.read({ kind: 'newest' });
  const log = join(directory, 'alerts.log');
  const sameSize = Array.from({ length: 80 }, (_, i) => logLine(i, `new-${i}`)).join('');
  await writeFile(join(directory, 'replacement'), sameSize);
  await rename(join(directory, 'replacement'), log);
  const replaced = await index.read({ kind: 'older', generation: first.generation, cursor: first.tail });
  assert.equal(replaced.replace, true);
  assert.notEqual(replaced.generation, first.generation);
  assert.match(replaced.events[0].message, /new-/);
  await truncate(log, Buffer.byteLength(logLine(0, 'new-0')) * 10);
  const shrunk = await index.read({ kind: 'newer', generation: replaced.generation, since: replaced.seq, oldest: replaced.tail });
  assert.equal(shrunk.replace, true);
  assert.equal(shrunk.total, 10);
});

test('AC-3: an append older than the oldest loaded row reopens exhausted history', async (t) => {
  // Blocks: a stale end marker after a backdated event extends history behind it.
  const directory = await workspace(t, Array.from({ length: 20 }, (_, i) => logLine(i + 100, `row-${i}`)).join(''));
  const index = new ActivityIndex(directory);
  const first = await index.read({ kind: 'newest' });
  assert.equal(first.hasOlder, false);
  await appendFile(join(directory, 'alerts.log'), logLine(1, 'backdated'));
  const next = await index.read({ kind: 'newer', generation: first.generation, since: first.seq, oldest: first.tail });
  assert.equal(next.events.length, 0);
  assert.equal(next.total, 21);
  assert.equal(next.hasOlder, true);
});

const taipei = (t: TestContext) => {
  const previous = process.env.TZ;
  process.env.TZ = 'Asia/Singapore';
  t.after(() => { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; });
};
const at = (iso: string, name: string) => `${iso} CHANNEL-WAKE ${name}\n`;

test('AC-1/AC-3: the day list counts every dated event by host-local date, newest day first, and leaves undated rows to all dates', async (t) => {
  // Blocks: grouping by UTC date, a day list built from only the loaded page, or an undated row inflating a day.
  taipei(t);
  const log = at('2026-12-05T15:59:59Z', 'late-5') + at('2026-12-05T16:00:00Z', 'early-6') + at('2026-12-06T01:00:00Z', 'noon-6')
    + at('2026-12-01T10:00:00Z', 'old-1') + 'no timestamp on this line\n';
  const page = await new ActivityIndex(await workspace(t, log)).read({ kind: 'newest' });
  assert.deepEqual(page.days, [{ day: '2026-12-06', count: 2 }, { day: '2026-12-05', count: 1 }, { day: '2026-12-01', count: 1 }]);
  assert.equal(page.timeZone, 'Asia/Singapore');
  assert.equal(page.total, 5);
});

test('AC-2: a day pages newest first, 50 at a time, with an exact total and no overlap, while the day list stays whole', async (t) => {
  // Blocks: a day page that spills into a neighbouring day, repeats a row across pages, or shrinks the day list to the scope.
  taipei(t);
  const day = Array.from({ length: 120 }, (_, i) => at(new Date(Date.UTC(2026, 11, 4, 16, 0, i)).toISOString().replace('.000Z', 'Z'), `d5-${i}`)).join('');
  const other = Array.from({ length: 30 }, (_, i) => at(new Date(Date.UTC(2026, 11, 3, 16, 0, i)).toISOString().replace('.000Z', 'Z'), `d4-${i}`)).join('');
  const index = new ActivityIndex(await workspace(t, other + day));
  let page = await index.read({ kind: 'newest', day: '2026-12-05' });
  const seen = page.events.map(event => event.message);
  assert.deepEqual([page.total, seen.length, page.hasOlder, page.days?.map(entry => entry.count)], [120, 50, true, [120, 30]]);
  assert.equal(seen[0], 'CHANNEL-WAKE d5-119');
  while (page.hasOlder) {
    page = await index.read({ kind: 'older', day: '2026-12-05', generation: page.generation, cursor: page.tail });
    seen.push(...page.events.map(event => event.message));
  }
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen).size, 120);
  assert.ok(seen.every(message => message.includes('d5-')));
  const empty = await index.read({ kind: 'newest', day: '2026-11-01' });
  assert.deepEqual([empty.total, empty.events.length, empty.hasOlder], [0, 0, false]);
});

test('AC-4: a poll in a day returns only that day\'s arrivals but refreshes every day count', async (t) => {
  // Blocks: an arrival from another day appearing in the chosen day's list, or day counts frozen at the first read.
  taipei(t);
  const directory = await workspace(t, at('2026-12-05T01:00:00Z', 'a') + at('2026-12-06T01:00:00Z', 'b'));
  const index = new ActivityIndex(directory);
  const first = await index.read({ kind: 'newest', day: '2026-12-05' });
  await appendFile(join(directory, 'alerts.log'), at('2026-12-05T02:00:00Z', 'same-day') + at('2026-12-06T02:00:00Z', 'other-day'));
  const next = await index.read({ kind: 'newer', day: '2026-12-05', generation: first.generation, since: first.seq, oldest: first.tail });
  assert.deepEqual(next.events.map(event => event.message), ['CHANNEL-WAKE same-day']);
  assert.equal(next.total, 2);
  assert.deepEqual(next.days, [{ day: '2026-12-06', count: 2 }, { day: '2026-12-05', count: 2 }]);
});
