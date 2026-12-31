import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import { currentAnswer } from '../shared/answer.ts';
import type { Pop } from '../client/work/parts.tsx';
import { sayIn } from '../client/work/words.ts';
import { compiled } from './compiled.ts';
import { agent, at, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

const empty = () => {};
const place = { path: 'pot.png', open: 'pot.png', gone: false, too_big: false, url: null };
const picture = question({ files: [{ ...place, label: 'Pot', picture: { width: 300, height: 400 } }] });
const done = question({ waits: false, answer: { choice: 'A', words: null, by: agent, at: at(2) } });
const talk = {
  kind: 'talk' as const,
  key: 'pots',
  agent,
  name: 'Gardener',
  closed: false,
  said: 'More water?',
  answer: null,
  at: at(2),
};
const board = 'garden';
const piece = purposeOf(board, [stepOf('working', { id: 'plant' })], {
  activity: [{ id: 'soil', at: at(2), text: 'Ready' }],
});
const pages: [string, Pop][] = [
  ['waiting', { kind: 'question', question: question() }],
  ['answered', { kind: 'question', question: done }],
  ['change', { kind: 'question', question: done }],
  ['large picture', { kind: 'question', question: picture }],
  ['step', { kind: 'step', board, id: 'plant' }],
  ['piece', { kind: 'work', id: board }],
  ['goal', { kind: 'outcome', id: 'grow' }],
  ['practice', { kind: 'practice', id: 'P1' }],
  ['discussion', { kind: 'talk', talk }],
  ['work discussion', { kind: 'talk', talk: { ...talk, where: { board, run: at(0), piece: board, step: null } } }],
  ['taken', { kind: 'question', question: question() }],
  ['output', { kind: 'file', id: 'pot', name: 'Pot', about: { board, ticket: null, at: at(2) }, place }],
  ['activity', { kind: 'activity', id: `${board}#soil` }],
  ...(['asks', 'later', 'practices', 'away', 'map', 'off'] as const).map((kind): [string, Pop] => [kind, { kind }]),
];

function screenFor(pop: Pop) {
  const questions = pop.kind === 'question' ? [pop.question] : [];
  const work = workOf(
    { questions, purposes: [piece] },
    {
      outcomes: [
        { id: 'grow', title: 'Grow herbs', state: 'moving', name: null, moved: null, why: null, pieces: [], bets: [] },
      ],
    },
  );
  const rows = [{ id: 'P1', active: true, seen: true, versions: [{ en: 'Water daily' }] }];
  return {
    width: 390,
    phone: true,
    say: sayIn(false),
    work,
    workspaceId: workspace,
    open: empty,
    place: { kind: 'all', missing: false },
    line: [],
    colors: new Proxy({}, { get: () => '#202020' }),
    practices: {
      rows,
      active: rows,
      fresh: [],
      seen: rows,
      removed: [],
      visit: empty,
      lost: empty,
      retrying: empty,
      held: empty,
      busy: empty,
      of: empty,
    },
  };
}

type Effect = () => undefined | (() => void);
const effects: Effect[] = [];
let changing = false;

const react = {
  useEffect: (effect: Effect) => effects.push(effect),
  useLayoutEffect: (effect: Effect) => effects.push(effect),
  useState: (value: unknown) => [typeof value === 'function' ? value() : value, empty],
  useRef: (current: unknown) => ({ current }),
  useMemo: (make: () => unknown) => make(),
  useCallback: (fn: unknown) => fn,
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
  useContext: (context: { value: unknown }) => context.value,
  createContext: (value: unknown) => {
    const context = {
      value,
      Provider: (props: { value: unknown; children: unknown }) => {
        context.value = props.value;
        return props.children;
      },
    };
    return context;
  },
};
const drafts = {
  of: empty,
  held: [],
  draftOf: () => '',
  boxOf: () => ({ value: '' }),
  lostOf: empty,
  unsavedOf: empty,
  pressedOf: empty,
};
const answering = {
  ...drafts,
  here: [],
  historyOf: () => [],
  pickOf: () => '',
  changedOf: empty,
  resting: { of: empty },
  isAtWork: empty,
  see: empty,
};
const round = {
  waits: [],
  others: [],
  sent: [],
  putting: [],
  resting: [],
  counted: new Set(),
  over: { current: false },
};
function provide(file: string, name: string, value: unknown) {
  const module = load(`./${file}.tsx`) as Record<string, (props: object) => void>;
  module[name]({ value });
}
function setup(screen: object, taken: boolean) {
  provide('parts', 'ScreenProvider', screen);
  provide('answering', 'AnsweringCarrier', answering);
  provide('following', 'FollowingCarrier', {
    ...drafts,
    of: () => [],
    askingOf: empty,
    tied: { ...drafts, rows: [], goingOf: empty, unsaved: empty },
  });
  provide('needing', 'NeedingCarrier', { held: [], told: new Set() });
  provide('taking', 'TakingCarrier', { ...drafts, back: [], away: [], isGone: () => taken });
  provide('waiting-list', 'RoundCarrier', round);
  provide('files', 'FilesCarrier', { openOf: empty, isOpen: empty, inFront: empty });
}
const native = {
  Platform: { OS: 'ios' },
  View: 'View',
  Pressable: 'Pressable',
  Text: 'Text',
  TextInput: 'TextInput',
  Modal: 'Modal',
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 390, height: 800 }),
  PanResponder: { create: () => ({ panHandlers: {} }) },
  AccessibilityInfo: { isReduceMotionEnabled: async () => true, addEventListener: () => ({ remove: empty }) },
};
const modules: Record<string, unknown> = {
  react,
  'react/jsx-runtime': jsx,
  'react-native': native,
  './words.ts': { sayIn },
  '@getpaseo/plugin/client': { useRpc: () => empty, useWorkspaceLayout: empty },
  '@getpaseo/plugin/client/ui': { Icon: 'Icon', ScrollView: 'ScrollView' },
  '@tanstack/react-query': { useQuery: () => ({}) },
};
const requireFromClient = createRequire(new URL('../client/work/popups.tsx', import.meta.url));
function load(name: string): unknown {
  if (name in modules) return modules[name];
  if (!name.startsWith('./')) return requireFromClient(name);
  const exports = {};
  // Page modules import one another before their exports are complete.
  modules[name] = exports;
  compiled(name.slice(2), new Proxy(modules, { get: (_, key: string) => load(key) }), exports);
  return exports;
}
const { PopUp } = load('./popups.tsx') as { PopUp: (props: object) => unknown };

