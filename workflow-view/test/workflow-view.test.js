import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerChoices, backToChoices, endShortChoice, firstStepNote } from '../../paseo-plugin/shared/workflow-view/choices.js';
import { commandLine, operationArgs } from '../../paseo-plugin/shared/workflow-view/operations.ts';
import { readShown } from '../src/schema.js';

const names = ['scope', 'build', 'verify', 'done'];
const title = name => name;

test('every step is a choice with its own reason; only earlier steps can be taken', () => {
  const at = index => backToChoices(names, index, title).filter(choice => choice.value);
  assert.deepEqual(at(0).map(choice => choice.reason), ['就是這一步', '只能回到前面的步驟', '只能回到前面的步驟', '只能回到前面的步驟']);
  assert.deepEqual(at(2).map(choice => choice.disabled ?? false), [false, false, true, true]);
  assert.equal(at(2)[2].reason, '就是這一步');
  assert.equal(at(2)[3].reason, '只能回到前面的步驟');
  assert.equal(backToChoices(names, 2, title)[0].value, '');
  assert.equal(firstStepNote(0), '這是第一步，前面沒有步驟可以回');
  assert.equal(firstStepNote(1), undefined);
});

test('a waited-for result may go on or return to an earlier step, and every step is listed', () => {
  const menu = answerChoices(names, 2, title, '往下：結束');
  assert.deepEqual(menu.map(choice => choice.value), ['next', ...names]);
  assert.deepEqual(menu.map(choice => choice.disabled ?? false), [false, false, false, true, true]);
});

test('the end-short choice appears only when the page states bad exits, and cannot be taken', () => {
  assert.equal(endShortChoice(undefined, 'verify'), undefined);
  assert.equal(endShortChoice({ bad: [] }, 'verify'), undefined);
  const end = { bad: [{ when: '兩輪還不過', at: 'verify' }] };
  assert.match(endShortChoice(end, 'verify').reason, /兩輪還不過/);
  assert.equal(endShortChoice(end, 'build').disabled, true);
});

test('an operation is one de flow command', () => {
  assert.deepEqual(operationArgs({ kind: 'back-to', workflow: 'dev', stage: 'verify', to: 'build' }), ['flow', 'loop', 'dev', 'verify', '--back-to', 'build']);
  assert.equal(commandLine({ kind: 'describe', workflow: 'dev', stage: 'build', text: "it's a test" }), `de flow set dev build --description 'it'\\''s a test'`);
  assert.equal(commandLine({ kind: 'gate', workflow: 'dev', stage: 'build', on: false }), 'de flow set dev build --no-gate');
});

test('the reader refuses data of another schema', () => {
  assert.throws(() => readShown('{"workflows": []}'), /schema/);
  assert.equal(readShown('{"schema": 1, "workflows": []}').workflows.length, 0);
});

test('the committed bundle was built from the sources that are here', async () => {
  const { sourceHash } = await import('../build.mjs');
  const { readFileSync } = await import('node:fs');
  const recorded = readFileSync(new URL('../dist/viewer.sources.sha256', import.meta.url), 'utf8').trim();
  assert.equal(sourceHash(), recorded, 'run: DE_VIEW_DEPS=<folder> node workflow-view/build.mjs');
});
