import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../preview/accept-schedules.mjs', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 30_000 });

test('the acceptance script refuses a non-loopback URL and a home without the synthetic marker', async t => {
  // It writes into the home it is given, so a real daemon home must stop it before any write.
  const root = await mkdtemp(join(tmpdir(), 'accept-schedules-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = join(root, 'home');
  await mkdir(home);
  await mkdir(join(root, 'fixtures'));
  const remote = run('--base-url=http://192.0.2.1:28743/', `--home=${home}`);
  assert.notEqual(remote.status, 0);
  assert.match(remote.stderr, /Only a loopback preview URL/);
  const unmarked = run('--base-url=http://127.0.0.1:9/', `--home=${home}`);
  assert.notEqual(unmarked.status, 0);
  assert.match(unmarked.stderr, /no synthetic preview marker/);
  assert.deepEqual(await readdir(home), []);
});
