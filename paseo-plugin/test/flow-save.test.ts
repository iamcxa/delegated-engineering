import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { FlowTool } from '../server/flow.ts';
import { byHand, de, installedAt, panelServer, pluginFolder, scratch, walk } from './flow-harness.ts';

const page = 'docs/release/README.md';
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
async function setup(t: Parameters<typeof scratch>[0]) {
  const folder = await scratch(t);
  await installedAt(t, folder, pluginFolder);
  const root = join(folder, 'project');
  await mkdir(root);
  de(root, 'add', 'release');
  return { root, tool: new FlowTool(), original: await readFile(join(root, page)) };
}

test('a draft gives the bytes of the same commands run separately', async t => {
  const { root, tool, original } = await setup(t);
  const other = join(root, '..', 'other');
  await mkdir(other);
  de(other, 'add', 'release');
  const result = await panelServer(root).save(walk.slice(1), { [page]: hash(original) });
  assert.equal(result.state, 'saved');
  for (const args of byHand.slice(1)) de(other, ...args.slice(1));
  assert.deepEqual(await readFile(join(root, page)), await readFile(join(other, page)));
});

test('a changed page is returned and no page is written', async t => {
  const { root, tool, original } = await setup(t);
  const changed = Buffer.concat([original, Buffer.from('\nchanged\n')]);
  await writeFile(join(root, page), changed);
  assert.deepEqual(await tool.save(root, walk.slice(1, 2), { [page]: hash(original) }), {
    state: 'refused-changed',
    pages: [{ path: page, text: changed.toString() }],
  });
  assert.deepEqual(await readFile(join(root, page)), changed);
});

test('the third refusal restores all pages and identifies the change', async t => {
  const { root, tool, original } = await setup(t);
  de(root, 'add', 'review');
  const review = 'docs/review/README.md';
  const beforeReview = await readFile(join(root, review));
  const changes = [
    { kind: 'stage' as const, workflow: 'release', stage: 'check' },
    { kind: 'stage' as const, workflow: 'review', stage: 'check' },
    { kind: 'stage' as const, workflow: 'release', stage: 'check' },
  ];
  assert.deepEqual(await tool.save(root, changes, { [page]: hash(original), [review]: hash(beforeReview) }), {
    state: 'refused-problem',
    index: 2,
    refusal: 'taken',
  });
  assert.deepEqual(await readFile(join(root, page)), original);
  assert.deepEqual(await readFile(join(root, review)), beforeReview);
});

test('input output and hand-off changes run through the commands', async t => {
  const { root, tool, original } = await setup(t);
  const result = await tool.save(
    root,
    [
      {
        kind: 'io',
        workflow: 'release',
        carries: ['title'],
        from: ['person'],
        results: ['done'],
        handsBack: 'a report',
      },
      { kind: 'call', workflow: 'release', stage: 'start', to: 'review', wait: true, on: ['done=next'] },
    ],
    { [page]: hash(original) },
  );
  assert.equal(result.state, 'saved');
  const other = join(root, '..', 'other');
  await mkdir(other);
  de(other, 'add', 'release');
  de(other, 'io', 'release', '--carries', 'title', '--from', 'person', '--results', 'done', '--hands-back', 'a report');
  de(other, 'call', 'release', 'start', '--to', 'review', '--wait', '--on', 'done=next');
  assert.deepEqual(await readFile(join(root, page)), await readFile(join(other, page)));
  assert.notDeepEqual(await readFile(join(root, page)), original);
});

test('card-state warnings do not appear among flow problems', async t => {
  const { root, tool, original } = await setup(t);
  const bin = join(root, '..', 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'spacedock'), '#!/bin/sh\necho card-state-warning\nexit 1\n');
  await chmod(join(bin, 'spacedock'), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${bin}:${before}`;
  t.after(() => {
    process.env.PATH = before;
  });
  assert.ok((await tool.check(root, 'release')).lines.some(line => line.includes('card-state-warning')));
  const result = await tool.save(root, walk.slice(1, 2), { [page]: hash(original) });
  assert.equal(result.state, 'saved');
  if (result.state === 'saved')
    assert.ok(result.problems.every(p => p.lines.every(line => !line.includes('card-state-warning'))));
});
