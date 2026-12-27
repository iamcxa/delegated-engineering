import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import contribute from '../index.server.ts';
import { holdFor } from '../server/answers.ts';
import { Membership } from '../server/membership.ts';
import { WorkCommand } from '../server/work.ts';
import { giveAnswer } from '../shared/answer.ts';
import { setEnv } from './fleet-harness.ts';
import { question, workOf, workspace } from './work-harness.ts';

test('Paseo can activate the contribution and call its cleanup', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});

test('what he sent while the plugin was cleaned up is refused: nothing goes out and nothing is written', async t => {
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const row = question();
  let open: () => void = () => {};
  const gate = new Promise<void>(resolve => (open = resolve));
  t.mock.method(Membership.prototype, 'projectRoots', async () => [{ root: row.folder, key: 'project' }]);
  t.mock.method(WorkCommand.prototype, 'boards', async () => {
    await gate;
    return { ok: true, data: workOf({ questions: [row] }) };
  });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  const cleanup = contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never);
  let sent = 0;
  const ref = () => ({ workspaceId: workspace, refresh: async () => true, send: async () => sent++ });
  const call = (rpc: unknown, input: object) => handlers.get(rpc)?.(input, { paseo: { agents: { ref } } });
  const words = 'As dark as you can';
  const asked = { workspaceId: workspace, key: row.key, asked: row.asked };
  const answer = { ...asked, answer: { words }, to: null };
  const pending = [call(giveAnswer, answer)];
  cleanup();
  open();
  for (const one of pending) await assert.rejects(async () => one);
  t.mock.timers.tick(holdFor);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([sent, await readdir(home)], [0, []]);
});
