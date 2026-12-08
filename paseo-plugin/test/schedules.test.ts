import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readSchedules } from '../server/schedules.ts';

const job = { id: 'synthetic', name: 'Example', prompt: 'Test prompt', target: { type: 'agent', agentId: randomUUID() }, cadence: { type: 'cron', expression: '0 * * * *', timezone: 'UTC' }, status: 'paused', maxRuns: null, nextRunAt: '2099-01-01T00:00:00Z', runs: [] };

test('AC-1: reads valid schedules and skips temporary files and links', async t => {
  const home = await mkdtemp(join(tmpdir(), 'schedules-test-')); t.after(() => rm(home, { recursive: true, force: true }));
  const dir = join(home, 'schedules'); await mkdir(dir);
  await writeFile(join(dir, 'item.json'), JSON.stringify(job));
  await writeFile(join(dir, 'item.json.tmp'), JSON.stringify({ ...job, id: 'temporary' }));
  await symlink(join(dir, 'item.json'), join(dir, 'link.json'));
  const result = await readSchedules(home, 'Asia/Singapore');
  assert.equal(result.zone, 'Asia/Singapore'); assert.deepEqual(result.items.map(item => item.id), ['synthetic']);
  assert.equal(result.items[0].status, 'paused');
});

test('AC-2: distinguishes missing, unreadable, empty and partial sources', async t => {
  const home = await mkdtemp(join(tmpdir(), 'schedules-test-')); t.after(() => rm(home, { recursive: true, force: true }));
  assert.equal((await readSchedules(home, 'UTC')).state, 'missing');
  const dir = join(home, 'schedules'); await writeFile(dir, 'not a directory');
  assert.equal((await readSchedules(home, 'UTC')).state, 'unreadable');
  await rm(dir); await mkdir(dir); assert.equal((await readSchedules(home, 'UTC')).state, 'complete');
  await writeFile(join(dir, 'bad.json'), '{'); await writeFile(join(dir, 'good.json'), JSON.stringify(job));
  const result = await readSchedules(home, 'UTC'); assert.equal(result.items.length, 1); assert.equal(result.incomplete, true);
  assert.equal((await readSchedules('relative', 'UTC')).state, 'unreadable');
});

test('AC-3: repeated reads preserve schedule names, content and metadata', async t => {
  const home = await mkdtemp(join(tmpdir(), 'schedules-test-')); t.after(() => rm(home, { recursive: true, force: true }));
  const dir = join(home, 'schedules'); await mkdir(dir); const path = join(dir, 'job.json'); await writeFile(path, JSON.stringify(job));
  const before = await stat(path); const bytes = await readFile(path); const names = await readdir(dir);
  await readSchedules(home, 'UTC'); await readSchedules(home, 'UTC');
  const after = await stat(path); assert.deepEqual(await readdir(dir), names); assert.deepEqual(await readFile(path), bytes);
  assert.deepEqual([after.ino, after.size, after.mtimeMs, after.ctimeMs, after.mode], [before.ino, before.size, before.mtimeMs, before.ctimeMs, before.mode]);
});

test('AC-2: both supported languages provide schedule states and details', async () => {
  const { PluginTranslationRuntime } = await import('@getpaseo/plugin/client/host');
  const { messages } = await import('../client/messages.ts');
  for (const locale of ['en', 'zh-Hant'] as const) {
    const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
    try {
      for (const key of ['scheduleHeartbeat', 'schedulePaused', 'scheduleEnded', 'scheduleUnreadable', 'schedulePrompt', 'scheduleRuns', 'scheduleZone'] as const) {
        const value = runtime.t(messages, key, { count: 2 }); assert.ok(value && value !== key, `${locale}: ${key}`);
      }
    } finally { runtime.dispose(); }
  }
});

test('AC-1: preview fixtures survive daemon schema and can restore heartbeats after startup', async t => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const { StoredScheduleSchema } = await import('@getpaseo/protocol/schedule/types');
  const home = await mkdtemp(join(tmpdir(), 'schedules-preview-')); t.after(() => rm(home, { recursive: true, force: true }));
  const seed = () => execFileSync(process.execPath, [fileURLToPath(new URL('../preview/schedule-fixtures.mjs', import.meta.url)), home]);
  seed(); const dir = join(home, 'schedules');
  for (const name of (await readdir(dir)).filter(name => name.endsWith('.json'))) StoredScheduleSchema.parse(JSON.parse(await readFile(join(dir, name), 'utf8')));
  const path = join(dir, 'sample-heartbeat-a.json'); const rewritten = JSON.parse(await readFile(path, 'utf8'));
  rewritten.status = 'completed'; await writeFile(path, JSON.stringify(rewritten));
  seed(); const active = StoredScheduleSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  assert.equal(active.status, 'active'); assert.ok(Date.parse(active.nextRunAt!) - Date.now() > 30 * 60000); assert.ok(Date.parse(active.nextRunAt!) - Date.now() < 4 * 3600000);
});
