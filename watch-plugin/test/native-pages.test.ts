import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import { currentAnswer } from '../shared/answer.ts';
import type { Pop } from '../client/work/parts.tsx';
import { timeOf } from '../client/work/model.ts';
import { sayIn } from '../client/work/words.ts';
import { compiled, paneHooks } from './compiled.ts';
import { agent, at, loneOf, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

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
const finished = Array.from({ length: 25 }, (_, i) =>
  stepOf('done', { id: `seed-${i}`, started: i === 1 ? null : at(0), ended: at(i || 30) }),
);
const longPiece = purposeOf(board, [
  ...finished,
  stepOf('silent', { id: 'dry', updated: at(12) }),
  ...Array.from({ length: 4 }, (_, i) => stepOf('todo', { id: `bed-${i}` })),
  stepOf('silent', { id: 'trim', updated: at(36) }),
  stepOf('working', { id: 'water', title: 'Water the seedlings', started: at(10), stage: 'Greenhouse' }),
]);
const pages: [string, Pop, number?][] = [
  ...[310, 390, 580].map((width): [string, Pop, number] => [
    `32 steps at ${width}`,
    { kind: 'work', id: `beds-${width}` },
    width,
  ]),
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
  Platform: { OS: 'ios', Version: 34 },
  StatusBar: { currentHeight: 35 },
  TurboModuleRegistry: {
    get: (name: string) =>
      name === 'RNCSafeAreaContext'
        ? { getConstants: () => ({ initialWindowMetrics: { insets: { top: 28, bottom: 24, left: 0, right: 0 } } }) }
        : null,
  },
  SafeAreaView(props: object) {
    return { type: 'View', props };
  },
  Image: () => null,
  Animated: {
    View: 'View',
    Value: class {
      interpolate = empty;
    },
  },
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

const presses = new Map<string, () => void>();
const words: string[] = [];
const labels = new Map<string, string[]>();
const lines = new Map<string, unknown>();
const seen = new Set<string>();
const release: (() => void)[] = [];
let sheetKeys: unknown;
const painted = new Map<string, Record<string, unknown>>();
const output = new Map<string, { props: Record<string, unknown> }>();
const parents = new Map<string, string>();
function record(type: unknown, props: Record<string, unknown>, parent: string) {
  if (type === 'Text') lines.set(String(props.children), props.numberOfLines);
  const ground = (props.style as { backgroundColor?: string })?.backgroundColor;
  if (ground === '#bc815f38') seen.add('lit-piece');
  if (ground === '#20202024') seen.add('moved-piece');
  if (props.testID) fields?.set(String(props.testID), props as Mounted);
  if (props.testID) {
    seen.add(String(props.testID));
    parents.set(String(props.testID), parent);
  }
  if (props.testID && typeof props.onPress === 'function')
    presses.set(String(props.testID), props.onPress as () => void);
}

function recordComponent(
  name: string,
  props: Record<string, unknown>,
  child: { props: Record<string, unknown> } | null,
) {
  if (child?.props) output.set(name, child);
  if (name === 'Words') painted.set(String(props.children), props);
}

function mount(node: unknown, parent = ''): void {
  if (Array.isArray(node)) {
    node.forEach(child => {
      mount(child, parent);
    });
    return;
  }
  if (typeof node === 'string') words.push(node);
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
      mount(child, parent);
      return;
    }
    const child = type(props);
    recordComponent(type.name, props, child);
    mount(child, parent);
    return;
  }
  record(type, props, parent);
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
  const start = words.length;
  mount(props.children, typeof type === 'symbol' ? parent : String(props.testID ?? type));
  if (props.testID)
    labels.set(
      String(props.testID),
      words.slice(start).map(text => text.replaceAll('\u00a0', ' ')),
    );
}

test('four-digit question and ticket numbers keep one line and one title edge', () => {
  const { Numeral } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  const widths = new Set<number>();
  for (const width of [310, 390, 580, 1440]) {
    for (const timeline of [true, false]) {
      setup({ ...screen, width, wide: width > 440, timeline }, false);
      for (const id of ['Q9', 'Q123', 'Q9999', 'T9999']) {
        mount(Numeral({ id, waiting: !timeline }));
        const style = painted.get(id)?.style as { width: number; flexShrink: number };
        assert.equal(lines.get(id), 1, id);
        assert.equal(output.get('Words')?.props.ellipsizeMode, 'clip');
        assert.equal(style.flexShrink, 0);
        widths.add(style.width);
      }
    }
  }
  mount(Numeral({ id: 'Work T9999' }));
  const label = painted.get('Work T9999');
  assert.ok(label);
  widths.add((label.style as { width: number }).width);
  assert.equal(widths.size, 1);
  assert.ok([...widths][0] >= 50);
});

function checkSteps(pop: Pop, width: number) {
  const opened: Pop[] = [];
  const screen = screenFor(pop);
  const closed = { ...done, board, ticket: 'water', asked: at(20), answer: { ...done.answer!, at: at(42) } };
  screen.work.boards.questions = [closed];
  const water = {
    ...longPiece.steps[31],
    questions: [closed.key],
    outputs: ['Planting chart', 'Plan'].map(title => ({
      ...place,
      id: title,
      title,
      ticket: 'water',
      by: agent,
      at: at(14),
    })),
  };
  const steps = [...longPiece.steps.slice(0, 31), water];
  assert.ok(pop.kind === 'work');
  screen.work.boards.purposes = [{ ...longPiece, id: pop.id, steps }];
  const kept: Record<string, unknown> = {};
  const keep = (key: string, value: unknown) => {
    kept[key] = value;
  };
  const rows = () => [...presses.keys()].filter(key => key.startsWith('work-step-')).map(key => key.slice(10));
  const show = () => {
    words.length = 0;
    lines.clear();
    presses.clear();
    setup({ ...screen, width, wide: width > 440, phone: width === 390, open: (next: Pop) => opened.push(next) }, false);
    mount(PopUp({ stack: [{ id: 1, pop, kept }], keep, scrolled: { current: 0 } }));
    return words.join(' ').replaceAll('\u00a0', ' ');
  };
  const text = show();
  const rest = ['water', 'trim', 'dry', 'bed-0', 'bed-1', 'bed-2', 'bed-3'];
  assert.deepEqual(rows(), rest);
  for (const part of [
    '25/32',
    'Step 32 Water',
    'Greenhouse',
    'Started 50 min ago',
    'including 22 min waiting for you',
    'Estimated 30 min',
    '2 outputs',
  ])
    assert.ok(text.includes(part), part);
  assert.ok(!text.includes('Step 32/32'));
  const now = [...lines.keys()].find(word => word.startsWith('Step 32 Water'));
  assert.ok(now);
  assert.equal(lines.get(now), undefined);
  assert.ok(lines.has(water.title));
  assert.equal(lines.get(water.title), undefined);
  presses.get('work-finished')!();
  const all = show();
  assert.deepEqual(rows(), [...finished.slice(1).map(step => step.id), 'seed-0', ...rest]);
  assert.ok(all.includes('Start time not recorded'));
  assert.ok(all.includes('24 other steps'));
  presses.get('work-step-seed-1')!();
  assert.deepEqual(opened, [{ kind: 'step', board, id: 'seed-1' }]);
  const ask = question({ board, ticket: water.id, asked: at(50) });
  screen.work.boards.questions = [ask];
  steps[31] = { ...water, state: 'waiting', state_since: ask.asked };
  const waiting = show();
  assert.ok(waiting.includes('Step 32 Water'));
  assert.ok(waiting.includes(`${ask.id} waiting for you`));
  assert.ok(waiting.includes('waits 10 min'));
  screen.work.boards.questions = [closed];
  steps[31] = { ...water, state: 'done', ended: at(58) };
  show();
  assert.ok(words.includes('You last looked here'));
  assert.ok(seen.has('work-looked'));
  presses.get('work-finished')!();
  show();
  assert.deepEqual(rows(), rest.slice(1));
}

type Mounted = {
  ref?: { current: NativeView };
  style: { marginBottom?: number; maxHeight?: string | number; height?: number; flexShrink?: number };
  value?: string;
  onLayout?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
};
let fields: Map<string, Mounted> | undefined;

function drawer(t: import('node:test').TestContext, pop: Pop, chinese = false, phone = true) {
  const old = native.Platform.OS;
  const cleanup: (() => void)[] = [];
  native.Platform.OS = 'android';
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.after(() => {
    native.Platform.OS = old;
    fields = undefined;
    effects.length = 0;
    for (const clear of cleanup) clear();
    for (const clear of release.splice(0).reverse()) clear();
  });
  const screen = screenFor(pop);
  const say = sayIn(chinese);
  const hooks = paneHooks();
  const draw = (width = screen.width) => {
    setup({ ...screen, width, wide: width > 440, say, chinese, phone }, false);
    provide('waiting-list', 'RoundCarrier', { ...round, others: [question({ key: 'other' })] });
    fields = new Map();
    parents.clear();
    presses.clear();
    output.clear();
    effects.length = 0;
    hooks.begin();
    const saved = { useState: react.useState, useRef: react.useRef };
    react.useState = value => hooks.react.useState(typeof value === 'function' ? value() : value);
    Object.assign(react, { useRef: hooks.react.useRef });
    try {
      mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
    } finally {
      Object.assign(react, saved);
    }
    for (const clear of cleanup.splice(0)) clear();
    for (const effect of effects) {
      const clear = effect();
      if (clear) cleanup.push(clear);
    }
    return fields;
  };
  const layout = (width: number, pane = screen.width) => {
    for (const [id, bounds] of [
      ['work-more-anchor', [286, 90, 64, 44]],
      ['work-menu-outside', [16, 70, width, 560]],
    ] as const) {
      const view = fields?.get(id)?.ref?.current;
      if (view) Object.assign(view, { measureInWindow: (read: (...args: number[]) => void) => read(...bounds) });
    }
    fields?.get('work-menu-outside')?.onLayout?.();
    return draw(pane);
  };
  const openMenu = (width = screen.width) => {
    presses.get('work-more-acts')!();
    draw(width);
    draw(width);
    return layout(width, width);
  };
  return { draw, say, layout, openMenu, work: screen.work };
}

function menuPage(t: import('node:test').TestContext, pop: Pop, chinese = false, phone = true) {
  const { draw, say, layout, openMenu } = drawer(t, pop, chinese, phone);
  draw();
  openMenu();
  return { draw, say, layout };
}

type Measured = {
  children: { props: Measured }[];
  onLayout: (event: ReturnType<typeof sized>) => void;
  style: { flexWrap?: string };
};
const sized = (width: number, x = 0) => ({ nativeEvent: { layout: { width, x } } });

