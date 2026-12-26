import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { Fragment } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import contribute from '../index.server.ts';
import { recent } from '../shared/recent.ts';
import { legacyLookups, legacyScope } from './legacy-scope.ts';

// Behaviour 4: next run reads as minutes, then hours, then days, then no relative text (date only).
test('behaviour 4: next run scales minutes, hours and days, then drops relative text', async () => {
  const { nextRelative } = await import('../client/time.ts');
  const now = Date.parse('2026-12-04T00:00:00Z');
  const at = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  assert.match(nextRelative(at(55), now, 'en')!, /55 minutes/);
  assert.match(nextRelative(at(150), now, 'en')!, /3 hours/);
  assert.match(nextRelative(at(3 * 1440), now, 'en')!, /3 days/);
  assert.equal(nextRelative(at(8 * 1440), now, 'en'), undefined);
});

// Behaviour 1 guard: the Activity read stays registered and unchanged.
test('behaviour 1 guard: Activity recent contract is still registered by the plugin server', () => {
  const registered: unknown[] = [];
  contribute({
    handle(contract: unknown) {
      registered.push(contract);
    },
  } as never);
  assert.ok(registered.includes(recent), 'recent contract registered');
});

// The tests below render the whole panel, which exists on the revision before Schedules,
// so there they fail on the missing behaviour and not on a missing module.
// biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
type Node = { type: unknown; props: Record<string, any> };
const MINUTE = 60_000;
const first = 'synthetic-target-first';
const second = 'synthetic-target-second';

function item(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    prompt: 'Synthetic prompt',
    target: { type: 'new-agent', config: { provider: 'claude' } },
    cadence: { type: 'cron', expression: '*/30 * * * *', timezone: 'UTC' },
    status: 'active',
    nextRunAt: new Date(Date.now() + 60 * MINUTE).toISOString(),
    lastRunAt: null,
    maxRuns: null,
    runs: [],
    incompleteRuns: false,
    ...extra,
  };
}
const beat = (id: string, agentId: string, extra: Record<string, unknown> = {}) =>
  item(id, { target: { type: 'agent', agentId }, ...extra });

