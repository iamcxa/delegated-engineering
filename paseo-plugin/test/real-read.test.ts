import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { RpcOutput } from '@getpaseo/plugin';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { FIXED_STATE, resolveSource } from '../server/state-root.ts';
import { recent } from '../shared/recent.ts';
import { fleetTools } from './fleet-harness.ts';

type Snapshot = RpcOutput<typeof recent>;

const WATCH = 'w-abcdef';
const stamp = '2026-01-01T00:00:00Z';
const inputs: Record<string, string> = {
  'heartbeat.json': JSON.stringify({ finished: stamp, result: 'ok' }),
  'gap.json': JSON.stringify({ from: stamp, to: '2026-01-01T00:01:00Z', minutes: 1 }),
};
const forbidden: Record<string, string> = {
  'alerts.log': `2026-01-01T00:00:01Z ACK watch=${WATCH} must-not-be-read\n`,
  [`watches/${WATCH}.json`]: JSON.stringify({
    id: WATCH,
    status: 'active',
    created_at: stamp,
    target: 'preview-agent',
    host: 'local',
  }),
  [`watches/${WATCH}.lock`]: 'unused',
  'channel.json': JSON.stringify({
    id: WATCH,
    target: 'must-not-render',
    host: 'local',
    created_at: stamp,
    status: 'active',
  }),
  'tick.log': 'unused',
  'continuity/note.md': 'unused',
};

async function synthetic(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'watcher-real-read-'));
  const root = join(home, FIXED_STATE);
  const previous = {
    HOME: process.env.HOME,
    XDG: process.env.XDG_STATE_HOME,
    FIXTURES: process.env.WATCHER_PREVIEW_FIXTURES,
  };
  process.env.HOME = home;
  process.env.XDG_STATE_HOME = join(home, 'unrelated-xdg-state');
  delete process.env.WATCHER_PREVIEW_FIXTURES;
  await fleetTools(t);
  t.after(async () => {
    for (const [key, value] of [
      ['HOME', previous.HOME],
      ['XDG_STATE_HOME', previous.XDG],
      ['WATCHER_PREVIEW_FIXTURES', previous.FIXTURES],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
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
  contribute({
    handle: (rpc: unknown, fn: typeof handler) => {
      if (rpc === recent) handler = fn;
    },
  } as unknown as PluginServerContext);
  return () => handler();
}

async function fingerprint(root: string) {
  return Promise.all(
    (await readdir(root, { recursive: true })).sort().map(async name => {
      const info = await stat(join(root, name));
      return [
        name,
        info.mode,
        info.mtimeMs,
        info.isFile()
          ? createHash('sha256')
              .update(await readFile(join(root, name)))
              .digest('hex')
          : null,
      ];
    }),
  );
}

test('resolver: HOME-relative fixed root, XDG ignored, absent state reported with its expected path', async t => {
  const { home, root } = await synthetic(t);
  assert.equal(FIXED_STATE, '.local/state/delegated-engineering/watcher');
  assert.deepEqual(await resolveSource(undefined), {
    kind: 'not-found',
    expectedPath: '~/.local/state/delegated-engineering/watcher',
  });
  await populate(root, inputs);
  const other = join(home, 'unrelated-xdg-state', 'delegated-engineering', 'watcher');
  await populate(other, { 'heartbeat.json': JSON.stringify({ finished: stamp, result: 'unrelated' }) });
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
  assert.equal(result.health?.result, 'ok');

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
  await writeFile(join(fixture, 'heartbeat.json'), JSON.stringify({ finished: stamp, result: 'fixture-only' }));
  process.env.WATCHER_PREVIEW_FIXTURES = fixture;
  const read = rpc();
  const winner = await read();
  assert.equal(winner.source, 'fixture');
  assert.equal(winner.health?.result, 'fixture-only');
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
  assert.deepEqual(result, {
    source: 'not-found',
    expectedPath: '~/.local/state/delegated-engineering/watcher',
    catalog: [],
  });
  assert.deepEqual(await readdir(home), []);
});

test('read-only: the two health inputs are shown from a chmod read-only tree, and names, modes, mtimes and bytes are unchanged', async t => {
  const { root } = await synthetic(t);
  await populate(root, { ...inputs, ...forbidden });
  await lockDown(root);
  const before = await fingerprint(root);
  const value = await rpc()();
  assert.equal(value.source, 'fixed');
  assert.equal(value.health?.state, 'complete');
  assert.equal(value.health?.gap?.minutes, 1);
  assert.deepEqual(await fingerprint(root), before);
});

test('links: a linked heartbeat is rejected, never followed', async t => {
  const { root } = await synthetic(t);
  await populate(root, { ...inputs, ...forbidden });
  assert.equal((await rpc()()).health?.state, 'complete');
  await rm(join(root, 'heartbeat.json'));
  await symlink(join(root, 'channel.json'), join(root, 'heartbeat.json'));
  assert.equal((await rpc()()).health?.state, 'unreadable');
});
