import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import type { Box } from '../client/work/answering.tsx';
import * as model from '../client/work/model.ts';
import * as reaches from '../client/work/reach.ts';
import * as talking from '../client/work/talking.ts';
import * as whose from '../client/work/whose.ts';
import * as shapes from '../shared/answer.ts';
import type { Given } from '../shared/answer.ts';
import type { Question } from '../shared/work.ts';
import { compiled } from './compiled.ts';
import { agent, at, question, workOf } from './work-harness.ts';

const { reachIn } = reaches;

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
      './reach.ts': reaches,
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

type Props = { testID?: string; children?: unknown; foot?: unknown };
function partsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(partsOf);
  const { type, props } = (node || {}) as { type: unknown; props?: Props };
  if (typeof type === 'function') return partsOf(type(props));
  return [props?.testID ?? [], props?.children ?? [], props?.foot ?? []].flat().flatMap(partsOf);
}
// What stands in a question's pop-up, with the names of the parts he can press or write in.
async function popUpOf(
  view: 'AskedView' | 'WaitingView',
  row: Question,
  given?: Given,
  draft = '',
  pressed?: reaches.Reach,
) {
  const work = workOf({ questions: [row], people: { [agent]: { name: null, seat: null } } });
  const reach = pressed ?? reachIn(work, row, given);
  const nothing = () => null;
  const shared = {
    react: { useState: (value: unknown) => [value, nothing], useEffect: nothing },
    'react/jsx-runtime': jsx,
    './parts.tsx': { Words: 'Words', useScreen: () => ({ colors: {}, say: (key: string) => key, work, place: {} }) },
    ...{ './model.ts': model, './reach.ts': reaches, './whose.ts': whose, '../../shared/answer.ts': shapes },
    './answering.tsx': {
      useReach: () => () => ({ given, reach }),
      useOwnWords: () => nothing,
      useAnswering: () => ({
        draftOf: () => draft,
        pickOf: () => '',
        boxOf: nothing,
        lostOf: nothing,
        unsavedOf: nothing,
      }),
    },
    './frame.tsx': { PopView: 'PopView', FootBar: 'FootBar', Close: nothing, besideOf: nothing, useTurnTo: nothing },
    './rows.tsx': { Small: 'Small', Folded: nothing },
    './writing.tsx': { Button: 'Button', OwnBox: 'OwnBox', NotSaved: nothing },
    ...{ './options.tsx': { Options: nothing }, './grounds.tsx': { Grounds: nothing, StepFact: nothing } },
    ...{ './earlier.tsx': { Earlier: nothing }, './undo.tsx': { Undo: nothing } },
    './waiting-list.tsx': {
      useAsker: () => () => 'agent',
      useRound: () => ({ own: [], others: [], gone: [], sent: [] }),
    },
    ...{ './asked.tsx': { useAskedOf: nothing }, './stack.tsx': { useKept: () => [20, nothing] } },
  };
  const waiting = await compiled('waiting.tsx', shared);
  const views = { ...waiting, ...(await compiled('question.tsx', { ...shared, './waiting.tsx': waiting })) };
  return partsOf((views as Record<string, (props: object) => unknown>)[view]({ question: row }));
}
const sentHere = (state: Given['state'], more: Partial<Given> = {}): Given => ({
  ...{ key: question().key, asked: question().asked, said: 'As dark as you can', choice: null, words: null, to: null },
  ...{ at: at(1), due: Date.parse(at(1)), state, ...more },
});

test('words that never went out stand as unsent, to copy, beside the answer on record, and nothing can be sent', async () => {
  const noted = { choice: null, words: 'Light', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer: noted });
  for (const view of ['AskedView', 'WaitingView'] as const) {
    for (const state of ['closed', 'gone'] as const) {
      const shown = await popUpOf(view, row, sentHere(state));
      for (const part of ['unsent', 'As dark as you can', 'work-copy', 'Light']) assert.ok(shown.includes(part), part);
      for (const part of ['youSent', 'work-send', 'work-own-words']) assert.ok(!shown.includes(part), part);
    }
  }
  const both = await popUpOf(
    'AskedView',
    row,
    sentHere('closed', { said: 'Dark', choice: 'A', words: 'matt' }),
    'later',
  );
  assert.ok(both.includes('Dark\nmatt\nlater'));
  assert.ok(!(await popUpOf('AskedView', row, sentHere('sent'))).includes('unsent'));
});

