import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import { reachOf, standingOf } from '../client/work/reach.ts';
import contribute from '../index.server.ts';
import { DiscussionCommand } from '../server/discussion.ts';
import { Membership } from '../server/membership.ts';
import { WorkCommand } from '../server/work.ts';
import * as answers from '../shared/answer.ts';
import {
  boxOf,
  draftAnswer,
  giveAnswer,
  holdFor,
  lookForAnswer,
  optionOf,
  readAnswers,
  type Given,
} from '../shared/answer.ts';
import { followAsk, followLook } from '../shared/follow-up.ts';
import { pictureRead } from '../shared/picture.ts';
import { workRead } from '../shared/work.ts';
import * as reminders from '../shared/resting.ts';
import * as model from '../client/work/model.ts';
import { compiled, paneHooks } from './compiled.ts';
import { setEnv } from './fleet-harness.ts';
import { question, workOf, workspace } from './work-harness.ts';

test('Paseo can activate the contribution and call its cleanup', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});

const turns = async () => {
  for (let turn = 0; turn < 20; turn++) await new Promise(resolve => setImmediate(resolve));
};

// The plugin with one waiting question and a home folder of its own. `gate`: what its reads wait for.
async function pluginAt(t: TestContext, gate?: Promise<void>) {
  const slow = { gate };
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const row = question();
  t.mock.method(Membership.prototype, 'projectRoots', async () => [{ root: row.folder, key: 'project' }]);
  const boards = async () => {
    await slow.gate;
    return { ok: true, data: workOf({ questions: [row] }) };
  };
  for (const read of ['boards', 'fresh'] as const) t.mock.method(WorkCommand.prototype, read, boards);
  t.mock.method(DiscussionCommand.prototype, 'read', async () => {
    await slow.gate;
    return { ok: false, why: 'not read' };
  });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  const start = () => contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never);
  const cleanup = start();
  let sent = 0;
  const refresh = async () => {
    await slow.gate;
    return true;
  };
  const ref = () => ({
    workspaceId: workspace,
    refresh,
    current: () => ({ provider: 'codex' }),
    send: async () => sent++,
  });
  const call = async (rpc: unknown, input: object) => handlers.get(rpc)?.(input, { paseo: { agents: { ref } } });
  const said = 'As dark as you can';
  const pressed = { workspaceId: workspace, key: row.key, asked: row.asked, to: null };
  const give = (press?: string, words = said) => call(giveAnswer, { ...pressed, answer: { words }, press });
  const follow = (press?: string, words = said) =>
    call(followAsk, { workspaceId: workspace, kind: 'question', key: boxOf(row), said: words, press });
  const look = (press: string) => [
    call(lookForAnswer, { ...pressed, answer: { words: said }, press }),
    call(followLook, { workspaceId: workspace, press }),
  ];
  const sentLater = async () => {
    t.mock.timers.tick(holdFor);
    await new Promise(resolve => setImmediate(resolve));
    return sent;
  };
  return { home, row, cleanup, start, call, give, follow, look, sentLater, slow };
}

test('what he sent while the plugin was cleaned up is refused: nothing goes out and nothing is written', async t => {
  let open: () => void = () => {};
  const { home, cleanup, give, follow, sentLater } = await pluginAt(t, new Promise(resolve => (open = resolve)));
  const pending = [give(), follow()];
  cleanup();
  open();
  for (const one of pending) await assert.rejects(one);
  assert.deepEqual([await sentLater(), await readdir(home)], [0, []]);
});

test('a last write of the answers that fails leaves no follow-up to go out', async t => {
  const { home, cleanup, call, follow, sentLater } = await pluginAt(t);
  await follow();
  const block = join(home, '.local/state/delegated-engineering/pane/answers.json.new');
  await mkdir(block);
  await assert.rejects(call(draftAnswer, { box: 'k', text: 'half' }));
  assert.throws(() => cleanup());
  await rmdir(block);
  assert.equal(await sentLater(), 0);
});

