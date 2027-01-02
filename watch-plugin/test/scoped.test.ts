import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { reachOf } from '../client/work/reach.ts';
import { compiled } from './compiled.ts';
import contribute from '../index.server.ts';
import { DeTool } from '../server/de.ts';
import { DiscussionCommand } from '../server/discussion.ts';
import { WorkCommand } from '../server/work.ts';
import {
  boxOf,
  currentAnswer,
  draftAnswer,
  giveAnswer,
  holdFor,
  inOwnWords,
  optionOf,
  readAnswers,
  type Given,
} from '../shared/answer.ts';
import { awayDo, awayRead, pieceThing, questionThing, talkThing, type AllTaken } from '../shared/away.ts';
import { followAsk } from '../shared/follow-up.ts';
import { pieceMove } from '../shared/work.ts';
import { needTell } from '../shared/need.ts';
import { stopUpdates } from '../shared/stops.ts';
import { askWork, onWork, prepareWork } from '../shared/work-talks.ts';
import { setEnv } from './fleet-harness.ts';
import { agent, at, loneOf, question, workOf, workspace } from './work-harness.ts';

async function host(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'garden-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home, TMPDIR: home });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse(at(5)) });
  const board = `garden:${workspace}`;
  const row = question({ board, key: `${board}#Q1` });
  const ticket = loneOf('T1', 'working', { board, needs: { what: 'choose a pot', since: at(1) } });
  const work = workOf({
    tickets: [ticket],
    questions: [row],
    starts: { [board]: at(0) },
    people: { [agent]: { name: 'Gardener', seat: null, workspaceId: workspace } },
  });
  const cached = structuredClone(work);
  t.mock.method(WorkCommand.prototype, 'boards', async () => ({ ok: true, data: cached }));
  const freshRead = t.mock.method(WorkCommand.prototype, 'fresh', async () => ({ ok: true, data: work }));
  t.mock.method(DeTool.prototype, 'tool', async () => ({ de: '/garden/de' }));
  const talk = { agent, id: 'garden', asked: at(1), said: 'More water?', answer: null, state: 'chat' };
  t.mock.method(DiscussionCommand.prototype, 'read', async () => ({ ok: true, data: { entries: [talk] } }));
  const calls = new Map<unknown, (input: object | null, context: object) => Promise<unknown>>();
  const sent: string[] = [];
  const messages: string[] = [];
  const recipients: string[] = [];
  const hidden = new Set<string>();
  const reads: string[] = [];
  function session(name: string, signal?: AbortSignal, visible = true) {
    const check = () => {
      if (signal?.aborted) throw new Error(`expired ${name}`);
    };
    return {
      workspaces: {
        list: async () => {
          check();
          reads.push(name);
          return { entries: [{ id: workspace, projectRootPath: row.folder }] };
        },
      },
      agents: {
        subscribe: () => () => {},
        list: async () => ({ entries: [], pageInfo: { hasMore: false } }),
        ref: (id: string) => {
          check();
          return {
            id,
            workspaceId: workspace,
            current: () => null,
            refresh: async () => {
              check();
              if (name !== 'service' && hidden.has(id)) throw new Error('Access denied');
              return visible && id in work.boards.agents;
            },
            send: async (text: string) => {
              check();
              messages.push(text);
              sent.push(name);
              recipients.push(id);
            },
          };
        },
      },
    };
  }
  t.after(contribute({ paseo: session('service'), handle: (rpc: unknown, fn: never) => calls.set(rpc, fn) } as never));
  const context = (id: string, signal: AbortSignal, write = true, visible = true) => ({
    paseo: session(id, signal, visible),
    account: { id: 'owner', permissions: write ? ['daemon.manage', 'workspace.write'] : ['daemon.manage'] },
    origin: { sessionId: id },
  });
  const call = async (rpc: unknown, input: object, write = true, visible = true, id = 'caller') => {
    const scope = new AbortController();
    try {
      return await calls.get(rpc)!(input, context(id, scope.signal, write, visible));
    } finally {
      scope.abort();
    }
  };
  const listen = (id: string) => {
    const sub = new AbortController();
    void calls.get(stopUpdates)!(null, { ...context(id, sub.signal), signal: sub.signal, push: async () => {} });
    return () => sub.abort();
  };
  const flush = async () => {
    t.mock.timers.tick(holdFor);
    await new Promise(resolve => setImmediate(resolve));
    return sent;
  };
  const give = {
    workspaceId: workspace,
    key: row.key,
    asked: row.asked,
    to: null,
    answer: { choice: 'A' },
    press: 'pot',
  };
  const aim = { workspaceId: workspace, where: onWork(work, ticket), agent, talk: null, language: 'en' };
  const things = { piece: pieceThing(aim.where.piece), question: questionThing(row), talk: talkThing(talk.id) };
  const last = async () => ((await call(awayRead, { workspaceId: workspace })) as AllTaken).rows[0];
  const move = (kind: 'piece' | 'question', id: string) => {
    work.boards.agents[id] = work.boards.agents[agent];
    (kind === 'piece' ? ticket : row).by = id;
  };
  return {
    call,
    listen,
    flush,
    reads,
    give,
    aim,
    row,
    things,
    last,
    move,
    recipients,
    messages,
    hidden,
    agents: work.boards.agents,
    cached: cached.boards,
    fresh: work.boards,
    freshRead: freshRead.mock,
  };
}

