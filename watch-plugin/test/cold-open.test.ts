import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { clock } from '../client/work/model.ts';
import { noticeOf } from '../client/work/notices.ts';
import { pillOf } from '../client/work/pill-says.ts';
import { sayIn } from '../client/work/words.ts';
import { Answers } from '../server/answers.ts';
import { WorkCommand } from '../server/work.ts';
import { workRead, type Question } from '../shared/work.ts';
import { de, fleetTools, endpoint } from './fleet-harness.ts';
import { agent, at, projectWithBoard, question, workOf, workspace } from './work-harness.ts';

for (const first of ['boards', 'work']) {
  test(`show ${first} while the other part still runs, then reopen from the dated pair`, async t => {
    const command = new WorkCommand(async () => ({ de }));
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let calls = 0;
    t.mock.method(command, 'command' as never, async (_root: string, part: string) => {
      calls++;
      if (part !== first) await held;
      return { ok: true, data: workOf({}, { at: at(part === 'boards' ? 0 : 1) }) };
    });
    const part = await command.open('garden');
    assert.equal(part.pending, first === 'boards' ? 'work' : 'boards');
    release();
    const full = await command.read('garden');
    assert.ok(full.ok);
    assert.equal(calls, 2);
    const preview = await command.open('garden');
    assert.equal(preview.pending, 'refresh');
    assert.ok(preview.ok && preview.data.at === at(0));
  });
}

test('a memory read filters open questions again and checks workspace access', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'question.ask', id: 'Q1', question: 'Sow now?' },
    { type: 'question.answer', id: 'Q1', words: 'Sow now' },
  ]);
  const read = endpoint([root]);
  const all = await new WorkCommand(async () => ({ de })).boards(root);
  assert.ok(all.ok);
  const key = all.data.boards.questions[0].key;
  const a = await read(workRead, { workspaceId: 'ws0', open: [key] });
  assert.equal(a.work?.boards.questions.length, 1);
  const b = await read(workRead, { workspaceId: 'ws0', phase: 'open' }, 'second');
  assert.equal(b.pending, 'refresh');
  assert.deepEqual(b.work?.boards.questions, []);
  assert.equal((await read(workRead, { workspaceId: 'ws0', phase: 'open' }, 'denied', [])).work, null);
});

test('an archived worker leads back to its registered owner without listing the archive', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Sow beans', by: 'worker' },
    { type: 'ticket.add', id: 'T1', title: 'Prepare soil', status: 'working', by: 'worker' },
    { type: 'question.ask', id: 'Q1', question: 'Which bed?', by: 'worker' },
    { type: 'question.ask', id: 'Q2', question: 'Water?', by: 'missing' },
  ]);
  await fleetTools(t, [{ id: agent, name: 'Gardener', cwd: root, labels: {} }]);
  execFileSync(de, ['piece', 'add', 'Plant lettuce', '--json'], {
    cwd: root,
    env: { ...process.env, PASEO_AGENT_ID: agent },
  });
  const asked: string[] = [];
  const api = {
    list: async ({ page, includeBackground }: { page: { cursor?: string }; includeBackground: boolean }) => {
      assert.equal(includeBackground, true);
      const entries = page.cursor
        ? [{ agent: { id: agent, workspaceId: workspace, title: 'Grower', createdAt: at(0), labels: {} } }]
        : [];
      return { entries, pageInfo: { hasMore: !page.cursor, nextCursor: 'last' } };
    },
    ref: (id: string) => ({
      refresh: async () => {
        asked.push(id);
        if (id === 'missing') return null;
        return {
          agent: { id, archivedAt: at(4), labels: { 'paseo.parent-agent-id': id === 'worker' ? 'parent' : agent } },
        };
      },
    }),
  };
  const command = new WorkCommand(async () => ({ de }), api as never);
  const read = await command.read(root);
  assert.ok(read.ok);
  assert.equal(read.data.boards.agents[agent]?.name, 'Grower');
  assert.deepEqual(asked.sort(), ['missing', 'parent', 'worker']);
  assert.equal(read.data.boards.agents.worker, undefined);
  assert.equal(read.data.register?.pieces.find(row => row.legacy)?.owner, agent);
  const fresh = await command.fresh(root);
  assert.ok(fresh.ok);
  assert.equal(fresh.data.boards.agents[agent]?.name, 'Gardener');
});