test('a press that looked before the one of another pane went out does not go out after it', async t => {
  for (const kind of ['give', 'follow'] as const) {
    await t.test(kind, async t => {
      const { slow, sentLater, ...pane } = await pluginAt(t);
      const press = pane[kind];
      await press();
      assert.equal(await sentLater(), 1);
      // The agent's turn is over, and nothing came of it.
      t.mock.timers.tick(10_000);
      let open: () => void = () => {};
      slow.gate = new Promise(resolve => (open = resolve));
      const late = press('late', 'Late');
      await new Promise(resolve => setImmediate(resolve));
      slow.gate = undefined;
      const { refused } = (await press('newer', 'Newer')) as { refused: boolean };
      assert.deepEqual([refused, await sentLater()], [false, 2]);
      open();
      assert.equal(((await late) as { refused: boolean }).refused, true);
      assert.equal(await sentLater(), 2);
    });
  }
});

test('a press that looked while the one before was still held does not go out after it', async t => {
  let open: () => void = () => {};
  const { give, sentLater, slow } = await pluginAt(t);
  await give();
  slow.gate = new Promise(resolve => (open = resolve));
  const late = give('late', 'Late');
  await new Promise(resolve => setImmediate(resolve));
  slow.gate = undefined;
  assert.equal(await sentLater(), 1);
  open();
  assert.deepEqual([((await late) as { refused: boolean }).refused, await sentLater()], [true, 1]);
});

test('a press he was told did not arrive is refused when it comes in after that; one that is here is found', async t => {
  let open: () => void = () => {};
  const { give, follow, look, sentLater, slow } = await pluginAt(t, new Promise(resolve => (open = resolve)));
  const refusals = async (calls: Promise<unknown>[]) =>
    (await Promise.all(calls)).map(answer => (answer as { refused: boolean }).refused);
  const late = [give('one'), follow('one')];
  assert.deepEqual(await refusals(look('one')), [true, true]);
  open();
  assert.deepEqual([await refusals(late), await sentLater()], [[true, true], 0]);
  slow.gate = undefined;
  assert.deepEqual(await refusals([give('two'), follow('two')]), [false, false]);
  assert.deepEqual([await refusals(look('two')), await sentLater()], [[false, false], 2]);
});

test('an answer that did not arrive is in the box of a plugin that starts later, whatever else stood there', async t => {
  type Plugin = Awaited<ReturnType<typeof pluginAt>>;
  const other = ({ give }: Plugin) => give('other', 'Light');
  const cases: [string, (plugin: Plugin) => unknown, string[], string | null][] = [
    ['alone', () => {}, ['failed'], null],
    ['the agent he named is gone', () => {}, ['failed'], 'nobody'],
    ['another is held', other, ['Light'], null],
    ['another went out', async plugin => [await other(plugin), await plugin.sentLater()], ['Light'], null],
    ['the boards give no reply', ({ slow }) => void Object.assign(slow, { gate: new Promise(() => {}) }), [], null],
  ];
  for (const [name, before, standing, to] of cases) {
    await t.test(name, async t => {
      const plugin = await pluginAt(t);
      const { row, cleanup } = plugin;
      await before(plugin);
      const { key, asked } = row;
      const lost = { workspaceId: workspace, key, asked, answer: { choice: 'A', words: 'Dark' }, to, press: 'one' };
      const refusedBy = async (reply: Promise<unknown>) => ((await reply) as { refused: boolean }).refused;
      assert.equal(await refusedBy(plugin.call(lookForAnswer, lost)), true);
      await turns();
      cleanup();
      const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
      t.after(contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never));
      const call = async (rpc: unknown, input: object) => handlers.get(rpc)?.(input, { paseo: {} });
      const shown = (await call(readAnswers, {})) as answers.Kept;
      assert.deepEqual(shown.drafts, { [boxOf(row)]: 'Dark', [optionOf(boxOf(row))]: 'A' });
      const told = shown.given.map(one => (one.press === 'one' ? reachOf(row, one, true) : one.said));
      assert.deepEqual(told, standing);
      assert.equal(await refusedBy(call(lookForAnswer, lost)), true);
      assert.deepEqual(((await call(readAnswers, {})) as answers.Kept).drafts, shown.drafts);
    });
  }
});