test('membership uses the current caller after the cache expires', async t => {
  const { call, aim, reads } = await host(t);
  await call(prepareWork, aim);
  t.mock.timers.tick(31000);
  await call(prepareWork, aim);
  await call(prepareWork, aim, true, true, 'second');
  assert.deepEqual(reads, ['caller', 'caller', 'second']);
});

for (const closed of [false, true])
  test(`all five sends outlive their calls with the sending window ${closed ? 'closed' : 'open'}`, async t => {
    const { call, listen, flush, give, aim, row } = await host(t);
    const close = listen('caller');
    listen('other');
    const preview = (await call(prepareWork, aim)) as object;
    await call(askWork, { ...aim, ...preview, said: 'How much sun?' });
    await call(giveAnswer, give);
    await call(followAsk, {
      workspaceId: workspace,
      kind: 'question',
      key: boxOf(row),
      said: 'Which size?',
      press: 'size',
    });
    await call(needTell, { workspaceId: workspace, key: aim.where.piece, since: at(1), language: 'en', press: 'need' });
    await call(awayDo, { workspaceId: workspace, ...questionThing(row), act: 'away', press: 'away' });
    if (closed) close();
    assert.deepEqual(await flush(), Array(5).fill(closed ? 'service' : 'caller'));
  });

test('only the sending window can supply a live author, even when another window read first', async t => {
  const { call, listen, flush, give } = await host(t);
  await call(readAnswers, {}, true, true, 'other');
  listen('caller');
  const duplicate = listen('caller');
  duplicate();
  listen('other');
  await call(giveAnswer, give);
  assert.deepEqual(await flush(), ['caller']);
});

for (const seated of [false, true])
  test(`a deleted asker leaves a copyable answer${seated ? ' for one explicit hand-over' : ' with nobody else'}`, async t => {
    const { call, flush, give, agents, cached, recipients, row } = await host(t);
    row.workspace = cached.questions[0].workspace = 'archived';
    if (seated) agents.other = cached.agents.other = { ...agents[agent], seat: 'paint' };
    delete agents[agent];
    delete cached.agents[agent];
    const press = { ...give, answer: { choice: 'A', words: 'Two coats' } };
    const history = async () => ((await call(readAnswers, {})) as { given: Given[] }).given;
    await call(giveAnswer, press);
    await flush();
    assert.deepEqual(recipients, []);
    const [lost] = await history();
    assert.deepEqual([lost.state, lost.choice, lost.words], ['gone', 'A', 'Two coats']);
    if (!seated) return;
    const hand = { ...press, to: 'other', press: 'next' };
    await call(giveAnswer, hand);
    await flush();
    await call(giveAnswer, hand);
    await flush();
    assert.deepEqual(recipients, ['other']);
    assert.deepEqual(
      (await history()).filter(r => r.state === 'sent').map(r => [r.to, r.choice, r.words]),
      [['other', 'A', 'Two coats']],
    );
  });

