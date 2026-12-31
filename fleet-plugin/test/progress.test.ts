import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answerSummary, pendingQuestions, readProgress } from '../server/progress.ts';

test('only unanswered questions in the current unfinished run are open', () => {
  const rows = [
    { type: 'run.start', ws: 'one' },
    { type: 'question.ask', ws: 'one', id: 'old' },
    { type: 'run.finish', ws: 'one' },
    { type: 'question.ask', ws: 'one', id: 'late' },
    { type: 'run.start', ws: 'one' },
    { type: 'question.ask', ws: 'one', id: 'kept', title: 'Pick a finish' },
    { type: 'question.ask', ws: 'one', id: 'answered' },
    { type: 'question.answer', ws: 'one', id: 'answered' },
    { type: 'question.ask', ws: 'one', id: 'removed' },
    { type: 'question.remove', ws: 'one', id: 'removed' },
    { type: 'question.ask', ws: 'archived', id: 'elsewhere' },
  ];
  const replay = () => pendingQuestions(rows.map(row => JSON.stringify(row)).join('\n'), new Set(['one']));
  assert.deepEqual([...replay().pending.get('one')!.keys()], ['kept']);
  assert.equal(replay().pending.has('archived'), false);
  rows.push({ type: 'run.finish', ws: 'one' });
  assert.equal(replay().pending.size, 0);
});

test('a damaged log reports an incomplete read', () => {
  assert.equal(pendingQuestions('{broken', new Set()).unread, true);
});

test('two workspaces sharing a log can reuse question IDs and start or finish independently', () => {
  const rows = [
    { type: 'run.start', ws: 'one' },
    { type: 'question.ask', ws: 'one', id: 'Q1', title: 'Choose the shape' },
    { type: 'run.start', ws: 'two' },
    { type: 'question.ask', ws: 'two', id: 'Q1', title: 'Choose the size' },
    { type: 'question.answer', ws: 'one', id: 'Q1' },
    { type: 'question.ask', ws: 'one', id: 'Q2', title: 'Choose the finish' },
    { type: 'run.finish', ws: 'two' },
    { type: 'run.finish' },
  ];
  const replay = () => pendingQuestions(rows.map(row => JSON.stringify(row)).join('\n'), new Set(['one', 'two'])).pending;
  assert.equal(replay().get('one')?.get('Q2')?.title, 'Choose the finish');
  assert.equal(replay().has('two'), false);
  rows.splice(4, 1);
  assert.equal(replay().get('one')?.get('Q1')?.title, 'Choose the shape');
  rows.splice(5, 1);
  assert.equal(replay().get('two')?.get('Q1')?.title, 'Choose the size');
});

test('an empty Progress folder is readable, but a bad log path is unread', async t => {
  const root = await mkdtemp(join(tmpdir(), 'fleet-progress-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(root, 'empty');
  await mkdir(workspace);
  assert.equal((await readProgress(new Set(), root)).unread, false);
  await mkdir(join(workspace, 'progress.jsonl'));
  assert.equal((await readProgress(new Set(), root)).unread, true);
});

test('answer duration uses the matched ask, with one sample per answered question', () => {
  const rows = [
    { type: 'question.ask', ws: 'one', id: 'Q1', ts: '2025-01-01T00:00:00Z' },
    { type: 'question.answer', ws: 'other', id: 'Q1', ts: '2025-01-01T00:01:00Z' },
    { type: 'question.answer', ws: 'one', id: 'Q1', ts: '2025-01-01T00:02:00Z' },
    { type: 'question.answer', ws: 'one', id: 'Q1', ts: '2025-01-01T00:03:00Z' },
  ];
  const { answerTimes } = pendingQuestions(rows.map(row => JSON.stringify(row)).join('\n'), new Set(['one']));
  assert.deepEqual(answerTimes, [120_000]);
  assert.deepEqual(answerSummary([120_000, 60_000]), { total: 2, median: 90_000, p90: 120_000 });
});