test('native piece footer measures both long labels together and restores them after widening', t => {
  const { draw, work } = drawer(t, { kind: 'work', id: board });
  work.boards.purposes.push(purposeOf('beds', [stepOf('working')]));
  const turns = ['work-turn-before', 'work-turn-after'];
  const resize = (room: number, pair: number) => {
    const bar = output.get('FootBar')?.props as Measured;
    bar.onLayout(sized(room));
    bar.children[0].props.onLayout(sized(pair, -5));
    draw(room + 32);
    return turns.flatMap(id => labels.get(id));
  };
  const first = draw(320);
  const bar = output.get('FootBar')?.props as Measured;
  assert.equal(bar.children[0].props.style.flexWrap, 'nowrap');
  for (const id of turns) assert.equal(first.get(id)?.style.flexShrink, 0);
  const short = ['Previous', 'Next'];
  const full = ['Previous piece of work', 'Next piece of work'];
  assert.deepEqual(resize(288, 300), short);
  assert.deepEqual(resize(288, 293), short);
  assert.deepEqual(resize(340, 345), full);
  assert.deepEqual(resize(288, 300), short);
});

test('native question tools move into More and back as the drawer grows from narrow', t => {
  const { draw, openMenu } = drawer(t, { kind: 'question', question: question() }, false, false);
  const actions = ['work-later', 'work-turn-list'];
  const resize = (width: number, space: number, needed: number, inline: boolean) => {
    const sheet = fields?.get('work-sheet') as unknown as Measured;
    const bar = sheet.children[1].props;
    const gap = bar.children.find(child => child?.props.onLayout);
    assert.ok(gap);
    gap.props.onLayout(sized(space));
    const tools = output.get('WaitingView')?.props.tools as { props: Measured };
    assert.notEqual(tools.props.style.flexWrap, 'wrap');
    tools.props.onLayout(sized(needed));
    const view = draw(width);
    for (const id of actions) assert.equal(view.has(id), inline);
  };
  draw(390);
  resize(580, 367, 76, true);
  resize(460, 247, 312, false);
  resize(460, 247, 76, false);
  const menu = openMenu(460);
  for (const id of actions) assert.ok(menu.has(id));
  presses.get('work-more-acts')!();
  draw(460);
  resize(580, 367, 76, true);
  resize(460, 247, 312, false);
});

test('native Workflow has a full label column and bet values use body text', t => {
  const { draw, work, say } = drawer(t, { kind: 'work', id: board });
  const outcome = work.outcomes[0];
  const step = stepOf('working', { stage_of_card: 'build' });
  work.boards.purposes = [purposeOf(board, [step], { outcome: outcome.id, bet: 'pots' })];
  draw(320);
  assert.equal((painted.get(say('workflowLine'))?.style as { width: number } | undefined)?.width, 60);
  const missing = painted.get(say('noBetYet'));
  assert.equal(missing?.tone, 'muted');
  assert.equal(missing?.as ?? 'body', 'body');
  outcome.bets = [{ ...outcome, id: 'pots', title: 'Clay pots' }];
  draw(320);
  const bet = painted.get('Clay pots');
  assert.ok(bet);
  assert.equal(bet.as ?? 'body', 'body');
});

function checkMenuRow(id: string, word: string, height: number) {
  assert.deepEqual(labels.get(id), [word]);
  const row = Object.assign({}, ...[fields?.get(id)?.style].flat());
  assert.equal(row.height, height);
  assert.equal(row.justifyContent, 'flex-start');
  assert.equal(row.paddingHorizontal, 10);
  assert.equal(row.gap, 8);
  assert.equal(row.borderRadius, 6);
  assert.equal(row.width, '100%');
  assert.equal(painted.get(word)?.tone ?? 'plain', 'plain');
}

for (const chinese of [false, true])
  test(`native question More sizes from the drawer in ${chinese ? 'Chinese' : 'English'}`, t => {
    const { say, draw } = menuPage(t, { kind: 'question', question: question() }, chinese);
    const tools = output.get('WaitingView')?.props.tools as { props: { onLayout?: unknown } };
    assert.equal(typeof tools.props.onLayout, 'function', 'measure even when the drawer opens narrow');
    const style = output.get('Menu')?.props.style as Record<string, number>;
    assert.equal(style.width, 216);
    assert.equal(style.padding, 4);
    assert.equal(style.top + style.marginTop, 68);
    assert.equal(style.right, 56);
    assert.equal(style.zIndex, 4);
    assert.equal(parents.get('work-menu-outside'), 'work-sheet');
    assert.equal(parents.get('work-header-menu'), 'work-sheet');
    for (const [id, word] of [
      ['work-later', say('askLater')],
      ['work-turn-list', say('asksAll', { count: 1 })],
      ['work-take-away', say('takeAwayAsk')],
    ]) {
      checkMenuRow(id, word, 44);
    }
    presses.get('work-take-away')!();
    draw();
    const next = draw();
    assert.ok(!next.has('work-menu-outside') && next.has('work-away-box'));
  });

test('native piece More closes from the trigger', t => {
  const { draw, layout, say } = menuPage(t, { kind: 'work', id: board }, false, false);
  checkMenuRow('work-take-away', say('takeAwayAsk'), 36);
  layout(480);
  assert.equal((output.get('Menu')?.props.style as { right: number } | undefined)?.right, 146);
  presses.get('work-more-acts')!();
  draw();
  assert.ok(!draw().has('work-menu-outside'));
});

test('native talk More consumes Escape and leaves the sheet open', t => {
  const { draw } = menuPage(t, { kind: 'talk', talk });
  let stopped = false;
  const onMenuKeyDown = output.get('Menu')?.props.onKeyDown as (event: object) => void;
  onMenuKeyDown({
    nativeEvent: { key: 'Escape' },
    stopPropagation: () => {
      stopped = true;
    },
  });
  draw();
  const next = draw();
  assert.ok(stopped && next.has('work-sheet') && !next.has('work-menu-outside'));
});

test('native practice More dismisses across the sheet outside the scrolling title', t => {
  const { draw, say } = menuPage(t, { kind: 'practice', id: 'P1' }, true);
  assert.equal(parents.get('work-menu-outside'), 'work-sheet');
  assert.equal(parents.get('work-header-menu'), 'work-sheet');
  const style = fields?.get('work-menu-outside')?.style;
  assert.deepEqual(style, { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 3 });
  checkMenuRow('work-take-away', say('takeAwayAsk'), 44);
  presses.get('work-menu-outside')!();
  draw();
  assert.ok(!draw().has('work-menu-outside'));
});

function keyboardSheet(
  t: import('node:test').TestContext,
  os = 'android',
  pop: Pop = { kind: 'question', question: question() },
) {
  const old = native.Platform.OS;
  native.Platform.OS = os;
  const listeners = new Map<string, Set<(event: object) => void>>();
  const keyboard = {
    addListener(name: string, listener: (event: object) => void) {
      const rows = listeners.get(name) ?? new Set();
      listeners.set(name, rows);
      rows.add(listener);
      return { remove: () => rows.delete(listener) };
    },
    metrics: empty,
  };
  Object.assign(native, { Keyboard: keyboard });
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  setup(screenFor(pop), false);
  provide('answering', 'AnsweringCarrier', { ...answering, boxOf: () => ({ value: 'Plant basil' }) });
  const root = PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }) as {
    type: (props: object) => { props: { children: { props: Mounted }[] } };
    props: object;
  };
  const hooks = paneHooks();
  function render() {
    hooks.begin();
    const before = { useState: react.useState, useRef: react.useRef };
    Object.assign(react, { useState: hooks.react.useState, useRef: hooks.react.useRef });
    try {
      return root.type(root.props);
    } finally {
      Object.assign(react, before);
    }
  }
  const close = () => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
  };
  t.after(() => {
    close();
    native.Platform.OS = old;
    Reflect.deleteProperty(native, 'Keyboard');
    fields = undefined;
  });
  effects.length = 0;
  fields = new Map();
  mount(render());
  for (const effect of effects) {
    const cleanup = effect();
    if (cleanup) release.push(cleanup);
  }
  const box = fields.get('work-own-words') ?? fields.get('work-go-on-words')!;
  const scroll = fields.get('work-pop')!;
  const container = fields.get('work-sheet-room');
  const size = { bottom: 780, foot: 700, top: 535, height: 40 };
  const moved: number[] = [];
  let y = 100;
  function measure(node: Mounted | undefined, bounds: () => number[]) {
    if (node?.ref)
      Object.assign(node.ref.current, { measureInWindow: (read: (...args: number[]) => void) => read(...bounds()) });
  }
  measure(container, () => [0, 30, 390, size.bottom - 30]);
  measure(scroll, () => [0, 140, 390, size.foot - 140]);
  measure(box, () => [0, size.top - (y - 100), 350, size.height]);
  Object.assign(scroll.ref!.current, {
    getNativeScrollRef: () => scroll.ref!.current,
    scrollTo: (to: { y: number }) => {
      moved.push(to.y);
      y = to.y;
      scroll.onScroll({ nativeEvent: { contentOffset: { y } } });
    },
  });
  scroll.onScroll({ nativeEvent: { contentOffset: { y } } });
  box.onFocus?.();
  return {
    size,
    box,
    scroll,
    container,
    moved,
    close,
    count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    redraw: () => mount(render()),
    style: () => render().props.children[1].props.style,
    emit: (event: string, screenY: number) => {
      for (const send of listeners.get(event) ?? []) send({ endCoordinates: { screenY, height: 844 - screenY } });
    },
  };
}

test('keyboard overlap uses the sheet bounds, follows frames and clears on hide and unmount', t => {
  const page = keyboardSheet(t, 'ios');
  page.emit('keyboardDidShow', 510);
  assert.equal(page.style().marginBottom, 270);
  assert.equal(page.style().maxHeight, 480 * 0.96);
  page.emit('keyboardDidChangeFrame', 450);
  assert.equal(page.style().marginBottom, 330);
  page.emit('keyboardDidHide', 844);
  assert.equal(page.style().marginBottom ?? 0, 0);
  assert.equal(page.style().maxHeight, '96%');
  assert.ok(page.count());
  page.close();
  assert.equal(page.count(), 0);
});

test('keyboard overlap is measured again when the window shrinks or expands', t => {
  const page = keyboardSheet(t);
  page.size.bottom = 500;
  page.emit('keyboardDidShow', 545);
  assert.equal(page.style().marginBottom ?? 0, 0);
  page.size.bottom = 670;
  page.container?.onLayout?.();
  assert.equal(page.style().marginBottom, 160);
  page.size.bottom = 510;
  page.container?.onLayout?.();
  assert.equal(page.style().marginBottom ?? 0, 0);
});

