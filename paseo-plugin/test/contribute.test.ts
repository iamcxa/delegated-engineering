import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import contribute from '../index.server.ts';
import { DiscussionCommand } from '../server/discussion.ts';
import { Membership } from '../server/membership.ts';
import { WorkCommand } from '../server/work.ts';
import { boxOf, draftAnswer, giveAnswer, holdFor, lookForAnswer } from '../shared/answer.ts';
import { followAsk, followLook } from '../shared/follow-up.ts';
import { setEnv } from './fleet-harness.ts';
import { question, workOf, workspace } from './work-harness.ts';

test('Paseo can activate the contribution and call its cleanup', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});

// The plugin with one waiting question and a home folder of its own. `gate`: what its reads wait for.
async function pluginAt(t: TestContext, gate?: Promise<void>) {
  const slow = { gate };
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const row = question();
  t.mock.method(Membership.prototype, 'projectRoots', async () => [{ root: row.folder, key: 'project' }]);
  t.mock.method(WorkCommand.prototype, 'boards', async () => {
    await slow.gate;
    return { ok: true, data: workOf({ questions: [row] }) };
  });
  t.mock.method(DiscussionCommand.prototype, 'read', async () => {
    await slow.gate;
    return { ok: false, why: 'not read' };
  });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  const cleanup = contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never);
  let sent = 0;
  const refresh = async () => {
    await slow.gate;
    return true;
  };
  const ref = () => ({ workspaceId: workspace, refresh, send: async () => sent++ });
  const call = async (rpc: unknown, input: object) => handlers.get(rpc)?.(input, { paseo: { agents: { ref } } });
  const said = 'As dark as you can';
  const give = (press?: string, words = said) =>
    call(giveAnswer, { workspaceId: workspace, key: row.key, asked: row.asked, answer: { words }, to: null, press });
  const follow = (press?: string, words = said) =>
    call(followAsk, { workspaceId: workspace, kind: 'question', key: boxOf(row), said: words, press });
  const look = (press: string) => [call(lookForAnswer, { press }), call(followLook, { workspaceId: workspace, press })];
  const sentLater = async () => {
    t.mock.timers.tick(holdFor);
    await new Promise(resolve => setImmediate(resolve));
    return sent;
  };
  return { home, cleanup, call, give, follow, look, sentLater, slow };
}

test('what he sent while the plugin was cleaned up is refused: nothing goes out and nothing is written', async t => {
  let open: () => void = () => {};
  const { home, cleanup, give, follow, sentLater } = await pluginAt(t, new Promise(resolve => (open = resolve)));
  const pending = [give(), follow()];
  cleanup();
  open();
  for (const one of pending) await assert.rejects(one);
  assert.deepEqual([await sentLater(), await readdir(home)], [0, []]);
});

test('a last write of the answers that fails leaves no follow-up to go out', async t => {
  const { home, cleanup, call, follow, sentLater } = await pluginAt(t);
  await follow();
  const block = join(home, '.local/state/delegated-engineering/pane/answers.json.new');
  await mkdir(block);
  await assert.rejects(call(draftAnswer, { box: 'k', text: 'half' }));
  assert.throws(() => cleanup());
  await rmdir(block);
  assert.equal(await sentLater(), 0);
});

test('a press that looked before the one of another pane went out does not go out after it', async t => {
  for (const kind of ['give', 'follow'] as const) {
    await t.test(kind, async t => {
      const { slow, sentLater, ...pane } = await pluginAt(t);
      const press = pane[kind];
      await press();
      assert.equal(await sentLater(), 1);
      // The agent's turn is over, and nothing came of it.
      t.mock.timers.tick(10_000);
      let open: () => void = () => {};
      slow.gate = new Promise(resolve => (open = resolve));
      const late = press('late', 'Late');
      await new Promise(resolve => setImmediate(resolve));
      slow.gate = undefined;
      const { refused } = (await press('newer', 'Newer')) as { refused: boolean };
      assert.deepEqual([refused, await sentLater()], [false, 2]);
      open();
      assert.equal(((await late) as { refused: boolean }).refused, true);
      assert.equal(await sentLater(), 2);
    });
  }
});

test('a press that looked while the one before was still held does not go out after it', async t => {
  let open: () => void = () => {};
  const { give, sentLater, slow } = await pluginAt(t);
  await give();
  slow.gate = new Promise(resolve => (open = resolve));
  const late = give('late', 'Late');
  await new Promise(resolve => setImmediate(resolve));
  slow.gate = undefined;
  assert.equal(await sentLater(), 1);
  open();
  assert.deepEqual([((await late) as { refused: boolean }).refused, await sentLater()], [true, 1]);
});

test('a press he was told did not arrive is refused when it comes in after that; one that is here is found', async t => {
  let open: () => void = () => {};
  const { give, follow, look, sentLater, slow } = await pluginAt(t, new Promise(resolve => (open = resolve)));
  const refusals = async (calls: Promise<unknown>[]) =>
    (await Promise.all(calls)).map(answer => (answer as { refused: boolean }).refused);
  const late = [give('one'), follow('one')];
  assert.deepEqual(await refusals(look('one')), [true, true]);
  open();
  assert.deepEqual([await refusals(late), await sentLater()], [[true, true], 0]);
  slow.gate = undefined;
  assert.deepEqual(await refusals([give('two'), follow('two')]), [false, false]);
  assert.deepEqual([await refusals(look('two')), await sentLater()], [[false, false], 2]);
});