function mount(items: unknown[], { pending = false, reducedMotion = false } = {}) {
  const hooks = new Map<string, unknown>();
  const effects = new Map<string, () => unknown>();
  const sharedCalls = new Set<string>();
  let owner = '';
  let position = 0;
  let inSchedules = false;
  const slot = () => `${owner}#${position++}`;
  const snapshot = {
    catalog: [{ host: 'local', id: first, title: { en: 'Known coordinator', 'zh-Hant': '示範代理' }, labels: {} }],
    schedules: { state: 'complete', source: 'configured', zone: 'Asia/Singapore', incomplete: false, items },
  };
  let dictionary: Record<string, string> = {};
  const fakes: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useMemo: (calculate: () => unknown) => calculate(),
      useEffect: (effect: () => unknown) => {
        const key = slot();
        if (owner.endsWith(':Schedules')) effects.set(key, effect);
      },
      useRef: (initial: unknown) => {
        const key = slot();
        if (!hooks.has(key)) hooks.set(key, { current: initial });
        return hooks.get(key);
      },
      useState: (initial: unknown) => {
        const key = slot();
        if (!hooks.has(key)) hooks.set(key, typeof initial === 'function' ? initial() : initial);
        return [
          hooks.get(key),
          (value: unknown) => hooks.set(key, typeof value === 'function' ? value(hooks.get(key)) : value),
        ];
      },
    },
    'react-native': {
      AccessibilityInfo: {},
      ActivityIndicator: 'ActivityIndicator',
      Animated: {
        Value: class {
          setValue() {}
        },
        View: 'View',
      },
      Easing: {},
      Modal: 'Modal',
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      TextInput: 'TextInput',
      View: 'View',
    },
    '@tanstack/react-query': {
      useQuery: ({ queryKey }: { queryKey: string[] }) =>
        ['watcher-preview-page', 'watcher-preview-schedules'].includes(queryKey[0])
          ? {
              data: pending ? undefined : snapshot,
              isPending: pending,
              isError: false,
              dataUpdatedAt: Date.now(),
              refetch: () => ({ finally: (done: () => void) => done() }),
            }
          : { data: undefined },
    },
    '@getpaseo/plugin/client': {
      defineTranslations: (value: { resources: { en: Record<string, string> } }) => {
        dictionary = value.resources.en;
        return value;
      },
      useRpc: () => () => snapshot,
      useHosts: () => [{ serverId: 'preview', label: 'Preview', status: 'online' }],
      getPaseoClient: () => ({}),
      useTranslation: () => ({
        locale: 'en',
        t: (key: string, args: Record<string, unknown> = {}) =>
          (dictionary[key] ?? key).replace(/{{(\w+)}}/g, (_, name) => String(args[name])),
      }),
    },
    './council': { CouncilPanel: () => null },
    './bridge': { BridgePanel: () => null },
    './ledger': { LedgerPanel: () => null },
    '../shared/recent': { recent: {} },
    './scope': legacyScope,
    './scope-lookup': legacyLookups,
  };
  const loaded = new Map<string, Record<string, unknown>>();
  function load(file: string): Record<string, unknown> {
    const cached = loaded.get(file);
    if (cached) return cached;
    const exports: Record<string, unknown> = {};
    loaded.set(file, exports);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    compileFunction(code, ['exports', 'require'], {
      filename: file,
      contextExtensions: [
        {
          requestAnimationFrame: (run: () => void) => run(),
          globalThis: {
            matchMedia: () => ({ matches: reducedMotion, addEventListener() {}, removeEventListener() {} }),
          },
        },
      ],
    })(exports, (name: string) => {
      if (Object.hasOwn(fakes, name)) return fakes[name];
      assert.ok(name.startsWith('.'), `Unexpected import ${name}`);
      const path = ['.ts', '.tsx']
        .map(extension => resolve(dirname(file), name.replace(/\.tsx?$/, '') + extension))
        .find(existsSync);
      assert.ok(path, `Missing module ${name}`);
      const module = load(path);
      if (!path.endsWith('components.tsx')) return module;
      return new Proxy(module, {
        get: (target, key: string) => {
          const value = target[key];
          if (typeof value !== 'function') return value;
          const spy = (...args: unknown[]) => {
            if (inSchedules) sharedCalls.add(key);
            return value(...args);
          };
          return spy;
        },
      });
    });
    return exports;
  }
  const panelModule = load(fileURLToPath(new URL('../client/panel.tsx', import.meta.url)));
  const root = (panelModule.WatcherPanel as (props: object) => Node)({
    theme: { colors: {} },
    layout: { compact: false },
    workspaceId: 'preview',
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent() {} },
  });
  // biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
  function expand(node: any, path: string): any {
    if (Array.isArray(node)) return node.map((child, index) => expand(child, `${path}.${child?.key ?? index}`));
    if (!node || typeof node !== 'object' || !('props' in node)) return node;
    if (typeof node.type !== 'function')
      return { type: node.type, props: { ...node.props, children: expand(node.props.children, `${path}/`) } };
    const outer = inSchedules;
    inSchedules ||= node.type.name === 'Schedules';
    owner = `${path}:${node.type.name}`;
    position = 0;
    const result = expand(node.type(node.props), owner);
    inSchedules = outer;
    return result;
  }
  const render = () => expand(root, 'root');
  // biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
  const find = (node: any, matches: (element: Node) => boolean): Node[] =>
    Array.isArray(node)
      ? node.flatMap(child => find(child, matches))
      : !node || typeof node !== 'object' || !('props' in node)
        ? []
        : [...(matches(node) ? [node as Node] : []), ...find(node.props.children, matches)];
  const all = (id: string) => find(render(), element => element.props.testID === id);
  const one = (id: string) => {
    const [element] = all(id);
    assert.ok(element, `Expected ${id}`);
    return element;
  };
  // biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
  const words = (node: any): string =>
    Array.isArray(node)
      ? node.map(words).join('')
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : node && typeof node === 'object' && 'props' in node
          ? words(node.props.children) + ' '
          : '';
  const text = (id: string) => words(one(id)).replace(/\s+/g, ' ');
  const press = (id: string) => {
    one(id).props.onPress();
  };
  const rows = () =>
    find(render(), element => String(element.props.testID ?? '').startsWith('schedule-row-')).map(element =>
      element.props.testID.slice('schedule-row-'.length),
    );
  const openSchedules = () => {
    press('watcher-tab-schedules');
    one('schedules-view');
  };
  const runEffects = () => {
    render();
    for (const effect of effects.values()) effect();
  };
  return { render, find, all, one, words, text, press, rows, openSchedules, runEffects, sharedCalls };
}

