import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../..', import.meta.url));

test('build.mjs --check exits 1 on drift even when invoked via a symlinked path', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'de-build-sym-'));
  const realRepo = join(scratch, 'real');
  const linkRepo = join(scratch, 'link');
  cpSync(join(repo, 'workflow-core'), join(realRepo, 'workflow-core'), { recursive: true });
  cpSync(join(repo, 'paseo-plugin/shared'), join(realRepo, 'paseo-plugin', 'shared'), { recursive: true });
  symlinkSync(realRepo, linkRepo);

  const srcFile = join(realRepo, 'workflow-core', 'src', 'labels.js');
  writeFileSync(srcFile, readFileSync(srcFile, 'utf8') + '\n');

  const res = spawnSync('node', [join(linkRepo, 'workflow-core', 'build.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(res.status, 1, `expected exit 1 on drift via symlinked path, got ${res.status}`);
});