test('where nobody knows whether his words arrived, the pop-up says so and lets him copy them, and nothing more', async () => {
  for (const waits of [true, false]) {
    const shown = await popUpOf('WaitingView', question({ waits }), sentHere('sent', { unsure: true }));
    for (const part of ['unsure', 'As dark as you can', 'work-copy']) assert.ok(shown.includes(part), part);
    for (const part of ['sent', 'work-send', 'work-own-words', 'work-hand']) assert.ok(!shown.includes(part), part);
  }
  assert.ok((await popUpOf('WaitingView', question(), sentHere('sent'))).includes('sent'));
});

test('it still says so, with the way to copy them, beside an answer that came on record since', async () => {
  const noted = { choice: null, words: 'Light', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer: noted });
  for (const view of ['AskedView', 'WaitingView'] as const) {
    const shown = await popUpOf(view, row, sentHere('sent', { unsure: true }));
    for (const part of ['unsure', 'As dark as you can', 'work-copy', 'Light']) assert.ok(shown.includes(part), part);
    const sure = await popUpOf(view, row, sentHere('sent'));
    for (const part of ['unsure', 'work-copy']) assert.ok(!sure.includes(part), part);
  }
});

test('a press nobody knows about yet shows with its words, wherever the question is opened, beside another answer', async () => {
  const row = question({ waits: false, options: [], answer: { choice: null, words: 'Light', by: agent, at: at(5) } });
  const press = sentHere('held', { said: 'Dark', choice: 'A', words: 'but matt' });
  for (const reach of ['taking', 'unheard'] as const) {
    for (const view of ['AskedView', 'WaitingView'] as const) {
      const shown = await popUpOf(view, row, press, 'but matt', reach);
      assert.ok(!shown.includes('unsent'), `${view} says that it did not go out`);
      for (const part of ['youSent', 'Dark', 'but matt', reach]) assert.ok(shown.includes(part), `${view} ${part}`);
    }
    assert.ok((await popUpOf('AskedView', row, press, '', reach)).includes('Light'));
  }
  const known = await popUpOf('AskedView', row, press, 'but matt');
  assert.ok(known.includes('unsent'));
  for (const part of ['youSent', 'Dark', 'taking', 'unheard']) assert.ok(!known.includes(part), part);
});

type Line = { type: (props: object) => unknown; props: { given: object; question: Question; more: number } };
// The line about what he sent a moment ago, with these answers held; `answer`: he answers one here; `press`: takes back.
async function undoOf(held: Given[], records: Question[]) {
  let turned: Question | undefined;
  const back: unknown[] = [];
  const nothing = () => {};
  const none = { given: [], drafts: {} };
  const react = {
    ...{ createContext: () => ({}), useEffect: nothing },
    ...{ useRef: (current: unknown) => ({ current }), useState: (value: unknown) => [value, nothing] },
  };
  const { AnsweringProvider } = (await compiled('answering.tsx', {
    ...{ react, 'react/jsx-runtime': jsx, './parts.tsx': { useAway: nothing } },
    '@tanstack/react-query': {
      useQueryClient: () => ({ setQueryData: nothing }),
      useQuery: () => ({ data: { given: held, drafts: {} } }),
    },
    '@getpaseo/plugin/client': {
      useRpc: (rpc: unknown) => async (input: object) => {
        if (rpc === shapes.takeAnswerBack) back.push(input);
        return none;
      },
    },
    '../../shared/answer.ts': shapes,
  })) as { AnsweringProvider: (props: object) => { props: { value: { give: (...given: unknown[]) => void } } } };
  const answering = AnsweringProvider({}).props.value;
  const { Undo } = (await compiled('undo.tsx', {
    ...{ 'react/jsx-runtime': jsx, '../../shared/answer.ts': shapes },
    './answering.tsx': { useAnswering: () => answering },
    './frame.tsx': { useTurnTo: () => (pop: { question: Question }) => (turned = pop.question) },
    './parts.tsx': { useScreen: () => ({ say: (key: string) => key, work: workOf({ questions: records }) }) },
    './writing.tsx': { Button: 'Button', useSeconds: () => 8 },
  })) as { Undo: (props: { but?: Question }) => Line | undefined };
  const press = () => {
    const line = Undo({});
    assert.ok(line);
    const { props } = line.type(line.props) as { props: { children: { props: { onPress?: () => void } }[] } };
    props.children[1].props.onPress?.();
    return { turned, back };
  };
  return { Undo, press, answer: (row: Question) => answering.give(row, { choice: null, words: 'As dark as you can' }) };
}

