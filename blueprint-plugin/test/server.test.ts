import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installedTool } from '../server/cards.ts';
import { DEFAULT_MAP, type CardRecord, cardList, cardRecord, cardUnbind, cardUse, questionAnswer } from '../shared/card.ts';
import { bindingFile, cli, events, makeMap, progress, scratch, server, tool, worktree } from './harness.ts';

const record = (value: CardRecord) => { assert.equal(value.state, 'record'); return value as Extract<CardRecord, { state: 'record' }>; };

test('a first officer bound by the command is shown its own card record', async () => {
  const cwd = worktree();
  assert.equal(cli(cwd, 'fo-one', ['card', 'use', 'card-a']).code, 0);
  assert.equal(cli(cwd, 'fo-one', ['card', 'step', 'first of A', '--estimate', '30']).code, 0);
  assert.equal(cli(cwd, 'fo-two', ['card', 'use', 'card-b']).code, 0);
  assert.equal(cli(cwd, 'fo-two', ['card', 'step', 'first of B', '--estimate', '5']).code, 0);
  const { call } = server({ 'fo-one': { cwd }, 'fo-two': { cwd } });
  const one = record(await call(cardRecord, { agentId: 'fo-one' }));
  assert.equal(one.state, 'record');
  assert.equal(one.origin, 'binding');
  assert.equal(one.own, true);
  assert.equal(one.record.card.id, 'card-a');
  assert.deepEqual(one.record.tickets.map(ticket => ticket.title), ['first of A']);
  // The record is the command's own answer, not a second reading of the run file.
  assert.deepEqual(one.record, cli(cwd, 'fo-one', ['card', 'show', '--json']).out);
  const other = record(await call(cardRecord, { agentId: 'fo-one', cardId: 'card-b' }));
  assert.equal(other.own, false);
  assert.deepEqual(other.record.tickets.map(ticket => ticket.title), ['first of B']);
});

test('a worker made by a first officer with a card is marked with that card and its maker, and keeps it when the first officer switches', async () => {
  const cwd = worktree();
  assert.equal(cli(cwd, 'fo-mark', ['card', 'use', 'card-a']).code, 0);
  assert.equal(cli(cwd, 'fo-mark', ['card', 'step', 'for the worker', '--estimate', '10']).code, 0);
  const { call, created, patches, agents } = server({ 'fo-mark': { cwd }, 'worker-one': { cwd } });
  await created({ id: 'worker-one', parentAgentId: 'fo-mark' });
  assert.deepEqual(patches, [{ id: 'worker-one', patch: { 'blueprint.card': 'card-a', 'blueprint.parent': 'fo-mark' } }]);
  assert.equal(existsSync(bindingFile('worker-one')), false);
  const shown = record(await call(cardRecord, { agentId: 'worker-one' }));
  assert.equal(shown.origin, 'dispatch');
  assert.equal(shown.parent, 'fo-mark');
  assert.equal(shown.record.card.id, 'card-a');
  assert.deepEqual(shown.record.tickets.map(ticket => ticket.title), ['for the worker']);
  assert.equal((await call(cardUse, { agentId: 'fo-mark', cardId: 'card-b' })).state, 'done');
  assert.equal(record(await call(cardRecord, { agentId: 'fo-mark' })).record.card.id, 'card-b');
  assert.equal(record(await call(cardRecord, { agentId: 'worker-one' })).record.card.id, 'card-a');
  assert.equal(agents['worker-one'].metadata?.['blueprint.card'], 'card-a');
});

test('an agent with no maker, and a worker whose maker holds no card, are left unmarked and shown no card', async () => {
  const cwd = worktree();
  const { call, created, patches } = server({ root: { cwd }, 'fo-bare': { cwd }, 'worker-bare': { cwd } });
  await created({ id: 'root', parentAgentId: null });
  await created({ id: 'worker-bare', parentAgentId: 'fo-bare' });
  assert.deepEqual(patches, []);
  const none = await call(cardRecord, { agentId: 'worker-bare' });
  assert.equal(none.state, 'none');
  const direct = cli(cwd, 'worker-bare', ['card', 'show', '--json']);
  assert.equal(direct.code, 2);
  assert.deepEqual({ error: (none as any).error, next: (none as any).next }, { error: direct.out!.error, next: direct.out!.next });
});