for (const version of [34, 35, 36]) {
  for (const inset of [24, 48]) {
    test(`Android API ${version} keyboard and window coordinates agree with a ${inset} dp status bar`, t => {
      const old = native.StatusBar.currentHeight;
      const oldVersion = native.Platform.Version;
      native.StatusBar.currentHeight = inset;
      native.Platform.Version = version;
      t.after(() => {
        native.StatusBar.currentHeight = old;
        native.Platform.Version = oldVersion;
      });
      const page = keyboardSheet(t);
      const origin = version === 34 ? inset : 0;
      page.size.bottom = 844 - origin;
      page.emit('keyboardDidShow', 500);
      assert.equal(page.style().marginBottom, 344);
      assert.equal(page.style().maxHeight, (500 - origin - 30) * 0.96);
      page.size.bottom = 500 - origin;
      page.container?.onLayout?.();
      assert.equal(page.style().marginBottom ?? 0, 0);
      page.size.bottom = 764 - origin;
      page.container?.onLayout?.();
      assert.equal(page.style().marginBottom, 264);
    });
  }
}

function turnWithKeyboard(t: import('node:test').TestContext) {
  const page = keyboardSheet(t);
  page.scroll.onScroll({ nativeEvent: { contentOffset: { y: 600 } } });
  page.size.foot = 430;
  page.emit('keyboardDidShow', 510);
  page.scroll.onScroll({ nativeEvent: { contentOffset: { y: 600 } } });
  page.box.onBlur?.();
  // Turning remounts the page inside the same sheet. The new view starts at zero without an event.
  page.redraw();
  const scroll = fields!.get('work-pop')!;
  const box = fields!.get('work-own-words')!;
  assert.notEqual(scroll.ref, page.scroll.ref);
  const moved: number[] = [];
  Object.assign(scroll.ref!.current, {
    measureInWindow: (read: (...args: number[]) => void) => read(0, 140, 390, 290),
    scrollTo: ({ y }: { y: number }) => moved.push(y),
  });
  Object.assign(box.ref!.current, {
    measureInWindow: (read: (...args: number[]) => void) => read(0, 700, 350, 40),
  });
  box.onFocus?.();
  return { moved, emit: page.emit };
}

test('a keyboard page turn reveals the new box from the top of its own scroll view', t => {
  assert.deepEqual(turnWithKeyboard(t).moved, [310]);
});

test('hiding the keyboard after a page turn restores only the new page position', t => {
  const { moved, emit } = turnWithKeyboard(t);
  emit('keyboardDidHide', 844);
  assert.equal(moved.at(-1), 0);
});

test('keyboard scroll follows a growing answer and restores the old position and words', t => {
  const page = keyboardSheet(t);
  page.emit('keyboardDidShow', 510);
  page.size.foot = 430;
  page.scroll.onLayout?.();
  const first = page.moved.at(-1) ?? 0;
  assert.ok(first >= 245);
  page.size.height = 124;
  page.box.onLayout?.();
  assert.ok((page.moved.at(-1) ?? 0) >= first + 84);
  page.emit('keyboardDidHide', 844);
  assert.equal(page.moved.at(-1), 100);
  page.redraw();
  assert.equal(fields?.get('work-own-words')?.value, 'Plant basil');
});

test('a tall discussion draft scrolls above the fixed send button in the remaining room', t => {
  const page = keyboardSheet(t, 'android', { kind: 'talk', talk });
  page.emit('keyboardDidShow', 360);
  page.redraw();
  const draft = fields?.get('work-foot-content');
  assert.ok(draft);
  let followed = false;
  Object.assign(draft.ref!.current, {
    scrollToEnd: () => {
      followed = true;
    },
  });
  draft.onLayout?.();
  assert.ok(followed);
  assert.ok(Number(fields?.get('work-pop-foot')?.style.maxHeight) < 330);
  assert.ok(fields?.has('work-go-on-send'));
});

test('a late native measurement cannot lift a closed keyboard or a dismissed sheet', t => {
  const page = keyboardSheet(t, 'ios');
  let finish = empty;
  Object.assign(page.container!.ref!.current, {
    measureInWindow: (read: (...args: number[]) => void) => {
      finish = () => read(0, 0, 390, 820);
    },
  });
  page.emit('keyboardDidShow', 500);
  page.emit('keyboardDidHide', 844);
  finish();
  assert.equal(page.style().maxHeight, '96%');
  page.emit('keyboardDidShow', 490);
  page.close();
  finish();
  assert.equal(page.count(), 0);
  assert.equal(page.style().maxHeight, '96%');
});

test('the timeline search listens only while focused and accounts for an already visible keyboard', t => {
  const page = keyboardSheet(t);
  page.close();
  const { useKeyboardRoom, Fields } = load('./keyboard.ts') as typeof import('../client/work/keyboard.ts');
  const { Find } = load('./asked.tsx') as typeof import('../client/work/asked.tsx');
  const keyboard = (native as typeof native & { Keyboard: { metrics: () => object } }).Keyboard;
  keyboard.metrics = () => ({ screenY: 480 });
  const { room, container } = useKeyboardRoom(false);
  assert.ok(container);
  const moved: number[] = [];
  const measureInWindow = (read: (...args: number[]) => void) => read(0, 20, 390, 460);
  Object.assign(container.ref, { current: { measureInWindow } });
  const scroll = { current: { measureInWindow, scrollTo: ({ y }: { y: number }) => moved.push(y) } };
  mount(
    jsx.jsx(Fields.Provider, { value: { room, scroll }, children: jsx.jsx(Find, { value: 'seed', onChange: empty }) }),
  );
  const box = fields?.get('work-find');
  assert.ok(box?.ref);
  Object.assign(box.ref.current, { measureInWindow: (read: (...args: number[]) => void) => read(20, 520, 200, 40) });
  assert.equal(page.count(), 0);
  box.onFocus?.();
  assert.ok(page.count());
  assert.deepEqual(moved, [80]);
  box.onBlur?.();
  assert.deepEqual(moved, [80, 0]);
  assert.equal(page.count(), 0);
});

test('web sheets ignore native keyboard frames', t => {
  const page = keyboardSheet(t, 'web');
  page.emit('keyboardDidShow', 510);
  assert.equal(page.count(), 0);
  assert.equal(page.style().maxHeight, '96%');
  assert.equal(page.style().marginBottom ?? 0, 0);
  assert.deepEqual(page.moved, []);
});