test('an asker deleted after the kept read leaves a recoverable answer on the first press', async t => {
  const { call, flush, give, agents, cached } = await host(t);
  delete agents[agent];
  assert.ok(cached.agents[agent]);
  const reply = (await call(giveAnswer, give)) as { missing?: boolean };
  assert.equal(reply.missing, true);
  assert.deepEqual(await flush(), []);
  assert.equal(((await call(readAnswers, {})) as { given: Given[] }).given[0].state, 'gone');
});

for (const issue of ['same', 'reopened', 'choice', 'words', 'signer', 'earlier', 'uncached'] as const)
  test(`changing an answer opened before its board receipt checks the original press: ${issue}`, async t => {
    const { call, give, row, flush, cached, recipients } = await host(t);
    const first = { choice: 'A', words: 'Two coats' };
    await call(giveAnswer, { ...give, kind: 'answer', answer: first });
    await flush();
    const [sent] = ((await call(readAnswers, {})) as { given: Given[] }).given;
    const prior = currentAnswer(row, sent)!;
    assert.equal(prior.at, at(5));
    assert.deepEqual(recipients, [agent]);
    row.waits = false;
    row.answer = {
      at: issue === 'earlier' ? at(4) : at(6),
      choice: issue === 'choice' || issue === 'uncached' ? 'B' : first.choice,
      words: issue === 'words' || issue === 'uncached' ? 'Three coats' : 'Two  coats',
      by: issue === 'signer' ? 'other' : agent,
    };
    if (issue !== 'uncached') Object.assign(cached.questions[0], row);
    const answer = { words: 'Use a smaller pot' };
    const change = { ...give, kind: 'answer', answer, change: issue === 'reopened' ? row.answer.at : prior.at };
    const press = (id: string) =>
      call(giveAnswer, { ...change, press: id.repeat(32) }) as Promise<{
        refused: boolean;
        changed?: string;
        given: Given[];
        drafts: Record<string, string>;
      }>;
    const result = await press('b');
    if (issue === 'same' || issue === 'reopened' || issue === 'words') {
      assert.equal(result.refused, false);
      assert.equal(result.given[0].from?.at, row.answer.at);
      await flush();
      assert.deepEqual(recipients, [agent, agent]);
      return;
    }
    for (const attempt of [result, await press('c')]) {
      assert.equal(attempt.refused, true);
      assert.equal(attempt.changed, prior.at);
      assert.equal(attempt.drafts[boxOf(row)], answer.words);
    }
    await flush();
    assert.deepEqual(recipients, [agent]);
  });

const request = '先用長木盆，試一週再說';
const nonPicks = ['A new plan: skip the paint', 'A-frame instead', "A's idea", 'A big coat', 'A＋C', 'A+C'];
const picks = [
  'A Dark red',
  'A Dark red in spring',
  'A - label',
  ...Array.from(',，、:：;；.。', mark => `A${mark} label`),
  'A(label)',
  'A（label）',
];
const records = [
  ...nonPicks.map(choice => [{ choice: 'A' }, choice, null, false] as const),
  ...picks.map(choice => [{ choice: 'A' }, choice, null, true] as const),
  [{ choice: 'A' }, 'A', 'Q1 A', true],
  [{ choice: 'A' }, 'A', 'Q1 選 A', true],
  [{ choice: 'A', words: 'Only in spring' }, 'A', 'A, but in spring', true],
  [{ choice: 'B' }, 'B：陶盆', 'Q1 B', true],
  [{ words: request }, '用長木盆，先試一週', 'Q1: 先用長木盆，試一週再說', true],
  [{ words: 'Two coats' }, null, 'Two  coats', true],
  [{ words: '要' }, null, '不要，先不做', false],
  [{ words: 'no' }, null, 'Chose B: another pot', false],
  [{ words: 'ok' }, null, 'It broke, stop', false],
  [{ words: 'Two coats' }, 'Short summary', 'Q1: Two\n coats today', false],
  [{ words: 'Two coats' }, 'Short summary', 'Q1: Two\n coats', true],
  [{ words: 'Two coats' }, null, 'Q1Two coats', true],
  [{ words: 'Two coats' }, null, 'Q1 ： 「Two coats」', true],
  [{ words: 'Two coats' }, null, 'Q1:“Two coats”', true],
  [{ words: 'Two coats' }, null, '"Two coats"', true],
  [{ words: 'Two coats' }, null, 'Q12: Two coats', false],
  [{ words: '2: Two coats' }, null, 'Q12: Two coats', false],
  [{ words: 'Two coats' }, null, 'Q1: 「“Two coats”」', false],
  [{ words: 'Two coats' }, null, 'Q1: 「Two coats”', false],
  [{ words: 'Two coats' }, null, 'Three coats', false],
  [{ words: 'Two coats' }, 'Two coats', null, false],
  [{ choice: 'A' }, 'B：陶盆', 'Q1 A', false],
  [{ choice: 'A' }, 'Apple', 'Q1 A', false],
] as const;

