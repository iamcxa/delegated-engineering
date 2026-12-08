import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { readActivity, readJournal } from '../server/reader.ts';
import { watchId, writeFixture } from './fixtures.ts';

async function directory(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'watcher-reader-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function input(t: TestContext) {
  const dir = await directory(t);
  const fixture = await writeFixture(dir);
  return { ...fixture, events: await readActivity(dir) };
}

test('AC-1 idle and wait resolve to their full subject pairs', async t => {
  const f = await input(t);
  const [idle, wait] = f.events;
  // The subjects share a prefix, and the wait text names the idle watch as a decoy.
  assert.equal(f.first.id.slice(0, 8), f.second.id.slice(0, 8));
  assert.deepEqual([idle.action, wait.action], ['ALERT', 'WAIT']);
  assert.deepEqual([idle.watchId, wait.watchId], [watchId('first'), watchId('second')]);
  assert.deepEqual(idle.subject, f.first);
  assert.deepEqual(wait.subject, f.second);
  assert.equal(idle.time, f.time);
  assert.equal(idle.condition, 'idle');
  assert.equal(idle.arrow, f.arrow);

  const otherDir = await directory(t);
  await writeFixture(otherDir, f.second);
  // The same key in another directory must use that directory's watch.
  assert.deepEqual((await readActivity(otherDir))[0].subject, f.second);
});

test('AC-3 roles stay separate when records are missing or insufficient', async t => {
  const f = await input(t);
  const eventFor = (raw: string) => {
    const event = f.events.find(event => event.raw === raw);
    assert.ok(event);
    return event;
  };

  assert.deepEqual(eventFor(f.idle).recipient, { ...f.inbox, source: 'logged-and-configured' });
  assert.deepEqual(eventFor(f.wait).recipient, { ...f.inbox, source: 'configured' });
  // A wrong notification route cannot replace the registrar from the valid watch.
  assert.equal(eventFor(f.unknownRecipient[0]).registrar, null);
  assert.deepEqual(eventFor(f.unknownRecipient[1]).registrar, f.inbox);
  assert.deepEqual(eventFor(f.unknownRecipient[2]).registrar, f.inbox);
  assert.equal(eventFor(f.unknownRecipient[4]).registrar, null);
  // Even a full peer ID and host in wait prose cannot establish the peer.
  assert.ok(f.events.every(event => event.waitingOn === null));

  for (const raw of f.unresolved) {
    const event = eventFor(raw);
    assert.equal(event.subject, null);
    assert.equal(event.registrar, null);
    assert.equal(event.recipient, null);
  }
  for (const raw of f.unknownRecipient) {
    const event = eventFor(raw);
    assert.notEqual(event.subject, null);
    assert.equal(event.recipient, null);
  }
  assert.equal(eventFor(f.unknownSubject).subject, null);
  assert.deepEqual(eventFor(f.unknownSubject).recipient, { ...f.inbox, source: 'configured' });
});

test('AC-4 repeated, malformed and long lines retain their contents', async t => {
  const f = await input(t);
  assert.ok(Buffer.byteLength(f.long) > 512 * 1024);
  assert.deepEqual(f.events.map(e => e.raw), f.lines);
  assert.deepEqual(f.events.map(e => e.id), f.lines.map((_, i) => i));
  for (const raw of f.malformed) {
    const event = f.events.find(event => event.raw === raw);
    assert.ok(event);
    assert.equal(event.watchId, undefined);
    assert.equal(event.subject, null);
    assert.equal(event.registrar, null);
    assert.equal(event.recipient, null);
  }
  assert.deepEqual(f.events.at(-2)?.subject, f.second);
  assert.deepEqual(f.events.at(-1)?.subject, f.first);
});

test('AC-4 unavailable event logs reject and empty logs have zero rows', async t => {
  const dir = await directory(t);
  await assert.rejects(readActivity(''), /directory is required/);
  await assert.rejects(readActivity(dir), { code: 'ENOENT' });
  await mkdir(join(dir, 'alerts.log'));
  await assert.rejects(readActivity(dir), { code: 'EISDIR' });

  const emptyDir = await directory(t);
  await writeFile(join(emptyDir, 'alerts.log'), '');
  assert.deepEqual(await readActivity(emptyDir), []);
});

test('plain-text event detail separates the alert message and preserves line breaks and raw records', async t => {
  const dir = await directory(t);
  const watch = watchId('detail');
  const time = '2000-01-02T00:00:00Z';
  const message = 'First line\u2028Second line: keep punctuation';
  const alert = `${time} ALERT watch=${watch} cond=context -> seat@preview.invalid: ${message}`;
  const unwait = `${time} UNWAIT watch=${watch} id=example reason=done`;
  await writeFile(join(dir, 'alerts.log'), [alert, unwait, 'plain diagnostic'].join('\n') + '\n');
  const events = await readActivity(dir);
  assert.deepEqual(events.map(event => event.raw), [alert, unwait, 'plain diagnostic']);
  assert.deepEqual(events.map(event => event.message), [message, 'id=example reason=done', 'plain diagnostic']);
  assert.equal(events[0].watchId, watch);
  assert.equal(events[1].loggedWatchId, watch);
  assert.equal(events[1].watchId, undefined);
  assert.equal(events[1].subject, null);
});