type Pane = {
  held: Given[];
  leftOf: (due: number) => number;
  give: (row: object, answer: { choice: null; words: string }) => void;
  takeBack: (given: Given) => void;
  pressedOf: (row: object) => object | undefined;
};
// The panel's own calls to the plugin, from one pane, with its state held here instead of by React.
type Call = (rpc: unknown, input: object) => Promise<unknown>;
function hooksOn(call: Call) {
  const { react, begin } = paneHooks();
  const cache: Record<string, { data?: object; dataUpdatedAt?: number }> = {};
  const setQueryData = ([name]: string[], data: object | ((old?: object) => object)) => {
    cache[name] = { data: typeof data === 'function' ? data(cache[name]?.data) : data, dataUpdatedAt: Date.now() };
  };
  const modules = {
    react,
    'react/jsx-runtime': jsx,
    '../../shared/answer.ts': answers,
    '@tanstack/react-query': {
      useQueryClient: () => ({ setQueryData, cancelQueries: () => {} }),
      useQuery: ({ queryKey: [name] }: { queryKey: string[] }) => cache[name] ?? {},
    },
    '@getpaseo/plugin/client': { useRpc: (rpc: unknown) => (input: object) => call(rpc, input) },
  };
  return {
    modules,
    begin,
  };
}

async function paneOn(call: Call) {
  const { modules, begin } = hooksOn(call);
  const { AnsweringProvider } = (await compiled('answering.tsx', {
    ...modules,
    './parts.tsx': { useAway: () => {}, useScreen: () => ({ work: { boards: { questions: [] } } }) },
  })) as { AnsweringProvider: (props: object) => { props: { value: Pane } } };
  return () => {
    begin();
    return AnsweringProvider({ hostId: 'host', workspaceId: workspace }).props.value;
  };
}

test('taking an answer back in one pane leaves a newer one from another pane', async t => {
  const { row, call, sentLater } = await pluginAt(t);
  const [one, other] = [await paneOn(call), await paneOn(call)];
  one().give(row, { choice: null, words: 'Dark' });
  await turns();
  const [first] = one().held;
  one().takeBack(first);
  await turns();
  // The clock stands still: both answers have the same time.
  other().give(row, { choice: null, words: 'Light' });
  await turns();
  one().takeBack(first);
  await turns();
  const { given } = (await call(readAnswers, {})) as answers.Kept;
  assert.deepEqual([given.map(({ said }) => said), await sentLater()], [['Light'], 1]);
});

test('an answer can be taken back once the host has it, also when the read after it never ends', async t => {
  const { row, call } = await pluginAt(t);
  const pane = await paneOn((rpc, input) => (rpc === readAnswers ? new Promise(() => {}) : call(rpc, input)));
  pane().give(row, { choice: null, words: 'Dark' });
  await turns();
  const { held, leftOf, pressedOf } = pane();
  assert.deepEqual([held.map(({ due }) => leftOf(due)), pressedOf(row)], [[holdFor], undefined]);
});

test('a reply that comes late does not lengthen the time to take an answer back', async t => {
  const { row, call } = await pluginAt(t);
  const pane = await paneOn(async (rpc, input) => {
    const reply = await call(rpc, input);
    await new Promise(resolve => setTimeout(resolve, 2000));
    return reply;
  });
  const start = Date.now();
  pane().give(row, { choice: null, words: 'Dark' });
  for (let second = 0; second < 4; second++) {
    await turns();
    t.mock.timers.tick(1000);
    await turns();
    for (const { due } of pane().held) assert.ok(pane().leftOf(due) <= 5000 - (Date.now() - start), `second ${second}`);
  }
  assert.equal(pane().held.length, 1);
});

async function pictureBoard(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  const open = join(home, 'look.png');
  await writeFile(open, Buffer.from('\x89PNG\r\n\x1a\n and the rest of it', 'latin1'));
  const row = question({ files: [{ label: 'look', path: open, url: null, open, gone: false, too_big: false }] });
  const board = { questions: [row], runs: 0, failed: false, pause: async () => {} };
  let work!: WorkCommand;
  t.mock.method(Membership.prototype, 'projectRoots', async (id: string) => [
    { root: id === workspace ? row.folder : '/other', key: id },
  ]);
  t.mock.method(
    WorkCommand.prototype,
    'command' as never,
    async function (this: WorkCommand, root: string, part: string) {
      if (part !== 'boards') return { ok: true, data: workOf() };
      work = this;
      board.runs++;
      await board.pause();
      if (board.failed) return { ok: false, why: 'unavailable' };
      return { ok: true, data: workOf({ questions: root === row.folder ? board.questions : [] }) };
    },
  );
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  t.after(contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never));
  const context = { paseo: {} };
  const input = { workspaceId: workspace, key: row.key, asked: row.asked, index: 0 };
  const read = async (more: Partial<typeof input> = {}) => {
    const bytes = await handlers.get(pictureRead)?.({ ...input, ...more }, context);
    assert.ok(bytes instanceof Uint8Array);
    return bytes;
  };
  await handlers.get(workRead)?.({ workspaceId: workspace }, context);
  assert.equal(board.runs, 1);
  return { read, row, board, work };
}