for (const during of [false, true])
  for (const [answer, choice, words, same] of records)
    test(`a board entry ${during ? 'during the hold' : 'before the correction'}: ${choice} / ${words}`, async t => {
      const { call, give, row, flush, recipients, messages } = await host(t);
      const input = { ...give, kind: 'answer' };
      await call(giveAnswer, { ...input, answer });
      await flush();
      const [sent] = ((await call(readAnswers, {})) as { given: Given[] }).given;
      const record = () => {
        row.waits = false;
        row.answer = { at: at(6), choice, words, by: agent };
      };
      if (!during) record();
      const change = { ...input, answer: { words: 'One coat' }, change: at(5), press: 'c'.repeat(32) };
      const result = (await call(giveAnswer, change)) as { refused: boolean; changed?: string };
      assert.equal(result.refused, !during && !same);
      if (result.refused) assert.equal(result.changed, change.change);
      if (during) record();
      await flush();
      const { drafts, given } = (await call(readAnswers, {})) as { drafts: Record<string, string>; given: Given[] };
      assert.equal(given[0].state, during && !same ? 'closed' : 'sent');
      assert.equal(drafts[boxOf(row)], same ? undefined : change.answer.words);
      assert.deepEqual(recipients, same ? [agent, agent] : [agent]);
      if (!same && 'words' in answer && words) assert.equal(currentAnswer(row, sent)?.said, words);
      if (!same && words === null && choice) {
        assert.equal(currentAnswer(row)?.choice, null);
        assert.equal(currentAnswer(row)?.said, choice);
      }
      if (same && 'choice' in answer) {
        assert.equal(currentAnswer(row)?.choice, answer.choice);
        assert.equal(given[0].from?.choice, answer.choice);
        assert.ok(messages[1].includes(`replace ${answer.choice}.`));
      }
    });

test('an option recorded with its label stays a letter through a second record in the hold', async t => {
  const { call, give, row, flush, messages } = await correction(t);
  row.answer!.choice = 'A: Dark red';
  const prior = currentAnswer(row);
  assert.equal(prior?.choice, 'A');
  assert.equal(prior?.said, 'Dark red');
  const reply = (await call(giveAnswer, give)) as { given: Given[] };
  assert.equal(reply.given[0].from?.choice, 'A');
  row.answer = { at: at(6), choice: 'A — Dark red', words: 'Q1 A', by: agent };
  await flush();
  assert.ok(messages[0].includes('replace A.'));
});

