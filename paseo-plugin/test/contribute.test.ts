import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import { reachOf } from '../client/work/reach.ts';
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
import { compiled } from './compiled.ts';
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
  const cleanup = contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never);
  let sent = 0;
  const refresh = async () => {
    await slow.gate;
    return true;
  };
  const ref = () => ({ workspaceId: workspace, refresh, send: async () => sent++ });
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
  return { home, row, cleanup, call, give, follow, look, sentLater, slow };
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
async function paneOn(call: (rpc: unknown, input: object) => Promise<unknown>) {
  const held: unknown[] = [];
  let next = 0;
  const slotFor = (first: unknown) => {
    const slot = next++;
    if (!(slot in held)) held[slot] = first;
    return slot;
  };
  const react = {
    ...{ createContext: () => ({ Provider: 'Provider' }), useEffect: () => {} },
    useRef: (current: unknown) => held[slotFor({ current })],
    useState: (first: unknown) => {
      const slot = slotFor(first);
      return [held[slot], (to: unknown) => (held[slot] = typeof to === 'function' ? to(held[slot]) : to)];
    },
  };
  const host: { data?: object; dataUpdatedAt?: number } = {};
  const setQueryData = (_: unknown, data: object | ((old?: object) => object)) =>
    Object.assign(host, { data: typeof data === 'function' ? data(host.data) : data, dataUpdatedAt: Date.now() });
  const { AnsweringProvider } = (await compiled('answering.tsx', {
    ...{
      react,
      'react/jsx-runtime': jsx,
      './parts.tsx': { useAway: () => {}, useScreen: () => ({ work: { boards: { questions: [] } } }) },
      '../../shared/answer.ts': answers,
    },
    '@tanstack/react-query': { useQueryClient: () => ({ setQueryData }), useQuery: () => host },
    '@getpaseo/plugin/client': { useRpc: (rpc: unknown) => (input: object) => call(rpc, input) },
  })) as { AnsweringProvider: (props: object) => { props: { value: Pane } } };
  return () => {
    next = 0;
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

test('a picture the question no longer attaches is not read, also right after a read that had it', async t => {
  const home = await mkdtemp(join(tmpdir(), 'demo-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  setEnv(t, { HOME: home });
  const open = join(home, 'look.png');
  await writeFile(open, Buffer.from('\x89PNG\r\n\x1a\n and the rest of it', 'latin1'));
  const row = question({ files: [{ label: 'look', path: open, url: null, open, gone: false, too_big: false }] });
  let files = row.files;
  t.mock.method(Membership.prototype, 'projectRoots', async () => [{ root: row.folder, key: 'project' }]);
  t.mock.method(WorkCommand.prototype, 'command' as never, async () => ({
    ok: true,
    data: workOf({ questions: [{ ...row, files }] }),
  }));
  const handlers = new Map<unknown, (input: object, context: object) => Promise<Uint8Array>>();
  t.after(contribute({ handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as never));
  const read = async () =>
    handlers.get(pictureRead)?.({ workspaceId: workspace, key: row.key, asked: row.asked, index: 0 }, { paseo: {} });
  assert.equal((await read())?.[1], 'P'.charCodeAt(0));
  files = [];
  await assert.rejects(read());
});

test('a resting question accepts an answer, rests again on undo and loses its reminder only when sending', async t => {
  const { restRead, restPut } = await import('../shared/resting.ts');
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
