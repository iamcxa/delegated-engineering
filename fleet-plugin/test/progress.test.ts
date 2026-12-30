import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingQuestions } from '../server/progress.ts';

test('only unanswered questions in the current unfinished run are open', () => {
  const rows = [
    { type: 'run.start' },
    { type: 'question.ask', ws: 'one', id: 'old' },
    { type: 'run.finish' },
    { type: 'question.ask', ws: 'one', id: 'late' },
    { type: 'run.start' },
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
  rows.push({ type: 'run.finish' });
  assert.equal(replay().pending.size, 0);
});

test('a damaged log reports an incomplete read', () => {
  assert.equal(pendingQuestions('{broken', new Set()).unread, true);
});
