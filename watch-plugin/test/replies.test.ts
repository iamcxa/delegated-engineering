import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { collectReply, dropFor, makeDrop, pressId } from '../server/replies.ts';
import { workPrompt } from '../server/work-talks.ts';

function fixture(t: TestContext) {
  const pane = mkdtempSync(join(tmpdir(), 'work-replies-'));
  const press = pressId();
  const drop = dropFor(press);
  makeDrop(drop);
  t.after(() => {
    for (const folder of [pane, drop]) rmSync(folder, { force: true, recursive: true });
  });
  const target = { project: pane, agent: 'oven', drop };
  const row = { press, target, state: 'sent' };
  return { pane, drop, press, target, row, file: join(pane, 'replies', `${press}.json`) };
}

test('reply from another temporary home is collected after reopening and remains after removal of the drop', t => {
  const { pane, drop, press, target, row, file } = fixture(t);
  const de = resolve('../bin/de');
  const env = { ...process.env, HOME: pane, DE_TEST_PANE_DIR: pane, PASEO_AGENT_ID: target.agent, TMPDIR: pane };
  const log = join(pane, 'work-talks.json');
  writeFileSync(log, JSON.stringify({ version: 1, given: [row] }));
  const answer = 'One tray.\n';
  const send = () => execFileSync(de, ['fleet', 'reply', press], { input: answer, cwd: pane, env });
  assert.equal(statSync(drop).mode & 0o777, 0o700);
  send();
  assert.equal(existsSync(file), false);
  const saved = JSON.parse(readFileSync(log, 'utf8')).given[0];
  assert.equal(collectReply(pane, saved)?.answer, answer);
  assert.equal(existsSync(drop), false);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  send();
  assert.equal(collectReply(pane, saved)?.answer, answer);
});

test('the wrong press, agent, project or a missing drop never supplies an answer', t => {
  const { pane, drop, press, target, row, file } = fixture(t);
  const item = { press, ...target, answer: 'Ready', at: new Date().toISOString() };
  for (const change of [{ press: pressId() }, { agent: 'mill' }, { project: '/different' }]) {
    writeFileSync(join(drop, 'answer.json'), JSON.stringify({ ...item, ...change }), { mode: 0o600 });
    assert.equal(collectReply(pane, row), undefined);
  }
  assert.equal(existsSync(file), false);
  collectReply(pane, { ...row, state: 'gone' });
  assert.equal(existsSync(drop), false);
  assert.equal(collectReply(pane, row), undefined);
});

test('the command uses the shipped executable even in a folder with a quote', () => {
  const de = "/a baker's/bin/de";
  const press = pressId();
  const command = workPrompt('Bread?', 'Baking', de, press).split('\n').at(-2);
  assert.equal(command, `'/a baker'\\''s/bin/de' fleet reply ${press}`);
  const prompt = workPrompt('Bread?', 'Baking', de, press, true).split('\n');
  assert.equal(prompt[0], 'Bread?');
  assert.equal(prompt.at(-2), command);
  assert.throws(() => workPrompt('Bread?', 'Baking', 'de', press));
});

test('oversize files are ignored both before and after collection', t => {
  const { pane, drop, press, target, row, file } = fixture(t);
  const answer = { press, ...target, answer: 'ready', at: new Date().toISOString() };
  const oversized = JSON.stringify(answer).padEnd(65537);
  writeFileSync(join(drop, 'answer.json'), oversized, { mode: 0o600 });
  assert.equal(collectReply(pane, row), undefined);
  assert.equal(existsSync(file), false);
  writeFileSync(join(drop, 'answer.json'), JSON.stringify(answer));
  assert.equal(collectReply(pane, row)?.answer, 'ready');
  writeFileSync(file, oversized);
  assert.equal(collectReply(pane, row), undefined);
});

test('the question reply command works without a work talk and rejects a duplicate press across files', t => {
  const { pane, press, target, row } = fixture(t);
  const env = { ...process.env, HOME: pane, DE_TEST_PANE_DIR: pane, PASEO_AGENT_ID: target.agent };
  const send = () =>
    execFileSync(resolve('../bin/de'), ['fleet', 'reply', press], { input: 'At dusk.', env, cwd: pane, stdio: 'pipe' });
  const save = (file: string) =>
    writeFileSync(join(pane, file), JSON.stringify({ version: 1, given: [{ ...row, kind: 'ask' }] }));
  save('answers.json');
  send();
  assert.equal(collectReply(pane, row)?.answer, 'At dusk.');
  save('work-talks.json');
  assert.throws(
    send,
    (error: Error & { status: number }) => error.status === 1 && /no outstanding question/.test(error.message),
  );
  assert.equal(collectReply(pane, row)?.answer, 'At dusk.');
});
