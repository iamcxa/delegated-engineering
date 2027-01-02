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
import * as away from '../shared/away.ts';
import { compiled, paneHooks, textReader } from './compiled.ts';
import { accepted, agent, at, question, workOf, workspace } from './work-harness.ts';

const { reachIn } = reaches;

type Save = (key: string, text: string) => Promise<unknown>;
type Typed = {
  typed: Record<string, { text: string; failed?: boolean }>;
  type: (key: string, text: string) => void;
  show: (key: string, text: string) => void;
  boxOf: (key: string) => Required<Box>;
  forget: (key: string) => void;
  restore: (key: string, text: string) => void;
};
// The real hook in one pane, with its state and its end held here instead of by React.
async function paneWith(save: Save, reading = false) {
  let state: Typed['typed'] = {};
  let ref: object | undefined;
  let close: () => void = () => {};
  let begun = false;
  let updates = 0;
  const react = {
    createContext: () => ({}),
    useState: () => [
      state,
      (next: (before: Typed['typed']) => Typed['typed']) => {
        updates++;
        state = next(state);
      },
    ],
    useRef: (current: object) => (ref ??= { current }),
    useEffect: (effect: () => () => void) => {
      if (!begun) close = effect();
      begun = true;
    },
  };
  const { useTyped } = (await compiled('answering.tsx', { react, 'react/jsx-runtime': jsx })) as {
    useTyped: (client: object, key: string[], hosted: Record<string, string> | undefined, save: Save) => Typed;
  };
  const hosted: Record<string, string> = {};
  const host = { hosted: reading ? undefined : hosted };
  const now = () => useTyped(host, ['garden'], host.hosted, save);
  now();
  const answered = () => {
    host.hosted = hosted;
  };
  return { now, hosted, answered, updates: () => updates, close: () => close() };
}
const turn = () => new Promise(resolve => setImmediate(resolve));

const noAway = { useAwayTool: () => ({ tool: null, box: null }), useAwayFoot: () => undefined };
const questionWork = (questions: Question[]) => workOf({ questions, people: { [agent]: { name: null, seat: null } } });
const openAnswer = (nothing: () => null) => ({
  useReach: () => () => ({ reach: 'open' }),
  useAnswering: () => ({
    of: nothing,
    draftOf: () => 'Dark',
    boxOf: () => ({ value: 'Dark' }),
    pickOf: () => '',
    lostOf: nothing,
    give: accepted,
  }),
});

test('typing updates the live box without rendering the pane, and a turn flushes the old question', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: string[][] = [];
  const pane = await paneWith(async (...edit) => saved.push(edit));
  const box = pane.now().boxOf('plant');
  box.onOpen();
  const changes = pane.updates();
  const seen: string[] = [];
  const stop = box.subscribe(() => seen.push(box.value));
  const other = pane
    .now()
    .boxOf('water')
    .subscribe(() => assert.fail('another draft changed'));
  box.onChange('blue');
  box.onChange('blue pot');
  assert.equal(pane.updates(), changes);
  assert.deepEqual(seen, ['blue', 'blue pot']);
  stop();
  other();
  assert.equal(box.value, 'blue pot');
  const next = pane.now().boxOf('water');
  box.onLeave();
  assert.deepEqual(saved, [['plant', 'blue pot']]);
  next.onChange('daily');
  pane.close();
  t.mock.timers.tick(401);
  assert.deepEqual(saved, [
    ['plant', 'blue pot'],
    ['water', 'daily'],
  ]);
});

test('pane and pop-up share edits immediately, the pill sees a save, and another save never replaces typing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const save = async (key: string, text: string) => {
    pane.hosted[key] = pill.hosted[key] = text;
  };
  const pane = await paneWith(save);
  const pill = await paneWith(save);
  const pop = pane.now().boxOf('garden');
  pop.onOpen();
  pop.onChange('New pot');
  assert.equal(pane.now().boxOf('garden').value, 'New pot');
  t.mock.timers.tick(400);
  await turn();
  const card = pill.now().boxOf('garden');
  assert.equal(card.value, 'New pot');
  card.onOpen();
  card.onChange('Blue pot');
  pop.onChange('Clay pot');
  pop.onLeave();
  await turn();
  assert.equal(pill.now().boxOf('garden').value, 'Blue pot');
  card.onLeave();
  await turn();
  assert.equal(pane.now().boxOf('garden').value, 'Blue pot');
});

test('changing the question and closing its pop-up each flush the focused field without a blur', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const saved: string[][] = [];
  const pane = await paneWith(async (...edit) => saved.push(edit));
  const hooks = paneHooks();
  let close: (() => void) | undefined;
  let previous: unknown[] = [];
  const { OwnBox } = compiled('writing.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      ...hooks.react,
      useEffect: (begin: () => (() => void) | undefined, deps: unknown[]) => {
        if (deps.length < 2 || deps.every((value, i) => previous[i] === value)) return;
        close?.();
        previous = deps;
        close = begin();
      },
    },
    'react-native': { useWindowDimensions: () => ({ height: 840 }) },
    '@getpaseo/plugin/client/ui': { TextInput: 'input' },
    './parts.tsx': { useScreen: () => ({ colors: {} }), type: {}, faded: accepted },
    './keyboard.ts': { useField: () => undefined },
  }) as { OwnBox: (props: { box: Box }) => { props: { onFocus: () => void; onChangeText: (text: string) => void } } };
  const field = (name: string) => {
    hooks.begin();
    return OwnBox({ box: pane.now().boxOf(name) }).props;
  };
  field('pot').onFocus();
  field('pot').onChangeText('Clay');
  field('soil').onChangeText('Light');
  assert.deepEqual(saved, [['pot', 'Clay']]);
  close?.();
  assert.deepEqual(saved, [
    ['pot', 'Clay'],
    ['soil', 'Light'],
  ]);
  pane.close();
  t.mock.timers.tick(400);
  assert.equal(saved.length, 2);
});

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
  t.mock.timers.tick(400);
  await turn();
  pane.now().forget('k');
  await turn();
  assert.equal(saved.length, 4);
  t.mock.timers.tick(5000);
  assert.deepEqual([saved, pane.now().typed], [['half', 'half', 'sent', 'sent'], {}]);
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

test('a question advances only its own full page once while the old rows stay in view', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => question({ key: String(i), waits: false }));
  const work = workOf({ questions: rows });
  let limit: number | undefined;
  let page = rows.slice(0, 1);
  const { AskedView } = (await compiled('question.tsx', {
    react: { useEffect: (effect: () => void) => effect() },
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './whose.ts': whose,
    '../../shared/answer.ts': shapes,
    './parts.tsx': { useScreen: () => ({ say: (key: string) => key, work }) },
    './answering.tsx': { useReach: () => () => ({}), useOwnWords: () => () => undefined },
    './stack.tsx': {
      useKept: (_name: string, initial: number) => {
        limit ??= initial;
        return [
          limit,
          (value: number) => {
            limit = value;
          },
        ];
      },
    },
    './asked.tsx': { useAskedOf: () => ({ rows: page, found: 24 }) },
    './frame.tsx': { besideOf: () => undefined },
  })) as typeof import('../client/work/question.tsx');
  const last = rows[19];
  AskedView({ question: last });
  assert.equal(limit, 20);
  const among = { find: '' };
  AskedView({ question: last, among });
  assert.equal(limit, 20);
  page = rows;
  AskedView({ question: rows[0], among });
  assert.equal(limit, 20);
  AskedView({ question: last, among });
  assert.equal(limit, 70);
  AskedView({ question: last, among });
  assert.equal(limit, 70);
  limit = undefined;
  const longer = { find: '', limit: 40 };
  AskedView({ question: question({ key: '21', waits: false }), among: longer });
  assert.equal(limit, 40);
});

test('an answered question shows what he sent beside what the agent noted, when the two differ', async () => {
  const noted = { choice: null, words: 'He wants it dark', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer: noted });
  const work = workOf({ questions: [row] });
  const parts = { Words: 'Words', useScreen: () => ({ colors: {}, say: (key: string) => key, work }) };
  const read = textReader();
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
      ...{ '../../shared/answer.ts': shapes, './whose.ts': whose },
      './reach.ts': reaches,
      './answering.tsx': {
        useReach: () => reachOf,
        useOwnWords: () => () => (reachOf().reach === 'received' ? said : undefined),
      },
      ...{ './asked.tsx': { useAskedOf: () => undefined }, './stack.tsx': { useKept: () => [20, () => {}] } },
      ...{ './frame.tsx': { besideOf: () => undefined }, './waiting-list.tsx': { useAsker: () => () => 'agent' } },
      './waiting.tsx': { useSuperseded: () => false },
      './section.tsx': { Section: ({ children }: { children: unknown }) => children },
    })) as { AskedView: (props: { question: typeof row }) => unknown };
    assert.deepEqual(read(AskedView({ question: row })), shown);
  }
});