test('a failed lookup and unreadable full list never establish absence', async t => {
  const { root } = await projectWithBoard(t, [{ type: 'question.ask', id: 'Q1', question: 'Ready?' }]);
  await fleetTools(t, [{ id: 42 }]);
  let asked = false;
  const api = {
    list: async () => ({ entries: [], pageInfo: { hasMore: false } }),
    ref: () => ({
      refresh: async () => {
        asked = true;
        throw Error('offline');
      },
    }),
  };
  const read = await new WorkCommand(async () => ({ de }), api as never).read(root);
  assert.ok(asked);
  assert.ok(read.ok && !read.data.boards.agents_read);
});

test('a failed part cannot turn a good board into an empty page or replace the last complete pair', async t => {
  const command = new WorkCommand(async () => ({ de }));
  t.mock.method(command, 'command' as never, async (_root: string, part: string) => {
    if (part === 'work') throw Error('unavailable');
    return { ok: true, data: workOf({ starters: [agent] }) };
  });
  const key = 'garden';
  for (let attempt = 0; attempt < 2; attempt++) {
    const opened = await command.open(key);
    assert.ok(opened.ok && opened.data.boards.starters?.includes(agent));
    assert.equal(opened.pending, 'work');
    assert.equal((await command.read(key, undefined, 'work')).ok, false);
  }
});

for (const change of ['move', 'partial read', 'failed read', 'move during a read']) {
  test(`a ${change} discards the settled pair`, async t => {
    const root = process.cwd();
    const command = new WorkCommand(async () => ({ de: 'true' }));
    let changed = false;
    let release!: () => void;
    const held = new Promise<void>(ok => {
      release = ok;
    });
    t.mock.method(command, 'command' as never, async (_root: string, part: string) => {
      if (changed && part === 'boards') {
        if (change === 'failed read') throw Error('offline');
        if (change === 'partial read') return { ok: true, data: workOf({ agents_read: false }) };
        if (change === 'move during a read') await held;
      }
      return { ok: true, data: workOf() };
    });
    await command.read(root);
    assert.equal((await command.open(root)).pending, 'refresh');
    changed = true;
    command.lookAgain(root);
    const reading = change !== 'move' && command.read(root);
    if (change.startsWith('move'))
      await command.move(root, { act: 'first', owner: agent, id: 'P1', workspaceId: workspace });
    release();
    await reading;
    assert.notEqual((await command.open(root)).pending, 'refresh');
  });
}

async function observe(t: TestContext, read: (input: { phase: string; token?: string }) => Promise<unknown>) {
  const { QueryClient, QueryObserver } = await import('@tanstack/react-query');
  const { compiled } = await import('./compiled.ts');
  const client = new QueryClient();
  let observer: import('@tanstack/react-query').QueryObserver | undefined;
  t.after(() => {
    observer?.destroy();
    client.clear();
  });
  const { useWork: render } = compiled('reading.ts', {
    react: { useRef: () => ({ current: {} }), useEffect: () => {}, useState: () => [0, () => {}] },
    './stopped.ts': { watch: { stand: () => undefined } },
    '../../shared/work.ts': await import('../shared/work.ts'),
    '@getpaseo/plugin/client': { useRpc: () => read },
    '@tanstack/react-query': {
      useQuery: (options: import('@tanstack/react-query').QueryObserverOptions) => {
        if (!observer) {
          observer = new QueryObserver(client, options);
          observer.subscribe(() => {});
        }
        return observer.getCurrentResult();
      },
    },
  }) as typeof import('../client/work/reading.ts');
  return (pill = false) => ({ ...render('here', 'beds', pill), client });
}

function pillCount(mine: Question[]) {
  const pill = pillOf(sayIn(true), {
    blocks: { stops: 0, pieces: 0 },
    needs: [],
    questions: { mine: mine.map(q => ({ ...q, title: q.title ?? q.id })), others: [] },
  });
  return pill?.count ?? 0;
}

const history = workOf(
  {},
  {
    outcomes: [
      { id: 'garden', title: 'Flowers', state: 'moving', name: null, why: null, moved: null, pieces: [], bets: [] },
    ],
  },
);