test('taking back opens the question he answered, never a later one with its key, and his words stand there to copy', async () => {
  const first = question();
  const later = question({ asked: at(9), title: 'Which blue?' });
  const { Undo, press, answer } = await undoOf([sentHere('held')], [later]);
  assert.equal(Undo({}), undefined);
  answer(first);
  assert.equal(Undo({ but: later })?.props.question, first);
  assert.deepEqual(press(), { turned: first, back: [{ box: shapes.boxOf(first) }] });
  const now = whose.asItIs(workOf({ questions: [later] }), first);
  const shown = await popUpOf('AskedView', now, undefined, 'As dark as you can');
  for (const part of ['As dark as you can', 'work-copy']) assert.ok(shown.includes(part), part);
  assert.ok(!shown.includes('work-own-words'));
});

test('the undo line is about an answer of this project, also when a newer one of another is held', async () => {
  const here = question();
  const held = [sentHere('held'), { ...sentHere('held', { due: Date.parse(at(2)) }), key: 'elsewhere#Q1' }];
  const { Undo } = await undoOf(held, [here]);
  assert.deepEqual(Undo({})?.props, { given: held[0], question: here, more: 0 });
  assert.equal(Undo({ but: here }), undefined);
});

test('a follow-up that broke off on its way says so, with the way to copy it, and is not offered again', async () => {
  const row = { id: 'one', key: 'k', said: 'And how many coats?', sent: at(1), state: 'unsure', answer: null } as const;
  const talk = { kind: 'talk', key: 'k', agent, name: 'agent', said: 'Which red?', answer: 'Dark', at: at(0) };
  const nothing = () => undefined;
  const { TalkView } = (await compiled('talk.tsx', {
    react: { useState: (value: unknown) => [value, nothing] },
    ...{ 'react/jsx-runtime': jsx, './model.ts': model, './talking.ts': talking },
    './parts.tsx': { Words: 'Words', useScreen: () => ({ colors: {}, say: (key: string) => key }) },
    './answering.tsx': { useAnswering: () => ({}) },
    './following.tsx': {
      useFollowing: () => ({
        ...{ of: () => [row], draftOf: () => '', askingOf: nothing, lostOf: nothing },
        ...{ unsavedOf: nothing, boxOf: nothing },
      }),
    },
    './frame.tsx': { PopView: 'PopView', FootBar: 'FootBar', besideOf: nothing },
    './talks.tsx': { useTalksBeside: () => [] },
    './writing.tsx': { Button: 'Button', OwnBox: 'OwnBox', NotSaved: nothing },
  })) as { TalkView: (props: object) => unknown };
  const shown = partsOf(TalkView({ talk }));
  for (const part of ['unsure', row.said, 'work-follow-copy']) assert.ok(shown.includes(part), part);
  for (const part of ['talkUnseen', 'work-follow-again']) assert.ok(!shown.includes(part), part);
});
