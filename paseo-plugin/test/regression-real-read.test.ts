import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { RpcOutput } from '@getpaseo/plugin';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { recent } from '../shared/recent.ts';

// Exercised through the public RPC only, so the file runs on the base commit,
// which has no server/state-root.ts. The fixed root is spelled out, not imported.
type Snapshot = RpcOutput<typeof recent>;

const FIXED_RELATIVE = join('.local', 'state', 'delegated-engineering', 'watcher');
const EXPECTED_PATH = '~/.local/state/delegated-engineering/watcher';
const WATCH = 'w-abcdef';
const stamp = '2026-01-01T00:00:00Z';
const inputs: Record<string, string> = {
  'alerts.log': `2026-01-01T00:00:01Z ACK watch=${WATCH} fixed-only\n`,
  [`watches/${WATCH}.json`]: JSON.stringify({ id: WATCH, status: 'active', created_at: stamp, target: 'preview-agent', host: 'local' }),
  'service-notices.jsonl': JSON.stringify({ source: 'watcher', id: '1'.repeat(32), status: 'logged', kind: 'waiting', message: 'synthetic notice', recipient: 'preview-agent', recipient_host: 'local', time: stamp }),
  'heartbeat.json': JSON.stringify({ finished: stamp, result: 'ok' }),
  'gap.json': JSON.stringify({ from: stamp, to: '2026-01-01T00:01:00Z', minutes: 1 }),
};
const forbidden: Record<string, string> = {
  [`watches/${WATCH}.lock`]: 'unused',
  'channel.json': JSON.stringify({ id: WATCH, target: 'must-not-render', host: 'local', created_at: stamp, status: 'active' }),
  'tick.log': 'unused',
  'continuity/note.md': 'unused',
};

async function sandbox(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'watcher-regression-'));
  const root = join(home, FIXED_RELATIVE);
  const previous = { HOME: process.env.HOME, XDG: process.env.XDG_STATE_HOME, FIXTURES: process.env.WATCHER_PREVIEW_FIXTURES };
  process.env.HOME = home;
  process.env.XDG_STATE_HOME = join(home, 'unrelated-xdg-state');
  delete process.env.WATCHER_PREVIEW_FIXTURES;
  t.after(async () => {
    for (const [key, value] of [['HOME', previous.HOME], ['XDG_STATE_HOME', previous.XDG], ['WATCHER_PREVIEW_FIXTURES', previous.FIXTURES]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await unlockTree(home);
    await rm(home, { recursive: true, force: true });
  });
  return { home, root };
}

async function unlockTree(dir: string) {
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) await chmod(join(entry.parentPath, entry.name), 0o755).catch(() => {});
  }
  await chmod(dir, 0o755).catch(() => {});
}

async function populate(root: string, files: Record<string, string>) {
  for (const [name, body] of Object.entries(files)) {
    await mkdir(join(root, name, '..'), { recursive: true });
    await writeFile(join(root, name), body, { mode: 0o444 });
  }
}

async function lockDown(root: string) {
  for (const name of ['watches', 'continuity', '.']) await chmod(join(root, name), 0o555).catch(() => {});
}

function rpc() {
  let handler!: () => Promise<Snapshot>;
  contribute({ handle: (rpc: unknown, fn: typeof handler) => { if (rpc === recent) handler = fn; } } as unknown as PluginServerContext);
  return () => handler();
}

async function fingerprint(root: string) {
  return Promise.all((await readdir(root, { recursive: true })).sort().map(async name => {
    const info = await stat(join(root, name));
    return [name, info.mode, info.mtimeMs, info.isFile() ? createHash('sha256').update(await readFile(join(root, name))).digest('hex') : null];
  }));
}

const reads = ['open', 'readFile', 'readdir', 'lstat', 'stat', 'realpath', 'readlink', 'opendir', 'access'] as const;
const writes = ['writeFile', 'appendFile', 'rename', 'unlink', 'rm', 'rmdir', 'mkdir', 'mkdtemp', 'copyFile', 'cp', 'truncate', 'chmod', 'chown', 'utimes', 'symlink', 'link'] as const;
const spawns = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;

async function observed<T>(run: () => Promise<T>) {
  const touched: string[] = [];
  const mutated: string[] = [];
  const started: string[] = [];
  const restore: Array<() => void> = [];
  const wrap = (owner: Record<string, unknown>, name: string, record: (args: unknown[]) => void) => {
    const original = owner[name] as (...args: unknown[]) => unknown;
    owner[name] = function (...args: unknown[]) { record(args); return original.apply(this, args); };
    restore.push(() => { owner[name] = original; });
  };
  const path = (args: unknown[]) => String(args[0]);
  for (const name of reads) wrap(fs as never, name, args => touched.push(path(args)));
  for (const name of writes) wrap(fs as never, name, args => mutated.push(path(args)));
  for (const name of spawns) wrap(childProcess as never, name, args => started.push(path(args)));
  syncBuiltinESMExports();
  try {
    return { value: await run(), touched, mutated, started };
  } finally {
    for (const undo of restore) undo();
    syncBuiltinESMExports();
  }
}