for (const check of ['questions', 'missing history', 'last good history']) {
  test(`repeated history failures and recovery: ${check}`, async t => {
    const { root } = await projectWithBoard(t, []);
    const rpc = endpoint([root]);
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(1)) });
    let fail = check !== 'last good history';
    const rose = question();
    const tree = question({ key: 'garden#Q2', id: 'Q2', title: 'Which tree?' });
    const answered = { ...rose, waits: false, answer: { at: at(3), by: agent, choice: 'A', words: null } };
    let rows = [rose];
    let boards = 0;
    t.mock.method(WorkCommand.prototype, 'command' as never, async (_: string, part: string) => {
      if (part === 'work') {
        if (fail) throw Error('unavailable');
        return { ok: true, data: workOf({}, { at: at(0) }) };
      }
      boards++;
      return { ok: true, data: workOf({ questions: rows }, { at: new Date().toISOString() }) };
    });
    const phases: string[] = [];
    const show = await observe(t, async ({ phase }) => {
      phases.push(phase);
      return rpc(workRead, { phase, workspaceId: 'ws0' });
    });
    const message = (chinese = true) =>
      noticeOf(show().work!, sayIn(chinese), !!show().old, show().query.data?.historyFailed);
    await show().query.refetch({ cancelRefetch: false });
    if (check === 'missing history') {
      const say = sayIn(true);
      assert.equal(message(), say('historyUnread'));
      assert.equal(message(false), sayIn(false)('historyUnread'));
      const partial = workOf({ agents_read: false });
      assert.equal(noticeOf(partial, say, false, null), `${say('agentsUnread')}\n${say('historyUnread')}`);
    }
    const stamp = fail ? null : at(0);
    fail = true;
    t.mock.timers.tick(120_000);
    for (rows of [[rose, tree], [answered, tree], [answered], [answered, tree]]) {
      t.mock.timers.tick(20_000);
      const calls = phases.length;
      const reads = boards;
      await show().query.refetch();
      const mine = show(true).work?.boards.questions;
      assert.ok(mine);
      if (check === 'questions') {
        const waiting = rows.filter(q => q.waits);
        assert.deepEqual(
          show().work?.boards.questions.map(q => q.key),
          waiting.map(q => q.key),
        );
        assert.equal(pillCount(mine), waiting.length);
      }
      assert.equal(show().query.data?.historyFailed, stamp);
      for (const chinese of [true, false]) {
        const say = sayIn(chinese);
        assert.equal(message(chinese), stamp ? say('historyLastRead', { time: clock(stamp) }) : say('historyUnread'));
      }
      assert.equal(show().old, undefined);
      assert.equal(show().query.isError, false);
      assert.equal(phases.length - calls, 1);
      assert.equal(boards - reads, 1);
    }
    fail = false;
    t.mock.timers.tick(20_000);
    await show().query.refetch();
    assert.equal(message(), undefined);
    assert.equal(phases.filter(phase => phase === 'open').length, 1);
    assert.equal(show().query.data?.pending, undefined);
  });
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('a split open shares the history deadline even when boards take twelve seconds', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const command = new WorkCommand(async () => ({ de }));
  let histories = 0;
  t.mock.method(command, 'command' as never, async (_: string, part: string) => {
    if (part === 'work') {
      histories++;
      return new Promise(() => {});
    }
    await new Promise(resolve => setTimeout(resolve, 12_000));
    return { ok: true, data: workOf() };
  });
  const first = command.open('garden');
  t.mock.timers.tick(12_000);
  assert.equal((await first).pending, 'work');
  let failure: string | null | undefined;
  void command.read('garden', undefined, 'work').then(read => {
    failure = read.historyFailed;
  });
  t.mock.timers.tick(2999);
  await flush();
  assert.equal(failure, undefined);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(failure, null);
  assert.equal(histories, 1);
});

test('late history leaves questions and the pill live until the same command recovers', async t => {
  const { root } = await projectWithBoard(t, []);
  const rpc = endpoint([root]);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse(at(0)) });
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const first = question();
  const next = question({ id: 'Q2', key: 'garden#Q2' });
  let rows = [first];
  let histories = 0;
  t.mock.method(WorkCommand.prototype, 'command' as never, async (_: string, part: string) => {
    if (part === 'work') {
      if (++histories > 1) {
        await held;
        return { ok: true, data: history };
      }
      return { ok: true, data: workOf({}, { at: at(0) }) };
    }
    if (histories === 1) await new Promise(resolve => setTimeout(resolve, 12_000));
    return { ok: true, data: workOf({ questions: rows }, { at: new Date().toISOString() }) };
  });
  const read = (input: object = {}) => rpc(workRead, { ...input, workspaceId: 'ws0' });
  const original = await read();
  assert.ok(original.token);
  const show = await observe(t, read);
  await show().query.refetch({ cancelRefetch: false });
  assert.equal(show().query.data?.token, original.token);
  t.mock.timers.tick(120_000);
  const poll = show().query.refetch();
  await flush();
  t.mock.timers.tick(12_000);
  await flush();
  assert.ok(show().query.isFetching);
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(show().query.isFetching, false);
  await poll;
  assert.equal(show().query.data?.historyFailed, at(0));
  assert.equal(show().query.data?.token, undefined);
  const answered = { ...first, waits: false, answer: { at: at(3), by: agent, choice: 'A', words: null } };
  for (rows of [
    [first, next],
    [answered, next],
  ]) {
    t.mock.timers.tick(20_000);
    await show().query.refetch();
    assert.equal(show().query.data?.historyFailed, at(0));
    assert.equal(show().query.data?.token, undefined);
    const waiting = rows.filter(q => q.waits);
    assert.deepEqual(show().work?.boards.questions, waiting);
    assert.equal(pillCount(show(true).work!.boards.questions), waiting.length);
  }
  release();
  await flush();
  const reopened = await read({ phase: 'open' });
  assert.deepEqual(reopened.work?.boards.questions, [next]);
  await show().query.refetch();
  assert.equal(show().query.data?.historyFailed, undefined);
  assert.ok(show().query.data?.token);
  assert.deepEqual(show().work?.boards.questions, [next]);
  assert.deepEqual(show().work?.outcomes, history.outcomes);
  assert.equal(histories, 2);
});

