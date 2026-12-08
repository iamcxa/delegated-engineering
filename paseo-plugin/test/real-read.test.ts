import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { RpcOutput } from '@getpaseo/plugin';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { FIXED_STATE, resolveSource } from '../server/state-root.ts';
import { recent } from '../shared/recent.ts';

type Snapshot = RpcOutput<typeof recent>;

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

async function synthetic(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'watcher-real-read-'));
  const root = join(home, FIXED_STATE);
  const previous = { HOME: process.env.HOME, XDG: process.env.XDG_STATE_HOME, FIXTURES: process.env.WATCHER_PREVIEW_FIXTURES };
  process.env.HOME = home;
  process.env.XDG_STATE_HOME = join(home, 'unrelated-xdg-state');
  delete process.env.WATCHER_PREVIEW_FIXTURES;
  t.after(async () => {
    for (const [key, value] of [['HOME', previous.HOME], ['XDG_STATE_HOME', previous.XDG], ['WATCHER_PREVIEW_FIXTURES', previous.FIXTURES]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    for (const path of await readdir(home, { recursive: true, withFileTypes: true })) {
      if (path.isDirectory()) await chmod(join(path.parentPath, path.name), 0o755).catch(() => {});
    }
    await rm(home, { recursive: true, force: true });
  });
  return { home, root };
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

test('resolver: HOME-relative fixed root, XDG ignored, absent state reported with its expected path', async t => {
  const { home, root } = await synthetic(t);
  assert.equal(FIXED_STATE, '.local/state/delegated-engineering/watcher');
  assert.deepEqual(await resolveSource(undefined), { kind: 'not-found', expectedPath: '~/.local/state/delegated-engineering/watcher' });
  await populate(root, inputs);
  const other = join(home, 'unrelated-xdg-state', 'delegated-engineering', 'watcher');
  await populate(other, { 'alerts.log': '2026-01-01T00:00:01Z other\n' });
  const source = await resolveSource(undefined);
  assert.equal(source.kind, 'fixed');
  assert.equal(source.kind === 'fixed' && source.directory, await (await import('node:fs/promises')).realpath(root));
});

test('resolver: a symlinked fixed root is followed, a non-directory is a read failure, not "not found"', async t => {
  const { home, root } = await synthetic(t);
  const real = join(home, 'real-state');
  await populate(real, inputs);
  await mkdir(join(root, '..'), { recursive: true });
  await symlink(real, root);
  const source = await resolveSource(undefined);
  assert.equal(source.kind, 'fixed');
  const result = await rpc()();
  assert.equal(result.source, 'fixed');
  assert.equal(result.events[0]?.message, 'fixed-only');

  await rm(root);
  await writeFile(root, 'not a directory');
  await assert.rejects(resolveSource(undefined), { message: 'Watcher state path is not a directory' });
});

test('precedence: a marked fixture beats the fixed root and an invalid marker never falls through to it', async t => {
  const { home, root } = await synthetic(t);
  await populate(root, inputs);
  const fixture = join(home, 'fixture');
  await mkdir(fixture);
  await writeFile(join(fixture, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(fixture, 'alerts.log'), '2026-01-01T00:00:01Z fixture-only\n');
  process.env.WATCHER_PREVIEW_FIXTURES = fixture;
  const read = rpc();
  const winner = await read();
  assert.equal(winner.source, 'fixture');
  assert.deepEqual(winner.events.map(event => event.message), ['fixture-only']);
  await rm(join(fixture, '.watcher-preview'));
  await assert.rejects(read(), { code: 'ENOENT' });
  await writeFile(join(fixture, '.watcher-preview'), 'wrong\n');
  await assert.rejects(read(), { message: 'Watcher preview requires a synthetic fixture directory' });
  process.env.WATCHER_PREVIEW_FIXTURES = 'relative/fixture';
  await assert.rejects(read(), { message: 'Watcher preview requires a synthetic fixture directory' });
});

test('not found: the RPC answers with the expected path and creates nothing', async t => {
  const { home } = await synthetic(t);
  const result = await rpc()();
  assert.deepEqual(result, { source: 'not-found', expectedPath: '~/.local/state/delegated-engineering/watcher', events: [], catalog: [], incomplete: false });
  assert.deepEqual(await readdir(home), []);
});

test('read-only: five inputs project from a chmod read-only tree; names, modes, mtimes and bytes are unchanged; forbidden paths are never opened', async t => {
  const { root } = await synthetic(t);
  await populate(root, { ...inputs, ...forbidden });
  await lockDown(root);
  const before = await fingerprint(root);
  const read = rpc();
  const { value, touched, mutated, started } = await observed(read);
  assert.equal(value.source, 'fixed');
  assert.equal(value.events[0]?.subject?.id, 'preview-agent');
  assert.equal(value.events[0]?.message, 'fixed-only');
  assert.equal(value.events[1]?.message, 'synthetic notice');
  assert.equal(value.health?.state, 'complete');
  assert.equal(value.health?.gap?.minutes, 1);
  assert.deepEqual(await fingerprint(root), before);

  const real = (await import('node:fs/promises')).realpath;
  const resolved = await real(root);
  const underRoot = (paths: string[]) => paths.filter(path => path === resolved || path.startsWith(resolved + sep));
  const allowed = new Set([resolved, ...Object.keys(inputs).map(name => join(resolved, name)), join(resolved, 'watches')]);
  const opened = underRoot(touched);
  assert.ok(opened.some(path => path.endsWith('alerts.log')), 'the instrumentation saw the reader');
  assert.deepEqual(opened.filter(path => !allowed.has(path)), []);
  for (const path of opened) assert.ok(!/(channel\.json|tick\.log|\.lock|continuity)/u.test(path), path);
  assert.deepEqual(underRoot(mutated), []);
  assert.deepEqual(started, []);
});

test('links: a linked input and a linked watches directory are rejected, never followed', async t => {
  const { home, root } = await synthetic(t);
  await populate(root, { ...inputs, ...forbidden });
  const watchFile = join(root, 'watches', `${WATCH}.json`);
  await rm(watchFile);
  await symlink(join(root, 'channel.json'), watchFile);
  const read = rpc();
  assert.equal((await read()).events[0]?.subject, null);

  await rm(watchFile);
  await writeFile(watchFile, inputs[`watches/${WATCH}.json`]);
  assert.equal((await read()).events[0]?.subject?.id, 'preview-agent');
  const decoy = join(home, 'decoy-watches');
  await mkdir(decoy);
  await writeFile(join(decoy, `${WATCH}.json`), inputs[`watches/${WATCH}.json`]);
  await rm(join(root, 'watches'), { recursive: true });
  await symlink(decoy, join(root, 'watches'));
  assert.equal((await read()).events[0]?.subject, null);

  await rm(join(root, 'alerts.log'));
  await symlink(join(root, 'channel.json'), join(root, 'alerts.log'));
  const journalOnly = await read();
  assert.deepEqual(journalOnly.events.map(event => event.message), ['synthetic notice']);
  assert.equal(journalOnly.incomplete, true);
});
