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
import { locationKey, onWork, talksHere, type Aim } from '../shared/work-talks.ts';
import { at, agent, workspace, loneOf, purposeOf, stepOf, workOf } from './work-harness.ts';

const board = `shop:${workspace}`;
const de = '/watch/bin/de';
const project = '/bakery';
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'bread-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse(at(5)) });
  const sent: string[] = [];
  const ticket = loneOf('T7', 'stuck', { board, title: 'Oven', state_since: at(1) });
  const work = workOf({
    starts: { [board]: at(1) },
    tickets: [ticket],
    people: { [agent]: { name: 'Baker', seat: null, workspaceId: workspace } },
  });
  const where = onWork(work, ticket);
  const aim: Aim = { workspaceId: workspace, where, agent, talk: null, language: 'en' };
  const modes: string[] = [];
  const ids: (string | undefined)[] = [];
  const live = {
    workspaceId: workspace,
    refresh: async () => true,
    provider: 'codex',
    current: () => ({ provider: live.provider }),
    pendingPermissions: [] as object[],
    send: async (
      text: string,
      { activeTurnBehavior, messageId }: { activeTurnBehavior: string; messageId?: string },
    ) => {
      sent.push(text);
      ids.push(messageId);
      modes.push(activeTurnBehavior);
    },
  };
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
  return { dir, live, store, work, ticket, open, send, later, sent, modes, where, aim, ids };
}

test('a work ask and its follow-up each use their own press in the queue', async t => {
  const { send, later, ids } = fixture(t);
  const first = await send('Ready?');
  await later();
  const second = await send('When?', first.row.talk);
  await later();
  assert.deepEqual(ids, [`watch-${first.press}`, `watch-${second.press}`]);
});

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

test('new activity cannot change or refuse the previewed step question', async t => {
  const { store, work, aim, sent, later } = fixture(t);
  const step = stepOf('done', {
    id: 'T8',
    title: 'Mix',
    activity: [{ id: 'A1', at: at(2), by: agent, text: 'Mixed' }],
  });
  const whole = purposeOf('oven', [step], {
    board,
    now: { at: at(4), text: 'All ready' },
    activity: [...step.activity, { id: 'A2', at: at(3), by: agent, text: 'Packed' }],
  });
  work.boards.purposes = [whole];
  const about = { ...aim, where: onWork(work, whole) };
  const all = await store.preview(work, project, about, de);
  assert.match(all.along, /All ready[\s\S]*Packed[\s\S]*Mixed/);
  const part = { ...aim, where: onWork(work, whole, step) };
  const preview = await store.preview(work, project, part, de);
  assert.match(preview.along, /Step T8 · Mix[\s\S]*Mixed/);
  assert.doesNotMatch(preview.along, /Packed/);
  whole.steps[0].activity.push({ id: 'A3', at: at(5), by: agent, text: 'Cooling' });
  const input = { ...part, ...preview, said: 'Ready?' };
  await assert.rejects(store.ask(work, project, { ...input, along: 'different' }, de));
  await assert.rejects(store.ask(work, project, { ...input, where: about.where }, de));
  await store.ask(work, project, input, de);
  t.after(() => rmSync(dropFor(preview.press), { force: true, recursive: true }));
  await later();
  assert.deepEqual(sent, [`Ready?\n\n${preview.along}`]);
});

test('only the newest whole rounds fit in the next preview', async t => {
  const { store, work, aim, send, later } = fixture(t);
  const first = await send('Old batch?');
  await later();
  const second = await send('New batch?', first.row.talk);
  await later();
  const answer = '麵'.repeat(12000);
  for (const { press, drop } of [first, second]) {
    writeFileSync(join(drop, 'answer.json'), JSON.stringify({ press, agent, project, answer, at: at(8) }), {
      mode: 0o600,
    });
  }
  const { along } = await store.preview(work, project, { ...aim, talk: first.row.talk }, de);
  assert.ok(Buffer.byteLength(along) < 64 * 1024);
  assert.ok(along.includes('New batch?') && along.includes(answer));
  assert.ok(!along.includes('Old batch?'));
  assert.match(along, /omitted/);
});