type Props = { testID?: string; children?: unknown; foot?: { act?: unknown } };
function partsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(partsOf);
  const { type, props } = (node || {}) as { type: unknown; props?: Props };
  if (typeof type === 'function') return partsOf(type(props));
  return [props?.testID ?? [], props?.children ?? [], props?.foot?.act ?? []].flat().flatMap(partsOf);
}
// What stands in a question's pop-up, with the names of the parts he can press or write in.
async function popUpOf(
  view: 'AskedView' | 'WaitingView',
  row: Question,
  given?: Given,
  draft = '',
  pressed?: reaches.Reach,
  lost = false,
  seated?: boolean | 'elsewhere',
  state = new Map<string, unknown>(),
  press?: string,
) {
  const work = workOf({
    questions: [row],
    people:
      seated === undefined
        ? { [agent]: { name: null, seat: null }, other: { name: 'Other', seat: 'paint', workspaceId: workspace } }
        : {},
    agents: seated
      ? {
          other: {
            name: 'Painter',
            workspaceId: seated === 'elsewhere' ? 'elsewhere' : workspace,
            seat: 'paint',
            created: null,
            parent: null,
            ticket: null,
            task: null,
          },
        }
      : undefined,
  });
  const reach = pressed ?? reachIn(work, row, given);
  const nothing = () => null;
  const shared = {
    react: { useState: (value: unknown) => [value, nothing], useEffect: nothing, useContext: () => Infinity },
    'react/jsx-runtime': jsx,
    './stopped.ts': { useProjectWorkspaces: (id: string) => new Set([id]) },
    './parts.tsx': {
      ...{ Words: 'Words', softGround: nothing },
      useScreen: () => ({ colors: {}, say: (key: string) => key, work, workspaceId: workspace, place: {} }),
    },
    ...{ './model.ts': model, './reach.ts': reaches, './whose.ts': whose, '../../shared/answer.ts': shapes },
    './answering.tsx': {
      useReach: () => () => ({ given, reach }),
      useOwnWords: () => nothing,
      useAnswering: () => ({
        draftOf: () => draft,
        pickOf: () => '',
        boxOf: () => ({ value: draft }),
        lostOf: () => lost,
        changedOf: nothing,
        historyOf: () => [],
        unsavedOf: nothing,
      }),
    },
    './frame.tsx': { PopView: 'PopView', besideOf: nothing, useGoOnTo: nothing, useStoodOn: nothing },
    './rows.tsx': { Small: 'Small' },
    './section.tsx': { Section: ({ name, children }: { name: string; children: unknown }) => [name, children] },
    './files-part.tsx': { FilesPart: nothing },
    './counting.tsx': { useWays: () => [] },
    './acts.tsx': {
      CopyButton: ({ testID, does }: { testID: string; does: string }) => [testID, does],
      IconButton: ({ testID, onPress }: { testID: string; onPress: () => void }) => {
        if (press && press === testID) onPress();
        return testID;
      },
    },
    './writing.tsx': { OwnBox: 'OwnBox', NotSaved: nothing },
    ...{ './options.tsx': { Options: ({ chosen }: { chosen: string }) => chosen } },
    './grounds.tsx': { Asking: nothing, Background: nothing, Holds: nothing, QuestionQuiet: nothing },
    ...{ './earlier.tsx': { Earlier: nothing } },
    '../../shared/away.ts': away,
    './away.tsx': noAway,
    './waiting-list.tsx': {
      useAsker: () => () => 'agent',
      useRound: () => ({ waits: [], others: [], sent: [] }),
    },
    './asked.tsx': { useAskedOf: nothing },
    './stack.tsx': {
      useKept: (key: string, first: unknown) => [state.get(key) ?? first, (value: unknown) => state.set(key, value)],
    },
  };
  const waiting = await compiled('waiting.tsx', shared);
  const views = { ...waiting, ...(await compiled('question.tsx', { ...shared, './waiting.tsx': waiting })) };
  return partsOf((views as Record<string, (props: object) => unknown>)[view]({ question: row }));
}
const sentHere = (state: Given['state'], more: Partial<Given> = {}): Given => ({
  ...{ key: question().key, asked: question().asked, said: 'As dark as you can', choice: null, words: null, to: null },
  ...{ at: at(1), due: Date.parse(at(1)), state, ...more },
});

function queueProbe() {
  const { react, begin } = paneHooks();
  const sent = { agent, press: 'oak', state: 'sent' };
  let checked: unknown;
  let waiting = false;
  const before = { paused: ['oak', 'elm'] };
  type Queue = { queryKey: unknown[]; placeholderData?: (data: typeof before) => typeof before };
  const { AnsweringProvider } = compiled('answering.tsx', {
    react,
    'react/jsx-runtime': jsx,
    '../../shared/answer.ts': shapes,
    './parts.tsx': { useAway: () => {}, useScreen: () => ({ work: workOf() }) },
    '@getpaseo/plugin/client': { useRpc: () => () => {} },
    '@tanstack/react-query': {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey: [name, , rows], placeholderData }: Queue) => {
        if (name !== 'work-paused') return {};
        checked = rows;
        return { data: waiting ? placeholderData?.(before) : before };
      },
    },
  }) as { AnsweringProvider: (props: object) => { props: { value: { paused: (row: object) => boolean } } } };
  const show = (rounds: object[]) => {
    begin();
    const threads = [{ key: 'tree', agent: 'helper', press: 'elm', state: 'unseen' }];
    const { paused } = AnsweringProvider({ threads, rounds }).props.value;
    waiting = true;
    return { checked, oak: paused(sent), elm: paused(threads[0]) };
  };
  return { sent, show };
}

test('work rounds and talk follow-ups share the queue check without needing a question', () => {
  const { sent, show } = queueProbe();
  const { checked } = show([sent, { ...sent, press: 'bud', reply: {} }, { ...sent, press: 'leaf', state: 'held' }]);
  assert.deepEqual(checked, [
    { agent: 'helper', press: 'elm' },
    { agent, press: 'oak' },
  ]);
});

test('a queue refresh retains only pauses still being checked', () => {
  const { sent, show } = queueProbe();
  show([sent]);
  const next = show([{ ...sent, press: 'pine' }]);
  assert.equal(next.elm, true);
  assert.equal(next.oak, false);
});

test('only an unrecorded answer paused at its actual destination counts again, without changing the saved send', () => {
  const q = question();
  const given = sentHere('sent', { press: 'first', kind: 'answer', to: 'helper' });
  const { react, begin } = paneHooks();
  let paused = ['first'];
  let failed = false;
  let checking: unknown;
  const threads: object[] = [];
  const { AnsweringProvider } = compiled('answering.tsx', {
    react,
    'react/jsx-runtime': jsx,
    '../../shared/answer.ts': shapes,
    './reach.ts': reaches,
    './parts.tsx': { useAway: () => {}, useScreen: () => ({ work: workOf({ questions: [q] }) }) },
    '@getpaseo/plugin/client': { useRpc: () => () => {} },
    '@tanstack/react-query': {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey: [name, , sent], enabled }: { queryKey: unknown[]; enabled: boolean }) => {
        if (name === 'work-answers') return { data: { given: [given], history: [given] } };
        if (name !== 'work-paused') return {};
        checking = enabled && sent;
        return { data: { paused }, isError: failed };
      },
    },
  }) as {
    AnsweringProvider: (props: object) => {
      props: { value: { of: (q: Question) => Given; paused: (row: Given) => boolean } };
    };
  };
  const standing = () => {
    begin();
    const answer = AnsweringProvider({ threads }).props.value;
    const shown = answer.of(q);
    assert.equal(shown.said, threads.length ? 'How many?' : given.said);
    assert.equal(given.unsure, undefined);
    return reaches.standingOf(q, {
      given: shown,
      reach: reaches.reachOf(q, shown, true),
      rest: undefined,
      paused: answer.paused(shown),
    });
  };
  assert.equal(standing(), 'unsure');
  assert.deepEqual(checking, [{ agent: 'helper', press: 'first' }]);
  given.to = null;
  assert.equal(standing(), 'unsure');
  assert.deepEqual(checking, [{ agent, press: 'first' }]);
  failed = true;
  assert.equal(standing(), 'told');
  failed = false;
  paused = [];
  assert.equal(standing(), 'told');
  paused = ['first'];
  given.linked = { at: at(2), answer: 'Two' };
  assert.equal(standing(), 'told');
  assert.equal(checking, false);
  delete given.linked;
  q.answer = { choice: null, words: given.said, by: agent, at: at(2) };
  q.waits = false;
  assert.equal(standing(), 'over');
  assert.equal(checking, false);
  given.from = { at: at(2), choice: null, said: given.said, words: null };
  given.due = Date.parse(at(3));
  given.at = at(3);
  given.said = 'Lighter';
  assert.equal(standing(), 'unsure');
  assert.deepEqual(checking, [{ agent, press: 'first' }]);
  q.answer.at = at(3);
  assert.equal(standing(), 'over');
  assert.equal(checking, false);
  threads.push({ key: shapes.boxOf(q), state: 'unseen', press: 'second', sent: at(4), said: 'How many?' });
  paused = ['second'];
  assert.equal(standing(), 'unsure');
  assert.deepEqual(checking, [{ agent, press: 'second' }]);
});