for (const when of ['never', 'before', 'after', 'during', 'different'] as const)
  test(`hand over a gone correction once with a board receipt ${when}`, async t => {
    const { call, give, row, flush, recipients, agents, messages } = await host(t);
    const input = { ...give, kind: 'answer' };
    await call(giveAnswer, input);
    await flush();
    agents.other = { ...agents[agent], seat: 'paint' };
    delete agents[agent];
    const record = () => {
      row.waits = false;
      row.answer = { at: at(6), by: agent, choice: when === 'different' ? 'B' : 'A', words: 'Q1 A' };
    };
    if (when === 'before') record();
    const edit = { ...input, change: at(5), press: 'b'.repeat(32), answer: { words: 'Use a clay pot' } };
    await call(giveAnswer, edit);
    await flush();
    const history = async () => (await call(readAnswers, {})) as { given: Given[]; history: Given[] };
    const [gone] = (await history()).given;
    assert.equal(gone.state, 'gone');
    assert.deepEqual(recipients, [agent]);
    if (when === 'after' || when === 'different') record();
    const hand = { ...edit, change: gone.from?.at, to: 'other', press: 'c'.repeat(32) };
    const reply = (await call(giveAnswer, hand)) as { refused: boolean };
    assert.equal(reply.refused, when === 'different');
    if (when === 'during') record();
    await flush();
    await call(giveAnswer, { ...hand, press: 'd'.repeat(32) });
    await flush();
    const sent = (await history()).history.filter(r => r.to === 'other');
    const refused = when === 'different';
    assert.deepEqual(recipients, refused ? [agent] : [agent, 'other']);
    assert.deepEqual(
      sent.map(r => r.said),
      refused ? [] : [edit.answer.words],
    );
    if (!refused) assert.ok(messages[1].includes(edit.answer.words));
  });

for (const returns of [true, false])
  test(`the first recipient signs the receipt during a correction hold, asker returns: ${returns}`, async t => {
    const { call, give, row, flush, agents, cached, recipients } = await host(t);
    const original = agents[agent];
    agents.other = cached.agents.other = { ...original, seat: 'paint' };
    delete agents[agent];
    delete cached.agents[agent];
    await call(giveAnswer, { ...give, kind: 'answer', to: 'other' });
    await flush();
    assert.deepEqual(recipients, ['other']);
    if (returns) agents[agent] = cached.agents[agent] = original;
    const edit = { ...give, kind: 'answer', change: at(5), answer: { choice: 'B' }, press: 'e'.repeat(32) };
    await call(giveAnswer, edit);
    row.waits = false;
    row.answer = { at: at(6), choice: 'A', words: null, by: 'other' };
    await flush();
    const { given } = (await call(readAnswers, {})) as { given: Given[] };
    assert.equal(given[0].state, returns ? 'sent' : 'gone');
    assert.deepEqual(recipients, returns ? ['other', agent] : ['other']);
  });

async function correction(t: TestContext) {
  const h = await host(t);
  for (const q of [h.row, h.cached.questions[0]]) {
    q.waits = false;
    q.answer = { at: at(1), choice: 'A', by: agent, words: null };
  }
  return {
    ...h,
    give: { ...h.give, press: 'b'.repeat(32), kind: 'answer', change: at(1), answer: { words: 'Two coats' } },
  };
}

async function pressChange(t: TestContext, surface: string, timing: string) {
  const h = await correction(t);
  const { call, give, agents, row, cached, freshRead } = h;
  agents.other = { ...agents[agent], seat: 'paint' };
  delete agents[agent];
  if (timing === 'on recheck') freshRead.mockImplementationOnce(async () => ({ ok: true, data: workOf(cached) }));
  const opened: unknown[] = [];
  const screen = { popped: surface === 'pane', say: (key: string) => key, open: (pop: unknown) => opened.push(pop) };
  const send = t.mock.fn();
  const { useSending: sending } = (await compiled('waiting.tsx', {
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './parts.tsx': { useScreen: () => screen },
    './answering.tsx': {
      useAnswering: () => ({
        draftOf: () => give.answer.words,
        boxOf: () => ({ value: give.answer.words }),
        pickOf: () => '',
        give: send,
      }),
    },
  })) as typeof import('../client/work/waiting.tsx');
  sending(row, false, () => opened.push('close'), currentAnswer(row)).enter?.();
  const [, { words, change }, , , missing] = send.mock.calls[0].arguments;
  const reply = (await call(giveAnswer, { ...give, answer: { words }, change })) as { missing: boolean };
  assert.equal(reply.missing, true);
  missing();
  assert.deepEqual(opened, screen.popped ? ['close'] : ['close', { kind: 'question', question: row }]);
  return h;
}