for (const scenario of ['pill', 'timestamp', 'failures'] as const) {
  test(`a dated preview cannot pass for current work: ${scenario}`, async t => {
    const work = workOf({ questions: [question()] });
    const stamp = Date.parse(work.at);
    t.mock.timers.enable({ apis: ['Date'], now: stamp + (scenario === 'failures' ? 0 : 3 * 3600_000) });
    let opens = 0;
    let fail = true;
    let release!: () => void;
    const held = new Promise<void>(ok => {
      release = ok;
    });
    t.after(release);
    const show = await observe(t, async ({ phase }) => {
      if (phase === 'open') {
        opens++;
        return { work, why: null, pending: 'refresh' };
      }
      await held;
      return fail ? { work: null, why: 'unavailable' } : { work, why: null };
    });
    show();
    await flush();
    assert.equal(show().work, work);
    if (scenario === 'pill') assert.equal(show(true).work, undefined);
    if (scenario === 'timestamp') assert.equal(show().query.dataUpdatedAt, stamp);
    release();
    await flush();
    for (let i = 0; i < 8; i++) {
      t.mock.timers.tick(20000);
      await show().query.refetch();
    }
    assert.deepEqual([show().old, show().query.dataUpdatedAt, opens], [work.at, stamp, 1]);
    assert.equal(show(true).work, undefined);
    fail = false;
    await show().query.refetch();
    assert.ok(show(true).work);
    assert.equal(show().old, undefined);
  });
}

for (const pending of ['boards', 'work', 'refresh'] as const) {
  test(`one query publishes the first result while waiting for ${pending}`, async t => {
    const board = workOf({ starters: [agent] });
    const first = pending === 'boards' ? history : board;
    const phases: unknown[] = [];
    let solve!: () => void;
    const held = new Promise<void>(ok => {
      solve = ok;
    });
    const read = async ({ phase }: { phase: string }) => {
      phases.push(phase);
      if (phase !== 'open') await held;
      return phase === 'open'
        ? { work: first, why: null, pending }
        : { work: pending === 'work' ? history : board, why: null };
    };
    t.after(solve);
    const show = await observe(t, read);
    show();
    await flush();
    const partial = show();
    assert.deepEqual(phases, ['open', pending]);
    assert.equal(partial.work, pending === 'boards' ? undefined : first);
    assert.equal(partial.query.isFetching, true);
    solve();
    await flush();
    assert.deepEqual(show().work?.boards.starters, [agent]);
    if (pending !== 'refresh') assert.equal(show().work?.outcomes.length, 1);
    assert.equal(show().query.isFetching, false);
  });
}

async function polls(t: TestContext) {
  const { root } = await projectWithBoard(t, []);
  const rpc = endpoint([root]);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(0)) });
  const data = workOf({ questions: [question()] });
  const faults = new Set<string>();
  t.mock.method(WorkCommand.prototype, 'command' as never, async (_: string, part: string) => {
    if (faults.has(part)) throw Error('offline');
    return { ok: true, data: part === 'boards' ? { ...data, at: new Date().toISOString() } : workOf() };
  });
  const poll = (token?: string, open: string[] = [], session = 'first', visible = [root]) => {
    t.mock.timers.tick(20_000);
    return rpc(workRead, { workspaceId: 'ws0', token, open }, session, visible);
  };
  return { data, root, poll, faults, rpc };
}

test('an unchanged poll returns just a token and time until a new question arrives', async t => {
  const { poll, data } = await polls(t);
  const first = await poll();
  assert.ok(first.token);
  assert.ok((await poll('unknown')).work);
  assert.ok((await poll()).work);
  const same = await poll(first.token);
  assert.deepEqual(Object.keys(same).sort(), ['checkedAt', 'token']);
  assert.equal(same.token, first.token);
  assert.ok('checkedAt' in same);
  assert.equal(same.checkedAt, new Date().toISOString());
  data.boards.questions.push(question({ key: 'garden#Q2', id: 'Q2' }));
  const changed = await poll(first.token);
  assert.equal(changed.work?.boards.questions.length, 2);
  assert.notEqual(changed.token, first.token);
});

