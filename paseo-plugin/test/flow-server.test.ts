import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { byHand, installedAt, panelServer, pluginFolder, realDe, scratch, tree, walk } from './flow-harness.ts';

test('the walk by panel actions and the same commands by hand write the same page', async t => {
  const folder = await scratch(t);
  const [clicked, typed] = [join(folder, 'clicked'), join(folder, 'typed')];
  await mkdir(clicked);
  await mkdir(typed);
  await installedAt(t, folder, pluginFolder);
  const panel = panelServer(clicked);
  for (const action of walk) assert.equal((await panel.act(action)).exit, 0);
  for (const args of byHand) execFileSync(realDe, args, { cwd: typed });
  const page = join('docs', 'release', 'README.md');
  const compared = spawnSync('cmp', [join(clicked, page), join(typed, page)], { encoding: 'utf8' });
  assert.equal(compared.status, 0);
  assert.equal(compared.stdout + compared.stderr, '');
  assert.deepEqual(await panel.check('release'), { exit: 0, lines: [] });
});

test('each action runs one command in the project root and the server writes nothing itself', async t => {
  const folder = await scratch(t);
  const [project, plugin, log] = [
    join(folder, 'project'),
    join(folder, 'package', 'paseo-plugin'),
    join(folder, 'calls.log'),
  ];
  await mkdir(join(project, 'docs', 'kept'), { recursive: true });
  await writeFile(join(project, 'docs', 'kept', 'README.md'), 'A page that no action may touch.\n');
  await mkdir(join(folder, 'package', 'bin'), { recursive: true });
  await mkdir(plugin);
  await writeFile(join(plugin, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const de = join(folder, 'package', 'bin', 'de');
  await writeFile(
    de,
    [
      '#!/usr/bin/env python3',
      'import json, os, sys',
      `open(${JSON.stringify(log)}, "a").write(json.dumps({"cwd": os.getcwd(), "args": sys.argv[1:]}) + "\\n")`,
      '',
    ].join('\n'),
  );
  await chmod(de, 0o755);
  await writeFile(log, '');
  await installedAt(t, folder, plugin);
  const panel = panelServer(project);
  const before = await tree(project);
  const calls = async () =>
    (await readFile(log, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line) as { cwd: string; args: string[] });
  for (const [index, action] of walk.entries()) {
    await panel.act(action);
    const recorded = await calls();
    assert.equal(recorded.length, index + 1);
    assert.deepEqual(recorded[index], { cwd: project, args: byHand[index] });
  }
  assert.deepEqual(await tree(project), before);
});

test('with no de beside the plugin the screen is told what is missing and no action runs', async t => {
  const folder = await scratch(t);
  const [project, plugin] = [join(folder, 'project'), join(folder, 'package', 'paseo-plugin')];
  await mkdir(project);
  await mkdir(plugin, { recursive: true });
  await writeFile(join(plugin, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  await installedAt(t, folder, plugin);
  const panel = panelServer(project);
  const before = await tree(project);
  assert.deepEqual(await panel.read(), { state: 'no-tool', why: 'absent' });
  await assert.rejects(panel.act(walk[0]));
  await assert.rejects(panel.check('release'));
  assert.deepEqual(await tree(project), before);
});

test('a page counts as committed only once it is in the last commit', async t => {
  const folder = await scratch(t);
  await installedAt(t, folder, pluginFolder);
  const project = join(folder, 'project');
  await mkdir(project);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-C',
        project,
        '-c',
        'user.name=Demo',
        '-c',
        'user.email=demo@example.test',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { stdio: 'pipe' },
    );
  git('init', '-b', 'main');
  const panel = panelServer(project);
  assert.deepEqual(await panel.read(), {
    state: 'shown',
    project: 'project',
    workflows: [],
    unreadable: [],
    committed: [],
    digests: {},
  });
  await panel.act(walk[0]);
  const fresh = await panel.read();
  assert.ok(fresh.state === 'shown');
  assert.deepEqual([fresh.workflows.map(flow => flow.name), fresh.committed], [['release'], []]);
  assert.deepEqual(fresh.digests, {
    'docs/release/README.md': createHash('sha256')
      .update(await readFile(join(project, 'docs', 'release', 'README.md')))
      .digest('hex'),
  });
  git('add', '.');
  git('commit', '-m', 'Record demo page');
  const kept = await panel.read();
  assert.ok(kept.state === 'shown');
  assert.deepEqual(kept.committed, ['release']);
});

test('a workspace with no project folder is reported, not guessed', async t => {
  const folder = await scratch(t);
  await installedAt(t, folder, pluginFolder);
  assert.deepEqual(await panelServer(undefined).read(), { state: 'no-workspace' });
});