test('an unbound agent whose map cannot be read is unreadable with the command\'s own error, not an agent with no card', async () => {
  const cwd = worktree();
  const absent = join(scratch, 'absent', 'map.json');
  const shown = await server({ 'fo-lost': { cwd } }, absent).call(cardRecord, { agentId: 'fo-lost' });
  const direct = cli(cwd, 'fo-lost', ['card', 'show', '--json'], absent);
  assert.equal(shown.state, 'unreadable');
  assert.equal(shown.origin, 'none');
  assert.deepEqual({ error: (shown as any).error, next: (shown as any).next }, { error: direct.out!.error, next: direct.out!.next });
});

test('with no path set and no map at the default one the repo is absent; a set path or a broken map is a read failure', async () => {
  const cwd = worktree();
  const agents = { 'fo-none': { cwd: join(cwd, 'sub') } };
  for (const setting of [DEFAULT_MAP, '']) {
    assert.deepEqual(await server(agents, setting).call(cardRecord, { agentId: 'fo-none' }), { state: 'absent', looked: [join(cwd, DEFAULT_MAP)] });
  }
  assert.equal((await server(agents, 'elsewhere/map.json').call(cardRecord, { agentId: 'fo-none' })).state, 'unreadable');

  mkdirSync(join(cwd, DEFAULT_MAP, '..'), { recursive: true });
  writeFileSync(join(cwd, DEFAULT_MAP), 'not a map');
  const broken = await server(agents, DEFAULT_MAP).call(cardRecord, { agentId: 'fo-none' });
  const direct = cli(cwd, 'fo-none', ['card', 'show', '--json'], join(cwd, DEFAULT_MAP));
  assert.equal(broken.state, 'unreadable');
  assert.deepEqual({ error: (broken as any).error, next: (broken as any).next }, { error: direct.out!.error, next: direct.out!.next });
});

test('a bound card the map no longer holds is unreadable, not a missing card', async () => {
  const cwd = worktree();
  assert.equal(cli(cwd, 'fo-gone', ['card', 'use', 'card-c']).code, 0);
  const smaller = makeMap(join(scratch, 'smaller', 'map.json'), ['card-a']);
  const shown = await server({ 'fo-gone': { cwd } }, smaller).call(cardRecord, { agentId: 'fo-gone' });
  assert.equal(shown.state, 'unreadable');
  assert.equal(shown.origin, 'binding');
  assert.equal((shown as any).error, cli(cwd, 'fo-gone', ['card', 'show', '--json'], smaller).out!.error);
});

test('use and unbind from the pane change the binding file only through the command', async () => {
  const cwd = worktree();
  const { call } = server({ 'fo-pane': { cwd } });
  assert.equal((await call(cardRecord, { agentId: 'fo-pane' })).state, 'none');
  const used = await call(cardUse, { agentId: 'fo-pane', cardId: 'card-b' });
  assert.deepEqual(used, { state: 'done', card: { id: 'card-b', name: 'Card B' } });
  assert.equal(JSON.parse(readFileSync(bindingFile('fo-pane'), 'utf8')).card, 'card-b');
  const refused = await call(cardUse, { agentId: 'fo-pane', cardId: 'card-nope' });
  assert.equal(refused.state, 'refused');
  assert.equal((refused as any).next, cli(cwd, 'fo-pane', ['card', 'use', 'card-nope']).out!.next);
  assert.equal(JSON.parse(readFileSync(bindingFile('fo-pane'), 'utf8')).card, 'card-b');
  assert.equal((await call(cardUnbind, { agentId: 'fo-pane' })).state, 'done');
  assert.equal(existsSync(bindingFile('fo-pane')), false);
  assert.equal((await call(cardRecord, { agentId: 'fo-pane' })).state, 'none');
});