test('a picture uses the last board even past its keep time', async t => {
  t.mock.timers.enable({ apis: ['Date'] });
  const { read, board } = await pictureBoard(t);
  t.mock.timers.tick(300_000);
  assert.equal((await read())[1], 'P'.charCodeAt(0));
  assert.equal(board.runs, 1);
});

test('a picture needs no second command while a fresh board read is running', async t => {
  const { read, board, work, row } = await pictureBoard(t);
  let release!: () => void;
  const paused = new Promise<void>(resolve => {
    board.pause = () =>
      new Promise<void>(resume => {
        release = resume;
        resolve();
      });
  });
  const pending = work.fresh(row.folder);
  await paused;
  board.pause = async () => {};
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    release();
  }, 2000);
  try {
    assert.equal((await read())[1], 'P'.charCodeAt(0));
    assert.equal(timedOut, false, 'the picture must arrive before the board is released');
    assert.equal(board.runs, 2);
  } finally {
    clearTimeout(timer);
    release();
    await pending;
  }
});

test('a failed board read leaves the last successful picture available', async t => {
  const { read, board, work, row } = await pictureBoard(t);
  board.failed = true;
  assert.equal((await work.fresh(row.folder)).ok, false);
  assert.equal((await read())[1], 'P'.charCodeAt(0));
  assert.equal(board.runs, 2);
});

test('a picture missing by key, asked time or index gets one fresh lookup', async t => {
  const { read, board, row } = await pictureBoard(t);
  await assert.rejects(read({ key: 'missing' }), /question/);
  assert.equal(board.runs, 2);
  await assert.rejects(read({ asked: 'later' }), /question/);
  assert.equal(board.runs, 3);
  board.questions = [{ ...row, files: [...row.files, ...row.files] }];
  assert.equal((await read({ index: 1 }))[1], 'P'.charCodeAt(0));
  assert.equal(board.runs, 4);
  await read({ index: 1 });
  assert.equal(board.runs, 4);
});

test('another project cannot read the picture or displace the first project’s reading', async t => {
  const { read, board } = await pictureBoard(t);
  await assert.rejects(read({ workspaceId: 'other' }), /question/);
  assert.equal(board.runs, 2);
  await read();
  assert.equal(board.runs, 2);
});

test('answers still read afresh and a newer board replaces the attached pictures', async t => {
  const { read, board, work, row } = await pictureBoard(t);
  board.questions = [{ ...row, waits: false, files: [] }];
  assert.equal(await work.openQuestion({ ...row, title: 'Paint' }), undefined);
  assert.equal(board.runs, 2);
  await assert.rejects(read(), /question/);
  assert.equal(board.runs, 3);
});

test('a resting question accepts an answer, rests again on undo and loses its reminder when sending', async t => {
  const { restRead, restPut } = reminders;
  const { call, cleanup, give, row, sentLater } = await pluginAt(t);
  t.after(cleanup);
  const until = Date.now() + 3600000;
  const read = async () => (await call(restRead, {})) as { rows: { until: number }[] };
  await call(restPut, { workspaceId: workspace, key: row.key, asked: row.asked, until });
  t.mock.timers.tick(holdFor);
  const { given } = (await give('first')) as answers.Kept;
  assert.equal(given[0].state, 'held');
  t.mock.timers.tick(holdFor - 1);
  await call(answers.takeAnswerBack, { id: answers.idIn(boxOf(row), given[0]) });
  assert.equal(await sentLater(), 0);
  assert.equal((await read()).rows[0].until, until);
  await give('second');
  assert.equal(await sentLater(), 1);
  assert.deepEqual((await read()).rows, []);
});

