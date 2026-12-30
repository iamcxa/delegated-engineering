import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { answerChoices, backToChoices } from '../src/choices.js';
import { readShown } from '../browser/schema.js';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const de = join(repository, 'bin', 'de');
const shown = JSON.parse(spawnSync(de, ['flow', 'show', '--json', 'dev'], { cwd: repository, encoding: 'utf8' }).stdout);

test('the menu enables exactly the back-to targets `de flow loop` accepts', t => {
  const names = shown.workflows[0].stages.map(stage => stage.name);
  for (const [index, stage] of names.entries()) {
    for (const choice of backToChoices(names, index, name => name).filter(item => item.value)) {
      const root = mkdtempSync(join(tmpdir(), 'wv-agree-'));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      cpSync(join(repository, 'docs', 'dev'), join(root, 'docs', 'dev'), { recursive: true });
      const ran = spawnSync(de, ['flow', 'loop', 'dev', stage, '--back-to', choice.value, root], { cwd: root, encoding: 'utf8' });
      assert.equal(ran.status === 0, !choice.disabled, `${stage} -> ${choice.value}: exit ${ran.status} ${ran.stderr}`);
    }
  }
});

test('the viewer reads what the CLI prints', () => {
  assert.equal(readShown(JSON.stringify(shown)).workflows[0].name, 'dev');
});

test('the result-answer menu enables exactly the --on targets `de flow call` accepts', t => {
  const dev = shown.workflows[0];
  const names = dev.stages.map(stage => stage.name);
  const waiting = names.indexOf('review');
  for (const choice of answerChoices(names, waiting, name => name, 'next').filter(item => item.value !== 'next')) {
    const root = mkdtempSync(join(tmpdir(), 'wv-agree-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    cpSync(join(repository, 'docs', 'dev'), join(root, 'docs', 'dev'), { recursive: true });
    const ran = spawnSync(de, ['flow', 'call', 'dev', 'review', '--to', 'review', '--wait', '--on', `PASSED=${choice.value}`, root], { cwd: root, encoding: 'utf8' });
    assert.equal(ran.status === 0, !choice.disabled, `review PASSED -> ${choice.value}: exit ${ran.status} ${ran.stderr}`);
  }
});
