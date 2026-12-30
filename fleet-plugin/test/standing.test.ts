import assert from 'node:assert/strict';
import test from 'node:test';
import { isHis, permissionIsHis, standingOf } from '../shared/standing.ts';

// Watch's direct-versus-worker boundary from test/parent-stops.test.ts at be919b7c.
test('direct permission stops appear immediately and workers by minute thirteen', () => {
  const since = '2025-01-01T00:00:00.000Z';
  const start = Date.parse(since);
  const group = [
    { id: 'direct', parent: undefined },
    { id: 'worker', parent: 'parent' },
  ];
  const visible = (elapsed: number) => group
    .filter(({ parent }) => permissionIsHis(parent, since, start + elapsed))
    .map(({ id }) => id);
  assert.deepEqual(visible(0), ['direct']);
  assert.deepEqual(visible(13 * 60_000 - 1), ['direct']);
  assert.deepEqual(visible(13 * 60_000), ['direct', 'worker']);
  assert.equal(permissionIsHis('parent', null, start), false);
});

// Watch's slow-start cases from test/question-rows.test.ts at be919b7c.
// Fleet uses the resulting reach states, without Watch's send/settling logic.
test('a question in flight stays with the agent until it comes back', () => {
  for (const [reach, his] of [['asking', false], ['asking', false], ['back', true]] as const) {
    assert.equal(isHis(standingOf({ waits: true }, { reach })), his);
  }
});