for (const [page, pop, width] of pages)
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
    if (width) checkSteps(pop, width);
    else mount(PopUp({ stack: [{ id: 1, pop, kept }], scrolled: { current: 0 } }));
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
  test(`native waiting section at ${width} keeps a waiting fold linked to the question`, t => {
    const screen = screenFor({ kind: 'question', question: picture });
    const q = question({ ...picture, ticket: 'plant', board, key: board + '#Q1', holds: [] });
    screen.work.boards.questions = [q];
    screen.work.boards.purposes = [
      purposeOf(
        board,
        [stepOf('done'), stepOf('waiting', { id: 'plant', title: 'Water', questions: [q.key] }), stepOf('todo')],
        { piece_id: 'T4' },
      ),
    ];
    const opened: Pop[] = [];
    const jumps: string[] = [];
    const chinese = width === 390;
    const panel = {
      ...screen,
      width,
      phone: width === 390,
      wide: width > 440,
      say: sayIn(chinese),
      open: (pop: Pop) => opened.push(pop),
    };
    setup(panel, false);
    provide('waiting-list', 'RoundCarrier', { ...round, waits: [q] });
    seen.clear();
    presses.clear();
    words.length = 0;
    effects.length = 0;
    t.after(() => {
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    const { WaitingSection, useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
    const { PieceRow } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const queue = useQueue();
    const waiting = { targets: queue.targets, keysFor: queue.keysFor, go: (key: string) => jumps.push(key) };
    provide('parts', 'ScreenProvider', { ...panel, waiting });
    mount(WaitingSection({ queue }));
    assert.ok(queue.items[0].piece);
    mount(PieceRow({ piece: queue.items[0].piece }));
    assert.ok(
      words
        .join(' ')
        .replaceAll(' ', ' ')
        .replaceAll('⁠', '')
        .includes(`${panel.say('stepNumber', { n: 2, all: 3 })} Water`),
    );
    presses.get('work-unit-garden')?.();
    assert.equal(jumps.pop(), q.key);
    for (const run of effects) run()?.();
    assert.ok(seen.has('work-waiting'));
    assert.ok(seen.has('WrappedBits'));
    assert.ok(words.includes('Which red?') && words.includes(chinese ? '回答' : 'Answer'));
    const lines = words.join(' ').replaceAll(' ', ' ');
    assert.ok(lines.includes(chinese ? 'T4 停著，等這題' : 'T4 is waiting for this answer'), lines);
    assert.ok(lines.includes(chinese ? '停著，等你 Q1' : 'Stopped, waiting for you on Q1'), lines);
    assert.equal(seen.has('work-handle'), false);
    assert.ok(!seen.has('work-block-plant'));
    assert.ok(seen.has('Drawn') && !seen.has('Moving') && !seen.has('work-blocks'));
    assert.deepEqual(jumps, []);
    assert.deepEqual(opened, []);
    presses.get('work-question-Q1')?.();
    assert.deepEqual(opened, [{ kind: 'question', question: q, fromWaiting: true }]);
  });

  test(`at ${width} a stopped piece can be handed off independently of its question when its owner has left`, t => {
    t.after(() => {
      effects.length = 0;
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    const q = question();
    const screen = screenFor({ kind: 'question', question: q });
    const row = {
      id: 'P4',
      title: 'Plant bulbs',
      owner: 'former',
      place: 'waiting' as const,
      order: 1,
      at: at(4),
      legacy: false,
      wait: { question: q.key, asked: q.asked },
    };
    screen.work.register = { pieces: [row], events: [], failed: [], cut: false };
    const actions: string[] = [];
    const changes = {
      act: (item: typeof row, act: string) => actions.push(item.id + ' ' + act),
      undo: () => actions.push('undo'),
    };
    const panel = { ...screen, width, wide: width > 440, changes };
    setup(panel, false);
    provide('waiting-list', 'RoundCarrier', { ...round, waits: [q] });
    const { useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
    const { PieceRow } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const queue = useQueue();
    const waiting = { targets: queue.targets, keysFor: queue.keysFor, go: (key: string) => actions.push(key) };
    const stopped = queue.items[0].piece;
    assert.ok(stopped);
    {
      actions.length = 0;
      screen.work.boards.agents_read = true;
      const render = (current?: object) => {
        provide('parts', 'ScreenProvider', { ...panel, waiting, changes: { ...changes, current } });
        presses.clear();
        words.length = 0;
        mount(PieceRow({ piece: stopped }));
      };
      render();
      presses.get('work-unit-' + stopped.unit.id)?.();
      presses.get('work-request-P4')?.();
      assert.deepEqual(actions, [q.key, 'P4 request']);
      render({ id: row.id, act: 'request', until: Date.now() + 5000 });
      assert.ok(words.join(' ').replaceAll(' ', ' ').includes(screen.say('heldRequest')));
      presses.get('work-piece-undo')?.();
      assert.equal(actions.at(-1), 'undo');
      screen.work.boards.agents_read = false;
      render();
      assert.ok(!presses.has('work-request-P4'));
    }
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

for (const owner of ['grower', null]) {
  test(`mirrored responsibility on rows, pages and goals with owner ${owner}`, () => {
    const screen = screenFor({ kind: 'work', id: board });
    const { work } = screen;
    const maker = { parent: null, task: null, ticket: null, created: null };
    work.boards.agents = { [agent]: { ...maker, name: 'Signer' }, grower: { ...maker, name: 'Grower' } };
    const key = 'dev/seed';
    const mirror = { by: agent, mirror_owner: owner };
    const step = stepOf('todo', { id: 'plant', ...mirror });
    work.boards.purposes = [purposeOf(board, [step])];
    work.boards.tickets = [
      loneOf('T1', 'todo', { card: key, ...mirror }),
      loneOf('T2', 'done', { ended: at(25), ...mirror }),
    ];
    work.outcomes[0].pieces = [
      {
        key,
        title: 'Seed',
        state: 'todo',
        stage: null,
        stages: [],
        moved: null,
        owner: null,
        pr: null,
        name: null,
        why: null,
      },
    ];
    setup(screen, false);
    const show = (pop: Pop) => {
      labels.clear();
      output.clear();
      mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
      for (const cleanup of release.splice(0).reverse()) cleanup();
      effects.length = 0;
      return output.get('HeldBy')?.props.by;
    };
    const { usePieceStands } = load('./stands.tsx') as typeof import('../client/work/stands.tsx');
    const { piecesOf } = load('./view.ts') as typeof import('../client/work/view.ts');
    const pieces = piecesOf(work, { kind: 'all', missing: false }, { asks: new Set() });
    const stands = usePieceStands();
    const rows = pieces.map(p => stands(p).who);
    const stepBy = show({ kind: 'step', board, id: step.id });
    const pieceBy = show({ kind: 'work', id: board });
    show({ kind: 'outcome', id: 'grow' });
    const goal = labels.get(`work-piece-${key}`);
    assert.ok(goal);
    const name = owner ? 'Grower' : undefined;
    assert.deepEqual(
      { rows, stepBy, pieceBy, goal: goal.find(s => /Grower|Signer/.test(s)) },
      { rows: [name, name, name], stepBy: owner, pieceBy: owner, goal: name },
    );
  });
}

function useStandingPiece(screen: ReturnType<typeof screenFor>) {
  setup(screen, false);
  const { piecesOf } = load('./view.ts') as typeof import('../client/work/view.ts');
  const { useAsked } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
  const { usePieceStands } = load('./stands.tsx') as typeof import('../client/work/stands.tsx');
  const [piece] = piecesOf(screen.work, { kind: 'all', missing: false }, useAsked());
  return { piece, row: usePieceStands()(piece) };
}

for (const mirror_owner of [null, 'gone', 'grower']) {
  test(`a waiting piece keeps the missing asker note with mirror owner ${mirror_owner}`, () => {
    const ask = question({ board, by: 'asker', ticket: 'plant' });
    const screen = screenFor({ kind: 'question', question: ask });
    const by = mirror_owner === 'grower' ? ask.by : 'grower';
    const step = stepOf('waiting', { id: 'plant', by, mirror_owner, questions: [ask.key] });
    screen.work = workOf({
      questions: [ask],
      purposes: [purposeOf(board, [step])],
      people: { grower: { name: 'Grower', seat: null } },
    });
    const { piece, row } = useStandingPiece(screen);
    assert.equal(piece.state, 'lost');
    assert.ok(row.more.includes(screen.say('askedGone')));
  });
}

for (const owner of ['grower', null, undefined]) {
  test(`a signed stuck mark with register owner ${owner} on the row and step page`, () => {
    const pop: Pop = { kind: 'step', board, id: 'plant' };
    const screen = screenFor(pop);
    const mark = { by: 'scout', text: 'Soil is dry' };
    const step = stepOf('stuck', { id: pop.id, mark, piece_id: owner === undefined ? undefined : 'P1' });
    screen.work = workOf({
      purposes: [purposeOf(board, [step])],
      starts: { [board]: at(0) },
      people: {
        [agent]: { name: 'Signer', seat: null },
        grower: { name: 'Grower', seat: null },
        scout: { name: 'Scout', seat: null },
      },
    });
    if (owner !== undefined) {
      const link = { board, run: at(0), ticket: step.id };
      screen.work.register = {
        pieces: [{ id: 'P1', title: 'Plant', at: at(1), owner, place: 'doing', order: 1, link, legacy: false }],
        events: [],
        failed: [],
        cut: false,
      };
    }
    const { piece, row } = useStandingPiece(screen);
    const { StuckPiece } = load('./stuck.tsx') as typeof import('../client/work/stuck.tsx');
    output.clear();
    labels.clear();
    mount(StuckPiece({ piece }));
    mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
    const stuck = labels.get(`work-stuck-${piece.unit.id}`);
    assert.ok(stuck);
    assert.ok(stuck.some(text => text.includes(mark.text)));
    const name = owner === undefined ? 'Scout' : owner ? 'Grower' : undefined;
    assert.deepEqual(
      [row.who, stuck.find(s => /Grower|Signer|Scout/.test(s)), output.get('HeldBy')?.props.by],
      [name, name && screen.say('handling', { name }), owner === undefined ? agent : owner],
    );
  });
}

test('page names, long names and parts use two sizes at the same weight', t => {
  const { Section } = load('./section.tsx') as typeof import('../client/work/section.tsx');
  fields = new Map();
  t.after(() => {
    fields = undefined;
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
  });
  const size = (id: string) => {
    const style = fields?.get(id)?.style;
    const { fontSize, lineHeight, fontWeight } = Object.assign({}, ...[style].flat(2));
    return [fontSize, lineHeight, fontWeight];
  };
  const name = [22, 30, '600'];
  const part = [18, 28, '600'];
  for (const chinese of [false, true]) {
    for (const length of [60, 61]) {
      const title = (chinese ? '花' : 'x').repeat(length);
      const pop: Pop = { kind: 'question', question: question({ title }) };
      const screen = { ...screenFor(pop), chinese, say: sayIn(chinese) };
      setup(screen, false);
      mount(Section({ name: screen.say('waiting') }));
      assert.deepEqual(size('work-head'), name);
      mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
      assert.deepEqual(size('work-pop-title'), length > 60 ? part : name);
      assert.deepEqual(size('work-head'), part);
      assert.equal(lines.get(title), undefined);
    }
  }
});

test('a narrow English practice leaves room for More and keeps just the back arrow', () => {
  const pop: Pop = { kind: 'practice', id: 'P1' };
  const screen = screenFor(pop);
  setup({ ...screen, width: 300, chinese: false }, false);
  mount(
    PopUp({
      stack: [
        { id: 1, pop: { kind: 'practices' }, kept: {} },
        { id: 2, pop, kept: {} },
      ],
      scrolled: { current: 0 },
    }),
  );
  for (const cleanup of release.splice(0).reverse()) cleanup();
  effects.length = 0;
  assert.deepEqual(labels.get('work-back'), []);
  assert.ok(seen.has('work-more-acts'));
});

function showState(state: 'done' | 'waiting' | 'stuck' | 'todo' | 'working', chinese: boolean) {
  const pop: Pop = { kind: 'work', id: board };
  const screen = screenFor(pop);
  const ask = question({ board, ticket: 'water', asked: at(20) });
  const waiting = state === 'waiting';
  const step = stepOf(state, {
    id: 'water',
    title: 'Water',
    mark: state === 'stuck' ? { by: agent, text: 'Hose missing' } : null,
    note: state === 'working' ? 'Tray ready' : null,
    stage: 'Greenhouse',
    started: at(0),
    state_since: at(10),
    questions: waiting ? [ask.key] : [],
    ended: state === 'done' ? at(58) : null,
  });
  screen.work.boards.purposes = [purposeOf(board, [step])];
  screen.work.boards.questions = waiting ? [ask] : [];
  screen.work.boards.agents[agent] = {
    parent: null,
    task: null,
    ticket: null,
    created: null,
    name: 'Grower',
    workspaceId: workspace,
  };
  setup({ ...screen, chinese, say: sayIn(chinese) }, false);
  labels.clear();
  mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
  for (const cleanup of release.splice(0).reverse()) cleanup();
  effects.length = 0;
  return ask;
}

for (const chinese of [true, false]) {
  const say = sayIn(chinese);
  const title = `${say('step')} 1 Water`;
  const minutes = (count: number) => say('minutes', { count });
  for (const state of ['done', 'waiting', 'stuck', 'todo'] as const) {
    test(`${say('nowDoing')} shows a single state for ${state}`, () => {
      const ask = showState(state, chinese);
      const expected = {
        done: [say('done'), say('today', { time: timeOf(at(58)) })],
        waiting: [title, say('waiting')],
        stuck: [title, say('stuck'), ' · ', minutes(50), say('reported', { what: 'Hose missing' })],
        todo: [title, say('todo')],
      };
      assert.deepEqual(labels.get('work-state'), expected[state]);
      if (state !== 'done') {
        assert.equal(lines.get(title), undefined);
        assert.equal(painted.get(title)?.bold, true);
      }
      if (state === 'waiting') assert.ok(labels.get('work-ask-part')?.includes(ask.id));
    });
  }
  test(`${say('nowDoing')} puts the full step before state, stage, and the agent's note`, () => {
    showState('working', chinese);
    const now = words.slice(words.lastIndexOf(say('nowDoing')) + 1);
    assert.equal(now[0], title);
    assert.ok(now.indexOf('Greenhouse') > 1 && now.indexOf('Tray ready') > now.indexOf('Greenhouse'));
    assert.equal(painted.get('Tray ready')?.as ?? 'body', 'body');
  });
  test(`${say('waiting')} puts the wait beside the question before the stage`, () => {
    const ask = showState('waiting', chinese);
    const bits = labels.get('work-step-water')!.filter(text => text.trim() !== '·');
    const waiting = say('stepAsks', { ids: ask.id });
    const at = bits.indexOf(waiting);
    assert.deepEqual(bits.slice(at, at + 3), [waiting, say('waited', { time: minutes(40) }), 'Greenhouse']);
  });
}

for (const width of [310, 390, 580]) {
  test(`progress at ${width} keeps titles, news, time, and the card target`, t => {
    const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const screen = screenFor({ kind: 'work', id: board });
    const open: Pop[] = [];
    const zh = width !== 310;
    const say = sayIn(zh);
    const title = 'Move all the pots outside and leave room along the fence for seedlings';
    const step = stepOf('working', {
      id: 'pots',
      title: 'Clear shelves',
      detail: 'Finding a tray',
      eta: at(70),
      percent: 25,
    });
    const id = `pots-${width}`;
    const purpose = purposeOf(id, [step], { title, piece_id: 'T8' });
    screen.work.boards.purposes = [
      purpose,
      purposeOf('untouched', [stepOf('working', { updated: at(-5000) })], { last: at(-5000) }),
    ];
    const phone = width === 390;
    const state = react.useState;
    t.mock.method(react, 'useState', (value: unknown) => (value === 0 ? [width - 180, empty] : state(value)));
    setup({ ...screen, width, phone, wide: width === 580, say, open: (p: Pop) => open.push(p) }, false);
    const show = () => {
      effects.length = 0;
      words.length = 0;
      seen.clear();
      presses.clear();
      lines.clear();
      mount(ProgressPart());
      for (const run of effects) run()?.();
    };
    t.after(() => {
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    show();
    assert.ok(seen.has('work-place-stale') && !seen.has('work-unit-untouched'));
    assert.ok(words.includes(zh ? '三天以上沒動的 1 件' : 'Idle for at least 3 days (1)'));
    assert.ok(lines.has(title) && !lines.get(title));
    assert.equal(lines.get('Finding a tray'), 1);
    assert.ok(words.some(w => w.includes('25%') && w.includes('10')));
    assert.ok(words.some(w => w.includes('Clear shelves') && !lines.get(w)));
    assert.ok(words.includes(say('startedOn', { date: '1/2' })));
    assert.equal(seen.has('work-block-pots'), !phone);
    presses.get(`work-unit-${id}`)!();
    assert.deepEqual(open.pop(), { kind: 'work', id });
    purpose.steps.unshift(...finished.slice(0, 2));
    show();
    assert.ok(seen.has('work-looked'));
    assert.ok(words.includes(width === 580 ? '上次看之後做完 2 步' : zh ? '新做完 2 步' : '2 newly done'));
    if (!phone) {
      presses.get('work-block-seed-0')!();
      const { opened } = load('./stack.tsx') as typeof import('../client/work/stack.tsx');
      const [entry] = opened([], open.pop()!);
      assert.equal(entry.pop.kind, 'work');
      assert.equal(entry.kept.row, `step ${id}#seed-0`);
      assert.equal(entry.kept.finished, true);
    }
  });
}

test('a goal stays open through history failure and recovery and closes only after removal', t => {
  const pop: Pop = { kind: 'outcome', id: 'grow' };
  const screen = screenFor(pop);
  const stack = [{ id: 1, pop, kept: {} }];
  const open = (to: Pop | null) => {
    if (!to) stack.pop();
  };
  t.after(() => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
  });
  const show = (work: typeof screen.work, historyFailed?: string | null) => {
    effects.length = 0;
    words.length = 0;
    setup({ ...screen, work, historyFailed, open }, false);
    mount(PopUp({ stack, scrolled: { current: 0 } }));
    for (const effect of effects) effect()?.();
  };
  const missing = { ...screen.work, outcomes: [] };
  const title = screen.work.outcomes[0].title;
  show(screen.work);
  assert.ok(words.includes(title));
  for (const stamp of [null, at(0)]) {
    show(missing, stamp);
    assert.equal(stack.length, 1);
    assert.ok(words.includes(screen.say('cannotRead')) && !words.includes(title));
  }
  show(screen.work);
  assert.ok(words.includes(title));
  show(missing);
  assert.equal(stack.length, 0);
});

test('bet and map details distinguish a missing bet from pending and unreadable history', t => {
  const { WhyPart } = load('./page-parts.tsx') as typeof import('../client/work/page-parts.tsx');
  const { MapView, OffView } = load('./everyone.tsx') as typeof import('../client/work/everyone.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.outcomes = [];
  t.after(() => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
  });
  for (const chinese of [true, false]) {
    const say = sayIn(chinese);
    const cases = [
      [{ pending: 'work' }, say('reading')],
      [{ historyFailed: null }, say('cannotRead')],
      [{}, undefined],
    ] as const;
    for (const [state, status] of cases) {
      setup({ ...screen, say, ...state }, false);
      words.length = 0;
      mount(WhyPart({ row: piece }));
      assert.equal(words.includes(say('noBetYet')), !status);
      if (!status) continue;
      assert.ok(words.includes(status));
      for (const view of [MapView, OffView]) {
        words.length = 0;
        mount(view());
        assert.ok(words.includes(status));
      }
    }
  }
});

test('permission details and errors on progress, including a piece without steps', t => {
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  const say = sayIn(true);
  screen.work.register = {
    pieces: [{ id: 'P2', title: 'Flowers', at: at(0), legacy: false, order: 2, place: 'doing', owner: agent }],
    events: [],
    failed: [],
    cut: false,
  };
  t.after(() => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
  });
  for (const why of ['permission', 'error']) {
    const stopped = [{ id: agent, why, name: 'Gardener', workspaceId: workspace, since: at(50), command: 'plant' }];
    setup({ ...screen, stopped, say }, false);
    words.length = 0;
    effects.length = 0;
    mount(ProgressPart());
    for (const run of effects) run()?.();
    assert.ok(words.includes(say('haltPermission')) || words.includes(say('haltError')));
    assert.ok(!words.includes(say('notSplit')));
    assert.equal(words.filter(w => w === say(why === 'error' ? 'haltError' : 'haltPermission')).length, 1);
  }
});

test('a narrow timeline wraps details and note times with their own separators', t => {
  const { Row, Small } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  setup({ ...screen, width: 310, timeline: true }, false);
  t.after(() => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
  });
  seen.clear();
  words.length = 0;
  mount(Row({ title: 'Pots', bits: ['Water', 'Plant'], under: ['Ready · 10:00'] }));
  assert.ok(seen.has('WrappedBits'));
  assert.ok(words.includes('Ready') && words.includes('10:00'));
  seen.clear();
  mount(Small({ bits: ['Garden', 'Spade'] }));
  assert.ok(seen.has('WrappedBits'));
});

test('paging from the composer puts a waiting target after the working row without a panel', () => {
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.boards.purposes.push(purposeOf('orchard', [stepOf('working', { updated: at(10) })]));
  const stopped = [{ id: agent, why: 'permission', since: at(55), workspaceId: workspace, name: 'Gardener' }];
  setup({ ...screen, stopped }, false);
  const { useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
  const { WorkView } = load('./work-view.tsx') as typeof import('../client/work/work-view.tsx');
  const whole = useQueue().items[0].piece?.unit;
  assert.ok(whole && whole.id === board);
  const page = WorkView({ whole });
  assert.deepEqual(page.props.foot.beside.before, { kind: 'work', id: 'orchard' });
  assert.equal(page.props.foot.beside.after, undefined);
});

for (const why of ['permission', 'error'] as const) {
  test(`a piece halted by ${why} jumps to the corresponding waiting row`, () => {
    const screen = screenFor({ kind: 'work', id: board });
    const stopped = [
      { id: agent, why, since: at(1), workspaceId: workspace, name: 'Gardener', detail: 'Prepare soil' },
    ];
    const jumps: string[] = [];
    const panel = { ...screen, stopped };
    setup(panel, false);
    const { useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
    const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const queue = useQueue();
    const waiting = {
      targets: queue.targets,
      keysFor: queue.keysFor,
      bright: new Set(),
      go: (key: string) => jumps.push(key),
    };
    provide('parts', 'ScreenProvider', { ...panel, waiting });
    presses.clear();
    assert.ok(queue.items[0].piece);
    words.length = 0;
    mount(ProgressPart());
    assert.ok(words.includes(screen.say('yours')), words.join('|'));
    assert.ok(!presses.has('work-unit-garden'));
    presses.get('work-yours')?.();
    assert.deepEqual(jumps, [agent]);
  });
}

for (const way of [
  'answer',
  'ask',
  'hand-over',
  'ask then answer',
  'ask then uncertain answer',
  'change',
  'handed change',
  'follow-up',
]) {
  test(`a paused ${way} keeps the words and opens only the recipient’s chat`, () => {
    const recorded = ['change', 'handed change', 'follow-up'].includes(way);
    const q = recorded ? done : question();
    const pop = { kind: 'question' as const, question: q };
    const screen = screenFor(pop);
    const to = way.startsWith('hand') ? 'helper' : null;
    const sent = {
      ...q,
      kind: ['ask', 'follow-up'].includes(way) ? 'ask' : 'answer',
      state: 'sent',
      to,
      said: 'Crimson',
      at: at(5),
      from: way.endsWith('change') ? currentAnswer(done) : undefined,
    };
    const ask = { ...sent, kind: 'ask', said: 'How dark?', at: at(4) };
    const uncertain = way === 'ask then uncertain answer';
    const opened: string[] = [];
    setup(screen, false);
    provide('answering', 'AnsweringCarrier', {
      ...answering,
      of: () => ({ ...sent, unsure: true }),
      historyOf: () => (way.startsWith('ask then') ? [ask, sent] : [sent]),
      paused: (row: typeof sent) => !uncertain || row.kind === 'ask',
      leftOf: () => 0,
      openAgent: (id: string) => opened.push(id),
    });
    words.length = 0;
    presses.clear();
    const { WaitingSection, useQueue, RoundProvider, useAsked } = load(
      './waiting-list.tsx',
    ) as typeof import('../client/work/waiting-list.tsx');
    mount(RoundProvider({ still: false, over: round.over, children: null }));
    const queue = useQueue();
    assert.equal(queue.count, 1);
    assert.ok(useAsked().asks.has(q.key));
    mount(WaitingSection({ queue }));
    assert.equal(words.join(' ').match(/Held up, not read yet/g)?.length ?? 0, uncertain ? 0 : 1);
    words.length = 0;
    mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
    const shown = words.join(' ');
    assert.match(shown, /Crimson/);
    assert.equal(shown.match(/hasn't read/g)?.length, 1, shown);
    assert.doesNotMatch(shown, /agent stopped|yet to note/);
    if (way.startsWith('ask then')) assert.match(shown, /How dark/);
    if (uncertain) assert.match(shown, /hasn't read your question/);
    else assert.equal(words.filter(text => text === 'Crimson').length, 1);
    assert.equal(shown.includes('line broke'), uncertain);
    assert.equal(presses.has('work-copy'), uncertain);
    assert.ok(!presses.has('watch-change'));
    assert.ok(!presses.has('work-go-on'));
    if (recorded) {
      assert.match(shown, /Dark red/);
      assert.ok(shown.indexOf('Dark red') < shown.indexOf('Crimson'), shown);
      const kind = {
        change: 'your changed answer',
        'handed change': 'what you handed over',
        'follow-up': 'your question',
      }[way];
      assert.ok(shown.includes(`hasn't read ${kind}`), shown);
    }
    presses.get('watch-paused-chat')?.();
    assert.deepEqual(opened, [to ?? agent]);
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
  });
}

function checkPausedRow(page: string, pages: (Pop | null)[], say: ReturnType<typeof sayIn>) {
  assert.ok(words.includes(say('pausedRow')), words.join(' '));
  assert.equal(painted.get(say('pausedRow'))?.tone, 'danger');
  assert.equal(painted.get(say('pausedRow'))?.as, 'small');
  assert.ok(!words.includes(say('releaseAsk')) && !seen.has('watch-paused-chat'));
  const id = page === 'timeline' ? 'work-discussion' : page === 'discussion' ? 'work-talk' : 'work-ask-row';
  presses.get(id)?.();
  const target = pages.at(-1);
  assert.ok(target?.kind === 'talk' && target.talk.key === talk.key);
}

for (const page of ['piece', 'step', 'thread', 'timeline', 'discussion']) {
  test(`a paused talk on the ${page} leads to the recipient’s chat and adds no waiting question`, t => {
    const where = { board, piece: board, run: at(0), step: page === 'step' ? 'plant' : null };
    const pop: Pop =
      page === 'piece'
        ? { kind: 'work', id: board }
        : page === 'step'
          ? { kind: 'step', board, id: 'plant' }
          : { kind: 'talk', talk: { ...talk, where } };
    const screen = screenFor(pop);
    screen.work.boards.starts = { [board]: where.run };
    screen.work.boards.agents = workOf({
      people: { [agent]: { name: talk.name, seat: null, workspaceId: workspace } },
    }).boards.agents;
    const row = {
      where,
      talk: talk.key,
      agent,
      press: 'pot',
      at: at(3),
      due: Date.parse(at(3)),
      sent: at(3),
      said: 'Which pot?',
      state: 'sent',
    };
    const opened: string[] = [];
    const say = sayIn(page === 'piece');
    const pages: (Pop | null)[] = [];
    setup({ ...screen, say, timeline: true, open: (pop: Pop | null) => pages.push(pop) }, false);
    provide('answering', 'AnsweringCarrier', {
      ...answering,
      paused: (r: typeof row) => r.press === row.press,
      openAgent: (id: string) => opened.push(id),
    });
    provide('following', 'FollowingCarrier', {
      ...drafts,
      of: () => (page === 'discussion' ? [{ ...row, state: 'unseen' }] : []),
      askingOf: empty,
      tied: { ...drafts, ready: true, rows: [row], goingOf: empty, unsaved: empty, fresh: empty },
    });
    t.after(() => {
      for (const cleanup of release.splice(0).reverse()) cleanup();
      effects.length = 0;
    });
    const { useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
    assert.equal(useQueue().count, 0);
    words.length = 0;
    presses.clear();
    seen.clear();
    if (page === 'timeline' || page === 'discussion') {
      const { TalkRow } = load('./talks.tsx') as typeof import('../client/work/talks.tsx');
      mount(TalkRow({ talk: page === 'timeline' ? { ...talk, where } : talk, full: true }));
    } else mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
    if (page === 'thread') {
      assert.ok(words.includes(say('pausedAsk', { name: talk.name })), words.join(' '));
      assert.ok(words.includes(say('releaseAsk')));
      presses.get('watch-paused-chat')?.();
      assert.deepEqual(opened, [agent]);
    } else {
      checkPausedRow(page, pages, say);
    }
    assert.ok(!words.includes(say('talkUnseen')));
    for (const id of [
      'work-ask-box',
      'work-ask-send',
      'work-ask-copy',
      'work-go-on',
      'work-follow-again',
      'work-follow-copy',
    ])
      assert.ok(!seen.has(id), id);
  });
}

test('a paused follow-up also closes the send box in the thread he just used', () => {
  const pop = { kind: 'talk' as const, talk: { ...talk, kind: 'question' as const }, write: true };
  setup(screenFor(pop), false);
  const row = { id: 'paint', key: talk.key, press: 'paint', sent: at(3), said: 'How dark?', state: 'unseen' };
  provide('answering', 'AnsweringCarrier', {
    ...answering,
    paused: ({ press }: typeof row) => press === row.press,
    openAgent: empty,
  });
  provide('following', 'FollowingCarrier', { ...drafts, of: () => [row], askingOf: empty });
  words.length = 0;
  presses.clear();
  mount(PopUp({ stack: [{ id: 1, pop, kept: {} }], scrolled: { current: 0 } }));
  assert.match(words.join(' '), /How dark\?.*hasn't read your question/);
  assert.ok(presses.has('watch-paused-chat'));
  assert.ok(!presses.has('work-go-on-send'));
  for (const cleanup of release.splice(0).reverse()) cleanup();
  effects.length = 0;
});

test('a linked countdown and receipt name the piece without predicting a restart', () => {
  const q = question({ board });
  const screen = screenFor({ kind: 'question', question: q });
  screen.work.boards.purposes = [purposeOf(board, [stepOf('waiting', { questions: [q.key] })], { piece_id: 'P6' })];
  setup({ ...screen, say: sayIn(true) }, false);
  provide('waiting-list', 'RoundCarrier', { ...round, waits: [q], counted: new Set([q.key]) });
  const { useQueue: queueOf, WaitingSection } = load(
    './waiting-list.tsx',
  ) as typeof import('../client/work/waiting-list.tsx');
  function show(state: string) {
    const given = { ...q, state, kind: 'answer', due: Date.now() + 5000, said: 'Ruby', choice: null };
    provide('answering', 'AnsweringCarrier', { ...answering, of: () => given, here: [q], leftOf: () => 5000 });
    words.length = 0;
    mount(WaitingSection({ queue: queueOf() }));
    return words.join(' ').replaceAll(' ', ' ');
  }
  const held = show('held');
  const sent = show('sent');
  assert.ok(held.includes('5 秒後送出') && held.includes('P6'), held);
  assert.ok(sent.includes('已送出') && sent.includes('P6'), sent);
  assert.doesNotMatch(held + sent, /接著做/);
});

test('each waiting block stays orange during its own countdown and undo, even off the jump target', () => {
  const first = question({ board });
  const other = question({ board, id: 'Q2', key: board + '#Q2', asked: at(1) });
  const waits = [first, other];
  const steps = waits.map(q => stepOf('waiting', { id: q.id, questions: [q.key] }));
  const screen = screenFor({ kind: 'question', question: first });
  screen.work.boards.questions = waits;
  screen.work.boards.purposes = [purposeOf(board, steps)];
  screen.work.boards.agents[agent] = { name: 'Gardener', parent: null, created: at(0), task: null, ticket: null };
  setup(screen, false);
  provide('waiting-list', 'RoundCarrier', { ...round, waits, counted: new Set(waits.map(q => q.key)) });
  const { useWay: wayOf } = load('./course.tsx') as typeof import('../client/work/course.tsx');
  const { useQueue: queueOf } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
  const look = (q: typeof first, state?: string) => {
    const given = state && { ...q, state, kind: 'answer', choice: 'A', due: Date.now() + 5000 };
    provide('answering', 'AnsweringCarrier', { ...answering, of: (row: typeof first) => row.key === q.key && given });
    const { targets } = queueOf();
    provide('parts', 'ScreenProvider', { ...screen, waiting: { targets } });
    return [targets.get(board)?.key, ...wayOf(board, board, steps).rows.map(row => row.look)];
  };
  for (const q of waits)
    for (const state of [undefined, 'held', undefined, 'held', 'sending'])
      assert.deepEqual(look(q, state), [first.key, 'his', 'his'], q.id + ' ' + state);
  assert.deepEqual(look(first, 'sent'), [other.key, 'rest', 'his']);
  assert.deepEqual(look(other, 'sent'), [first.key, 'his', 'rest']);
});

test('the countdown uses the same number inset and title gap as the waiting row', () => {
  const { NumberedLine } = load('./counting.tsx') as typeof import('../client/work/counting.tsx');
  for (const wide of [false, true]) {
    setup({ ...screenFor({ kind: 'question', question: picture }), wide }, false);
    const { style } = NumberedLine({ title: 'Plant', onPress: empty, children: null, waitingRow: true }).props;
    const gap = 12;
    assert.equal(style.paddingLeft ?? style.paddingHorizontal, gap);
    assert.equal(style.gap, gap);
  }
});

test('only the recorded block duration is red', () => {
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.boards.purposes = [purposeOf(board, [stepOf('stuck', { state_since: at(-60) })])];
  const say = sayIn(true);
  setup({ ...screen, say }, false);
  painted.clear();
  mount(ProgressPart());
  assert.equal(painted.get('卡住 2 小時，代理沒有寫原因')?.tone, 'danger', [...painted.keys()].join('|'));
  assert.ok(!painted.has(say('noMoverKnown')));
});

test('a title with a time starts at the top of its card', () => {
  const { Row } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  setup({ ...screenFor({ kind: 'work', id: board }), width: 580, wide: true }, false);
  mount(Row({ card: true, title: 'Grow', right: 'Now' }));
  assert.deepEqual(output.get('Title')?.props.style, { flexDirection: 'row', alignItems: 'flex-start', gap: 12 });
});

test('the count has a gap before the sections and bet labels share the row inset', () => {
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.outcomes[0].bets = [{ ...screen.work.outcomes[0], id: 'seeds' }];
  screen.work.boards.purposes = [{ ...piece, outcome: 'grow', bet: 'seeds' }];
  const stopped = [
    {
      id: 'helper',
      name: 'Gardener',
      why: 'permission',
      workspaceId: workspace,
      since: at(40),
      parent: { id: agent, name: 'Grower', waiting: 'pending' },
    },
  ];
  setup({ ...screen, stopped }, false);
  painted.clear();
  output.clear();
  mount(ProgressPart());
  assert.equal((output.get('Heading')?.props.style as { marginBottom: number } | undefined)?.marginBottom, 12);
  assert.equal((output.get('BetLine')?.props.style as { paddingHorizontal?: number })?.paddingHorizontal, 12);
  assert.equal((output.get('BetLine')?.props.style as { marginTop?: number })?.marginTop, 8);
  assert.ok(painted.has(screen.say('noPieceYet')));
});

test('short step parts can fill the line below 360', () => {
  const { WrappedBits } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  for (const width of [310, 360]) {
    setup({ ...screenFor({ kind: 'work', id: board }), width }, false);
    const line = WrappedBits({ bits: [{ text: 'Prepare soil', tone: 'muted', short: true }] });
    assert.equal(line?.props.children.props.children[0].props.style.maxWidth, width === 310 ? '100%' : '60%');
  }
});

for (const lone of [false, true]) {
  test(`the agent's own update appears on a ${lone ? 'lone ticket' : 'purpose'} card`, () => {
    const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
    const screen = screenFor({ kind: 'work', id: board });
    const update = { news: 'Setting out the trays', detail: 'In the greenhouse' };
    screen.work.boards.purposes = lone ? [] : [purposeOf(board, [stepOf('working', update)])];
    screen.work.boards.tickets = lone ? [loneOf('T3', 'working', update)] : [];
    setup(screen, false);
    words.length = 0;
    mount(ProgressPart());
    assert.ok(words.includes(update.news), words.join('|'));
  });
}

test('an open idle fold keeps the departed owner action and the pending hand-off', t => {
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.boards.purposes = [];
  const row = {
    id: 'P4',
    title: 'Seedlings',
    owner: 'gone',
    legacy: false,
    place: 'doing' as const,
    at: at(-6000),
    order: 1,
  };
  screen.work.register = {
    pieces: [row, { ...row, id: 'P5', requested: { at: at(-5900), to: agent } }],
    failed: [],
    events: [],
    cut: false,
  };
  setup({ ...screen, changes: { act: empty, undo: empty } }, false);
  const state = react.useState;
  t.mock.method(react, 'useState', (value: unknown) => (value === false ? [true, empty] : state(value)));
  presses.clear();
  words.length = 0;
  mount(ProgressPart());
  assert.ok(presses.has('work-request-P4'), words.join('|'));
  const text = words.join('|').replaceAll('\u00a0', ' ');
  assert.ok(text.includes(screen.say('moverGone')) && text.includes(screen.say('askedHand')), text);
});

test('the fixed goal keeps both names while reading or retrying and opens the same outcome', () => {
  const screen = screenFor({ kind: 'work', id: board });
  const { GoalArea } = load('./goal-area.tsx') as typeof import('../client/work/goal-area.tsx');
  const goal = { id: 'seeds', title: 'Green pots', outcome: 'grow', goal: 'Grow herbs' };
  screen.work.goals = { links: { [agent]: goal.id }, bets: [goal], failed: false };
  const node = screen.work.outcomes[0];
  node.bets = [{ ...node, id: goal.id, title: goal.title }];
  const opened: unknown[] = [];
  let retries = 0;
  const draw = (state: object = {}) => {
    words.length = 0;
    presses.clear();
    setup(
      {
        ...screen,
        conversation: 'helper',
        place: { kind: 'mine', whose: { kind: 'above', id: agent } },
        open: (p: Pop) => opened.push(p),
        ...state,
      },
      false,
    );
    mount(GoalArea({ retry: () => retries++ }));
    return words.join('|');
  };
  assert.match(draw({ pending: 'work' }), /Green pots.*For: Grow herbs.*Reading how far/);
  assert.match(draw({ historyFailed: null }), /Green pots.*Cannot read how far/);
  assert.equal(painted.get(screen.say('againRead'))?.bold, true);
  presses.get('work-goal-area')!();
  assert.equal(retries, 1);
  assert.match(draw(), /Not cut into pieces yet/);
  presses.get('work-goal-area')!();
  assert.deepEqual(opened, [{ kind: 'outcome', id: 'grow' }]);
  node.bets[0].pieces = ['done', 'untried'].map((state, i) => ({
    ...node,
    key: String(i),
    state: state as 'done' | 'untried',
    stage: null,
    stages: [],
    owner: null,
    pr: null,
  }));
  assert.match(draw(), /All 2 done/);
  assert.match(draw({ say: sayIn(true) }), /2 件都做完了/);
  assert.equal(draw({ place: { kind: 'all', missing: false }, off: true }), '');
  assert.match(draw({ place: { kind: 'all', missing: true }, line: ['helper', agent] }), /Green pots/);
  screen.work.goals.links[agent] = 'removed';
  assert.equal(draw({ pending: 'work' }), screen.say('betReading'));
  assert.equal(painted.get(screen.say('betReading'))?.tone, 'muted');
  for (const phone of [true, false]) {
    setup({ ...screen, phone, pending: 'work', place: { kind: 'mine', whose: { id: agent } } }, false);
    const row = GoalArea({ retry: empty });
    assert.ok(row);
    assert.equal(row.type, 'View');
    assert.equal(row.props.onPress, undefined);
    assert.equal(row.props.style.minHeight, phone ? 53 : 45);
  }
  screen.work.goals.failed = true;
  assert.match(draw({ pending: 'work' }), /Cannot read how far/);
  assert.match(draw(), /Cannot read how far/);
  screen.work.goals.failed = false;
  assert.match(draw(), /This conversation has no bet.*Link a bet/);
  screen.work.goals.links = {};
  assert.match(draw(), /This conversation has no bet.*Link a bet/);
});

test('a flat ticket keeps its stage, state and date without the no-steps line or a bar', () => {
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.boards.purposes = [];
  screen.work.boards.tickets = [loneOf('T2', 'working', { started: at(1), stage: 'Mix paint', updated: at(52) })];
  setup(screen, false);
  words.length = 0;
  mount(ProgressPart());
  assert.match(words.join('|'), /8 min.*Mix paint.*Since/);
  assert.ok(!words.includes(screen.say('notSplit')));
});

test('removed work labels have room for the word and four digits on one line', () => {
  const { Numeral } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  setup(screenFor({ kind: 'away' }), false);
  for (const id of ['工作 T9999', 'Work T9999', 'Discussion']) {
    mount(Numeral({ id, broad: true }));
    assert.equal(lines.get(id), 1);
    assert.equal((painted.get(id)?.style as { width: number } | undefined)?.width, 84);
  }
});

test('bet choices keep map order within open and finished groups', t => {
  const { GoalArea } = load('./goal-area.tsx') as typeof import('../client/work/goal-area.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  const node = screen.work.outcomes[0];
  const ids = ['Basil', 'Mint', 'Thyme', 'Cress'];
  node.bets = (['done', 'todo', 'untried', 'moving'] as const).map((state, i) => ({
    ...node,
    id: ids[i],
    title: ids[i],
    state,
  }));
  screen.work.goals = {
    links: {},
    failed: false,
    bets: ids.map(id => ({ id, title: id, outcome: node.id, goal: node.title })),
  };
  const state = react.useState;
  t.mock.method(react, 'useState', (value: unknown) => (value === 'closed' ? ['open', empty] : state(value)));
  const choices = (pending?: string) => {
    setup({ ...screen, conversation: agent, place: { kind: 'mine', whose: { id: agent } }, pending }, false);
    words.length = 0;
    mount(GoalArea({ retry: empty }));
    return words.filter(w => ids.includes(w));
  };
  assert.deepEqual(choices('work'), ids);
  assert.deepEqual(choices(), ['Mint', 'Cress', 'Basil', 'Thyme']);
  assert.deepEqual(
    screen.work.goals.bets.map(b => b.id),
    ids,
  );
});

test('linking from a worker writes for the owner and a lone conversation links itself', t => {
  const { GoalArea } = load('./goal-area.tsx') as typeof import('../client/work/goal-area.tsx');
  const screen = screenFor({ kind: 'work', id: board });
  screen.work.goals = {
    links: {},
    failed: false,
    bets: [{ id: 'pots', title: 'Pots', outcome: 'grow', goal: 'Grow' }],
  };
  const state = react.useState;
  t.mock.method(react, 'useState', (value: unknown) => (value === 'closed' ? ['open', empty] : state(value)));
  const sent: unknown[] = [];
  const host = modules['@getpaseo/plugin/client'] as { useRpc: () => unknown };
  t.mock.method(host, 'useRpc', () => async (input: object) => {
    sent.push(input);
    return true;
  });
  const link = (place: object, line: string[]) => {
    setup({ ...screen, conversation: 'helper', place, line }, false);
    presses.clear();
    mount(GoalArea({ retry: empty }));
    presses.get('work-link-pots')!();
  };
  link({ kind: 'mine', whose: { id: agent } }, [agent]);
  const missing = { kind: 'all', missing: true };
  link(missing, ['helper', agent]);
  link(missing, ['helper']);
  assert.deepEqual(
    sent,
    [agent, agent, 'helper'].map(agent => ({ workspaceId: workspace, agent, card: 'pots' })),
  );
});

const unavailable = () => {
  throw new Error('No system metrics');
};
for (const [name, registry] of [
  ['android', native.TurboModuleRegistry],
  ['ios', null],
  ['web', null],
  ['android without a registry', undefined],
  ['android without the module', { get: () => null }],
  ['android when lookup throws', { get: unavailable }],
  ['android when constants throw', { get: () => ({ getConstants: unavailable }) }],
  ['android without metrics', { get: () => ({ getConstants: () => ({ initialWindowMetrics: null }) }) }],
] as const) {
  test(`the picture controls clear the system bars on ${name}`, t => {
    const previous = native.Platform.OS;
    const original = native.TurboModuleRegistry;
    const android = name.startsWith('android');
    native.Platform.OS = android ? 'android' : name;
    Object.assign(native, { TurboModuleRegistry: registry });
    t.after(() => {
      native.Platform.OS = previous;
      native.TurboModuleRegistry = original;
      for (const cleanup of release.splice(0).reverse()) cleanup();
    });
    const pop = { kind: 'question' as const, question: picture };
    setup(screenFor(pop), false);
    output.clear();
    mount(PopUp({ stack: [{ id: 1, pop, kept: { picture: 0 } }], scrolled: { current: 0 } }));
    const style = output.get('SafeAreaView')?.props.style as { paddingTop?: number; paddingBottom?: number };
    assert.ok(style);
    assert.deepEqual(
      [style.paddingTop, style.paddingBottom],
      android ? [35, name === 'android' ? 24 : 48] : [undefined, undefined],
    );
  });
}

test('native thumbnails and the large picture use the attached bytes, switch and report a broken picture', t => {
  const previous = native.Platform.OS;
  native.Platform.OS = 'android';
  const original = globalThis.Blob;
  globalThis.Blob = class extends original {
    constructor(parts: BlobPart[] = []) {
      if (parts.some(part => part instanceof ArrayBuffer || ArrayBuffer.isView(part)))
        throw new Error('Unsupported binary Blob part');
      super(parts);
    }
  };
  t.after(() => {
    native.Platform.OS = previous;
    globalThis.Blob = original;
    for (const cleanup of release.splice(0).reverse()) cleanup();
  });
  const log = t.mock.method(console, 'warn', empty);
  const png = Buffer.alloc(226 * 1024, 0xda);
  png.write('\x89PNG\r\n\x1a\n', 'latin1');
  const bytes = [png, Buffer.from('GIF89a!')];
  const query = modules['@tanstack/react-query'] as { useQuery: () => object };
  t.mock.method(query, 'useQuery', ({ queryKey }: { queryKey: number[] }) => ({ data: bytes[queryKey.at(-1)!] }));
  const hooks = paneHooks();
  t.mock.method(react, 'useState', hooks.react.useState);
  type Photo = { testID?: string; source: { uri: string }; resizeMode: string; onError: (e: object) => void };
  const images: Photo[] = [];
  t.mock.method(native, 'Image', (props: Photo) => {
    images.push(props);
    return null;
  });
  const { Pictures } = load('./pictures.tsx') as typeof import('../client/work/pictures.tsx');
  const { KeptProvider } = load('./stack.tsx') as { KeptProvider: (props: object) => void };
  const q = question({ files: bytes.map((_, i) => ({ ...picture.files[0], label: String(i) })) });
  const kept = { picture: 0 };
  setup(screenFor({ kind: 'question', question: q }), false);
  KeptProvider({ value: { kept, keep: (name: string, value: number) => Object.assign(kept, { [name]: value }) } });
  t.after(() => KeptProvider({ value: { kept: {}, keep: empty } }));
  const draw = () => {
    hooks.begin();
    effects.length = images.length = words.length = 0;
    mount(Pictures({ question: q, count: 2 }));
    return images.find(row => row.testID === 'work-picture-drawn');
  };
  const settle = () => {
    assert.equal(draw(), undefined);
    for (const run of effects) run()?.();
    return draw();
  };
  const first = settle();
  assert.ok(first);
  assert.equal(first.source.uri, `data:image/png;base64,${png.toString('base64')}`);
  assert.deepEqual(
    images.filter(row => row.resizeMode === 'cover').map(row => row.source.uri),
    [first.source.uri, 'data:image/gif;base64,R0lGODlhIQ=='],
  );
  presses.get('work-picture-after')!();
  const next = settle();
  assert.ok(next);
  assert.equal(next.source.uri, 'data:image/gif;base64,R0lGODlhIQ==');
  next.onError({ nativeEvent: { error: 'Invalid image' } });
  assert.equal(draw(), undefined);
  assert.ok(words.includes(sayIn(false)('pictureCannot')));
  assert.equal(log.mock.callCount(), 1);
  assert.match(String(log.mock.calls[0].arguments[0]), /Invalid image/);
});

test('native picture bytes round trip at the size limit and web releases its object URL', t => {
  const previous = native.Platform.OS;
  t.after(() => {
    native.Platform.OS = previous;
  });
  const create = t.mock.method(URL, 'createObjectURL', () => 'blob:example');
  const revoke = t.mock.method(URL, 'revokeObjectURL', empty);
  const { usePicture } = load('./one-picture.ts') as typeof import('../client/work/one-picture.ts');
  const hooks = paneHooks();
  t.mock.method(react, 'useState', hooks.react.useState);
  let data: Uint8Array;
  t.mock.method(modules['@tanstack/react-query'] as { useQuery: () => object }, 'useQuery', () => ({ data }));
  setup(screenFor({ kind: 'question', question: picture }), false);
  const draw = () => {
    hooks.begin();
    effects.length = 0;
    return usePicture(picture, 0).source?.uri;
  };
  const url = (bytes: Uint8Array) => {
    data = bytes;
    assert.equal(draw(), undefined);
    const cleanups = effects.map(run => run());
    const uri = draw();
    for (const clean of cleanups) clean?.();
    return uri;
  };
  const big = Buffer.alloc(10 * 1024 * 1024, 0xff);
  big[1] = 0xd8;
  assert.ok(
    url(new Uint8Array(big.buffer, big.byteOffset, big.length)) === `data:image/jpeg;base64,${big.toString('base64')}`,
  );
  const webp = Buffer.from('RIFF0000WEBP');
  assert.equal(url(webp), `data:image/webp;base64,${webp.toString('base64')}`);
  assert.equal(create.mock.callCount() + revoke.mock.callCount(), 0);
  native.Platform.OS = 'web';
  assert.equal(url(new Uint8Array(webp)), 'blob:example');
  assert.equal(create.mock.callCount(), 1);
  assert.deepEqual(
    revoke.mock.calls.map(call => call.arguments),
    [['blob:example']],
  );
});

test('a mirrored step stays with its owner and opens the question on the asking team', async () => {
  const { whoseOf } = await import('../client/work/whose.ts');
  const { placeOf } = await import('../client/work/view.ts');
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const { useQueue } = load('./waiting-list.tsx') as typeof import('../client/work/waiting-list.tsx');
  const ask = question({ board, ticket: 'plant' });
  const step = stepOf('waiting', { id: 'plant', by: agent, mirror_owner: 'grower', questions: [ask.key] });
  const people = { grower: { name: 'Grower', seat: null }, [agent]: { name: 'Scout', seat: null } };
  const work = workOf({
    people,
    questions: [ask],
    purposes: [purposeOf(board, [step], { piece_id: 'P4' })],
    starts: { [board]: at(0) },
  });
  work.register = {
    pieces: [
      {
        id: 'P4',
        title: 'Water',
        owner: 'grower',
        at: at(5),
        place: 'doing',
        order: 1,
        legacy: false,
        link: { board, run: at(0), ticket: null },
      },
    ],
    events: [],
    failed: [],
    cut: false,
  };
  const opened: Pop[] = [];
  const screen = { ...screenFor({ kind: 'work', id: board }), work, open: (p: Pop) => opened.push(p) };
  const show = (by: string) => {
    const place = placeOf(whoseOf(work, by), false);
    assert.equal(place.kind, 'mine');
    setup({ ...screen, place }, false);
    provide('waiting-list', 'RoundCarrier', {
      ...round,
      waits: by === agent ? [ask] : [],
      others: by === agent ? [] : [ask],
    });
    const queue = useQueue();
    provide('parts', 'ScreenProvider', { ...screen, place, waiting: queue });
    words.length = 0;
    presses.clear();
    mount(ProgressPart());
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
    return queue.count;
  };
  assert.equal(show('grower'), 0);
  assert.ok(words.includes(screen.say('toCheck')), words.join('|'));
  assert.ok(words.includes(screen.say('askedByName', { name: 'Scout' })), words.join('|'));
  presses.get('work-check-answer')!();
  assert.deepEqual(opened, [{ kind: 'question', question: ask }]);
  assert.equal(show(agent), 1);
  assert.ok(!words.includes(screen.say('toCheck')));
});

test('progress and waiting share the number inset at every width and in both themes and languages', () => {
  const { Row } = load('./rows.tsx') as typeof import('../client/work/rows.tsx');
  const { useGroupStyle: groupStyle } = load(
    './waiting-section.tsx',
  ) as typeof import('../client/work/waiting-section.tsx');
  const id = '9'.repeat(4);
  for (const width of [320, 390, 460])
    for (const chinese of [true, false])
      for (const surface0 of ['#000000', '#ffffff']) {
        const screen = screenFor({ kind: 'work', id: board });
        setup({ ...screen, width, wide: width >= 440, chinese, say: sayIn(chinese), colors: { surface0 } }, false);
        assert.equal(groupStyle().padding, 12);
        for (const waiting of [true, false]) {
          const number = (waiting ? 'Q' : 'P') + id;
          mount(Row({ id: number, waiting, card: !waiting, title: 'A long day in the garden' }));
          assert.equal((painted.get(number)?.style as { width: number } | undefined)?.width, 52);
          assert.equal(lines.get(number), 1);
        }
      }
});

test('a pop-up keeps the row in place with fresh words until release, then lights the card once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ProgressPart } = load('./progress.tsx') as typeof import('../client/work/progress.tsx');
  const { placeOf } = await import('../client/work/view.ts');
  const { whoseOf } = await import('../client/work/whose.ts');
  const screen = screenFor({ kind: 'work', id: board });
  const hooks = paneHooks();
  const draw = (keeping: boolean, blocked: boolean) => {
    const mark = blocked ? { by: agent, text: 'Waiting for the water truck' } : null;
    const step = stepOf(blocked ? 'stuck' : 'working', { mark, by: agent });
    const work = workOf({ purposes: [purposeOf(board, [step])], people: { [agent]: { name: 'Scout', seat: null } } });
    setup({ ...screen, work, place: placeOf(whoseOf(work, agent), false) }, false);
    provide('waiting-list', 'RoundCarrier', { ...round, keeping });
    const root = ProgressPart();
    effects.length = 0;
    hooks.begin();
    const saved = { useState: react.useState, useRef: react.useRef };
    Object.assign(react, { useState: hooks.react.useState, useRef: hooks.react.useRef });
    let body: unknown;
    try {
      body = root.type(root.props);
    } finally {
      Object.assign(react, saved);
    }
    seen.clear();
    words.length = 0;
    mount(body);
    for (const run of effects) {
      const clear = run();
      if (clear) release.push(clear);
    }
    return seen.has('moved-piece');
  };
  t.after(() => {
    for (const cleanup of release.splice(0).reverse()) cleanup();
    effects.length = 0;
  });
  assert.equal(draw(false, false), false);
  assert.equal(draw(true, true), false);
  assert.ok(words.includes(screen.say('inProgress')));
  assert.ok(words.join(' ').includes('water truck'));
  draw(false, true);
  assert.ok(words.includes(screen.say('toCheck')));
  assert.equal(draw(false, true), true);
  t.mock.timers.tick(1200);
  assert.equal(draw(false, true), false);
});

for (const chinese of [true, false])
  for (const many of [false, true]) {
    test(`only the officer and one chat button for ${many ? 'several helpers' : 'one helper'} in ${chinese ? 'Chinese' : 'English'}`, () => {
      const { useQueue, WaitingSection } = load(
        './waiting-list.tsx',
      ) as typeof import('../client/work/waiting-list.tsx');
      const screen = screenFor({ kind: 'asks' });
      const stopped = Array.from({ length: many ? 3 : 1 }, (_, index) => ({
        id: 'seed' + index,
        name: 'Planter',
        workspaceId: workspace,
        why: 'permission',
        since: at(46 + index),
        command: 'do not display',
        parent: { id: 'lead', name: 'Grower', failed: true, officer: true, command: 'also private' },
      }));
      const say = sayIn(chinese);
      setup({ ...screen, stopped, say }, false);
      const opened: string[] = [];
      provide('answering', 'AnsweringCarrier', { ...answering, openAgent: (id: string) => opened.push(id) });
      const queue = useQueue();
      assert.equal(queue.count, 1);
      words.length = 0;
      presses.clear();
      painted.clear();
      mount(WaitingSection({ queue }));
      const title = chinese
        ? many
          ? 'Grower還沒處理 3 個幫手的請求'
          : 'Grower還沒處理幫手的請求'
        : many
          ? 'Grower has not handled requests from 3 helpers'
          : "Grower has not handled a helper's request";
      assert.ok(words.includes(title), words.join(' '));
      const text = words.join(' ').replaceAll(' ', ' ');
      assert.ok(
        text.includes(
          chinese ? (many ? '最久等了 14 分鐘' : '等了 14 分鐘') : many ? 'longest 14 min' : 'waited 14 min',
        ),
        text,
      );
      assert.equal(text.includes('Planter'), !many);
      assert.ok(text.includes(say('parentFailed', { name: 'Grower' })));
      assert.doesNotMatch(text, /do not display|also private|看指令|See command|Allow|Deny/);
      assert.ok(text.includes(say('openRecipient')));
      presses.get('work-chat-lead')?.();
      assert.deepEqual(opened, ['lead']);
      for (const cleanup of release.splice(0).reverse()) cleanup();
      effects.length = 0;
    });
  }
