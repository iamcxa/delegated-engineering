import assert from 'node:assert/strict';
import test from 'node:test';
import { openQuestionPanel } from '../client/open-question.ts';

test('a registered Watch panel wins even without a question lookup', () => {
  const panels: string[] = [];
  assert.equal(openQuestionPanel({ open: ({ panelId }) => {
    panels.push(panelId);
    return { tabId: 'fixture', paneId: null };
  } }), true);
  assert.deepEqual(panels, ['watch/work']);
});

test('only the unregistered Watch error marks Watch as missing', () => {
  assert.equal(openQuestionPanel({ open: () => {
    throw new Error('Panel "watch/work" is not registered');
  } }), false);
});

test('other errors from opening Watch surface without opening Progress', () => {
  const panels: string[] = [];
  const failure = new Error('Watch panel is not registered');
  assert.throws(() => openQuestionPanel({ open: ({ panelId }, options) => {
    panels.push(panelId);
    assert.equal(options?.placement?.type, 'explorer');
    throw failure;
  } }), error => error === failure);
  assert.deepEqual(panels, ['watch/work']);
});