class NativeView {
  isConnected = true;
  firstElementChild = null;
  parentElement = null;
  children = [];
  contains(other: unknown) {
    if (other == null) throw new TypeError('Cannot convert undefined value to object');
    return other === this;
  }
  static calls = 0;
  focus() {
    NativeView.calls++;
  }
  scrollTo() {}
}

const seen = new Set<string>();
const release: (() => void)[] = [];
let sheetKeys: unknown;
const texts: string[] = [];
const presses = new Map<string, () => void>();

function observe(props: Record<string, unknown>) {
  if ((props.style as { backgroundColor?: string })?.backgroundColor === '#bc815f38') seen.add('lit-piece');
  if (props.testID) seen.add(String(props.testID));
  if (props.testID && typeof props.onPress === 'function')
    presses.set(String(props.testID), props.onPress as () => void);
}

function mount(node: unknown): void {
  if (typeof node === 'string') texts.push(node);
  if (Array.isArray(node)) {
    node.forEach(mount);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (typeof type === 'function') {
    seen.add(type.name);
    if (changing && type.name === 'QuestionView') {
      const state = react.useState;
      react.useState = () => [currentAnswer(done), empty];
      let child: unknown;
      try {
        child = type(props);
      } finally {
        react.useState = state;
      }
      mount(child);
      return;
    }
    mount(type(props));
    return;
  }
  observe(props);
  const ref = props.ref;
  if (ref) {
    const view = new NativeView();
    if (props.testID === 'work-sheet') {
      sheetKeys = props.onKeyDown;
    }
    const attach = (value: NativeView | null) =>
      typeof ref === 'function' ? ref(value) : Object.assign(ref, { current: value });
    attach(view);
    release.push(() => attach(null));
  }
  mount(props.children);
}

for (const [page, pop] of pages)
  test(`native sheet opens ${page}`, t => {
    const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { product: 'ReactNative' } });
    t.after(() => {
      if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
      else Reflect.deleteProperty(globalThis, 'navigator');
    });
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });

    assert.equal(globalThis.document, undefined);
    assert.equal(globalThis.window, undefined);
    assert.equal(globalThis.navigator.userAgent, undefined);
    t.after(() => {
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      value: (frame: FrameRequestCallback) => frame(0),
    });
    t.after(() => {
      Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    });
    NativeView.calls = 0;
    effects.length = 0;
    seen.clear();
    setup(screenFor(pop), page === 'taken');
    changing = page === 'change';
    const kept = page === 'large picture' ? { picture: 0 } : {};
    mount(PopUp({ stack: [{ id: 1, pop, kept }], scrolled: { current: 0 } }));
    assert.ok(seen.has('work-sheet'));
    assert.ok(seen.has('work-pop'));
    if (changing) assert.ok(seen.has('ChangePage'));
    if (page === 'large picture') assert.ok(seen.has('work-picture-large'));
    if (page === 'taken') assert.ok(seen.has('TakenView'));
    if (page === 'waiting') assert.ok(seen.has('WaitingView'));
    if (page === 'answered') assert.ok(seen.has('AskedView'));
    if (page === 'work discussion') assert.ok(seen.has('WorkConversation'));
    assert.ok(effects.length);
    for (const effect of effects) {
      const cleanup = effect();
      if (cleanup) release.push(cleanup);
    }
    assert.equal(NativeView.calls, 0);
    assert.equal(sheetKeys, undefined);
  });