async function putOff(t: TestContext, call: Call, row: ReturnType<typeof question>) {
  const target = { workspaceId: workspace, key: row.key, asked: row.asked };
  const until = Date.now() + 3600000;
  await call(reminders.restPut, { ...target, until });
  t.mock.timers.tick(holdFor);
  return { target, until };
}

for (const failure of ['restart during hold', 'lost press', 'write failure'] as const) {
  test(`a failed answer ends its reminder and waits again after a ${failure}`, async t => {
    const { call, cleanup, start, home, give, row, sentLater } = await pluginAt(t);
    const { target, until } = await putOff(t, call, row);
    if (failure === 'restart during hold') {
      await give('first');
      t.mock.timers.tick(1000);
      cleanup();
      t.after(start());
    } else {
      t.after(cleanup);
      if (failure === 'lost press') {
        await call(lookForAnswer, { ...target, press: 'lost', answer: { choice: 'A' }, to: null });
        await turns();
      } else {
        await give('first');
        const block = join(home, '.local/state/delegated-engineering/pane/answers.json.new');
        await mkdir(block);
        t.mock.method(console, 'error', () => {});
        assert.equal(await sentLater(), 0);
        await rmdir(block);
      }
    }
    const {
      given: [given],
    } = (await call(readAnswers, {})) as answers.Kept;
    const reach = reachOf(row, given, true);
    assert.equal(reach, 'failed');
    const { rows, now } = (await call(reminders.restRead, {})) as reminders.AllRests;
    const rest = rows[0] && reminders.restOf(rows[0], time => time - now);
    assert.equal(standingOf(row, { given, reach, rest }), 'open');
    assert.deepEqual(rows, []);
    assert.equal(await sentLater(), 0);
    await call(reminders.restPut, { ...target, until });
  });
}

async function laterOn(call: Call) {
  const { modules, begin } = hooksOn(call);
  const { useResting } = (await compiled('resting.ts', {
    ...modules,
    '../../shared/resting.ts': reminders,
    './answering.tsx': await compiled('answering.tsx', modules),
  })) as typeof import('../client/work/resting.ts');
  return () => {
    begin();
    return useResting('host', workspace);
  };
}

test('a reminder from another page counts with its stored time but its undo belongs there', async t => {
  const { call, row, cleanup } = await pluginAt(t);
  t.after(cleanup);
  const first = await laterOn(call);
  const second = await laterOn(call);
  const until = Date.now() + 3600000;
  assert.equal(await first().put(row, until), true);
  assert.equal(await second().put(row, until + 3600000), true);
  assert.equal(second().of(row)?.until, until);
  assert.ok(!second().lost);
  assert.equal(first().here.length, 1);
  assert.deepEqual(second().here, []);
  t.mock.timers.setTime(until);
  assert.equal(await second().put(row, until), false, 'an expired deadline cannot count as a new reminder');
});

test('a refused reminder without a future time of its own has a reminder failure sentence in both languages', async t => {
  const { call, row, cleanup } = await pluginAt(t);
  t.after(cleanup);
  const page = await laterOn(call);
  const other = { ...row, asked: '2026-01-02T00:00:00Z' };
  const until = Date.now() + 3600000;
  await page().put(row, until);
  assert.equal(await page().put(other, until), false);
  const { sayIn } = (await compiled('words.ts', {
    '@getpaseo/plugin/client': { defineTranslations: () => ({}) },
  })) as typeof import('../client/work/words.ts');
  for (const chinese of [true, false]) {
    const { LaterNote } = (await compiled('later.tsx', {
      'react/jsx-runtime': jsx,
      '../../shared/answer.ts': answers,
      './model.ts': model,
      './parts.tsx': { Words: 'Words', useScreen: () => ({ say: sayIn(chinese) }) },
      './answering.tsx': { useAnswering: () => ({ resting: page() }) },
    })) as { LaterNote: (props: object) => { props: { children: { props: { children: string } }[] } } };
    const note = LaterNote({ question: other }).props.children[1];
    assert.equal(
      note.props.children,
      chinese ? '沒能設好提醒，這題還在等你。' : 'Could not set the reminder. This question is still waiting for you.',
    );
  }
});