test('only reading a linked answer in its project survives reopening', async t => {
  const { store, open, send, later } = fixture(t);
  const first = await send('Warm?');
  await later();
  await store.mark(project, first.press);
  writeFileSync(
    join(first.drop, 'answer.json'),
    JSON.stringify({ press: first.press, agent, project, answer: 'Yes', at: at(7) }),
    { mode: 0o600 },
  );
  await store.mark('/elsewhere', first.press);
  assert.ok(!(await store.rounds(project)).rows[0].seen);
  await store.mark(project, first.press);
  store.stop();
  assert.equal((await open().rounds(project)).rows[0].seen, true);
});

test('a new run keeps one discussion under the original title and out of the reused ticket', async t => {
  const { store, open, send, later, work, ticket } = fixture(t);
  const first = await send('Hot?');
  await later();
  ticket.title = 'Cooling';
  await send('Ready?', first.row.talk);
  await later();
  store.stop();
  ticket.title = 'Another oven';
  work.boards.starts = { [board]: at(9) };
  const reopened = open();
  const list = reopened.list(project);
  assert.equal(list.length, 1);
  assert.equal(list[0].about, 'Oven');
  assert.deepEqual(list[0].where, first.row.where);
  assert.deepEqual(reopened.list('/other'), []);
  const { talksHere } = await import('../shared/work-talks.ts');
  assert.deepEqual(talksHere((await reopened.rounds(project)).rows, onWork(work, ticket)), []);
});

test('a failed follow-up stays under its old title until those words go out again', async t => {
  const { store, work, send, later, ticket, live, aim } = fixture(t);
  const first = await send('Hot?');
  await later();
  const lost = await send('Warm?', first.row.talk);
  live.workspaceId = 'elsewhere';
  await later();
  assert.equal(store.list(project, work.boards.starts).length, 1);
  ticket.title = 'Cooling';
  work.boards.starts = { [board]: at(9) };
  const listed = () => store.list(project, work.boards.starts);
  const failed = listed().find(r => r.state === 'failed');
  assert.ok(failed);
  assert.notEqual(failed.id, first.row.talk);
  assert.deepEqual([failed.where, failed.about, failed.said, failed.sent], [lost.row.where, 'Oven', 'Warm?', null]);
  aim.where = onWork(work, ticket);
  live.workspaceId = workspace;
  await send('Cold?');
  await later();
  await send('Warm?');
  assert.ok(listed().some(r => r.id === failed.id));
  await later();
  assert.ok(!listed().some(r => r.id === failed.id));
  assert.ok(listed().some(r => r.id === first.row.talk));
  assert.deepEqual(store.failures(project), [failed]);
});

test('the long follow-up keeps its question and a marked UTF-8 prefix of its answer', async t => {
  const { store, work, send, later, aim } = fixture(t);
  const first = await send('Old batch?');
  await later();
  const said = 'x'.repeat(277);
  const { press, drop } = await send(said, first.row.talk);
  await later();
  const answer = '麵'.repeat(21760);
  writeFileSync(join(drop, 'answer.json'), JSON.stringify({ press, agent, project, answer, at: at(8) }), {
    mode: 0o600,
  });
  const { along } = await store.preview(work, project, { ...aim, talk: first.row.talk }, de);
  assert.ok(along.includes(`${said}\n${answer.slice(0, 20000)}`));
  assert.ok(!along.includes(answer) && !along.includes('\uFFFD'));
  assert.ok(!along.includes('Old batch?'));
  assert.match(along, /omitted/);
  assert.match(along, /shortened/);
  const history = along.slice(along.indexOf('Older'), along.indexOf('\n\nSend your answer'));
  assert.ok(Buffer.byteLength(history) <= 65536);
  const saved = (await store.rounds(project)).rows.at(-1);
  assert.equal(saved?.reply?.answer, answer);
});

test('a work question follows the provider and pending permissions at delivery', async t => {
  const { send, live, later, modes } = fixture(t);
  for (const provider of ['claude', 'codex', 'other']) {
    live.provider = provider;
    await send('Ready?');
    await later();
    await send('Still ready?');
    live.pendingPermissions.push({});
    await later();
    live.pendingPermissions.pop();
  }
  assert.deepEqual(modes, ['steer', 'queue', 'steer', 'queue', 'queue', 'queue']);
});

