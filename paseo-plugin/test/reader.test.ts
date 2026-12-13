import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { readNotices } from '../server/reader.ts';

async function directory(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'watcher-reader-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('a notice is read once by its producer id, with its delivery time and root, and rows that are not the watcher\'s are skipped', async (t) => {
  const dir = await directory(t);
  const logged = (id: string, extra = {}) => ({ source: 'watcher', status: 'logged', id, kind: 'stopped-work', time: '2026-12-02T12:00:00Z', ...extra });
  const a = 'a'.repeat(32);
  const b = 'b'.repeat(32);
  const rows = [
    logged(a, { root: '/work/project', queued_at: '2026-12-02T11:00:00Z' }),
    { source: 'watcher', id: a, status: 'notified', time: '2026-12-02T12:01:00Z' },
    logged(a.toUpperCase(), { root: '/elsewhere' }),
    logged(b),
    { source: 'other', status: 'logged', id: 'c'.repeat(32), kind: 'x', time: '2026-12-02T12:00:00Z' },
  ];
  await writeFile(join(dir, 'service-notices.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n{');
  assert.deepEqual(await readNotices(dir), [
    { id: a, kind: 'stopped-work', queuedAt: '2026-12-02T11:00:00Z', root: '/work/project', notifiedAt: '2026-12-02T12:01:00Z' },
    { id: b, kind: 'stopped-work', queuedAt: '2026-12-02T12:00:00Z', root: undefined, notifiedAt: undefined },
  ]);
});

test('a missing notice journal reads as no notices and an unreadable one is an error', async (t) => {
  const dir = await directory(t);
  assert.deepEqual(await readNotices(dir), []);
  await mkdir(join(dir, 'service-notices.jsonl'));
  await assert.rejects(readNotices(dir));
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
