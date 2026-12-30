import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { WorkTalks, sendWork } from '../server/work-talks.ts';
import { dropFor } from '../server/replies.ts';
import type { Paseo } from '../server/send-answer.ts';
import { TalkNumbers } from '../server/talk-numbers.ts';
import { holdFor } from '../shared/answer.ts';
import { locationKey, onWork, type Aim } from '../shared/work-talks.ts';
import { at, agent, workspace, loneOf, workOf } from './work-harness.ts';

const board = `shop:${workspace}`;
const de = '/bridge/bin/de';
const project = '/bakery';
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'bread-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse(at(5)) });
  const sent: string[] = [];
  const ticket = loneOf('T7', 'stuck', { board, title: 'Oven' });
  const work = workOf({
    starts: { [board]: at(1) },
    tickets: [ticket],
    people: { [agent]: { name: 'Baker', seat: null, workspaceId: workspace } },
  });
  const where = onWork(work, ticket);
  const aim: Aim = { workspaceId: workspace, where, agent, talk: null, language: 'en' };
  const live = { workspaceId: workspace, refresh: async () => true, send: async (text: string) => sent.push(text) };
  const paseo = { agents: { ref: () => live } } as unknown as Paseo;
  const open = () =>
    new WorkTalks(
      dir,
      new TalkNumbers(join(dir, 'numbers.json')),
      sendWork(paseo, async () => work),
    );
  const store = open();
  const send = async (said: string, talk: string | null = null) => {
    const to = { ...aim, talk };
    const preview = await store.preview(work, project, to, de);
    const drop = dropFor(preview.press);
    t.after(() => rmSync(drop, { recursive: true, force: true }));
    const asked = await store.ask(work, project, { ...to, ...preview, said }, de);
    return { ...preview, drop, row: asked.rows.at(-1)! };
  };
  const later = async () => {
    t.mock.timers.tick(holdFor);
    await new Promise(resolve => setImmediate(resolve));
  };
  return { dir, live, store, work, ticket, open, send, later, sent, where, aim };
}

test('taking it back leaves a draft and no talk, delivery or drop', async t => {
  const { store, send, sent, later, where } = fixture(t);
  const { press, drop, row } = await send('Ready?');
  assert.equal(row.state, 'held');
  const undone = await store.undo(project, press);
  await later();
  assert.deepEqual([undone.rows, undone.drafts[locationKey(where)], sent, existsSync(drop)], [[], 'Ready?', [], false]);
});

test('same words and talk, second reply first, then a late reply while the pane is closed', async t => {
  const { store, send, open, later, sent, dir } = fixture(t);
  const first = await send('Ready?');
  await later();
  assert.deepEqual(sent, [`Ready?\n\n${first.along}`]);
  const second = await send('Ready?', first.row.talk);
  assert.ok(second.along.includes(first.row.said));
  assert.equal(first.row.number, second.row.number);
  await later();
  const answer = ({ press, drop }: typeof first, text: string) =>
    writeFileSync(join(drop, 'answer.json'), JSON.stringify({ press, agent, project, answer: text, at: at(8) }), {
      mode: 0o600,
    });
  answer(second, 'later');
  assert.deepEqual(
    (await store.rounds(project)).rows.map(r => r.reply?.answer),
    [undefined, 'later'],
  );
  store.stop();
  answer(first, 'earlier');
  const reopened = open();
  assert.equal(existsSync(first.drop), false);
  assert.deepEqual(
    (await reopened.rounds(project)).rows.map(r => r.reply?.answer),
    ['earlier', 'later'],
  );
  assert.equal(JSON.parse(readFileSync(join(dir, 'work-talks.json'), 'utf8')).given[0].target.along, first.along);
  assert.deepEqual((await reopened.rounds('/mill')).rows, []);
});
test('a new run, another holder or another workspace stops delivery and restores his words', async t => {
  const { store, send, later, sent, work, ticket, where, live } = fixture(t);
  for (const change of [
    () => {
      work.boards.starts = { [board]: at(3) };
    },
    () => {
      ticket.by = 'other';
    },
    () => {
      live.workspaceId = 'elsewhere';
    },
  ]) {
    work.boards.starts = { [board]: at(1) };
    ticket.by = agent;
    await send('Ready?');
    change();
    await later();
    assert.equal((await store.rounds(project)).drafts[locationKey(where)], 'Ready?');
  }
  assert.deepEqual(sent, []);
});