// The fixed root is the installer's HOME-relative state path; XDG is ignored.
test('fixed root: HOME-relative state is read and an unrelated XDG_STATE_HOME copy is ignored', async t => {
  const { home, root } = await sandbox(t);
  await populate(root, inputs);
  await populate(join(home, 'unrelated-xdg-state', 'delegated-engineering', 'watcher'), {
    'alerts.log': '2026-01-01T00:00:01Z xdg-decoy\n',
  });
  const result = await rpc()();
  assert.equal(result.source, 'fixed');
  assert.deepEqual(result.events.map(event => event.message), ['fixed-only', 'synthetic notice']);
});

// A marked fixture takes precedence over a populated fixed root.
test('precedence: a valid marked fixture wins over a populated fixed root', async t => {
  const { home, root } = await sandbox(t);
  await populate(root, inputs);
  const fixture = join(home, 'fixture');
  await mkdir(fixture);
  await writeFile(join(fixture, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(fixture, 'alerts.log'), '2026-01-01T00:00:01Z fixture-only\n');
  process.env.WATCHER_PREVIEW_FIXTURES = fixture;
  const result = await rpc()();
  assert.equal(result.source, 'fixture');
  assert.deepEqual(result.events.map(event => event.message), ['fixture-only']);
});

// An invalid marker fails closed and never falls through to the fixed root.
// Passes on the base commit too: the base already rejects an invalid marker.
test('precedence: an invalid fixture marker fails closed even when the fixed root is populated', async t => {
  const { home, root } = await sandbox(t);
  await populate(root, inputs);
  const fixture = join(home, 'fixture');
  await mkdir(fixture);
  await writeFile(join(fixture, '.watcher-preview'), 'wrong\n');
  process.env.WATCHER_PREVIEW_FIXTURES = fixture;
  await assert.rejects(rpc()(), { message: 'Watcher preview requires a synthetic fixture directory' });
});

// An absent fixed root reports the expected path and creates nothing.
test('not found: an absent fixed root answers not-found with the expected path and creates no directory', async t => {
  const { home } = await sandbox(t);
  const result = await rpc()();
  assert.deepEqual(result, { source: 'not-found', expectedPath: EXPECTED_PATH, events: [], catalog: [], incomplete: false });
  assert.deepEqual(await readdir(home), []);
});

// The five allowlisted inputs project; the tree's names, modes, mtimes and bytes do not change.
test('read-only: five inputs project from a chmod read-only tree with the tree unchanged', async t => {
  const { root } = await sandbox(t);
  await populate(root, { ...inputs, ...forbidden });
  await lockDown(root);
  const before = await fingerprint(root);
  const { value, mutated, started } = await observed(rpc());
  assert.equal(value.source, 'fixed');
  assert.equal(value.events[0]?.message, 'fixed-only');
  assert.equal(value.events[1]?.message, 'synthetic notice');
  assert.equal(value.health?.state, 'complete');
  assert.equal(value.health?.gap?.minutes, 1);
  assert.deepEqual(await fingerprint(root), before);
  assert.deepEqual(mutated, []);
  assert.deepEqual(started, []);
});

// Forbidden paths are never opened.
test('forbidden names: *.lock, continuity/, channel.json and tick.log are never opened', async t => {
  const { root } = await sandbox(t);
  await populate(root, { ...inputs, ...forbidden });
  const { touched } = await observed(rpc());
  const resolved = await realpath(root);
  const underRoot = touched.filter(path => path === resolved || path.startsWith(resolved + sep));
  assert.ok(underRoot.some(path => path.endsWith('alerts.log')), 'the instrumentation saw the reader');
  for (const path of underRoot) assert.doesNotMatch(path, /(channel\.json|tick\.log|\.lock$|continuity)/u, path);
});

// A linked input is not followed to its target.
test('links: a symlinked alerts.log is not followed to its target', async t => {
  const { home, root } = await sandbox(t);
  await populate(root, inputs);
  const decoy = join(home, 'decoy-alerts.log');
  await writeFile(decoy, '2026-01-01T00:00:01Z decoy-target\n');
  await rm(join(root, 'alerts.log'));
  await symlink(decoy, join(root, 'alerts.log'));
  const result = await rpc()();
  assert.equal(result.events.some(event => event.message === 'decoy-target'), false);
});

// A linked watches directory is rejected and its per-watch record is not followed.
test('links: a symlinked watches directory is rejected and its per-watch record is not followed', async t => {
  const { home, root } = await sandbox(t);
  await populate(root, inputs);
  const decoy = join(home, 'decoy-watches');
  await mkdir(decoy);
  await writeFile(join(decoy, `${WATCH}.json`), inputs[`watches/${WATCH}.json`]);
  await rm(join(root, 'watches'), { recursive: true });
  await symlink(decoy, join(root, 'watches'));
  const result = await rpc()();
  assert.equal(result.events.find(event => event.message === 'fixed-only')?.subject, null);
});