test('an answer from the pane is one line in the run, written as the person, and leaves a blocked ticket stuck', async () => {
  const cwd = worktree();
  assert.equal(cli(cwd, 'fo-ask', ['card', 'use', 'card-a']).code, 0);
  assert.equal(cli(cwd, 'fo-ask', ['card', 'step', 'blocked on something else', '--estimate', '10']).code, 0);
  assert.equal(progress(cwd, ['ticket', 'update', 'T01', '--status', 'blocked', '--note', 'no key yet']).status, 0);
  assert.equal(cli(cwd, 'fo-ask', ['card', 'step', 'needs a choice', '--estimate', '10']).code, 0);
  const asked = cli(cwd, 'fo-ask', ['card', 'ask', 'Cover', 'Which cover?', '--option', 'A=frosted', '--option', 'B=clear', '--recommend', 'A']);
  assert.equal(asked.code, 0);
  const question = asked.out!.question as string;
  // The agent works from a folder below the worktree root; the answer must still land in the run the card shows.
  const { call } = server({ 'fo-ask': { cwd: join(cwd, 'sub') } });
  const before = record(await call(cardRecord, { agentId: 'fo-ask' }));
  assert.equal(before.record.questions.find(item => item.id === question)!.answer, null);
  assert.deepEqual(before.record.stuck.map(item => [item.kind, item.ticket]), [['blocked', 'T01']]);

  assert.deepEqual(await call(questionAnswer, { agentId: 'fo-ask', questionId: question, choice: 'B', words: 'clear, it is brighter' }), { state: 'answered' });
  const answers = events(cwd).filter(event => event.type === 'question.answer');
  assert.equal(answers.length, 1);
  assert.deepEqual({ id: answers[0].id, choice: answers[0].choice, words: answers[0].words, by: answers[0].by }, { id: question, choice: 'B', words: 'clear, it is brighter', by: undefined });
  const after = record(await call(cardRecord, { agentId: 'fo-ask' }));
  assert.deepEqual(after.record.questions.find(item => item.id === question)!.answer, { choice: 'B', label: 'clear', words: 'clear, it is brighter' });
  assert.deepEqual(after.record.stuck.map(item => [item.kind, item.ticket]), [['blocked', 'T01']]);

  const unknown = await call(questionAnswer, { agentId: 'fo-ask', questionId: 'Q999', choice: 'A' });
  assert.equal(unknown.state, 'refused');
  assert.equal(events(cwd).filter(event => event.type === 'question.answer').length, 1);
});

test('what the pane sends is refused before any command runs when it could not be an id or a letter', () => {
  for (const input of [
    { agentId: '../escape', questionId: 'Q1', choice: 'A' },
    { agentId: 'fo', questionId: 'Q1; rm -rf x', choice: 'A' },
    { agentId: 'fo', questionId: 'Q1', choice: '--words' },
  ]) assert.equal(questionAnswer.input.safeParse(input).success, false);
  assert.equal(cardUse.input.safeParse({ agentId: 'fo', cardId: '--yes' }).success, false);
});

test('the list is every card of the map, in the command\'s own levels', async () => {
  const cwd = worktree();
  const listed = await server({ any: { cwd } }).call(cardList, { agentId: 'any' });
  assert.equal(listed.state, 'listed');
  assert.deepEqual((listed as any).cards.map((card: { id: string }) => card.id), ['card-a', 'card-b', 'card-c']);
  assert.equal((listed as any).map, 'Fixture map');
  const missing = await server({ any: { cwd } }, join(scratch, 'no-such-map.json')).call(cardList, { agentId: 'any' });
  assert.equal(missing.state, 'unreadable');
});

test('an agent in a linked worktree reads the map kept in the main checkout', async () => {
  const main = join(scratch, 'repo-main');
  const linked = join(scratch, 'repo-linked');
  mkdirSync(main);
  const git = (args: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: main, encoding: 'utf8' }).status, 0);
  git(['init', '-q']);
  git(['commit', '-q', '--allow-empty', '-m', 'first']);
  git(['worktree', 'add', '-q', linked]);
  makeMap(join(main, DEFAULT_MAP), ['card-main']);
  const { call } = server({ worker: { cwd: linked } }, DEFAULT_MAP);
  const shown = record(await call(cardRecord, { agentId: 'worker', cardId: 'card-main' }));
  assert.equal(shown.record.card.id, 'card-main');
  makeMap(join(linked, DEFAULT_MAP), ['card-linked']);
  assert.equal((await call(cardRecord, { agentId: 'worker', cardId: 'card-main' })).state, 'unreadable');
  assert.equal(record(await call(cardRecord, { agentId: 'worker', cardId: 'card-linked' })).record.card.id, 'card-linked');
});

test('the Blueprint command is found beside the one installed copy of this plugin', async () => {
  const plugin = fileURLToPath(new URL('..', import.meta.url));
  const fake = join(scratch, 'fake-paseo');
  const write = (listed: unknown) => { writeFileSync(fake, `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(listed)}\nEOF\n`); chmodSync(fake, 0o755); };
  write([{ path: plugin, enabled: true }, { path: join(scratch, 'elsewhere'), enabled: true }]);
  assert.equal(await installedTool(fake), tool);
  write([{ path: plugin, enabled: false }]);
  await assert.rejects(installedTool(fake));
});
