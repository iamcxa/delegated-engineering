import assert from 'node:assert/strict';
import test from 'node:test';
import { groupTimeline, inTimeline, type FleetEvent } from '../shared/events.ts';
import { pendingQuestions } from '../server/progress.ts';

test('external events sort newest first and fold adjacent merges by repository and day', () => {
  const at = (day: number, hour: number) => new Date(2025, 5, day, hour).toISOString();
  const merge = (id: string, timestamp: string, repository = 'example/sample'): FleetEvent =>
    ({ id, kind: 'merge', at: timestamp, title: id, repository, project: 'Sample' });
  const first = merge('first', at(11, 10));
  const previous = merge('previous', at(10, 9));
  const second = merge('second', at(11, 9));
  const other = merge('other', at(11, 8), 'example/frame');
  assert.deepEqual(groupTimeline([second, previous, other, first]).map(group => group.map(row => row.id)),
    [['first', 'second'], ['other'], ['previous']]);
  assert.equal(inTimeline(previous.at, new Date(2025, 5, 12, 12)), false);
  assert.equal(inTimeline(first.at, new Date(2025, 5, 12, 12)), true);
});

test('internal events retain an asked and answered question after a run is closed', () => {
  const ws = 'workspace';
  const ts = new Date(2025, 5, 12, 10).toISOString();
  const records = [
    { type: 'run.start' },
    { type: 'question.ask', id: 'Q1', title: 'Pick a surface' },
    { type: 'question.answer', id: 'Q1' },
    { type: 'deliverable.add', id: 'D1', title: 'Sample sheet' },
    { type: 'run.finish', outcome: 'Sample ready' },
  ];
  const { pending, events } = pendingQuestions(records.map(item => JSON.stringify({ ws, ts, ...item })).join('\n'),
    new Set([ws]), new Date(2025, 5, 12, 12), 'sample');
  assert.equal(pending.size, 0);
  assert.deepEqual(events.map(event => [event.kind, event.title]), [
    ['ask', 'Pick a surface'], ['answer', 'Pick a surface'], ['deliverable', 'Sample sheet'], ['finished', 'Sample ready'],
  ]);
});