test('words that never went out stand as unsent, to copy, beside the answer on record, and nothing can be sent', async () => {
  const noted = { choice: null, words: 'Light', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer: noted });
  for (const [view, told] of [
    ['AskedView', 'otherNotSent'],
    ['WaitingView', 'unsent'],
  ] as const) {
    for (const state of ['closed', 'gone'] as const) {
      const shown = await popUpOf(view, row, sentHere(state));
      for (const part of [told, 'As dark as you can', 'work-copy', 'Light']) assert.ok(shown.includes(part), part);
      for (const part of ['youSent', 'work-send', 'work-own-words']) assert.ok(!shown.includes(part), part);
    }
  }
  const both = await popUpOf(
    'AskedView',
    row,
    sentHere('closed', { said: 'Dark', choice: 'A', words: 'matt' }),
    'later',
  );
  for (const part of ['Dark\nmatt\nlater', 'unsent']) assert.ok(both.includes(part), part);
  assert.ok(!(await popUpOf('AskedView', row, sentHere('sent'))).includes('unsent'));
});

test('where nobody knows whether his words arrived, the pop-up says so and lets him copy them, and nothing more', async () => {
  for (const waits of [true, false]) {
    const given = sentHere('sent', { choice: 'A', unsure: true });
    const shown = await popUpOf('WaitingView', question({ waits }), given);
    for (const part of ['unsure', 'As dark as you can', 'work-copy']) assert.ok(shown.includes(part), part);
    for (const part of ['sent', 'work-send', 'work-own-words', 'work-hand']) assert.ok(!shown.includes(part), part);
  }
  assert.ok((await popUpOf('WaitingView', question(), sentHere('sent', { choice: 'A' }))).includes('sent'));
});

test('what he wrote back stands over a question that still waits, and he can answer beside it', async () => {
  const words = 'As dark as you can';
  const cases = [
    [sentHere('sending'), 'going', 'going'],
    [sentHere('sent'), 'asking', 'askingNow'],
    [sentHere('sent'), 'back', 'backAgain'],
    [sentHere('sent', { unsure: true }), 'back', 'unsure'],
    [sentHere('sent', { to: 'someone gone' }), 'back', 'backGone'],
    [sentHere('gone'), 'back', 'nobody'],
    [sentHere('closed'), 'back', 'unsent'],
  ] as const;
  for (const [given, reach, line] of cases) {
    const shown = await popUpOf('WaitingView', question(), given, '', reach);
    for (const part of [words, line, 'work-own-words', 'work-send']) assert.ok(shown.includes(part), `${line} ${part}`);
  }
});

test('nothing says that he sent an answer before it went out', async () => {
  const answer = { choice: null, words: 'Light', by: agent, at: at(5) };
  const row = question({ waits: false, options: [], answer });
  for (const reach of ['taking', 'unheard'] as const) {
    const shown = await popUpOf('AskedView', row, sentHere('held'), '', reach);
    assert.deepEqual([shown.includes('youWrote'), shown.includes('youSent')], [true, false], reach);
  }
  assert.ok((await popUpOf('AskedView', row, sentHere('sent'))).includes('youSent'));
  for (const [state, reach, head] of [
    ['sending', 'going', 'youWrote'],
    ['sent', 'asking', 'youSent'],
    ['gone', 'back', 'nobodyHas'],
  ] as const) {
    const shown = await popUpOf('WaitingView', question(), sentHere(state), '', reach);
    assert.deepEqual(
      shown.filter(part => ['youWrote', 'youSent', 'nobodyHas'].includes(part)),
      [head],
      reach,
    );
  }
});

test('an option that went out stays sent when its reader is gone since; only one that nobody got is told so', async () => {
  for (const [state, waits, head, line] of [
    ['sent', true, 'youSent', 'backGone'],
    ['sent', false, 'youSent', 'sentGone'],
    ['gone', true, 'nobodyHas', 'nobody'],
  ] as const) {
    const given = sentHere(state, { choice: 'A', to: 'someone gone' });
    const shown = await popUpOf('WaitingView', question({ waits }), given, '', 'nobody');
    const told = ['youSent', 'nobodyHas', 'backGone', 'sentGone', 'nobody'];
    assert.deepEqual(
      shown.filter(part => told.includes(part)),
      [head, line],
    );
  }
});

test('what copies an answer calls it an answer, since a chosen option is not what he wrote', async () => {
  const chosen = { said: 'Dark', choice: 'A' };
  for (const given of [sentHere('sent', { ...chosen, unsure: true }), sentHere('gone', chosen)]) {
    const copies = (await popUpOf('WaitingView', question(), given)).filter(part => part.startsWith('copy'));
    assert.deepEqual(copies, ['copyAnswer'], given.state);
  }
});

test('what did not arrive is called another answer where one that did, or may be taken back, stands above it', async () => {
  for (const [given, line] of [
    [undefined, 'notSent'],
    [sentHere('failed'), 'notSent'],
    [sentHere('held'), 'otherNotSent'],
    [sentHere('sending'), 'otherNotSent'],
    [sentHere('sent'), 'otherNotSent'],
  ] as const) {
    const shown = await popUpOf('WaitingView', question(), given, 'but matt', undefined, true);
    assert.deepEqual(
      shown.filter(part => part.endsWith('otSent')),
      [line],
      given?.state,
    );
  }
});

test('the page of an answered question tells a lost answer from what he only began to write', async () => {
  const answered = question({
    waits: false,
    options: [],
    answer: { choice: null, words: 'Light', by: agent, at: at(5) },
  });
  const ended = question({ waits: false, options: [] });
  for (const [row, lost, told] of [
    [answered, true, 'otherNotSent'],
    [answered, false, 'unsent'],
    [ended, true, 'unsent'],
  ] as const) {
    const shown = await popUpOf('AskedView', row, undefined, 'Dark', undefined, lost);
    assert.deepEqual([shown.includes(told), shown.includes('Dark')], [true, true]);
  }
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
      for (const part of ['yourAnswer', 'Dark', 'but matt', reach]) assert.ok(shown.includes(part), `${view} ${part}`);
    }
    assert.ok((await popUpOf('AskedView', row, press, '', reach)).includes('Light'));
  }
  const known = await popUpOf('AskedView', row, press, 'but matt');
  assert.ok(known.includes('unsent'));
  for (const part of ['Dark', 'taking', 'unheard']) assert.ok(!known.includes(part), part);
});

type Way = { question: Question; ways: string[] };
// What is said of the answers he sent, with these answers at the host; `answer`: he answers one from here, which `arrives` or not.
async function saidOf(kept: Given[], records: Question[], arrives = true, missing = false) {
  const nothing = () => {};
  const none = { missing, given: arrives ? [] : kept, drafts: {}, now: 0, refused: !arrives };
  const held: unknown[] = [];
  let next = 0;
  const react = {
    ...{ createContext: () => ({}), useEffect: nothing, useRef: (current: unknown) => ({ current }) },
    useState: (first: unknown) => {
      const slot = next++;
      if (!(slot in held)) held[slot] = first;
      return [held[slot], (to: unknown) => (held[slot] = typeof to === 'function' ? to(held[slot]) : to)];
    },
  };
  const views = (await compiled('answering.tsx', {
    ...{
      react,
      'react/jsx-runtime': jsx,
      './parts.tsx': { useAway: nothing, useScreen: () => ({ work: workOf({ questions: records }) }) },
      './reach.ts': reaches,
    },
    '@tanstack/react-query': {
      useQueryClient: () => ({ cancelQueries: nothing, setQueryData: nothing }),
      useQuery: () => ({ data: { given: kept, drafts: {}, now: 0 } }),
    },
    '@getpaseo/plugin/client': {
      useRpc: (rpc: unknown) => async () => {
        if (!arrives && rpc === shapes.giveAnswer) throw new Error('the line broke');
        return none;
      },
    },
    '../../shared/answer.ts': shapes,
  })) as { AnsweringProvider: (props: object) => { props: { value: Record<string, (...given: unknown[]) => void> } } };
  const answering = () => {
    next = 0;
    return views.AnsweringProvider({}).props.value;
  };
  const { useWays } = (await compiled('counting.tsx', {
    ...{ react, 'react/jsx-runtime': jsx, '../../shared/answer.ts': shapes, './whose.ts': whose },
    './answering.tsx': { useAnswering: answering },
    './parts.tsx': {
      useScreen: () => ({
        work: workOf({ questions: records }),
      }),
    },
  })) as { useWays: () => Way[] };
  return {
    ways: () => useWays().map(({ question, ways }) => [question, ...ways]),
    answer: (row: Question, after?: () => void) =>
      answering().give(row, { choice: null, words: 'As dark as you can' }, undefined, after),
    here: () => answering().here,
    see: (row: Question) => answering().see(row),
  };
}

