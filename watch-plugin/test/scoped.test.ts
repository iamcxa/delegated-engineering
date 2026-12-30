import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import contribute from '../index.server.ts';
import { DeTool } from '../server/de.ts';
import { DiscussionCommand } from '../server/discussion.ts';
import { WorkCommand } from '../server/work.ts';
import { boxOf, giveAnswer, holdFor, readAnswers } from '../shared/answer.ts';
import { awayDo, questionThing } from '../shared/away.ts';
import { followAsk } from '../shared/follow-up.ts';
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
  const row = question({ board, key: board + '#Q1' });
  const ticket = loneOf('T1', 'working', { board, needs: { what: 'choose a pot', since: at(1) } });
  const work = workOf({
    tickets: [ticket],
    questions: [row],
    starts: { [board]: at(0) },
    people: { [agent]: { name: 'Gardener', seat: null, workspaceId: workspace } },
  });
  for (const read of ['boards', 'fresh'] as const)
    t.mock.method(WorkCommand.prototype, read, async () => ({ ok: true, data: work }));
  t.mock.method(DeTool.prototype, 'tool', async () => ({ de: '/garden/de' }));
  t.mock.method(DiscussionCommand.prototype, 'read', async () => ({ ok: false, why: 'empty' }));
  const calls = new Map<unknown, (input: object | null, context: object) => Promise<unknown>>();
  const sent: string[] = [];
  const reads: string[] = [];
  function session(name: string, signal?: AbortSignal, visible = true) {
    const check = () => {
      if (signal?.aborted) throw new Error('expired ' + name);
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
              return visible;
            },
            send: async () => {
              check();
              sent.push(name);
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
  return { call, listen, flush, reads, give, aim, row };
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

test('an owner-only RPC cannot spend the service permission to send', async t => {
  const { call, give, flush } = await host(t);
  await assert.rejects(call(giveAnswer, give, false), Error);
  await assert.rejects(call(giveAnswer, give, true, false), Error);
  assert.deepEqual(((await call(readAnswers, {})) as { given: unknown[] }).given, []);
  assert.deepEqual(await flush(), []);
});