test('a refused answer ends the reminder even when the board cannot be read, unless another answer is held', async t => {
  const { call, cleanup, give, row } = await pluginAt(t);
  t.after(cleanup);
  const { target, until } = await putOff(t, call, row);
  const {
    given: [held],
  } = (await give('first')) as answers.Kept;
  t.mock.method(WorkCommand.prototype, 'boards', async () => ({ ok: false, why: 'unreadable' }));
  t.mock.method(console, 'error', () => {});
  const tryAgain = async (press: string) => {
    const input = { ...target, answer: { words: 'Two coats' }, to: null, press };
    await assert.rejects(call(giveAnswer, input));
    const result = (await call(lookForAnswer, input)) as answers.Kept & { refused: boolean };
    assert.ok(result.refused);
    assert.equal(result.drafts[boxOf(row)], 'Two coats');
    await turns();
    return ((await call(reminders.restRead, {})) as reminders.AllRests).rows;
  };
  assert.equal((await tryAgain('second'))[0]?.until, until);
  await call(answers.takeAnswerBack, { id: answers.idIn(boxOf(row), held) });
  assert.deepEqual(await tryAgain('third'), []);
});

test('a lost reply to a stored reminder leaves its exact undo on the pill for this page', async t => {
  const { call, cleanup, row } = await pluginAt(t);
  t.after(cleanup);
  const page = await laterOn(async (rpc, input) => {
    const result = await call(rpc, input);
    if (rpc === reminders.restPut) throw new Error('reply lost');
    return result;
  });
  const until = Date.now() + 3600000;
  assert.equal(await page().put(row, until), true);
  const stored = (await call(reminders.restRead, {})) as reminders.AllRests;
  assert.deepEqual(page().here, stored.rows);
  const [press] = page().here;
  assert.equal(press.due, Date.now() + holdFor);
  assert.equal(await page().end(row, until, press.due), true);
  assert.equal(page().of(row), undefined);
});

for (const delayed of [false, true]) {
  test(`a ${delayed ? 'delayed board read' : 'second look'} for the same refused press leaves a later reminder alone`, async t => {
    const { call, cleanup, row, slow } = await pluginAt(t);
    t.after(cleanup);
    const target = { workspaceId: workspace, key: row.key, asked: row.asked };
    const until = Date.now() + 3600000;
    const read = async () => ((await call(reminders.restRead, {})) as reminders.AllRests).rows.map(r => r.until);
    const look = () => call(lookForAnswer, { ...target, answer: { words: 'Blue' }, press: 'lost', to: null });
    await call(reminders.restPut, { ...target, until });
    let release = () => {};
    if (delayed) slow.gate = new Promise(resolve => (release = resolve));
    await look();
    await turns();
    assert.deepEqual(await read(), []);
    slow.gate = undefined;
    await call(reminders.restPut, { ...target, until: until + 5000 });
    assert.deepEqual(await read(), [until + 5000]);
    if (delayed) release();
    else await look();
    await turns();
    assert.deepEqual(await read(), [until + 5000]);
  });
}

test('opening the set-aside list clears only its own failed undo', async t => {
  const { call, row, cleanup } = await pluginAt(t);
  t.after(cleanup);
  const page = await laterOn(async (rpc, input) => {
    if (rpc === reminders.restEnd) throw Error('offline');
    return call(rpc, input);
  });
  const until = Date.now() + 3600000;
  await page().put(row, until);
  await page().end(row, until, page().of(row)?.due);
  const { sayIn } = await import('../client/work/words.ts');
  const opened: string[] = [];
  const { RestLine } = (await compiled('later.tsx', {
    'react/jsx-runtime': jsx,
    '../../shared/answer.ts': answers,
    './model.ts': model,
    './acts.tsx': { icons: {} },
    './parts.tsx': {
      Press: 'Press',
      useScreen: () => ({ colors: {}, say: sayIn(true), open: (pop: { kind: string }) => opened.push(pop.kind) }),
    },
    './answering.tsx': { useAnswering: () => ({ resting: page() }) },
  })) as { RestLine: (props: object) => { props: { onPress: () => void; label: string } } };
  const line = (q: typeof row) => RestLine({ rows: [{ question: q, rest: page().of(row) }] }).props;
  line({ ...row, key: 'other' }).onPress();
  assert.ok(line(row).label.includes(`沒能收回 ${row.id}，它還放著。`));
  line(row).onPress();
  assert.deepEqual(opened, ['later', 'later']);
  assert.equal(page().lost, undefined);
  assert.equal(page().notice, undefined);
  assert.ok(page().of(row));
});