test('only advance after the host confirms the recipient is still present', async () => {
  for (const missing of [false, true]) {
    const row = question();
    const { answer } = await saidOf([], [row], true, missing);
    let advanced = false;
    answer(row, () => {
      advanced = true;
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(advanced, !missing);
  }
});

test('what is said of an answer is of the question he answered, never a later one with its key, and none of another project', async () => {
  const first = question();
  const later = question({ asked: at(9), title: 'Which blue?' });
  const far = { ...sentHere('held'), key: 'elsewhere#Q1' };
  const { ways, answer } = await saidOf([sentHere('held'), far], [later]);
  assert.deepEqual(ways(), []);
  answer(first);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ways(), [[{ ...first, waits: false }, 'held']]);
  assert.deepEqual((await saidOf([sentHere('held'), far], [first])).ways(), [[first, 'held']]);
});

test('an answer that did not arrive, or may not have, is said so until he looks at it; of one that did nothing is', async () => {
  const row = question();
  for (const [state, more, way] of [
    ...([
      ['failed', {}, 'missed'],
      ['gone', {}, 'missed'],
      ['closed', {}, 'missed'],
    ] as const),
    ...([
      ['sent', { unsure: true }, 'unsure'],
      ['sent', {}, undefined],
      ['sending', {}, undefined],
    ] as const),
  ] as const) {
    const { ways, answer, see } = await saidOf([sentHere(state, more)], [row]);
    assert.deepEqual(ways(), [], `${state} from another day`);
    answer(row);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(ways(), way ? [[row, way]] : [], state);
    see(row);
    assert.deepEqual(ways(), []);
  }
});

test('opening a gone receipt again leaves the composer state alone', async () => {
  const row = question();
  const { here, see } = await saidOf([sentHere('gone')], [row]);
  const before = here();
  see(row);
  assert.equal(here(), before);
});

test('beside what did not arrive stands the answer of another pane to take back, and alone once he looked', async () => {
  const row = question();
  const { ways, answer, see } = await saidOf([sentHere('held')], [row], false);
  answer(row);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ways(), [[row, 'missed', 'held']]);
  see(row);
  assert.deepEqual(ways(), [[row, 'held']]);
});

// Whether the agent he wrote back to counts as being at that, by what Paseo said of it.
async function atWorkBy(
  atWork?: boolean | 'queued',
  isError = false,
  useEffect: unknown = () => {},
  onRender = () => {},
) {
  const nothing = () => {};
  const row = question();
  const given = sentHere('sent');
  const reads = {
    'work-answers': { data: { given: [given], drafts: {}, now: Date.now(), since: Date.now() } },
    'work-at-work': {
      isError,
      data: atWork === undefined ? undefined : { [`${shapes.boxOf(row)} ${given.due}`]: atWork },
    },
  };
  const { AnsweringProvider } = (await compiled('answering.tsx', {
    react: {
      ...{ createContext: () => ({}), useEffect, useRef: (current: unknown) => ({ current }) },
      useState: (first: unknown) => [first, onRender],
    },
    ...{ 'react/jsx-runtime': jsx, './reach.ts': reaches, '../../shared/answer.ts': shapes },
    './parts.tsx': { useAway: nothing, useScreen: () => ({ work: workOf({ questions: [row] }) }) },
    '@tanstack/react-query': {
      useQueryClient: () => ({}),
      useQuery: ({ queryKey: [name] }: { queryKey: [keyof typeof reads] }) => reads[name],
    },
    '@getpaseo/plugin/client': { useRpc: () => nothing },
  })) as {
    AnsweringProvider: (props: object) => {
      props: { value: { isAtWork: (row: Question) => boolean | 'checking' | 'queued' } };
    };
  };
  const { isAtWork } = AnsweringProvider({}).props.value;
  return () => isAtWork(row);
}

test('what Paseo says of the agent he wrote back to counts at once; the first seconds count only until it has said', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(1)) + 1000 });
  const said = async (atWork?: boolean | 'queued', isError?: boolean) => (await atWorkBy(atWork, isError))();
  assert.deepEqual(
    [await said(), await said(true), await said(false), await said(true, true), await said('queued')],
    ['checking', true, false, false, 'queued'],
  );
  t.mock.timers.tick(shapes.settling);
  assert.equal(await said(), false);
});

test('ten minutes after his words went out they are his again at that moment, whatever Paseo said before', async t => {
  const end = Date.parse(at(1)) + shapes.guessFor;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: end - 100 });
  let renders = 0;
  const effect = (run: () => void) => run();
  const isAtWork = await atWorkBy(true, false, effect, () => renders++);
  t.mock.timers.tick(100);
  assert.deepEqual([isAtWork(), renders], [true, 0]);
  t.mock.timers.tick(1);
  assert.deepEqual([isAtWork(), renders], [false, 1]);
});

test('the time to take it back is told by the host, however wrong the clock of the screen is', async t => {
  const { leftBy } = (await compiled('answering.tsx', { react: { createContext: () => ({}) } })) as {
    leftBy: (due: number, now?: number, readAt?: number) => number;
  };
  const host = Date.parse(at(0));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(90)) });
  const readAt = Date.now();
  t.mock.timers.tick(1200);
  assert.equal(leftBy(host + 5000, host, readAt), 3800);
});

test('after he sent an answer the next question comes by itself, and with none left he is back where he came from', async () => {
  const [first, second] = [question(), question({ key: 'project:w#Q2', id: 'Q2', asked: at(3) })];
  for (const [rows, then] of [
    [[first, second], [{ kind: 'question', question: second }]],
    [[first], [null]],
  ] as const) {
    const opened: unknown[] = [];
    const nothing = () => null;
    const { WaitingView } = (await compiled('waiting.tsx', {
      ...{
        react: { useState: (value: unknown) => [value, nothing], useEffect: nothing, useContext: () => Infinity },
        'react/jsx-runtime': jsx,
      },
      ...{ './model.ts': model, './reach.ts': reaches, './whose.ts': whose },
      ...{ './counting.tsx': { useWays: () => [] }, './grounds.tsx': {} },
      './parts.tsx': {
        useScreen: () => ({
          ...{ colors: {}, say: (key: string) => key, place: {} },
          work: questionWork([...rows]),
        }),
      },
      './answering.tsx': openAnswer(nothing),
      './frame.tsx': {
        ...{ PopView: 'PopView', besideOf: nothing, useStoodOn: nothing },
        useGoOnTo: () => (pop: unknown) => opened.push(pop),
      },
      '../../shared/away.ts': away,
      './away.tsx': noAway,
      './waiting-list.tsx': {
        useAsker: () => () => 'agent',
        useRound: () => ({ waits: [...rows], others: [], sent: [] }),
      },
    })) as { WaitingView: (props: object) => { props: { foot: { act: Pressable } } } };
    const buttons = questionActions(WaitingView({ question: first }).props.foot.act);
    buttons.ask();
    assert.deepEqual(opened, []);
    buttons.answer();
    assert.deepEqual(opened.splice(0), then);
    questionActions(WaitingView({ question: { ...first, by: 'deleted' } }).props.foot.act).answer();
    assert.deepEqual(opened, [], 'stay on a missing asker for copy or hand-over');
  }
});