for (const timing of ['at the press', 'on recheck']) {
  for (const surface of ['pane', 'card'])
    test(`a correction from the ${surface} offers hand-over when the asker is gone ${timing}`, async t => {
      const { call, give, row, flush, recipients } = await pressChange(t, surface, timing);
      await flush();
      const {
        given: [gone],
      } = (await call(readAnswers, {})) as { given: Given[] };
      assert.equal(gone.state, 'gone');
      assert.equal(gone.said, give.answer.words);
      assert.equal(reachOf(row, gone, false), 'nobody');
      for (const state of ['failed', 'closed'] as const) {
        assert.equal(reachOf(row, { ...gone, state }, false), 'before');
      }
      assert.equal(reachOf(row, { ...gone, from: undefined }, false), 'before');
      row.answer = { at: at(6), choice: 'B', words: null, by: agent };
      const hand = { ...give, to: 'other', press: 'c'.repeat(32) };
      const result = (await call(giveAnswer, hand)) as { refused: boolean; changed?: string };
      assert.equal(result.refused, true);
      assert.equal(result.changed, give.change);
      await flush();
      assert.deepEqual(recipients, []);
    });
}

test('a change clears only the draft sent before the board lookup', async t => {
  const { call, give, row } = await correction(t);
  const box = boxOf(row);
  await call(draftAnswer, { box, text: give.answer.words });
  await call(draftAnswer, { box: optionOf(box), text: inOwnWords });
  const pending = call(giveAnswer, give);
  await call(draftAnswer, { box, text: 'Keep the edges dry' });
  await pending;
  const { drafts, given } = (await call(readAnswers, {})) as { drafts: Record<string, string>; given: Given[] };
  assert.equal(given[0].said, give.answer.words);
  assert.deepEqual(drafts, { [box]: 'Keep the edges dry' });
});

for (const kind of ['ask', 'change'])
  test(`a recent deletion leaves the ${kind} with its writer`, async t => {
    const { call, give, agents, flush, row, hidden } = kind === 'ask' ? await host(t) : await correction(t);
    const input =
      kind === 'ask' ? { ...give, kind, press: 'a'.repeat(32), answer: { words: 'How many coats?' } } : give;
    hidden.add(agent);
    await assert.rejects(call(giveAnswer, input));
    hidden.clear();
    delete agents[agent];
    const reply = (await call(giveAnswer, input)) as { missing?: boolean };
    assert.equal(reply.missing, true);
    assert.deepEqual(await flush(), []);
    const { drafts, given } = (await call(readAnswers, {})) as { drafts: Record<string, string>; given: Given[] };
    assert.equal(given[0].state, 'gone');
    if (kind === 'ask') assert.equal(drafts[boxOf(row)], 'How many coats?');
    else assert.equal(given[0].said, 'Two coats');
  });

test('a seated agent in a different project cannot receive the hand-over', async t => {
  const { call, give, agents, cached } = await host(t);
  agents.other = cached.agents.other = { ...agents[agent], workspaceId: 'far', seat: 'paint' };
  delete agents[agent];
  delete cached.agents[agent];
  await assert.rejects(call(giveAnswer, { ...give, to: 'other' }));
});

test('a hidden asker or incomplete list never offers a hand-over', async t => {
  const { call, flush, give, agents, hidden, cached, fresh } = await host(t);
  hidden.add(agent);
  await assert.rejects(call(giveAnswer, give));
  hidden.clear();
  delete agents[agent];
  delete cached.agents[agent];
  fresh.agents_read = cached.agents_read = false;
  await assert.rejects(call(giveAnswer, give));
  assert.deepEqual(await flush(), []);
  assert.deepEqual(((await call(readAnswers, {})) as { given: Given[] }).given, []);
});

