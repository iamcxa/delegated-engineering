import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PiecePress } from '../server/piece-press.ts';
import { movePiece } from '../server/work.ts';
import { moveRequest } from '../shared/work.ts';

const refusal = 'No room';
const move = { id: 'P2', owner: 'painter', act: 'first' as const, workspaceId: 'shed' };
test('a piece press can be withdrawn for five seconds and sends at most once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const pending = new PiecePress();
  let count = 0;
  const perform = async () => {
    count++;
    return refusal;
  };
  pending.start(move, perform);
  t.mock.timers.tick(4999);
  assert.equal(count, 0);
  pending.undo();
  t.mock.timers.tick(1);
  assert.equal(count, 0);
  pending.start(move, perform);
  pending.start(move, perform);
  t.mock.timers.tick(5000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(count, 1);
  assert.equal(pending.read()?.why, refusal);
});
test('only first and request use the list owner and person marker for that single command', async () => {
  const before = { ...process.env };
  for (const act of ['first', 'request'] as const) {
    const why = await movePiece('de', 'shed', { ...move, act }, async (file, args, cwd, env) => {
      assert.deepEqual([file, args, cwd], ['de', ['piece', act, 'P2', '--json'], 'shed']);
      assert.equal(env?.PASEO_AGENT_ID, 'painter');
      assert.equal(env?.DE_WATCH_ACT, 'person');
      return { exit: 1, stdout: JSON.stringify({ error: refusal }), stderr: '' };
    });
    assert.equal(why, refusal);
  }
  assert.deepEqual({ ...process.env }, before);
  for (const bad of [{ act: 'pause' }, { id: '--help' }, { owner: '' }])
    assert.ok(!moveRequest.safeParse({ ...move, ...bad }).success);
});
