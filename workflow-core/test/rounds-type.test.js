import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../..', import.meta.url));
import { readShown } from '../browser/schema.js';
import { FlowSession } from '../src/session.ts';

test('standalone de flow view data matches FlowSession rounds type and creates no draft when selecting current value', async () => {
  const ran = spawnSync(`${repo}/bin/de`, ['flow', 'show', '--json', 'dev'], {
    cwd: repo,
    encoding: 'utf8',
  });
  assert.equal(ran.status, 0, ran.stderr);
  const shown = readShown(ran.stdout);
  const session = new FlowSession({
    read: async () => ({ state: 'shown', project: '', workflows: shown.workflows, unreadable: [], committed: [] }),
    save: async () => { throw new Error('readonly'); },
  });
  await session.load();
  session.openFlow('dev', 'verify');
  assert.strictEqual(session.stage?.rounds, '2', `expected stage.rounds to match string dropdown option '2', got ${typeof session.stage?.rounds} (${session.stage?.rounds})`);
  session.setRounds('2');
  assert.deepEqual(session.draft, [], 'selecting the existing rounds value must not dirty the draft');
});


test('rounds preserves the exact digits of large JSON integers', () => {
  const data = readShown('{"schema":1,"workflows":[{"stages":[{"rounds":900719925474099312345}]}]}');
  assert.equal(data.workflows[0].stages[0].rounds, '900719925474099312345');
});

test('only positive integer tokens on stages become rounds counts', () => {
  const text = '{"schema":1,"workflows":[{"inputs":{"rounds":false},"stages":[{"rounds":"3"},{"rounds":0},{"rounds":2.5},{"rounds":-3},{"rounds":900719925474099312345}]}]}';
  const [flow] = readShown(text).workflows;
  assert.equal(flow.inputs.rounds, false);
  assert.deepEqual(flow.stages, [{}, {}, {}, {}, {rounds: '900719925474099312345'}]);
});
