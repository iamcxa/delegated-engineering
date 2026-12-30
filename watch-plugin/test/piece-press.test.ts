import { compiled, textReader } from './compiled.ts';
import { workOf, at } from './work-harness.ts';
import { sayIn } from '../client/work/words.ts';
import type { Registered } from '../shared/work.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PiecePress, changePiece } from '../server/piece-press.ts';
import { movePiece, WorkCommand } from '../server/work.ts';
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
  const unknown = await movePiece('de', 'shed', move, async () => ({
    exit: 1,
    stdout: '{}',
    stderr: 'read interrupted',
  }));
  assert.equal(unknown, '');
  assert.deepEqual({ ...process.env }, before);
  for (const bad of [{ act: 'pause' }, { id: '--help' }, { owner: '' }])
    assert.ok(!moveRequest.safeParse({ ...move, ...bad }).success);
});

test('a refusal uses the fresh place after the hold and never shows command text', async t => {
  const work = new WorkCommand(async () => ({ de: 'de' }));
  const data = workOf({});
  const base = { owner: move.owner, title: 'Paint', at: at(0), order: 1, legacy: false, place: 'doing' as const };
  const row: Registered = { ...base, id: move.id, place: 'next' };
  data.register = { pieces: [row, { ...base, id: 'P1' }, { ...base, id: 'P3' }], events: [], failed: [], cut: false };
  const refusal = 'Check another garden';
  t.mock.method(work, 'move', async () => ({ why: refusal }));
  const fresh = t.mock.method(work, 'fresh', async () => ({ ok: true, data }));
  const perform = changePiece(work, 'shed', {} as never, async () => assert.fail(), false);
  const current = { ...move, why: '' };
  const screen = { work: data, changes: { current }, say: sayIn(true) };
  const { Refusal } = (await compiled('piece-controls.tsx', {
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './parts.tsx': { useScreen: () => screen },
    './record-words.ts': await import('../client/work/record-words.ts'),
  })) as typeof import('../client/work/piece-controls.tsx');
  for (const [place, zh, en] of [
    ['done', 'P2 已經做完了，沒有改動', 'P2 is already done. Nothing changed.'],
    ['doing', 'P2 已經不在接下來，沒有改動', 'P2 is no longer up next. Nothing changed.'],
    ['next', 'P2 沒有改動，請再試一次', 'P2 was not changed. Try again.'],
  ] as const) {
    row.place = place;
    current.why = (await perform(move)) ?? '';
    screen.say = sayIn(true);
    assert.equal(textReader()(Refusal()).join(''), zh);
    screen.say = sayIn(false);
    assert.equal(textReader()(Refusal()).join(''), en);
  }
  assert.equal(fresh.mock.callCount(), 3);
  current.why = '';
  assert.ok(textReader()(Refusal()).join('').includes(screen.say('moveFailed')));
});
