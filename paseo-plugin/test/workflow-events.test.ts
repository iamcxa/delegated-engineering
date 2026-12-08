import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CardReader } from '../server/council.ts';
import { demoDay, seedWorkflowDemo } from '../preview/council-fixture.ts';

async function fixture(t: TestContext, merge = false) {
  const root = await mkdtemp(join(tmpdir(), 'demo-workflows-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const seed = await seedWorkflowDemo(root, merge);
  const read = () => new CardReader().timeline(root, demoDay);
  const types = () => JSON.parse(execFileSync('python3', [
    fileURLToPath(new URL('../scripts/timeline.py', import.meta.url)), root, 'types', '--json',
  ], { encoding: 'utf8' }));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  return { ...seed, read, types, git };
}

test('a newly commissioned split-root workflow contributes types and card events', async t => {
  const { read, types, commission } = await fixture(t);
  assert.equal(types().length, 1);
  await commission();
  assert.deepEqual(types(), [
    { workflow: 'demo-flow', states: [{ name: 'start', 'feedback-to': 'revise' }, { name: 'revise' }, { name: 'end' }] },
    { workflow: 'dev', states: [{ name: 'build' }, { name: 'verify', 'feedback-to': 'build' }, { name: 'done' }] },
  ]);
  const { events } = await read();
  assert.equal(events.length, 6);
  assert.deepEqual(events.filter(e => e.workflow === 'demo-flow').map(e => [e.event, e.to, e.returned]), [
    ['opened', undefined, undefined], ['stage', 'revise', true], ['stage', 'unknown-stage', undefined],
  ]);
});

test('a non-fast-forward merge attributes one return to the branch commit', async t => {
  const { read, returned, git } = await fixture(t, true);
  assert.equal(git('show', '-s', '--format=%P', 'HEAD').split(' ').length, 2);
  const { events } = await read();
  assert.equal(events.length, 3);
  const returns = events.filter(event => event.returned);
  assert.equal(returns.length, 1);
  assert.deepEqual([returns[0].ref, returns[0].from, returns[0].to], [returned, 'verify', 'build']);
  assert.ok(events.every(event => event.ref !== git('rev-parse', 'HEAD')));
});

test('retiring inline and split-root definitions removes the types but keeps committed card events', async t => {
  const { read, types, commission, git } = await fixture(t);
  await commission();
  const before = (await read()).events;
  git('rm', '-r', 'docs/dev');
  git('rm', 'docs/demo-flow/README.md');
  git('commit', '-m', 'Retire demo workflows');
  assert.deepEqual(types(), []);
  const { events } = await read();
  assert.deepEqual(events.filter(e => e.event !== 'removed'), before);
});