test('an ask preview describes a silent ticket as having no news in either language', async t => {
  const { store, work, aim } = fixture(t);
  const ticket = work.boards.tickets[0];
  ticket.state = 'silent';
  const zh = await store.preview(work, project, { ...aim, language: 'zh' }, de);
  const en = await store.preview(work, project, aim, de);
  assert.deepEqual([zh.along.split('\n')[1], en.along.split('\n')[1]], ['現在 · 沒有消息', 'Now · no news']);
});

test('the preview and prompt share readable stage names and the local timeline', async t => {
  const { work, aim, ticket, store, sent, later } = fixture(t);
  ticket.stage = 'build';
  ticket.line = [
    { at: at(20), by: agent, stage: 'not_started', notes: [] },
    { at: at(35), by: agent, stage: 'verify', notes: [] },
  ];
  const to = { ...aim, language: 'zh' as const, timeZone: 'Asia/Tokyo' };
  const preview = await store.preview(work, project, to, de);
  const { along, press } = preview;
  assert.match(along, /工作 T7 · Oven\n現在 · 卡住.*開發\n負責 · Baker/);
  assert.match(along, /時間軸 今天 12:35.*驗證[\s\S]*時間軸 今天 12:20.*未開始/);
  assert.doesNotMatch(along, /not_started|verify|build|T03:/);
  await store.ask(work, project, { ...to, ...preview, said: 'Warm?' }, de);
  t.after(() => rmSync(dropFor(press), { force: true, recursive: true }));
  await later();
  assert.deepEqual(sent, [`Warm?\n\n${along}`]);
});

test('presets leave other panes’ drafts alone through preparation, hold, undo, failure and retry', async t => {
  const { store, work, aim, where, sent, later, live } = fixture(t);
  const key = `${JSON.stringify(project)} ${locationKey(where)}`;
  const said = 'Hot?';
  const ask = async () => {
    const preview = await store.preview(work, project, aim, de);
    t.after(() => rmSync(dropFor(preview.press), { force: true, recursive: true }));
    return { ...aim, ...preview, said, preset: true as const };
  };
  const before = await ask();
  await store.draft(key, 'Independent draft');
  const held = await store.ask(work, project, before, de);
  assert.equal(held.refused, false);
  assert.equal(held.drafts[locationKey(where)], 'Independent draft');
  assert.deepEqual(talksHere(held.rows, where), []);
  await store.draft(key, 'Changed while held');
  assert.equal((await store.undo(project, before.press)).drafts[locationKey(where)], 'Changed while held');
  await store.ask(work, project, await ask(), de);
  live.workspaceId = 'away';
  await later();
  const failed = await store.rounds(project);
  assert.equal(failed.rows.at(-1)?.state, 'failed');
  assert.equal(failed.drafts[locationKey(where)], 'Changed while held');
  live.workspaceId = workspace;
  const retry = await ask();
  await store.ask(work, project, retry, de);
  await later();
  const done = await store.rounds(project);
  assert.equal(done.drafts[locationKey(where)], 'Changed while held');
  assert.deepEqual(sent, [`${said}\n\n${retry.along}`]);
  assert.deepEqual(
    talksHere(done.rows, where)
      .flat()
      .map(r => r.press),
    [retry.press],
  );
  await store.draft(key, '');
  const typed = await ask();
  await store.ask(work, project, { ...typed, preset: undefined }, de);
  const undone = await store.undo(project, typed.press);
  assert.equal(undone.drafts[locationKey(where)], said);
});

test('an empty box stays empty after a preset is taken back or interrupted by restart', async t => {
  const { store, work, aim, where, open } = fixture(t);
  const ask = async () =>
    store.ask(
      work,
      project,
      { ...aim, ...(await store.preview(work, project, aim, de)), said: 'Hot?', preset: true },
      de,
    );
  const first = await ask();
  assert.deepEqual(talksHere(first.rows, where), []);
  assert.equal((await store.undo(project, first.rows[0].press)).drafts[locationKey(where)], undefined);
  await ask();
  store.stop();
  const read = await open().rounds(project);
  assert.equal(read.rows[0].state, 'failed');
  assert.equal(read.drafts[locationKey(where)], undefined);
});