test('the next question is the first that still waits by the newest read, in the order he sees, old ones too', async () => {
  const wait = (id: string, more: Partial<Question> = {}) => question({ id, key: `project:w#${id}`, ...more });
  const [first, second, third, late] = ['Q1', 'Q2', 'Q3', 'Q4'].map((id, minute) => wait(id, { asked: at(minute) }));
  const idle = wait('Q5', { asked: at(-5000), holds: [] });
  const over = (row: Question) => ({ ...row, waits: false });
  // What opens after he answers `from`, when `seen` stood there as he opened it and `now` is the newest read.
  const after = async (from: Question, seen: Question[], now: Question[]) => {
    const nothing = () => null;
    let reading = seen;
    const refs: object[] = [];
    let nth = 0;
    const opened: { question: Question }[] = [];
    const shared = {
      react: {
        ...{ createContext: () => ({}), useEffect: nothing, useState: (value: unknown) => [value, nothing] },
        useContext: () => Infinity,
        useRef: (current: unknown) => (refs[nth++] ??= { current }),
      },
      'react/jsx-runtime': jsx,
      ...{
        './model.ts': model,
        './reach.ts': reaches,
        './whose.ts': whose,
        './view.ts': { belongsTo: () => () => true },
      },
      './parts.tsx': {
        useScreen: () => ({
          ...{ colors: {}, say: (key: string) => key, place: { kind: 'all' } },
          work: questionWork(reading),
        }),
      },
      './answering.tsx': openAnswer(nothing),
      './frame.tsx': {
        ...{ PopView: 'PopView', besideOf: nothing, useStoodOn: nothing },
        useGoOnTo: () => (pop: { question: Question } | null) => pop && opened.push(pop),
      },
      './counting.tsx': { useWays: () => [] },
      './pieces.ts': { usePieces: () => ({ open: [] }) },
      '../../shared/away.ts': away,
      './away.tsx': noAway,
      './taking.tsx': { useIsTaken: () => () => false },
    };
    type Provider = (props: object) => { props: { value: object } };
    const { RoundProvider } = (await compiled('waiting-list.tsx', shared)) as { RoundProvider: Provider };
    RoundProvider({ still: true });
    reading = now;
    nth = 0;
    const round = RoundProvider({ still: true }).props.value;
    const { WaitingView } = (await compiled('waiting.tsx', {
      ...shared,
      './waiting-list.tsx': { useAsker: () => nothing, useRound: () => round },
    })) as { WaitingView: (props: object) => { props: { foot: { act: Pressable } } } };
    questionActions(WaitingView({ question: from }).props.foot.act).answer();
    return opened.map(pop => pop.question.id);
  };
  const seen = [first, second, third, idle];
  assert.deepEqual(await after(first, seen, seen), ['Q2']);
  assert.deepEqual(await after(first, seen, [first, over(second), third, idle]), ['Q3'], 'answered elsewhere');
  const since = [over(first), over(second), third, late, idle];
  assert.deepEqual([await after(third, seen, since), await after(idle, seen, since)], [['Q5'], ['Q4']], 'asked since');
  assert.deepEqual(await after(third, seen, [over(first), over(second), third, idle]), ['Q5'], 'the oldest too');
  assert.deepEqual(await after(third, seen, [over(first), over(second), third, over(idle)]), []);
});
type Pressable = {
  type: (props: unknown) => { props: { children: { props: { testID: string; onPress: () => void } }[] } };
  props: unknown;
};
function questionActions(foot: Pressable) {
  const press = (id: string) => {
    const action = foot.type(foot.props).props.children.find(child => child.props.testID === id);
    assert.ok(action);
    action.props.onPress();
  };
  return { ask: () => press('watch-ask'), answer: () => press('work-send') };
}

test('what he writes with nothing chosen is his own answer, and a letter he chose keeps it as an addition', () => {
  const { choiceOf, sayings, sending } = model;
  const said = (picked: string, words: string) => {
    const chosen = choiceOf(picked, words);
    return { ...sayings(chosen, true), ...sending(chosen, !!words, true) };
  };
  assert.deepEqual([choiceOf('', ' '), choiceOf('', 'grey'), choiceOf('A', 'grey')], ['', 'own', 'A']);
  assert.deepEqual([said('', 'grey').does, said('', 'grey').goes], ['sendOwnDoes', 'goesOwn']);
  assert.deepEqual(
    [said('A', 'grey').label, said('A', 'grey').does, said('A', 'grey').goes, said('A', '').does, said('A', '').goes],
    ['wordsBeside', 'sendLetterBothDoes', 'goesBoth', 'sendLetterDoes', 'goesAlone'],
  );
  // With nothing to send the button says what is missing.
  assert.deepEqual([said('', '').off, said('', '').does, said('', '').short], [true, 'cannotSend', 'sendNothing']);
  assert.deepEqual([said('own', '').off, said('own', '').short], [true, 'sendNoWords']);
  assert.deepEqual(
    [said('A', '').short, said('A', 'grey').short, said('', 'grey').short],
    ['sendLetter', 'sendLetterBoth', 'sendOwn'],
  );
});

type Row = { state: string; said: string };
// What stands in a talk with this last follow-up of his: the names of its parts, and the words of its icons.
async function talkWith(row?: Row, asking?: Row) {
  const nothing = () => undefined;
  const people = { [agent]: { name: null, seat: 'painter' } };
  const talk = { kind: 'talk', key: 'k', agent, name: 'agent', said: 'Which red?', answer: 'Dark', at: at(0) };
  const { TalkView } = (await compiled('talk.tsx', {
    react: { useState: (value: unknown) => [value, nothing] },
    ...{ 'react/jsx-runtime': jsx, './model.ts': model, './talking.ts': talking },
    '../../shared/away.ts': away,
    './away.tsx': noAway,
    './parts.tsx': {
      Words: 'Words',
      useScreen: () => ({ colors: {}, say: (key: string) => key, work: workOf({ people }) }),
    },
    './answering.tsx': { useAnswering: () => ({}) },
    './following.tsx': {
      useFollowing: () => ({
        ...{
          of: () => (row ? [{ id: 'one', key: 'k', sent: at(1), answer: null, ...row }] : []),
          draftOf: () => 'next',
        },
        ...{ askingOf: () => asking && { at: at(1), ...asking }, lostOf: nothing, leftOf: nothing },
        ...{ unsavedOf: nothing, boxOf: () => ({ value: 'next' }) },
      }),
    },
    './frame.tsx': { PopView: 'PopView', besideOf: nothing },
    './talks.tsx': { useTalksBeside: () => [] },
    './talk-count.tsx': { nameOfTalk: nothing, useTalkBack: nothing },
    './counting.tsx': { Counting: ({ line }: { line: () => unknown }) => line() },
    './section.tsx': { Section: 'Section' },
    './who.tsx': { Mild: nothing, Quiet: nothing, Who: nothing },
    '../../shared/answer.ts': shapes,
    './acts.tsx': {
      CopyButton: ({ testID, does }: { testID: string; does: string }) => [testID, does],
      IconButton: ({ testID, word }: { testID: string; word: string }) => [testID, word],
    },
    './writing.tsx': { OwnBox: 'OwnBox', NotSaved: nothing },
  })) as { TalkView: (props: object) => unknown };
  return partsOf(TalkView({ talk }));
}

test('a follow-up that broke off on its way says so, with the way to copy it, and is not offered again', async () => {
  const shown = await talkWith({ state: 'unsure', said: 'And how many coats?' });
  for (const part of ['unsure', 'And how many coats?', 'work-follow-copy']) assert.ok(shown.includes(part), part);
  for (const part of ['talkUnseen', 'work-follow-again']) assert.ok(!shown.includes(part), part);
});

test("the words of a talk's icons claim no more of his last one than is so", async () => {
  const said = 'And how many coats?';
  const wordsOf = async (...rows: Parameters<typeof talkWith>) =>
    (await talkWith(...rows)).filter(part => /^(copy|cannotSend|send)[A-Z]/.test(part));
  assert.deepEqual(await wordsOf({ state: 'gone', said }), ['copyWritten']);
  assert.deepEqual(await wordsOf({ state: 'held', said }), ['cannotSendOut']);
  assert.deepEqual(await wordsOf(undefined, { state: 'asking', said }), ['cannotSendOut']);
  assert.deepEqual(await wordsOf({ state: 'sending', said }), ['cannotSendOut']);
  assert.ok((await talkWith({ state: 'sending', said })).includes('onItsWay'));
  assert.deepEqual(await wordsOf({ state: 'waiting', said }), ['cannotSendTalk']);
  assert.deepEqual(await wordsOf({ state: 'answered', said }), ['sendTalkDoes']);
});