test('service notices use producer ID without joining repeated log text or delivery status rows', async (t) => {
  const dir = await directory(t);
  const file = join(dir, 'service-notices.jsonl');
  const notice = {
    source: 'watcher', status: 'logged', id: 'a'.repeat(32), kind: 'waiting',
    time: '2026-12-02T12:00:00Z', message: 'same notice text', recipient: 'fictional-id',
    recipient_host: 'fictional.invalid', notified_at: '2026-12-02T12:01:00Z',
  };
  // A duplicate after acknowledgment still counts once. A different ID with identical text still counts.
  const rows = [
    notice,
    { source: 'watcher', id: notice.id, status: 'acknowledged', time: notice.notified_at },
    { ...notice, id: notice.id.toUpperCase() },
    { ...notice, id: 'b'.repeat(32) },
    { ...notice, id: 'c'.repeat(32), time: '2026-02-30T12:00:00Z' },
    { ...notice, message: 'conflicting duplicate' },
  ];
  await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n{');
  const result = await readJournal(dir);
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.events.map(event => event.id), [notice.id, 'b'.repeat(32)]);
  for (const event of result.events) {
    assert.equal(event.message, notice.message);
    assert.equal(event.condition, notice.kind);
    assert.equal(event.time, notice.time);
    assert.equal(event.subject, null);
    assert.equal(event.registrar, null);
    assert.equal(event.watchId, undefined);
    assert.deepEqual(event.recipient, { id: notice.recipient, host: notice.recipient_host });
    assert.doesNotMatch(event.raw, /notified_at|acknowledged/);
  }
});

test('health isolates heartbeat and gap failures and validates timestamps and whole-minute durations', async t => {
  const { readHealth } = await import('../server/reader.ts');
  const dir = await directory(t);
  const now = Date.parse('2026-12-03T00:00:00Z');
  const heartbeat = join(dir, 'heartbeat.json');
  const gap = join(dir, 'gap.json');
  assert.equal((await readHealth(dir, now)).state, 'missing');
  await mkdir(heartbeat);
  assert.equal((await readHealth(dir, now)).state, 'unreadable');
  await rm(heartbeat, { recursive: true });
  for (const value of ['{', JSON.stringify({ finished: '2026-12-03T00:00:01Z', result: 'ok' }),
    JSON.stringify({ finished: 'invalid', result: 'ok' }), JSON.stringify({ finished: '2026-12-02T23:59:00Z', result: ' ' })]) {
    await writeFile(heartbeat, value);
    assert.equal((await readHealth(dir, now)).state, 'unreadable');
  }
  await writeFile(heartbeat, JSON.stringify({ finished: '2026-12-02T23:59:00Z', result: 'error' }));
  const good = { from: '2026-12-02T23:40:00Z', to: '2026-12-02T23:59:00Z', minutes: 19 };
  await writeFile(gap, JSON.stringify(good));
  assert.deepEqual(await readHealth(dir, now), { state: 'complete', finished: '2026-12-02T23:59:00Z', result: 'error', gap: good });
  for (const bad of [{ ...good, minutes: 18 }, { ...good, from: good.to, to: good.from },
    { ...good, to: '2026-12-03T00:00:01Z' }, { ...good, minutes: 19.5 }]) {
    await writeFile(gap, JSON.stringify(bad));
    assert.equal((await readHealth(dir, now)).gap, undefined);
  }
});

test('matched stopped watch keeps only a usable reason without breaking projection on malformed input', async t => {
  const dir = await directory(t);
  await mkdir(join(dir, 'watches'));
  const id = 'w-abcdef';
  await writeFile(join(dir, 'alerts.log'), `2026-12-03T00:00:00Z STOP watch=${id} reason=decoy\n`);
  const file = join(dir, 'watches', id + '.json');
  for (const [reason, expected] of [['  custom\nreason  ', 'custom\nreason'], [null, undefined], [2, undefined], ['  ', undefined]] as const) {
    await writeFile(file, JSON.stringify({ id, created_at: '2026-12-02T00:00:00Z', status: 'stopped', stop_reason: reason }));
    const [event] = await readActivity(dir);
    assert.equal(event.currentWatch?.status, 'stopped');
    assert.equal(event.currentWatch?.stop_reason, expected);
  }
  await writeFile(file, JSON.stringify({ id, created_at: '2026-12-04T00:00:00Z', status: 'stopped', stop_reason: 'expired' }));
  assert.equal((await readActivity(dir))[0].currentWatch, undefined);
  await writeFile(file, JSON.stringify({ id: 'w-000000', created_at: '2026-12-02T00:00:00Z', status: 'stopped', stop_reason: 'expired' }));
  assert.equal((await readActivity(dir))[0].currentWatch, undefined);
});