for (const undo of [true, false]) {
  test(`a failed reminder ${undo ? 'undo' : 'recall'} says what failed at the press and on the page`, async t => {
    const { call, row, cleanup } = await pluginAt(t);
    t.after(cleanup);
    let fail = true;
    const page = await laterOn(async (rpc, input) => {
      if (fail && rpc === reminders.restEnd) throw new Error('offline');
      return call(rpc, input);
    });
    const until = Date.now() + 3600000;
    await page().put(row, until);
    if (!undo) t.mock.timers.tick(holdFor);
    const rest = page().of(row);
    assert.equal(await page().end(row, until, rest?.due), false);
    assert.equal(page().notice, undo ? 'undoRestFailed' : undefined);
    const { sayIn } = await import('../client/work/words.ts');
    for (const chinese of [true, false]) {
      const want = undo
        ? chinese
          ? `沒能收回 ${row.id}，它還放著。`
          : `Could not undo. ${row.id} is still set aside.`
        : chinese
          ? '沒能叫回來，這題還放著。'
          : 'Could not bring it back. This question is still set aside.';
      type Node = { props: { children: Node[] | string; line: () => Node } };
      const { LaterNote, RestCount } = (await compiled('later.tsx', {
        'react/jsx-runtime': jsx,
        '../../shared/answer.ts': answers,
        './model.ts': model,
        './frame.tsx': { useShow: () => () => {} },
        './counting.tsx': { Counting: 'Counting', NumberedLine: 'Line' },
        './rows.tsx': { Small: 'Small' },
        './parts.tsx': { Words: 'Words', useScreen: () => ({ say: sayIn(chinese), work: workOf() }) },
        './answering.tsx': { useAnswering: () => ({ resting: page() }) },
      })) as Record<string, (props: object) => Node>;
      const props = { question: row, rest };
      const includes = (node: Node) => JSON.stringify(node).includes(want);
      assert.ok(includes(LaterNote(props)));
      if (undo) assert.ok(includes(RestCount(props).props.line()));
    }
    t.mock.timers.tick(holdFor);
    assert.equal(page().notice, undefined);
    assert.equal(page().lost?.word, undo ? 'undoRestFailed' : 'wakeFailed');
    fail = false;
    assert.equal(await page().end(row, until), true);
    assert.ok(!page().lost);
  });
}

test('only an agent question takes an ask or a change, and a simultaneous press retains its own text', async t => {
  const { row, call, cleanup } = await pluginAt(t);
  const input = {
    workspaceId: workspace,
    key: row.key,
    asked: row.asked,
    to: null,
    answer: { words: 'Later?' },
    kind: 'ask',
  };
  const press = async (n: string, more = {}) =>
    (await call(giveAnswer, { ...input, ...more, press: n.repeat(32) })) as answers.Kept & { refused: boolean };
  const other = await press('d', { to: 'other' });
  assert.ok(other.refused);
  assert.equal(other.drafts[boxOf(row)], input.answer.words);
  const by = row.by;
  row.by = null;
  assert.equal((await press('a')).refused, true);
  row.by = by;
  row.answer = { at: row.asked, choice: null, words: 'Soon', by };
  row.waits = false;
  const change = { kind: 'answer', change: row.asked };
  const first = await press('b', change);
  assert.equal(first.given[0].from?.said, 'Soon');
  const second = await press('c', { ...change, answer: { words: 'Tomorrow' } });
  assert.equal(second.refused, true);
  assert.equal(second.drafts[boxOf(row)], 'Tomorrow');
  const sent = { ...first.given[0], state: 'sent' as const, linked: { answer: 'Done', at: row.asked } };
  assert.equal(answers.currentAnswer(row, sent)?.said, 'Soon');
  assert.equal(answers.currentAnswer({ ...row, answer: null }, sent), undefined);
  assert.equal(reachOf({ ...row, waits: true, answer: null }, sent, true), 'back');
  cleanup();
});