test('the work box previews the chosen talk and sends only the draft he pressed on', async () => {
  const { loneOf } = await import('./work-harness.ts');
  const talks = await import('../shared/work-talks.ts');
  const row = loneOf('T7', 'stuck');
  const work = workOf({
    tickets: [row],
    starts: { shared: at(1) },
    people: { [agent]: { name: 'Baker', seat: null } },
  });
  const where = talks.onWork(work, row);
  const text = 'Ready?';
  const sent: unknown[] = [];
  const preview = { press: 'a'.repeat(32), along: 'Heat' };
  const tied = {
    rows: [{ where, agent, talk: 'oven', state: 'sent', number: 2 }],
    boxOf: () => ({ value: text }),
    goingOf: () => undefined,
    lostOf: () => false,
    unsaved: () => false,
    send: (...args: unknown[]) => sent.push(args),
  };
  const { useWorkBox } = (await compiled('work-box.tsx', {
    'react/jsx-runtime': jsx,
    react: { useState: () => [undefined, () => {}] },
    '@tanstack/react-query': {
      useQuery: ({ networkMode }: { networkMode?: string }) => {
        assert.equal(networkMode, 'always');
        return { data: preview };
      },
    },
    '@getpaseo/plugin/client': { useRpc: () => () => preview },
    '../../shared/work-talks.ts': talks,
    '../../shared/work.ts': await import('../shared/work.ts'),
    '../../shared/need.ts': await import('../shared/need.ts'),
    './model.ts': model,
    './answering.tsx': { useAnswering: () => ({}) },
    './following.tsx': { useFollowing: () => ({ tied }) },
    './parts.tsx': { useScreen: () => ({ work, workspaceId: 'bread', say: (word: string) => word }) },
  })) as { useWorkBox: (piece: typeof row) => { act?: { props: { off: boolean; onPress: () => void } } } };
  const button = useWorkBox(row).act;
  assert.ok(button && !button.props.off);
  assert.deepEqual(sent, []);
  button.props.onPress();
  assert.deepEqual(sent, [
    [
      {
        where,
        workspaceId: 'bread',
        agent,
        language: 'en',
        talk: 'oven',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      preview,
      text,
    ],
  ]);
  tied.rows[0].state = 'held';
  assert.equal(useWorkBox(row).act?.props.off, true);
  delete work.boards.agents[agent];
  assert.equal(useWorkBox(row).act, undefined);
});

async function workPage() {
  const { loneOf } = await import('./work-harness.ts');
  const talks = await import('../shared/work-talks.ts');
  const ticket = loneOf('T7', 'working');
  const work = workOf({
    tickets: [ticket],
    starts: { shared: at(1) },
    people: { [agent]: { name: 'Baker', seat: null } },
  });
  const where = talks.onWork(work, ticket);
  const row: import('../shared/work-talks.ts').Round = {
    where,
    agent,
    talk: 'oven',
    said: 'Warm?',
    state: 'sent',
    number: 1,
    press: 'a'.repeat(32),
    due: 0,
    at: at(2),
  };
  const draft = { value: '' };
  const sent: unknown[][] = [];
  const layout = { height: 0, open: false };
  const actions = new Map<string, () => void>();
  const tied = {
    left: () => 4,
    send: (...args: unknown[]) => sent.push(args),
    rows: [row],
    ready: true,
    goingOf: () => undefined,
    lostOf: () => false,
    boxOf: () => draft,
    unsaved: () => false,
    fresh: () => false,
  };
  const nothing = () => undefined;
  const preview = {
    press: 'c'.repeat(32),
    along: 'Work T7 · Oven\nNow · Hot\n\nSend on stdin\n/watch/bin/de fleet reply sample\nOr use chat',
  };
  const query: { data?: typeof preview } = {};
  const modules = {
    'react/jsx-runtime': jsx,
    react: {
      useState: (value: unknown) => {
        if (typeof value === 'number')
          return [
            layout.height,
            (height: number) => {
              layout.height = height;
            },
          ];
        if (typeof value === 'boolean')
          return [
            layout.open,
            (open: boolean) => {
              layout.open = open;
            },
          ];
        return [value, nothing];
      },
      useEffect: nothing,
      useRef: () => ({}),
    },
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { ScrollView: 'ScrollView' },
    '@tanstack/react-query': { useQuery: () => query },
    '@getpaseo/plugin/client': { useRpc: () => nothing },
    '../../shared/work-talks.ts': talks,
    '../../shared/work.ts': await import('../shared/work.ts'),
    '../../shared/need.ts': await import('../shared/need.ts'),
    './model.ts': model,
    './following.tsx': { useFollowing: () => ({ tied }) },
    './parts.tsx': {
      Words: ({ children, lines, testID }: { children: unknown; lines?: number; testID?: string }) => [
        testID,
        typeof children === 'string' && lines ? children.split('\n').slice(0, lines).join('\n') : children,
      ],
      useSight: nothing,
      useScreen: () => ({ work, popped: true, colors: {}, workspaceId: 'bread', say: (word: string) => word }),
    },
    './acts.tsx': {
      IconButton: ({ word, onPress }: { word: string; onPress: () => void }) => {
        actions.set(word, onPress);
        return word;
      },
      CopyButton: ({ text }: { text: string }) => `copy ${text}`,
    },
    './frame.tsx': {
      PopView: ({ tools, children }: { tools: unknown; children: unknown }) => [tools, children],
      useGoOnTo: nothing,
    },
    '../../shared/away.ts': away,
    './away.tsx': { useAwayTool: () => ({ tool: 'put away' }), useAwayFoot: nothing },
    './answering.tsx': { useAnswering: () => ({}) },
    './rows.tsx': { Row: ({ bits }: { bits: string[] }) => bits },
    './writing.tsx': {
      OwnBox: ({ box, testID, focus }: { box: Box; testID: string; focus?: boolean }) => [
        testID,
        box.value,
        focus && 'focused',
      ],
    },
  };
  const box = (await compiled('work-box.tsx', modules)) as typeof import('../client/work/work-box.tsx');
  const views = (await compiled('work-conversation.tsx', { ...modules, './work-box.tsx': box })) as Record<
    string,
    (props: object) => unknown
  >;
  return {
    ticket,
    work,
    row,
    rows: tied.rows,
    preview,
    query,
    draft,
    layout,
    actions,
    sent,
    tied,
    ask: (preset?: string) => box.useWorkAsk(ticket, undefined, preset),
    focused: () => partsOf(box.useWorkBox(ticket, undefined, undefined, true).above),
    modules,
    workBox: box,
    earlier: () =>
      partsOf(
        views.WorkConversation({
          talk: { key: row.talk, agent, said: row.said, state: 'failed', pieceTitle: 'Oven' },
          where,
        }),
      ),
    box: () => partsOf(box.useWorkBox(ticket).above),
    summary: () => partsOf(views.WorkTalkRow({ rows: tied.rows })),
    talk: () => partsOf(views.WorkConversation({ talk: { key: row.talk, agent }, where })),
  };
}

test('an unavailable mirror signer is never named as responsible for the work', async () => {
  for (const owner of [null, 'grower']) {
    const page = await workPage();
    page.ticket.mirror_owner = owner;
    page.ticket.board = 'garden:yard';
    page.work.boards.starts = { [page.ticket.board]: at(1) };
    page.work.boards.agents[agent].workspaceId = 'shed';
    const shown = page.box();
    assert.ok(!shown.includes('ownerElse'));
    assert.ok(shown.includes(owner ? 'ownerGone' : 'noOwner'));
  }
});

test('a failed question can be seen and copied when the holder has gone', async () => {
  const page = await workPage();
  page.row.state = 'failed';
  delete page.work.boards.agents[agent];
  for (const word of ['workMissed', 'Warm?', 'copy Warm?', 'ownerGone']) assert.ok(page.box().includes(word), word);
});

test('the row of a sent question allows for an answer in chat', async () => {
  const page = await workPage();
  assert.equal(page.summary().filter(word => word === 'talkUnseen').length, 1);
  assert.ok(!page.summary().includes('talkAsking'));
});

test('unreadable agents, a missing run and a new holder do not say the agent is gone', async () => {
  const page = await workPage();
  const boards = page.work.boards;
  const other = boards.agents[agent];
  boards.agents_read = false;
  delete boards.agents[agent];
  assert.ok(!page.box().includes('ownerGone'));
  boards.agents_read = true;
  boards.agents.other = other;
  page.ticket.by = 'other';
  assert.ok(page.talk().includes('ownerChanged'));
  assert.ok(!page.talk().includes('ownerGone'));
  boards.starts = { shared: at(5) };
  assert.ok(!page.talk().includes('ownerGone'));
  boards.starts = undefined;
  assert.ok(!page.box().includes('ownerGone'));
});

test('a failed question stays through the hold and leaves when the retry goes out', async () => {
  const page = await workPage();
  page.row.state = 'failed';
  const retry = { ...page.row, press: 'b'.repeat(32), talk: 'retry', state: 'held' as const };
  page.rows.push(retry);
  assert.ok(page.box().includes('copy Warm?'));
  page.rows[1].state = 'sent';
  page.rows[1].unsure = true;
  assert.ok(page.box().includes('copy Warm?'));
  delete page.rows[1].unsure;
  assert.ok(!page.box().includes('workMissed'));
  assert.ok(!page.box().includes('Warm?'));
});

test('a reused ticket never shows the failed question of the old run', async () => {
  const page = await workPage();
  page.row.state = 'failed';
  page.ticket.title = 'Cooling';
  page.work.boards.starts = { shared: at(8) };
  assert.ok(!page.box().includes('workMissed'));
  assert.ok(!page.box().includes('Warm?'));
});

test('an earlier failed question can be copied and put away with the agent gone', async () => {
  const page = await workPage();
  page.row.state = 'failed';
  page.work.boards.starts = { shared: at(8) };
  delete page.work.boards.agents[agent];
  const shown = page.earlier();
  for (const word of ['workMissed', 'Warm?', 'copy Warm?', 'put away']) assert.ok(shown.includes(word), word);
});

test('a failed step question stays on its piece until that step sends again', async () => {
  const page = await workPage();
  page.row.where = { ...page.row.where, step: 'mix' };
  page.row.state = 'failed';
  const other = {
    ...page.row,
    where: { ...page.row.where, step: 'bake' },
    press: 'b'.repeat(32),
    state: 'sent' as const,
  };
  page.rows.push(other);
  assert.ok(page.box().includes('copy Warm?'));
  page.rows.push({ ...other, where: page.row.where, press: 'c'.repeat(32) });
  assert.ok(!page.box().includes('workMissed'));
});

test('the work conversations read the local host while the app is offline', async () => {
  const { useWorkRounds } = (await compiled('work-rounds.ts', {
    react: { useCallback: (callback: unknown) => callback },
    '@getpaseo/plugin/client': { useRpc: () => () => undefined },
    '@tanstack/react-query': {
      useQueryClient: () => ({}),
      useQuery: ({ networkMode }: { networkMode?: string }) => {
        assert.equal(networkMode, 'always');
        return { data: { rows: [] } };
      },
    },
    './answering.tsx': { useTyped: () => ({}), usePresses: () => ({}) },
    './parts.tsx': { useAway: () => {} },
  })) as typeof import('../client/work/work-rounds.ts');
  assert.ok(useWorkRounds('host', 'project').ready);
});

test('a stuck piece keeps its reason, one ask box and one copy of the failed send', async () => {
  const { work, row, modules, workBox } = await workPage();
  row.state = 'failed';
  const ticket = work.boards.tickets[0];
  ticket.state = 'stuck';
  ticket.note = 'No heat';
  const nothing = () => undefined;
  const say = (await import('../client/work/words.ts')).sayIn(false);
  const shared = {
    ...modules,
    './parts.tsx': { useScreen: () => ({ work, say, place: { kind: 'all' } }) },
    './view.ts': await import('../client/work/view.ts'),
    './halts.ts': await import('../client/work/halts.ts'),
    './answering.tsx': { useAnswering: () => ({}), useNext: () => nothing },
    './waiting-list.tsx': {
      useAsked: () => ({ asks: new Set(), agents: [], rowsOf: () => [] }),
      useWaitingItems: () => ({ targets: new Map() }),
    },
    './needing.tsx': { useNeeding: () => ({}), useNeedIn: () => nothing },
  };
  const { WorkView } = (await compiled('work-view.tsx', {
    './piece-controls.tsx': { usePendingPiece: () => () => undefined },
    './live.ts': { useLive: () => () => false },
    ...shared,
    './progress.tsx': { lineNames: { doing: 'barMoving' } },
    './work-box.tsx': workBox,
    './stands.tsx': await compiled('stands.tsx', shared),
    './frame.tsx': {
      besideOf: nothing,
      PopView: ({ children, above }: { children: unknown; above: unknown }) => [children, above],
    },
    './pieces.ts': { usePieces: () => ({ open: [], today: [] }) },
    './stuck.tsx': { useStoppedName: () => nothing, useReveal: () => ({}) },
    './step.tsx': { reportOf: nothing },
    './page-parts.tsx': {
      NowPart: ({ stands }: { stands: { more: unknown[] } }) => stands.more,
    },
  })) as typeof import('../client/work/work-view.tsx');
  const page = partsOf(WorkView({ whole: model.everyUnit(work)[0] }));
  for (const word of [say('reported', { what: ticket.note }), 'work-ask-box', 'workMissed', `copy ${row.said}`])
    assert.equal(page.filter(part => part === word).length, 1, word);
});

test('a piece shows twelve lines of an answer and can unfold longer replies', async () => {
  const page = await workPage();
  const answer = Array.from({ length: 12 }, (_, i) => String(i)).join('\n');
  page.row.reply = { answer, at: at(3) };
  page.layout.height = 12 * 22;
  assert.ok(page.summary().includes(answer));
  assert.ok(!page.summary().includes('allText'));
  page.row.reply.answer += '\nlast';
  page.layout.height += 22;
  assert.ok(page.summary().includes('allText'));
  page.actions.get('allText')!();
  assert.ok(page.summary().includes(page.row.reply.answer));
  assert.ok(page.summary().includes('sectionLess'));
});

test('a held follow-up keeps the earlier exchange and one countdown', async () => {
  const page = await workPage();
  page.row.reply = { answer: 'Ready', at: at(3) };
  page.rows.push({ ...page.row, press: 'b'.repeat(32), state: 'held', said: 'How hot?', reply: undefined });
  const shown = page.summary();
  for (const word of ['work-ask-held', 'Warm?', 'Ready'])
    assert.equal(shown.filter(part => part === word).length, 1, word);
});

test('the failed draft stands once in the box and a different draft cannot hide it', async () => {
  const page = await workPage();
  page.row.state = 'failed';
  page.draft.value = page.row.said;
  const shown = page.box();
  assert.ok(shown.includes('workMissed'));
  assert.equal(shown.filter(part => part === page.row.said).length, 1);
  page.draft.value = 'Next batch?';
  assert.ok(page.box().includes('copy Warm?'));
  assert.ok(page.focused().includes('focused'));
});

test('a row action uses the work sender, protects a draft and reports unresolved failures of this run', async () => {
  const page = await workPage();
  page.rows.length = 0;
  page.ask().send?.('Warm?');
  assert.equal(page.sent.length, 1);
  assert.equal(page.sent[0][2], 'Warm?');
  page.draft.value = 'Mine';
  assert.ok(page.ask().send);
  page.draft.value = '';
  page.row.state = 'failed';
  page.row.where = { ...page.row.where, step: 'mix' };
  page.rows.push(page.row);
  assert.ok(page.ask().failed);
  page.rows.push({ ...page.row, press: 'b'.repeat(32), state: 'sent' });
  assert.ok(!page.ask().failed);
  page.rows.pop();
  page.work.boards.starts = { shared: at(9) };
  assert.ok(!page.ask().failed);
});

test('the expanded instructions and the list together reproduce the preview, including blank lines in the talk', async () => {
  const page = await workPage();
  page.draft.value = 'Hot?';
  page.preview.along = 'Work T7 · Oven\nNow · Hot\n\nFirst\n\nNext\n\nReply here\ncommand\nOr use chat';
  page.query.data = page.preview;
  page.layout.open = true;
  const shown = page.box();
  const list = shown[shown.indexOf('work-ask-along') + 1];
  const command = shown[shown.indexOf('work-ask-command') + 1];
  assert.equal([list, command].join('\n\n'), page.preview.along);
});

test('a row press prepares once and sends through the same work RPC with that press', async () => {
  const page = await workPage();
  const talks = await import('../shared/work-talks.ts');
  const seen: unknown[] = [];
  const writes: unknown[] = [];
  let sending: Promise<unknown> | undefined;
  const { useWorkRounds } = (await compiled('work-rounds.ts', {
    ...page.modules,
    react: { useCallback: (fn: unknown) => fn },
    '@getpaseo/plugin/client': {
      useRpc: (rpc: unknown) => async (input: unknown) => {
        seen.push([rpc, input]);
        return rpc === talks.prepareWork ? page.preview : {};
      },
    },
    '@tanstack/react-query': { useQueryClient: () => ({}), useQuery: () => ({ data: { rows: [] } }) },
    './answering.tsx': {
      useTyped: () => ({ forget: () => writes.push('forgot'), type: () => writes.push('wrote') }),
      usePresses: () => ({
        press: (_key: string, _shown: unknown, call: { send: () => Promise<unknown>; back: () => void }) => {
          sending = call.send().then(call.back);
        },
      }),
    },
    './parts.tsx': { useAway: () => {} },
  })) as typeof import('../client/work/work-rounds.ts');
  const rounds = useWorkRounds('host', 'bread');
  const aim = { where: page.row.where, agent, workspaceId: 'bread', language: 'en' as const, talk: null };
  assert.deepEqual(seen, []);
  rounds.send(aim, undefined, 'Hot?');
  await sending;
  assert.deepEqual(writes, []);
  assert.deepEqual(seen, [
    [talks.prepareWork, aim],
    [talks.askWork, { ...aim, ...page.preview, said: 'Hot?', preset: true }],
  ]);
});

test('a preset always sends only its sentence, leaving a different draft untouched', async () => {
  const page = await workPage();
  const said = page.row.said;
  page.row.state = 'failed';
  page.draft.value = said;
  const retry = page.ask(said).send;
  assert.ok(retry);
  retry('Different');
  assert.equal(page.sent.length, 0);
  retry(said);
  page.rows.length = 0;
  page.ask(said).send?.(said);
  assert.deepEqual(
    page.sent.map(args => args[2]),
    [said, said],
  );
  page.draft.value = `${said} `;
  assert.ok(page.ask(said).send);
  page.draft.value = 'Independent draft';
  assert.ok(page.ask(said).send);
  assert.equal(page.draft.value, 'Independent draft');
});

test('a preset leaves a draft visible during preparation and hold and owns its failure outside the box', async () => {
  const page = await workPage();
  const draft = 'A different question';
  page.draft.value = draft;
  page.ticket.state = 'stuck';
  page.ticket.state_since = at(1);
  page.row.preset = 'stuck';
  page.row.state = 'held';
  assert.ok(page.box().includes(draft));
  page.row.state = 'failed';
  assert.ok(!page.box().includes('workMissed'));
  assert.ok(page.ask('Warm?').failed);
  page.ask('Warm?').send?.('Warm?');
  assert.equal(page.sent[0][2], 'Warm?');
  assert.ok(page.box().includes(draft));
  page.rows.length = 0;
  Object.assign(page.tied, { goingOf: () => ({ said: 'Warm?', preset: true }) });
  assert.ok(page.box().includes(draft));
  assert.ok(page.ask('Warm?').preparing);
});

test('a typed copy of a preset still has its undo in the timeline', async () => {
  const page = await workPage();
  const { talksHere } = await import('../shared/work-talks.ts');
  page.row.state = 'held';
  assert.deepEqual(talksHere(page.rows, page.row.where), [[page.row]]);
  page.row.preset = 'stuck';
  assert.deepEqual(talksHere(page.rows, page.row.where), []);
  page.row.state = 'sending';
  assert.deepEqual(talksHere(page.rows, page.row.where), [[page.row]]);
});

test('each sent exchange can open its saved context, even when its piece is gone', async () => {
  const page = await workPage();
  page.work.boards.tickets = [];
  page.row.preset = 'stuck';
  page.layout.open = true;
  page.query.data = { ...page.preview, press: page.row.press };
  const shown = page.talk();
  const context = shown[shown.indexOf('work-ask-along') + 1];
  const instructions = shown[shown.indexOf('work-ask-command') + 1];
  assert.equal([context, instructions].join('\n\n'), page.preview.along);
});

test('the piece ask hint uses the full bare title or registered name in both languages', async () => {
  const page = await workPage();
  page.rows.length = 0;
  const title = 'The baker who opens the shop';
  page.work.boards.agents[agent].name = title;
  page.work.names[agent] = 'Baker';
  for (const zh of [true, false]) {
    const say = (await import('../client/work/words.ts')).sayIn(zh);
    const { useWorkBox: renderBox } = (await compiled('work-box.tsx', {
      ...page.modules,
      './parts.tsx': { useScreen: () => ({ work: page.work, say }) },
      './writing.tsx': { OwnBox: ({ hint }: { hint: string }) => hint },
    })) as typeof import('../client/work/work-box.tsx');
    assert.ok(partsOf(renderBox(page.ticket).above).includes(say('askPiece', { name: title })));
    page.work.boards.agents[agent].name = null;
    page.work.boards.people[agent].name = null;
    assert.ok(partsOf(renderBox(page.ticket).above).includes(say('askPiece', { name: 'Baker' })));
    page.work.boards.agents[agent].name = title;
  }
});

test('a failed preset stops showing on the page and progress row when the stop or holder changes', async () => {
  const { ticket, row, ask } = await workPage();
  ticket.state = 'silent';
  ticket.state_since = at(1);
  row.preset = 'silent';
  row.state = 'failed';
  assert.ok(ask(row.said).failed);
  ticket.state_since = at(3);
  assert.ok(!ask(row.said).failed);
  assert.ok(!ask().failed);
  ticket.state_since = at(1);
  ticket.by = 'other';
  assert.ok(!ask(row.said).failed);
});

test('an archived workspace leaves hand-over to seated agents in the open project only', async () => {
  for (const seated of [true, false, 'elsewhere'] as const) {
    const shown = await popUpOf(
      'WaitingView',
      question({ workspace: 'archived' }),
      sentHere('gone', { kind: 'answer', choice: 'A', words: 'Two coats' }),
      '',
      undefined,
      false,
      seated,
    );
    assert.ok(shown.includes('work-copy'));
    assert.equal(shown.includes('work-hand'), seated === true);
  }
});
test('a lost clarification can only be copied, a lost answer can be handed over', async () => {
  const lost = sentHere('gone');
  const shown = await popUpOf('WaitingView', question(), { ...lost, kind: 'ask' });
  assert.ok(shown.includes('work-copy'));
  assert.ok(!shown.includes('work-hand'));
  assert.ok((await popUpOf('WaitingView', question(), { ...lost, kind: 'answer' })).includes('work-hand'));
  const done = question({ waits: false, answer: { at: at(1), choice: 'A', by: agent, words: null } });
  assert.ok(
    (await popUpOf('AskedView', done, { ...lost, kind: 'answer', from: shapes.currentAnswer(done) })).includes(
      'work-hand',
    ),
  );
});
test('one hand-over press survives the switch from the waiting page to the answered page', async () => {
  const row = question({ waits: false, answer: { choice: 'A', by: agent, at: at(1), words: null } });
  const gone = sentHere('gone', { kind: 'answer', choice: 'B', from: shapes.currentAnswer(row) });
  const kept = new Map<string, unknown>();
  await popUpOf('WaitingView', row, gone, '', undefined, false, true, kept, 'work-hand');
  const opened = await popUpOf('AskedView', row, gone, '', undefined, false, true, kept);
  assert.ok(opened.includes('work-hand-to') && !opened.includes('work-hand'));
});

test('a gone correction can only be copied after the board records another answer', async () => {
  const row = question({ waits: false, answer: { choice: 'A', by: agent, at: at(1), words: null } });
  const gone = sentHere('gone', { kind: 'answer', choice: 'B', from: shapes.currentAnswer(row) });
  const fresh = { ...row, answer: { choice: 'C', by: agent, at: at(4), words: null } };
  for (const view of ['AskedView', 'WaitingView'] as const) {
    const shown = await popUpOf(view, fresh, gone);
    assert.ok(shown.includes('work-copy') && shown.includes('C'), shown.join(' '));
    assert.ok(!shown.includes('work-hand') && !shown.includes('work-hand-to'));
  }
});

test('the last correction is selected separately from the earlier board record', async () => {
  const q = question({ answer: { at: at(1), by: agent, choice: 'A', words: null }, waits: false });
  const changed = sentHere('sent', {
    kind: 'answer',
    choice: 'B',
    from: shapes.currentAnswer(q),
    linked: { answer: 'ok', at: at(4) },
  });
  const page = await popUpOf('AskedView', q, changed);
  assert.ok(page.includes('B') && page.includes('boardStill'));
  for (const view of ['AskedView', 'WaitingView'] as const) {
    const lost = await popUpOf(view, q, { ...changed, state: 'gone', linked: undefined });
    assert.ok(
      lost.includes('B') && lost.includes('work-hand') && lost.includes('work-copy') && lost.includes('nobody'),
    );
  }
});
test('a reply press also works on hosts without Web Crypto', async () => {
  const { replyPress } = (await compiled('answering.tsx', {
    react: { createContext: () => ({}) },
  })) as typeof import('../client/work/answering.tsx');
  const ids = Array.from({ length: 10 }, () => replyPress(null));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-f0-9]{32}$/);
});

test('a refused change restores only boxes not edited since the press', async () => {
  const { now, close } = await paneWith(async () => {});
  now().type('draft', 'What about blue?');
  now().restore('draft', 'Green');
  now().restore('choice', 'A');
  assert.equal(now().boxOf('draft').value, 'What about blue?');
  assert.equal(now().boxOf('choice').value, 'A');
  close();
});

test('leaving a refused correction keeps the draft for reopening', async () => {
  const seen: string[] = [];
  const { useCancelChange } = (await compiled('waiting.tsx', {
    './answering.tsx': {
      useAnswering: () => ({
        lostOf: () => true,
        pick: () => seen.push('cleared option'),
        boxOf: () => ({ onChange: () => seen.push('cleared words') }),
      }),
    },
  })) as typeof import('../client/work/waiting.tsx');
  useCancelChange(question(), () => seen.push('closed'))();
  assert.deepEqual(seen, ['closed']);
});