test('behaviour 1: the tab row offers Stopped cards, Schedules, Council and Ledger, opens on Stopped cards and returns to it', () => {
  // A missing tab, another default or a tab that does not switch back leaves one view unreachable.
  const panel = mount([item('job')]);
  assert.deepEqual(
    panel
      .find(
        panel.render(),
        element =>
          String(element.props.testID ?? '').startsWith('watcher-tab-') && element.props.accessibilityRole === 'tab',
      )
      .map(element => element.props.testID),
    ['watcher-tab-overview', 'watcher-tab-schedules', 'watcher-tab-council', 'watcher-tab-ledger'],
  );
  assert.equal(panel.one('watcher-tab-overview').props['aria-selected'], true);
  panel.openSchedules();
  assert.equal(panel.one('watcher-tab-schedules').props['aria-selected'], true);
  panel.press('watcher-tab-overview');
  assert.equal(panel.all('schedules-view').length, 0);
  assert.equal(panel.one('watcher-tab-overview').props['aria-selected'], true);
});

test('behaviour 2: heartbeats are grouped by the agent they wake, fold, and carry the pulse icon', () => {
  // A flat list, a wrong group or a group that will not fold hides which agent wakes.
  const panel = mount([beat('a', first), beat('b', second), beat('c', first)]);
  panel.openSchedules();
  const names = panel.all('schedule-group-name').map(element => panel.words(element).trim());
  assert.deepEqual(names, ['Known coordinator (2)', 'synthetic-target-second (1)']);
  assert.deepEqual(panel.rows(), ['a', 'c', 'b']);
  assert.equal(panel.all('schedule-pulse-icon').length, 3);
  panel.press('schedule-group');
  assert.deepEqual(panel.rows(), ['b']);
  panel.press('schedule-group');
  assert.deepEqual(panel.rows(), ['a', 'c', 'b']);
});

test('behaviour 3: cadences read as words, with run caps and a readable fallback', () => {
  // Raw cron, a clock from another zone or a lost cap misstates when a job runs.
  const cron = (expression: string, timezone = 'Asia/Singapore') => ({
    cadence: { type: 'cron', expression, timezone },
  });
  const panel = mount([
    item('minutes', cron('*/30 * * * *')),
    item('hours', cron('0 */2 * * *')),
    item('daily', cron('0 9 * * *')),
    item('weekly', cron('0 9 * * 1')),
    item('foreign', cron('0 9 * * *', 'America/New_York')),
    item('custom', cron('0 0 1 1 *')),
    item('legacy', { cadence: { type: 'every', everyMs: 15 * MINUTE } }),
    item('once', { maxRuns: 1, nextRunAt: '2099-01-01T00:00:00Z' }),
    item('capped', { maxRuns: 3 }),
  ]);
  panel.openSchedules();
  const row = (id: string) => panel.text('schedule-row-' + id);
  assert.match(row('minutes'), /Every 30 minutes/);
  assert.match(row('hours'), /Every 2 hours/);
  assert.match(row('daily'), /Daily 09:00/);
  assert.match(row('weekly'), /Weekly Mon 09:00/);
  assert.match(row('foreign'), /Daily/);
  assert.doesNotMatch(row('foreign'), /09:00/);
  assert.match(row('custom'), /Custom schedule · 0 0 1 1 \*/);
  assert.match(row('legacy'), /Every 15 minutes/);
  assert.match(row('once'), /Runs once · 01\/01\/2099,\s08:00/);
  assert.match(row('capped'), /Every 30 minutes · At most 3 runs/);
});