test('an owner-only RPC cannot spend the service permission to send', async t => {
  const { call, give, flush } = await host(t);
  await assert.rejects(call(giveAnswer, give, false), Error);
  await assert.rejects(call(giveAnswer, give, true, false), Error);
  assert.deepEqual(((await call(readAnswers, {})) as { given: unknown[] }).given, []);
  assert.deepEqual(await flush(), []);
});

for (const kind of ['piece', 'question'] as const) {
  test(`putting a ${kind} back tells its current holder even while the cached board names the first`, async t => {
    const { call, things, move, flush, last, recipients, agents } = await host(t);
    const target = { workspaceId: workspace, ...things[kind] };
    await call(awayDo, { ...target, act: 'away', press: 'away' });
    await flush();
    move(kind, 'second');
    if (kind === 'question') delete agents[agent];
    await call(awayDo, { ...target, act: 'back', press: 'back' });
    await flush();
    assert.deepEqual(recipients, [agent, 'second']);
    assert.equal((await last()).state, 'sent');
  });
}

test('another handover during the hold needs a new press and the retry tells the newest holder', async t => {
  const { call, things, move, flush, last, recipients } = await host(t);
  const target = { workspaceId: workspace, ...things.piece };
  await call(awayDo, { ...target, act: 'away', press: 'away' });
  await flush();
  move('piece', 'second');
  await call(awayDo, { ...target, act: 'back', press: 'back' });
  move('piece', 'third');
  await flush();
  assert.equal((await last()).state, 'failed');
  assert.deepEqual(recipients, [agent]);
  await call(awayDo, { ...target, act: 'back', press: 'retry' });
  await flush();
  assert.deepEqual(recipients, [agent, 'third']);
  assert.equal((await last()).state, 'sent');
});

for (const kind of ['talk', 'question', 'piece'] as const)
  test(`a ${kind} with a deleted agent can be taken away and put back with write permission alone`, async t => {
    const { call, things, agents, flush, last } = await host(t);
    delete agents[agent];
    for (const act of ['away', 'back']) {
      const input = { workspaceId: workspace, ...things[kind], act, press: act };
      await assert.rejects(call(awayDo, input, false), Error);
      assert.notEqual((await last())?.act, act);
      await call(awayDo, input);
      assert.deepEqual(await flush(), []);
      const row = await last();
      assert.equal(row.act, act);
      assert.equal(row.state, kind === 'talk' ? 'sent' : 'gone');
    }
  });

test('a hidden holder blocks the act even when the former holder is visible', async t => {
  const { call, things, move, hidden, flush, last, recipients } = await host(t);
  const target = { workspaceId: workspace, ...things.piece };
  hidden.add(agent);
  const away = { ...target, act: 'away', press: 'away' };
  await assert.rejects(call(awayDo, away), Error);
  assert.equal(await last(), undefined);
  hidden.clear();
  await call(awayDo, away);
  await flush();
  move('piece', 'second');
  hidden.add('second');
  await assert.rejects(call(awayDo, { ...target, act: 'back', press: 'back' }), Error);
  await flush();
  assert.equal((await last()).act, 'away');
  assert.deepEqual(recipients, [agent]);
});

for (const act of ['first', 'request'] as const) {
  const input = { workspaceId: workspace, id: 'P2', act, owner: agent };
  test(`${act} requires write access and a visible owner before the hold`, async t => {
    const { call, flush } = await host(t);
    const change = t.mock.method(WorkCommand.prototype, 'move', async () => ({ why: null }));
    await assert.rejects(call(pieceMove, input, false));
    await assert.rejects(call(pieceMove, input, true, false));
    assert.deepEqual(await flush(), []);
    assert.equal(change.mock.callCount(), 0);
  });
  test(`${act} records once and tells its owner from the sending window after the handler returns`, async t => {
    const { call, listen, flush, recipients } = await host(t);
    const change = t.mock.method(WorkCommand.prototype, 'move', async () => ({ why: null }));
    const end = listen('caller');
    await call(pieceMove, input);
    assert.equal(change.mock.callCount(), 0);
    assert.deepEqual(await flush(), ['caller']);
    assert.deepEqual(recipients, [agent]);
    assert.equal(change.mock.callCount(), 1);
    end();
  });
}