test('two windows share one preset across hold, delivery, answer and reload, until another stop', async t => {
  const { store, work, aim, open, ticket, sent, live } = fixture(t);
  const prepare = async (host = store) => {
    const preview = await host.preview(work, project, aim, de);
    t.after(() => rmSync(dropFor(preview.press), { recursive: true, force: true }));
    return { ...aim, ...preview, said: 'Hot?', preset: true as const };
  };
  const [first, second] = await Promise.all([prepare(), prepare()]);
  const existing = async (host = store, input?: typeof first) => {
    const data = await host.ask(work, project, input ?? (await prepare(host)), de);
    assert.deepEqual([data.refused, data.rows.map(r => r.press)], [false, [first.press]]);
    return data.rows[0];
  };
  const held = await store.ask(work, project, first, de);
  assert.equal(held.rows[0].state, 'held');
  await existing(store, second);
  let finish!: () => void;
  const delivery = new Promise<void>(resolve => {
    finish = resolve;
  });
  const send = live.send;
  live.send = async (...args) => {
    await send(...args);
    await delivery;
  };
  t.mock.timers.tick(holdFor);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await existing()).state, 'sending');
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await existing()).state, 'sent');
  writeFileSync(
    join(dropFor(first.press), 'answer.json'),
    JSON.stringify({ press: first.press, agent, project, answer: 'Done', at: at(6) }),
    { mode: 0o600 },
  );
  store.stop();
  const reopened = open();
  const answered = await existing(reopened);
  assert.equal(answered.reply?.answer, 'Done');
  assert.equal(sent.length, 1);
  ticket.state_since = at(5.05);
  const again = await reopened.ask(work, project, await prepare(reopened), de);
  assert.equal(again.rows.length, 2);
  reopened.stop();
});

test('in both languages the sent owner is the same title or registered fallback the piece shows', async t => {
  const { store, work, aim } = fixture(t);
  work.names[agent] = 'Registered';
  for (const language of ['zh', 'en'] as const) {
    const preview = () => store.preview(work, project, { ...aim, language }, de);
    const label = language === 'zh' ? '負責' : 'Owner';
    work.boards.agents[agent].name = 'The baker at the market';
    assert.ok((await preview()).along.includes(`${label} · The baker at the market`));
    work.boards.agents[agent].name = null;
    work.boards.people[agent].name = null;
    assert.ok((await preview()).along.includes(`${label} · Registered`));
  }
});

test('the talk can read what was sent after the board changes, only for its own project', async t => {
  const { store, send, later, ticket, open } = fixture(t);
  const first = await send('Warm?');
  await later();
  ticket.title = 'New name';
  store.stop();
  const reopened = open();
  assert.deepEqual(reopened.context(project, first.press), { press: first.press, along: first.along });
  assert.equal(reopened.context('/another', first.press), null);
});

test('a new holder can receive the preset during the same stop', async t => {
  const { work, ticket, store, aim, later, sent } = fixture(t);
  const next = 'helper';
  work.boards.agents[next] = { ...work.boards.agents[agent] };
  for (const holder of [agent, next]) {
    ticket.by = holder;
    const to = { ...aim, agent: holder };
    const preview = await store.preview(work, project, to, de);
    t.after(() => rmSync(dropFor(preview.press), { recursive: true, force: true }));
    const result = await store.ask(work, project, { ...to, ...preview, preset: true, said: 'Hot?' }, de);
    assert.equal(result.rows.at(-1)?.agent, holder);
    await later();
  }
  assert.equal(sent.length, 2);
});

test('a typed hold refuses the preset for just the remaining hold', async t => {
  const { work, store, aim, send, later, sent } = fixture(t);
  const typed = await send('How many?');
  const ask = async () => {
    const preview = await store.preview(work, project, aim, de);
    t.after(() => rmSync(dropFor(preview.press), { recursive: true, force: true }));
    return store.ask(work, project, { ...aim, ...preview, preset: true, said: 'Hot?' }, de);
  };
  const refused = await ask();
  assert.equal(refused.rows[0].press, typed.press);
  assert.equal(refused.refused, true);
  await later();
  assert.equal((await ask()).refused, false);
  await later();
  assert.equal(sent.length, 2);
});