test('behaviour 5: a paused schedule stays in place and ended ones fold into a bottom group', () => {
  // Moving a paused row, promising it a next run or mixing ended rows in misleads about upcoming work.
  const at = (minutes: number) => new Date(Date.now() + minutes * MINUTE).toISOString();
  const panel = mount([
    item('late', { nextRunAt: at(150) }),
    item('paused', { status: 'paused', nextRunAt: at(100) }),
    item('early', { nextRunAt: at(50) }),
    item('ended', { status: 'completed', lastRunAt: '2026-01-01T00:00:00Z', nextRunAt: '2099-01-01T00:00:00Z' }),
  ]);
  panel.openSchedules();
  assert.deepEqual(panel.rows(), ['early', 'paused', 'late']);
  assert.match(panel.text('schedule-row-paused'), /Paused/);
  assert.doesNotMatch(panel.text('schedule-row-paused'), /Next|in \d/);
  assert.equal(panel.one('schedule-ended').props['aria-expanded'], false);
  assert.match(panel.text('schedule-ended'), /Ended \(1\)/);
  panel.press('schedule-ended');
  assert.deepEqual(panel.rows(), ['early', 'paused', 'late', 'ended']);
  assert.match(panel.text('schedule-row-ended'), /Last run 01\/01\/2026,\s08:00/);
  assert.doesNotMatch(panel.text('schedule-row-ended'), /Next|2099/);
});

test('behaviour 6: a pending read shows an announced spinner, still under reduced motion', () => {
  // A blank view while reading, or a turning glyph under reduced motion.
  for (const reducedMotion of [false, true]) {
    const panel = mount([], { pending: true, reducedMotion });
    panel.openSchedules();
    panel.runEffects();
    const [status] = panel.find(
      panel.one('schedules-view'),
      element => element.props.accessibilityRole === 'progressbar',
    );
    assert.ok(status, 'Expected a loading status');
    assert.equal(status.props.accessibilityLabel, 'Reading schedules…');
    assert.equal(panel.all('schedule-spinner').length, reducedMotion ? 0 : 1);
    assert.equal(panel.all('schedule-spinner-static').length, reducedMotion ? 1 : 0);
  }
});

test('behaviour 7: Schedules rows, headings and detail are built from the shared Activity components', () => {
  // A private copy of any of these would drift from the Activity look.
  const panel = mount([beat('a', first), item('paused', { status: 'paused' })]);
  panel.openSchedules();
  panel.render();
  for (const name of ['PanelRow', 'GroupHeading', 'OpenAgent', 'TimeLabel', 'StateBadge', 'PulseIcon'])
    assert.ok(panel.sharedCalls.has(name), name);
  panel.press('schedule-row-a');
  panel.render();
  for (const name of ['DetailField', 'MessageCard', 'HintText']) assert.ok(panel.sharedCalls.has(name), name);
});

test("AC-2: a press on an ended row's hinted second line opens its detail", () => {
  // A completed row whose last run is known: the tooltip target takes the press, so it has to open the row itself.
  const panel = mount([item('ended', { status: 'completed', lastRunAt: '2026-01-01T00:00:00Z' })]);
  panel.openSchedules();
  panel.press('schedule-ended');
  const [line, ...others] = panel.find(
    panel.one('schedule-row-ended'),
    element => element.type === 'Pressable' && typeof element.props.onHoverIn === 'function',
  );
  assert.ok(line && !others.length, 'Expected the second line to keep its one hover target');
  assert.equal(panel.all('schedule-dialog').length, 0);
  assert.equal(typeof line.props.onPress, 'function', 'The hover target swallows the press');
  // Enter on the hint also clicks the row itself, so acting on the key event too would fold a group twice.
  line.props.onPress({ key: 'Enter' });
  assert.equal(panel.all('schedule-dialog').length, 0, 'A key press must be left to the row');
  line.props.onPress({ nativeEvent: {} });
  panel.one('schedule-dialog');
});
