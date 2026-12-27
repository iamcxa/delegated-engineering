import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import type { Box } from '../client/work/answering.tsx';
import * as model from '../client/work/model.ts';
import { reachIn } from '../client/work/reach.ts';
import { agent, at, question, workOf } from './work-harness.ts';

async function compiled(file: string, modules: Record<string, unknown>) {
  const filename = fileURLToPath(new URL(`../client/work/${file}`, import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ['exports', 'require'], { filename })(exports, (name: string) => modules[name] ?? {});
  return exports;
}

type Save = (key: string, text: string) => Promise<unknown>;
type Typed = {
  typed: Record<string, { text: string; failed?: boolean }>;
  type: (key: string, text: string) => void;
  show: (key: string, text: string) => void;
  boxOf: (key: string) => Required<Box>;
  forget: (key: string) => void;
};
// The real hook in one pane, with its state and its end held here instead of by React.
async function paneWith(save: Save, reading = false) {
  let state: Typed['typed'] = {};
  let ref: object | undefined;
  let close: () => void = () => {};
  let begun = false;
  const react = {
    createContext: () => ({}),
    useState: () => [state, (next: (before: Typed['typed']) => Typed['typed']) => (state = next(state))],
    useRef: (current: object) => (ref ??= { current }),
    useEffect: (effect: () => () => void) => {
      if (!begun) close = effect();
      begun = true;
    },
  };
  const { useTyped } = (await compiled('answering.tsx', { react, 'react/jsx-runtime': jsx })) as {
    useTyped: (save: Save, hosted?: Record<string, string>) => Typed;
  };
  const hosted: Record<string, string> = {};
  const host = { hosted: reading ? undefined : hosted };
  const now = () => useTyped(save, host.hosted);
  now();
  const answered = () => {
    host.hosted = hosted;
  };
  return { now, hosted, answered, close: () => close() };
}
const turn = () => new Promise(resolve => setImmediate(resolve));

test('what he typed last is saved when the pane closes, and once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: unknown[] = [];
  const pane = await paneWith(async (...edit) => saved.push(edit));
  pane.now().type('k', 'hal');
  t.mock.timers.tick(100);
  pane.now().type('k', 'half');
  t.mock.timers.tick(100);
  pane.close();
  t.mock.timers.tick(1000);
  assert.deepEqual(saved, [['k', 'half']]);
});

test('an edit is sent once, and then the pane shows what the host has', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: string[] = [];
  const pane = await paneWith(async key => saved.push(key));
  pane.now().type('first', 'old words');
  t.mock.timers.tick(400);
  await turn();
  assert.deepEqual(pane.now().typed, {});
  pane.now().type('second', 'words');
  t.mock.timers.tick(400);
  assert.deepEqual(saved, ['first', 'second']);
});

test('a save that fails is shown and tried again, until it is saved or he sends the words', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: string[] = [];
  const pane = await paneWith(async (_key, text) => {
    saved.push(text);
    if (saved.length !== 2) throw new Error('disk full');
  });
  pane.now().type('k', 'half');
  t.mock.timers.tick(400);
  await turn();
  assert.deepEqual(pane.now().typed, { k: { text: 'half', failed: true } });
  t.mock.timers.tick(5000);
  await turn();
  assert.deepEqual([saved, pane.now().typed], [['half', 'half'], {}]);
  pane.now().type('k', 'sent');
  pane.now().forget('k');
  await turn();
  t.mock.timers.tick(5000);
  assert.deepEqual([saved, pane.now().typed], [['half', 'half', 'sent'], {}]);
});

test('leaving the box saves at once; while it is open it keeps its text, and the next one shows what the host has', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: string[] = [];
  const pane = await paneWith(async (_key, text) => saved.push(text));
  const box = () => pane.now().boxOf('k');
  pane.hosted.k = 'before';
  box().onOpen();
  pane.hosted.k = 'from another pane';
  assert.equal(box().value, 'before');
  box().onChange('mine');
  box().onSave();
  assert.deepEqual(saved, ['mine']);
  await turn();
  pane.hosted.k = 'from another pane again';
  assert.equal(box().value, 'mine');
  box().onChange('mine, more');
  box().onLeave();
  assert.deepEqual(saved, ['mine', 'mine, more']);
  await turn();
  assert.equal(box().value, 'from another pane again');
  pane.now().show('k', 'refused');
  box().onOpen();
  assert.equal(box().value, 'refused');
});

test('a box opened before the host answered stays as it was, and the next one shows what the host has', async () => {
  const pane = await paneWith(async () => {}, true);
  const box = () => pane.now().boxOf('k');
  box().onOpen();
  pane.hosted.k = 'kept before';
  pane.answered();
  assert.equal(box().value, '');
  box().onLeave();
  box().onOpen();
  assert.equal(box().value, 'kept before');
});

test('an answered question shows what he sent beside what the agent noted, when the two differ', async () => {
  const noted = { choice: null, words: 'He wants it dark', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer: noted });
  const work = workOf({ questions: [row] });
  const parts = { Words: 'Words', useScreen: () => ({ colors: {}, say: (key: string) => key, work }) };
  type Node = { type: unknown; props: { children?: unknown } };
  const read = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(read);
    const { type, props } = (node || {}) as Node;
    return typeof type === 'function' ? read(type(props)) : read(props?.children ?? []);
  };
  for (const [said, shown] of [
    ['As dark as you can', ['youSent', 'As dark as you can', 'youWroteNoted', noted.words]],
    [` ${noted.words}\n`, ['youWrote', ` ${noted.words}\n`]],
  ] as const) {
    const given = { said, choice: null, words: null, to: null, state: 'sent', due: Date.parse(at(1)) } as const;
    const reachOf = () => ({
      given,
      reach: reachIn(work, row, { ...given, key: row.key, asked: row.asked, at: at(0) }),
    });
    const { AskedView } = (await compiled('question.tsx', {
      ...{ react: { useEffect: () => {} }, 'react/jsx-runtime': jsx, './parts.tsx': parts, './model.ts': model },
      './answering.tsx': {
        useReach: () => reachOf,
        useOwnWords: () => () => (reachOf().reach === 'received' ? said : undefined),
      },
      ...{ './asked.tsx': { useAskedOf: () => undefined }, './stack.tsx': { useKept: () => [20, () => {}] } },
      ...{ './frame.tsx': { besideOf: () => undefined }, './waiting-list.tsx': { useAsker: () => () => 'agent' } },
      './waiting.tsx': { textOf: () => '' },
    })) as { AskedView: (props: { question: typeof row }) => unknown };
    assert.deepEqual(read(AskedView({ question: row })), shown);
  }
});

test('the undo line is about an answer of this project, also when a newer one of another is held', async () => {
  const here = question();
  const held = [
    { key: here.key, due: 1 },
    { key: 'elsewhere#Q1', due: 2 },
  ];
  const { Undo } = (await compiled('undo.tsx', {
    'react/jsx-runtime': jsx,
    './answering.tsx': { useAnswering: () => ({ held }) },
    './parts.tsx': { useScreen: () => ({ work: workOf({ questions: [here] }) }) },
  })) as { Undo: (props: object) => { props: { given: object; more: number } } | undefined };
  assert.deepEqual(Undo({})?.props, { given: held[0], more: 0 });
  assert.equal(Undo({ but: here.key }), undefined);
});
