import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, symlink, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { editorSnapshot } from '../server/editor.ts';
test('one bad UTF-8 page and an unreadable file leave the other workflow readable', async t => {
  const project = await mkdtemp(join(tmpdir(), 'de-snapshot-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  for (const id of ['dev', 'broken', 'directory']) await mkdir(join(project, 'docs', id), { recursive: true });
  const original = await readFile(new URL('../../docs/dev/README.md', import.meta.url), 'utf8');
  await writeFile(join(project, 'docs/dev/README.md'), original);
  await writeFile(join(project, 'docs/broken/README.md'), Buffer.from([255]));
  await mkdir(join(project, 'docs/directory/README.md'));
  const snapshot = await editorSnapshot(project);
  assert.deepEqual(snapshot.pages, { 'docs/dev/README.md': original });
  assert.deepEqual(snapshot.unreadable, [
    { path: 'docs/broken/README.md', reason: 'encoding' },
    { path: 'docs/directory/README.md', reason: 'unreadable' },
  ]);
});

test('snapshot reserves names of non-workflow folders and symbolic links', async t => {
  const project = await mkdtemp(join(tmpdir(), 'de-snapshot-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const docs = join(project, 'docs');
  for (const id of ['empty', 'reference', 'linked', 'Guides']) await mkdir(join(docs, id), { recursive: true });
  await writeFile(join(docs, 'reference/README.md'), '# Reference');
  await symlink('reference', join(docs, 'alias'));
  await symlink('../absent', join(docs, 'linked/README.md'));
  const snapshot = await editorSnapshot(project);
  assert.deepEqual(snapshot.pages, {});
  assert.deepEqual(snapshot.skipped, ['alias', 'empty', 'guides', 'linked', 'reference']);
});
