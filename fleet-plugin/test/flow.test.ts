import assert from 'node:assert/strict';
import test from 'node:test';
import { outputSummary } from '../client/flow-summary.ts';

const lines = (...args: Parameters<typeof outputSummary>) => outputSummary(...args).map(({ label, clauses }) =>
  label + ' ' + clauses.map(({ count, text }) => (count ?? '') + text).join(' · '));

test('folded output describes missing records without numeric units', () => {
  assert.deepEqual(lines({ issues: null, prs: null }, '沒有紀錄'), [
    '進 近 14 天的 issue 沒有紀錄', '做 開著的 PR 沒有紀錄', '出 今天的合併沒有紀錄 · 今天的發版沒有紀錄',
  ]);
});

test('folded output names each unread metric and still shows a known zero', () => {
  assert.deepEqual(lines({ issues: null, prs: null, merges: 0 }, '未讀取'), [
    '進 近 14 天的 issue 未讀取', '做 開著的 PR 未讀取', '出 0 個合併（今天） · 今天的發版未讀取',
  ]);
});