for (const width of [310, 390, 580]) {
  test(`native waiting section at ${width} has full rows and one piece target including the bar`, t => {
    const screen = screenFor({ kind: 'question', question: picture });
    const q = question({ ...picture, ticket: 'plant', board, key: board + '#Q1', holds: [] });
    screen.work.boards.questions = [q];
    screen.work.boards.purposes = [
      purposeOf(board, [stepOf('waiting', { id: 'plant', questions: [q.key] })], { piece_id: 'T4' }),
    ];
    const opened: Pop[] = [];
    const jumps: string[] = [];
    const chinese = width === 390;
    const panel = { ...screen, width, wide: width > 440, say: sayIn(chinese), open: (pop: Pop) => opened.push(pop) };
    setup(panel, false);
    provide('waiting-list', 'RoundCarrier', { ...round, waits: [q] });
    seen.clear();
    presses.clear();
    texts.length = 0;
    effects.length = 0;
    t.after(() => {
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    const { WaitingSection, useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
    const { PieceRow } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const queue = useQueue();
    const waiting = { targets: queue.targets, go: (key: string) => jumps.push(key) };
    provide('parts', 'ScreenProvider', { ...panel, waiting });
    mount(WaitingSection({ queue }));
    assert.ok(queue.items[0].piece);
    mount(PieceRow({ piece: queue.items[0].piece, active: true }));
    for (const run of effects) run()?.();
    assert.ok(seen.has('work-waiting'));
    assert.ok(texts.includes('Which red?') && texts.includes(chinese ? '回答' : 'Answer'));
    const lines = texts.join(' ').replaceAll(' ', ' ');
    assert.ok(lines.includes(chinese ? 'T4 停著，等這題' : 'T4 is waiting for this answer'), lines);
    assert.ok(lines.includes(chinese ? '停著，等你 Q1' : 'Stopped, waiting for you on Q1'), lines);
    assert.equal(seen.has('work-handle'), false);
    assert.ok(seen.has('Drawn') && !seen.has('Moving') && !seen.has('work-blocks'));
    presses.get('work-unit-garden')?.();
    assert.deepEqual(jumps, [q.key]);
    assert.deepEqual(opened, []);
    presses.get('work-question-Q1')?.();
    assert.deepEqual(opened, [{ kind: 'question', question: q, fromWaiting: true }]);
  });
}

test('the receipt can light a piece in Doing without opening it', () => {
  const screen = screenFor({ kind: 'question', question: picture });
  setup({ ...screen, waiting: { bright: new Set([board]), targets: new Map() } }, false);
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  effects.length = 0;
  seen.clear();
  mount(ProgressPart());
  assert.ok(seen.has('work-unit-garden'));
  assert.ok(seen.has('lit-piece'));
  for (const cleanup of release.splice(0).reverse()) cleanup();
});
