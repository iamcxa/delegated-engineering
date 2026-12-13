import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cardEventLabel } from '../client/council-rows.ts';
import { CardReader } from '../server/council.ts';
import type { CardEvent } from '../shared/timeline.ts';
import { demoDay, seedLearningDemo, seedWorkflowDemo } from '../preview/council-fixture.ts';

async function fixture(t: TestContext, merge = false) {
  const root = await mkdtemp(join(tmpdir(), 'demo-workflows-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const seed = await seedWorkflowDemo(root, merge);
  const cli = fileURLToPath(new URL('../scripts/timeline.py', import.meta.url));
  const read = async () => JSON.parse(execFileSync('python3', [cli, root, '--day', demoDay, '--json'], { encoding: 'utf8' })) as
    { events: CardEvent[]; unreadable: number };
  const types = () => JSON.parse(execFileSync('python3', [
    fileURLToPath(new URL('../scripts/timeline.py', import.meta.url)), root, 'types', '--json',
  ], { encoding: 'utf8' }));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  return { ...seed, root, read, types, git };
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

test('dated workflow frontmatter with aliases contributes types and return marks', async t => {
  const { root, read, types } = await fixture(t);
  const page = join(root, 'docs/dev/README.md');
  const raw = await readFile(page, 'utf8');
  await writeFile(page, raw.replace('stages:', [
    'published: 2026-02-03', 'extra: &extra {title: demo}', 'alias: *extra', 'stages:',
  ].join('\n')));
  assert.deepEqual(types().map((entry: { workflow: string }) => entry.workflow), ['dev']);
  const result = await read();
  assert.equal(result.unreadable, 0);
  assert.deepEqual(result.events.filter(event => event.returned).map(event => [event.from, event.to]),
    [['verify', 'build']]);
});

test('card reads batch workflow definitions and refresh only changed blobs', async t => {
  const { root, commission } = await fixture(t);
  await commission();
  const ruby = execFileSync('/bin/sh', ['-c', 'command -v ruby'], { encoding: 'utf8' }).trim();
  const bin = await mkdtemp(join(tmpdir(), 'demo-ruby-'));
  t.after(() => rm(bin, { recursive: true, force: true }));
  const calls = join(bin, 'calls');
  await writeFile(join(bin, 'ruby'), [
    '#!/bin/sh', 'printf "%s\n" called >> "$DEMO_RUBY_CALLS"', 'exec "$DEMO_RUBY" "$@"', '',
  ].join('\n'), { mode: 0o700 });
  const env = { ...process.env };
  t.after(() => {
    process.env.PATH = env.PATH;
    delete process.env.DEMO_RUBY;
    delete process.env.DEMO_RUBY_CALLS;
  });
  process.env.PATH = [bin, dirname(ruby), env.PATH].join(':');
  process.env.DEMO_RUBY = ruby;
  process.env.DEMO_RUBY_CALLS = calls;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const reader = new CardReader();
  const cards = await reader.cards(root);
  assert.equal(cards.cards.flatMap(card => card.steps).filter(event => event.returned).length, 1);
  assert.equal(await readFile(calls, 'utf8'), 'called\n');
  assert.deepEqual(await reader.cards(root), cards);
  now += 30_001;
  assert.deepEqual(await reader.cards(root), cards);
  assert.equal(await readFile(calls, 'utf8'), 'called\n');
  await appendFile(join(root, 'docs/dev/README.md'), '\nNew synthetic definition bytes.\n');
  now += 30_001;
  assert.deepEqual(await reader.cards(root), cards);
  assert.equal(await readFile(calls, 'utf8'), 'called\ncalled\n');
});

test('learning history adds one digest event and labels closing verdicts once', async t => {
  const { root, read } = await fixture(t);
  const { ref, time } = await seedLearningDemo(root);
  const { events, unreadable } = await read();
  assert.equal(unreadable, 0);
  const learn = events.filter(event => event.workflow === 'learn' && event.event !== 'stage');
  assert.deepEqual(learn.map(e => [e.event, e.card, e.verdict, e.ref, e.time]), [
    ['pass-ran', 'daily/' + demoDay, undefined, ref, time],
    ['closed', 'kept', 'PASSED', ref, time],
    ['closed', 'reverted', 'REJECTED', ref, time],
  ]);
  assert.deepEqual(learn.map(e => cardEventLabel(e, key => key)), ['passRan', 'cardLearned', 'cardNotLearned']);
  const closed = learn[1]!;
  assert.equal(cardEventLabel({ ...closed, workflow: 'dev' }, key => key), 'cardClosed');
  assert.equal(cardEventLabel({ ...closed, verdict: undefined }, key => key), 'cardClosed');
});

test('a damaged byte in a workflow page body keeps the workflow settings read from its frontmatter', async t => {
  const { types, git, root } = await fixture(t);
  const before = types();
  assert.equal(before.length, 1);
  await appendFile(join(root, 'docs/dev/README.md'), Buffer.from([0x0a, 0xff, 0xfe, 0x0a]));
  git('add', '.');
  git('commit', '-m', 'Damage the workflow page body');
  assert.deepEqual(types(), before);
});
