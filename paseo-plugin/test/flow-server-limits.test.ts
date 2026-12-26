import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { installedPluginFolder } from '../server/flow.ts';
import { de, installedAt, panelServer, pluginFolder, realDe, scratch, slowTool, toolAt } from './flow-harness.ts';

async function project(t: TestContext, prepare?: (root: string) => void) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  prepare?.(root);
  await installedAt(t, folder, pluginFolder);
  return { folder, root, real: panelServer(root) };
}
const pluginList = (entries: object[]) =>
  writeFile(process.env.PASEO_CLI!, `#!/bin/sh\ncat <<'LIST'\n${JSON.stringify(entries)}\nLIST\n`);
const lined = (root: string) => {
  de(root, 'add', 'release');
  de(root, 'stage', 'add', 'release', 'check');
  de(root, 'loop', 'release', 'check', '--back-to', 'start');
};

test('a plugin list that cannot be read, or holds no single copy, is reported by its kind', async t => {
  const { folder, real } = await project(t);
  const other = join(folder, 'other');
  await mkdir(other);
  await writeFile(join(other, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const torn = join(folder, 'torn');
  await mkdir(torn);
  await writeFile(join(torn, 'paseo-plugin.json'), '{');
  for (const [list, why] of [
    ['#!/bin/sh\nkill -TERM $$\n', 'list'],
    ['#!/bin/sh\necho not-json\n', 'list'],
    [[], 'copies'],
    [[other, pluginFolder], 'copies'],
    [[torn], 'unsure'],
    [[torn, other, pluginFolder], 'copies'],
  ] as const) {
    if (typeof list === 'string') await writeFile(process.env.PASEO_CLI!, list);
    else await pluginList(list.map(path => ({ path, enabled: true })));
    assert.deepEqual(await real.read(), { state: 'no-tool', why });
  }
});

test('a manifest that does not parse beside the one copy of this plugin is passed over', async t => {
  const { folder } = await project(t);
  const other = join(folder, 'other');
  await mkdir(other);
  await writeFile(join(other, 'paseo-plugin.json'), '{');
  await pluginList([
    { enabled: true, path: other },
    { enabled: true, path: pluginFolder },
  ]);
  assert.equal(await installedPluginFolder(), await installedPluginFolder(process.env.PASEO_CLI));
  assert.ok((await installedPluginFolder()).length > 0);
  await pluginList([{ enabled: true, path: other }]);
  await assert.rejects(installedPluginFolder());
});

test('a tool file that is there but cannot be run is told apart from one that is not there, or whose folder cannot be looked into', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await toolAt(t, folder, '', 0o644);
  const real = panelServer(root);
  const bin = join(folder, 'package', 'bin');
  assert.deepEqual(await real.read(), { state: 'no-tool', why: 'unusable' });
  await chmod(join(bin, 'de'), 0o755);
  await writeFile(join(bin, 'de'), `#!/bin/sh\nexec '${realDe}' "$@"\n`);
  assert.equal((await real.read()).state, 'shown');
  await rm(join(bin, 'de'));
  assert.deepEqual(await real.read(), { state: 'no-tool', why: 'absent' });
  await chmod(bin, 0);
  const closed = await real.read();
  await chmod(bin, 0o755);
  assert.deepEqual(closed, { state: 'no-tool', why: 'unusable' });
});

test('a refusal is told by its whole line and its action: a page that cannot be written, a page that cannot be read, and the rest', async t => {
  const { root, real } = await project(t, lined);
  const page = join(root, 'docs', 'release', 'README.md');
  const sound = await readFile(page, 'utf8');
  const rounds = { kind: 'rounds', workflow: 'release', stage: 'check', rounds: '3' } as const;
  await chmod(page, 0o444);
  assert.deepEqual(
    [await real.act(rounds), (await readFile(page, 'utf8')) === sound],
    [{ exit: 2, refusal: 'locked' }, true],
  );
  await chmod(page, 0o644);
  await writeFile(page, sound.replace('    - name: start', '    someone has no feedback-to'));
  assert.deepEqual(await real.act(rounds), { exit: 2, refusal: 'other' });
  await writeFile(page, sound.replace('### `check`', '### `checked`'));
  assert.deepEqual(await real.act(rounds), { exit: 2, refusal: 'other' });
  await writeFile(page, sound);
  assert.deepEqual(
    [
      await real.act({ kind: 'stage', workflow: 'release', stage: 'check' }),
      await real.act({ kind: 'back-to', workflow: 'release', stage: 'check', to: 'done' }),
      await real.act({ kind: 'tell', workflow: 'release', stage: 'start', text: 'x' }),
    ].map(answer => answer.refusal),
    ['taken', 'forward', 'no-line'],
  );
});

test('with docs closed to writing or to reading, a write is refused as locked and the listing is refused', async t => {
  const { root, real } = await project(t, lined);
  const docs = join(root, 'docs');
  try {
    await chmod(docs, 0o555);
    assert.deepEqual(await real.act({ kind: 'add', workflow: 'other' }), { exit: 2, refusal: 'locked' });
    await chmod(docs, 0);
    assert.deepEqual(
      [(await real.read()).state, await real.act({ kind: 'rounds', workflow: 'release', stage: 'check', rounds: '3' })],
      ['refused', { exit: 2, refusal: 'locked' }],
    );
  } finally {
    await chmod(docs, 0o755);
  }
});

test('a listing keeps only pages under docs, and a listing that was not obtained says only that', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  const away = join(folder, 'elsewhere', 'README.md');
  const listed = {
    workflows: [
      { name: 'release', path: away, stages: [], lines: [] },
      { name: 'dev', path: 'docs/dev/README.md', stages: [], lines: [] },
    ],
    unreadable: [
      { path: away, line: 'x' },
      { path: 'docs/../README.md', line: 'x' },
      { path: 'docs/learn/README.md', line: 'docs/learn/README.md:7: x' },
    ],
  };
  await toolAt(t, folder, `#!/bin/sh\ncase "$2" in show) cat <<'LIST'\n${JSON.stringify(listed)}\nLIST\n;; esac\n`);
  const real = panelServer(root);
  const read = await real.read();
  assert.ok(read.state === 'shown');
  assert.deepEqual(
    [read.workflows.map(flow => flow.path), read.unreadable],
    [['docs/dev/README.md'], [{ path: 'docs/learn/README.md', row: 7 }]],
  );
  await writeFile(join(folder, 'package', 'bin', 'de'), `#!/bin/sh\nPATH=/nonexistent exec '${realDe}' "$@"\n`);
  assert.deepEqual(await real.read(), { state: 'refused', project: 'project' });
});

test('a listing asked for while a write is running is taken after it', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lined(root);
  const calls = await slowTool(t, folder, 1);
  const real = panelServer(root);
  const writing = real.act({ kind: 'rounds', workflow: 'release', stage: 'check', rounds: '4' });
  const read = await real.read();
  assert.ok(read.state === 'shown');
  assert.equal(read.workflows[0].stages[1].rounds, '4');
  assert.deepEqual([(await writing).exit, (await calls()).length], [0, 1]);
});
