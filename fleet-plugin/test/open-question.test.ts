import assert from 'node:assert/strict';
import test from 'node:test';
import { openQuestionPanel } from '../client/open-question.ts';

test('a registered Watch panel wins even without a question lookup', () => {
  const panels: string[] = [];
  openQuestionPanel({ open: ({ panelId }) => {
    panels.push(panelId);
    return { tabId: 'fixture', paneId: null };
  } });
  assert.deepEqual(panels, ['watch/work']);
});

test('an unavailable Watch panel falls back to Progress in Explorer', () => {
  const panels: string[] = [];
  openQuestionPanel({ open: ({ panelId }, options) => {
    panels.push(panelId);
    assert.equal(options?.placement?.type, 'explorer');
    if (panelId === 'watch/work') throw new Error('Watch panel is not registered');
    return { tabId: 'fixture', paneId: null };
  } });
  assert.deepEqual(panels, ['watch/work', 'progress/progress']);
});