test('a changed picture is measured before comparison', async t => {
  const { poll, root, data } = await polls(t);
  const open = join(root, 'garden.gif');
  data.boards.questions[0].files.push({ label: null, open, path: open, url: null, gone: false, too_big: false });
  await writeFile(open, 'GIF89aAAAB');
  const first = await poll();
  assert.ok(first.token);
  await writeFile(open, 'GIF89aBAABx');
  const next = await poll(first.token);
  assert.notEqual(next.token, first.token);
  assert.notDeepEqual(
    next.work?.boards.questions[0].files[0].picture,
    first.work?.boards.questions[0].files[0].picture,
  );
});

test('an open question belongs only to the requesting filter and authorization still runs', async t => {
  const { poll, data } = await polls(t);
  const q = question({ key: 'garden#Q2', waits: false });
  data.boards.questions.push(q);
  const first = await poll(undefined, [q.key]);
  assert.ok(first.token);
  assert.equal(first.work?.boards.questions.length, 2);
  const other = await poll(first.token, [q.key], 'second');
  assert.ok(other.work);
  assert.notEqual(other.token, first.token);
  const next = await poll(first.token, []);
  assert.equal(next.work?.boards.questions.length, 1);
  assert.notEqual(next.token, first.token);
  assert.equal((await poll(next.token, [], 'denied', [])).work, null);
});

test('no partial or failed read is reusable', async t => {
  const { poll, data, faults, rpc } = await polls(t);
  const first = await poll();
  assert.ok(first.token);
  const boards = await rpc(workRead, { workspaceId: 'ws0', phase: 'boards' });
  assert.ok(boards.work && !boards.token);
  data.failed = ['unreadable card'];
  assert.equal((await poll(first.token)).token, undefined);
  data.failed = [];
  data.boards.agents_read = false;
  const partial = await poll(first.token);
  assert.equal(partial.token, undefined);
  assert.ok(partial.work);
  data.boards.agents_read = true;
  data.issues = [{ kind: 'register' }];
  assert.equal((await poll(first.token)).token, undefined);
  delete data.issues;
  t.mock.timers.tick(120_000);
  faults.add('work');
  const missing = await poll(first.token);
  assert.ok(missing.work);
  assert.equal(missing.token, undefined);
  assert.ok(missing.historyFailed);
  faults.add('boards');
  const failed = await poll(first.token);
  assert.equal(failed.token, undefined);
  assert.ok(failed.why);
});

test('unreadable answers prevent a match even when the boards look unchanged', async t => {
  const { poll } = await polls(t);
  const first = await poll();
  t.mock.method(Answers.prototype, 'read', async () => {
    throw Error('unreadable');
  });
  const reply = await poll(first.token);
  assert.ok(reply.work && !reply.token);
});

test('a match advances the cached read time and a new cache sends no token', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(0)) });
  const work = workOf({}, { at: at(0) });
  const sent: (string | undefined)[] = [];
  const read = async ({ token }: { token?: string }) => {
    sent.push(token);
    return token ? { token, checkedAt: at(3) } : { work, why: null, token: 'first' };
  };
  const show = await observe(t, read);
  await show().query.refetch({ cancelRefetch: false });
  t.mock.timers.tick(180_000);
  await show().query.refetch();
  assert.equal(show().work?.at, at(3));
  assert.equal(show().query.dataUpdatedAt, Date.now());
  assert.equal(show().work?.boards, work.boards);
  const other = await observe(t, read);
  await other().query.refetch({ cancelRefetch: false });
  assert.deepEqual(sent, [undefined, 'first', undefined]);
  const late = show().query.refetch();
  const newer = workOf({ questions: [question()] });
  show().client.setQueryData(['work', 'here', 'beds'], { work: newer, why: null, token: 'newer' });
  await late;
  assert.deepEqual(show().work?.boards.questions, newer.boards.questions);
});

test('a reply for a different token cannot date the current copy', async t => {
  const work = workOf();
  const show = await observe(t, async ({ phase }) =>
    phase === 'open' ? { work, why: null, token: 'mine' } : { token: 'another', checkedAt: at(5) },
  );
  await show().query.refetch({ cancelRefetch: false });
  await show().query.refetch();
  assert.equal(show().work?.at, work.at);
  assert.ok(show().query.isError);
});
