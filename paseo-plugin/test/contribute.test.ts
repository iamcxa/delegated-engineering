import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import contribute from '../index.server.ts';
import { holdFor } from '../server/answers.ts';
import { DiscussionCommand } from '../server/discussion.ts';
import { Membership } from '../server/membership.ts';
import { WorkCommand } from '../server/work.ts';
import { boxOf, draftAnswer, giveAnswer } from '../shared/answer.ts';
import { followAsk } from '../shared/follow-up.ts';
import { setEnv } from './fleet-harness.ts';
import { question, workOf, workspace } from './work-harness.ts';

test('Paseo can activate the contribution and call its cleanup', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});

// The plugin with one waiting question and a home folder of its own. `gate`: what its reads wait for.
async function pluginAt(t: TestContext, gate?: Promise<void>) {
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const row = question();
  t.mock.method(Membership.prototype, 'projectRoots', async () => [{ root: row.folder, key: 'project' }]);
  t.mock.method(WorkCommand.prototype, 'boards', async () => {
    await gate;
    return { ok: true, data: workOf({ questions: [row] }) };
  });
  t.mock.method(DiscussionCommand.prototype, 'read', async () => {
    await gate;
    return { ok: false, why: 'not read' };
  });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  const cleanup = contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never);
  let sent = 0;
  const ref = () => ({ workspaceId: workspace, refresh: async () => true, send: async () => sent++ });
  const call = async (rpc: unknown, input: object) => handlers.get(rpc)?.(input, { paseo: { agents: { ref } } });
  const words = 'As dark as you can';
  const give = () =>
    call(giveAnswer, { workspaceId: workspace, key: row.key, asked: row.asked, answer: { words }, to: null });
  const follow = () => call(followAsk, { workspaceId: workspace, kind: 'question', key: boxOf(row), said: words });
  const sentLater = async () => {
    t.mock.timers.tick(holdFor);
    await new Promise(resolve => setImmediate(resolve));
    return sent;
  };
  return { home, cleanup, call, give, follow, sentLater };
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
