import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backToChoices, endShortChoice } from '../src/choices.js';
import { addOperation, applyOperations } from '../src/draft.js';
import { commandLine, operationArgs } from '../src/operations.js';
import { readShown } from '../src/schema.js';

const names = ['scope', 'build', 'verify', 'done'];
const title = name => name;

test('every step is a choice; only earlier steps can be taken', () => {
  const at = index => backToChoices(names, index, title).filter(choice => choice.value);
  assert.deepEqual(at(0).map(choice => choice.disabled), [true, true, true, true]);
  assert.match(at(0)[0].reason, /第一步/);
  assert.deepEqual(at(2).map(choice => choice.disabled ?? false), [false, false, true, true]);
  assert.equal(at(2)[2].reason, '不能回到自己，只能回到前面的步驟');
  assert.equal(at(2)[3].reason, '只能回到前面的步驟');
  assert.equal(backToChoices(names, 2, title)[0].value, '');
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

test('a later edit of the same slot replaces the earlier one', () => {
  const t = { workflow: 'dev', stage: 'verify' };
  let ops = addOperation([], { kind: 'back-to', ...t, to: 'scope' });
  ops = addOperation(ops, { kind: 'no-loop', ...t });
  ops = addOperation(ops, { kind: 'gate', ...t, on: true });
  assert.deepEqual(ops.map(op => op.kind), ['no-loop', 'gate']);
  const flow = { name: 'dev', stages: [{ name: 'verify', 'feedback-to': 'build', rounds: '2' }] };
  const after = applyOperations(flow, ops);
  assert.equal(after.stages[0]['feedback-to'], undefined);
  assert.equal(after.stages[0].gate, true);
  assert.equal(flow.stages[0]['feedback-to'], 'build');
});

test('the reader refuses data of another schema', () => {
  assert.throws(() => readShown('{"workflows": []}'), /schema/);
  assert.equal(readShown('{"schema": 1, "workflows": []}').workflows.length, 0);
});
