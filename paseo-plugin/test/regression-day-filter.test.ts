import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { Fragment, type ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import * as events from '../client/events.ts';
import * as messages from '../client/messages.ts';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import * as sharedScope from '../shared/scope.ts';
import { legacyLookups, legacyScope } from './legacy-scope.ts';

type Handler = (input: any) => Promise<any>;
// Looked up by wire name, so the file loads on the base commit, which lacks the day scope.
const activityPage = { name: 'watcher.activity-page' };
const stamp = (time: Date) => time.toISOString().replace('.000Z', 'Z');
const at = (iso: string, name: string) => `${iso} CHANNEL-WAKE ${name}\n`;
const messageOf = (event: { message: string }) => event.message;

function taipei(t: TestContext) {
  const previous = process.env.TZ;
  process.env.TZ = 'Asia/Singapore';
  t.after(() => { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; });
}

async function serve(t: TestContext, log: string) {
  const directory = await mkdtemp(join(tmpdir(), 'day-filter-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(directory, 'alerts.log'), log);
  await writeFile(join(directory, 'service-notices.jsonl'), '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = directory;
  t.after(() => {
    if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES;
    else process.env.WATCHER_PREVIEW_FIXTURES = previous;
  });
  const handlers = new Map<string, Handler>();
  contribute({ handle: (rpc: { name: string }, handler: Handler) => handlers.set(rpc.name, handler) } as unknown as PluginServerContext);
  const call = (rpc: { name: string }, input: unknown) => {
    const handler = handlers.get(rpc.name);
    assert.ok(handler, `${rpc.name} is not registered by the plugin`);
    return handler(input);
  };
  return { directory, call };
}

// Blocks: a day list built by UTC date, so the 2026-12-05 late-evening UTC+8 row lands on the wrong day,
// an undated row inflating a day, or the list ordered oldest first.
test('AC-1/AC-3: the day list counts dated events by host-local day, newest day first, and leaves undated rows out of every day', async (t) => {
  taipei(t);
  const log = at('2026-12-05T15:59:59Z', 'late-5') + at('2026-12-05T16:00:00Z', 'early-6')
    + at('2026-12-06T01:00:00Z', 'noon-6') + at('2026-12-01T10:00:00Z', 'old-1') + 'no timestamp on this line\n';
  const { call } = await serve(t, log);
  const page = await call(activityPage, { kind: 'newest' });
  assert.deepEqual(page.days, [{ day: '2026-12-06', count: 2 }, { day: '2026-12-05', count: 1 }, { day: '2026-12-01', count: 1 }]);
  assert.equal(page.timeZone, 'Asia/Singapore');
  assert.equal(page.total, 5);
});

// Blocks: a day page that spills into a neighbouring day, repeats a row across pages, drops the last row,
// or shrinks the day list to the chosen day's scope.
test('AC-2: a chosen day pages newest first, 50 at a time, with an exact total and no overlap, and the day list stays whole', async (t) => {
  taipei(t);
  const day5 = Array.from({ length: 120 }, (_, i) => at(stamp(new Date(Date.UTC(2026, 11, 5, 15, 0, i))), `d5-${i}`)).join('');
  const day4 = Array.from({ length: 30 }, (_, i) => at(stamp(new Date(Date.UTC(2026, 11, 4, 15, 0, i))), `d4-${i}`)).join('');
  const { call } = await serve(t, day4 + day5);
  let page = await call(activityPage, { kind: 'newest', day: '2026-12-05' });
  const seen = page.events.map(messageOf);
  assert.deepEqual([page.total, seen.length, page.hasOlder], [120, 50, true]);
  assert.equal(seen[0], 'CHANNEL-WAKE d5-119');
  assert.deepEqual(page.days, [{ day: '2026-12-05', count: 120 }, { day: '2026-12-04', count: 30 }]);
  for (let pages = 1; page.hasOlder && pages < 10; pages++) {
    page = await call(activityPage, { kind: 'older', day: '2026-12-05', generation: page.generation, cursor: page.tail });
    seen.push(...page.events.map(messageOf));
  }
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen).size, 120);
  assert.ok(seen.every((message: string) => message.includes('d5-')));
});

// Blocks: an arrival from another day appearing in the chosen day's list, or day counts frozen at the first read.
test('AC-4: a poll on a chosen day returns only that day\'s arrivals and refreshes every day count', async (t) => {
  taipei(t);
  const { directory, call } = await serve(t, at('2026-12-05T01:00:00Z', 'a') + at('2026-12-06T01:00:00Z', 'b'));
  const first = await call(activityPage, { kind: 'newest', day: '2026-12-05' });
  await appendFile(join(directory, 'alerts.log'), at('2026-12-05T02:00:00Z', 'same-day') + at('2026-12-06T02:00:00Z', 'other-day'));
  const poll = await call(activityPage, {
    kind: 'newer', day: '2026-12-05', generation: first.generation, since: first.seq, oldest: first.tail,
  });
  assert.deepEqual(poll.events.map(messageOf), ['CHANNEL-WAKE same-day']);
  assert.equal(poll.total, 2);
  assert.deepEqual(poll.days, [{ day: '2026-12-06', count: 2 }, { day: '2026-12-05', count: 2 }]);
});

type Element = ReactElement<Record<string, unknown>>;
function findElements(node: unknown, matches: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => findElements(child, matches));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return matches(element) ? [element] : findElements(element.props.children, matches);
}

function byId(node: unknown, id: string): Element {
  const [element] = findElements(node, candidate => candidate.props.testID === id);
  assert.ok(element, `Expected visible ${id}`);
  return element;
}

function activate(element: Element, event = 'onPress') {
  const handler = element.props[event];
  assert.equal(typeof handler, 'function', `Expected ${event} on ${element.props.testID}`);
  (handler as () => void)();
}

function renderedText(node: unknown): string {
  if (Array.isArray(node)) return node.map(renderedText).filter(Boolean).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? renderedText((node as Element).props.children) : '';
}

async function mountPanel(t: TestContext, snapshot: Record<string, unknown>, locale: 'en' | 'zh-Hant') {
  let queryError = false;
  const updatedAt = Date.parse('2026-12-02T16:03:00Z');
  const now = Date.parse('2026-12-02T16:05:00Z');
  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  t.after(() => runtime.dispose());
  const translate = runtime.t.bind(runtime) as (resource: typeof messages.messages, key: string, args?: Record<string, unknown>) => string;
  const connection = { serverId: 'isolated', label: 'demo-desk.invalid', status: 'online' };
  const state = new Map<number, unknown>();
  let position = 0;
  let effect: (() => (() => void) | undefined) | undefined;
  let pageFetch: (() => unknown) | undefined;
  let lookup: null = null;
  const media = { matches: true, addEventListener: () => {}, removeEventListener: () => {} };
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useEffect: (start: typeof effect) => { effect = start; },
      useMemo: (calculate: () => unknown) => calculate(),
      useRef: (current: unknown) => ({ current }),
      useState: (initial: unknown) => {
        const index = position++;
        if (!state.has(index)) state.set(index, typeof initial === 'function' ? initial() : initial);
        return [state.get(index), (value: unknown) => {
          state.set(index, typeof value === 'function' ? value(state.get(index)) : value);
        }];
      },
    },
    'react-native': {
      Platform: { OS: 'web' },
      Animated: {
        Value: class { setValue() {} }, View: 'Animated.View',
        timing: () => ({}), sequence: (steps: unknown[]) => steps,
        loop: () => ({ start: () => {}, stop: () => {} }),
      },
      Easing: { inOut: (fn: unknown) => fn, sin: () => undefined },
      Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View',
    },
    '@tanstack/react-query': {
      useQuery: (options: { queryKey: string[]; queryFn: () => unknown }) => {
        if (options.queryKey[0] === 'watcher-preview-schedules') return { data: snapshot };
        if (options.queryKey[0] === 'watcher-preview-page') {
          pageFetch = options.queryFn;
          return { data: { ...snapshot, total: (snapshot.events as unknown[]).length }, dataUpdatedAt: updatedAt, isError: queryError, refetch: async () => ({}) };
        }
        return { data: lookup };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: () => () => snapshot,
      useHosts: () => [connection],
      getPaseoClient: () => ({ agents: { ref: () => ({ refresh: () => lookup }) } }),
      useTranslation: () => ({
        locale,
        t: (key: string, args?: Record<string, unknown>) => translate(messages.messages, key, args),
      }),
    },
    '../shared/recent': { recent: {} },
    '../shared/scope': sharedScope, './scope': legacyScope, './scope-lookup': legacyLookups,
    './council': { CouncilPanel: () => null },
    './bridge': { BridgePanel: () => null },
    './council-rows': { cardEventLabel: () => '' },
    './schedules': { Schedules: () => null },
    './events': events,
    './messages': messages,
  };
  if (existsSync(new URL('../shared/day-key.ts', import.meta.url))) modules['../shared/day-key'] = await import('../shared/day-key.ts');
  if (existsSync(new URL('../client/time.ts', import.meta.url))) modules['./time'] = await import('../client/time.ts');
  const componentsFile = fileURLToPath(new URL('../client/components.tsx', import.meta.url));
  const componentsCode = ts.transpileModule(await readFile(componentsFile, 'utf8'), {
    fileName: componentsFile,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const components = {};
  compileFunction(componentsCode, ['exports', 'require'], { filename: componentsFile, contextExtensions: [{ requestAnimationFrame: (run: () => void) => run() }] })(components, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected shared import: ${name}`);
    return modules[name];
  });
  modules['./components'] = components;
  modules['./live-agents'] = { LiveAgentNames: () => null };
  const filename = fileURLToPath(new URL('../client/panel.tsx', import.meta.url));
  const { outputText } = ts.transpileModule((await readFile(filename, 'utf8')).replace("useState<PanelView>('cards')", "useState<PanelView>('activity')"), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {} as { WatcherPanel: (props: object) => { type: (props: object) => unknown; props: object } };
  compileFunction(outputText, ['exports', 'require'], {
    filename,
    contextExtensions: [{
      Date: class extends Date { static now() { return now; } },
      globalThis: { matchMedia: () => media }, requestAnimationFrame: (run: () => void) => run(),
    }],
  })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected panel import: ${name}`);
    return modules[name];
  });
  const panel = exports.WatcherPanel({
    theme: { colors: {} }, layout: { compact: true }, workspaceId: 'preview',
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent: () => {} },
  });
  const render = () => { position = 0; return panel.type(panel.props); };
  return {
    render,
    loadPage: async () => { render(); await pageFetch?.(); },
    setQueryError: (value: boolean) => { queryError = value; },
  };
}

async function snapshotFor(t: TestContext, log: string) {
  const { call } = await serve(t, log);
  const page = await call(activityPage, { kind: 'newest' });
  return page as Record<string, unknown> & { events: unknown[] };
}

const dayLog = at('2026-12-05T02:00:00Z', 'a') + at('2026-12-05T02:01:00Z', 'b') + at('2026-12-05T02:02:00Z', 'c')
  + at('2026-12-06T02:00:00Z', 'd') + at('2026-12-06T02:01:00Z', 'e');
const health = { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' };

// Blocks: a leftover standalone refresh row, a count line, or the always-visible check block; or controls in the wrong row.
test('AC-6: the Watcher header is three rows, with the status capsule and refresh in row 1 and the grouping capsule in row 2', async (t) => {
  taipei(t);
  const snapshot = { ...await snapshotFor(t, dayLog), health };
  const panel = await mountPanel(t, snapshot, 'zh-Hant');
  await panel.loadPage();
  const tree = panel.render();
  const within = (owner: string, child: string) => findElements(byId(tree, owner), el => el.props.testID === child).length === 1;
  assert.ok(within('watcher-title-row', 'watcher-health') && within('watcher-title-row', 'watcher-refresh'));
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-refreshed-at').length, 0);
  assert.ok(within('watcher-navigation-row', 'watcher-views') && within('watcher-navigation-row', 'watcher-grouping'));
  assert.ok(within('watcher-filter-area', 'watcher-search') && within('watcher-filter-area', 'watcher-filter-row'));
  const filters = findElements(byId(tree, 'watcher-filter-row'), el => typeof el.props.id === 'string').map(el => el.props.id);
  assert.deepEqual(filters, ['type', 'agent', 'date']);
  for (const gone of ['watcher-loaded-count', 'watcher-health-details']) {
    assert.equal(findElements(tree, el => el.props.testID === gone).length, 0, gone);
  }
});

// Blocks: details that stay open after a second press, or a degraded check shown as the last successful one.
test('AC-8: the status capsule opens and closes the check details, and an abnormal check never shows as a success', async (t) => {
  taipei(t);
  const snapshot = { ...await snapshotFor(t, dayLog), health: { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'error' } };
  const panel = await mountPanel(t, snapshot, 'en');
  await panel.loadPage();
  assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length, 0);
  activate(byId(panel.render(), 'watcher-health'));
  const opened = byId(panel.render(), 'watcher-health-details');
  assert.match(renderedText(opened), /Last success unknown/);
  assert.doesNotMatch(renderedText(opened), /Last successful check/);
  activate(byId(panel.render(), 'watcher-health'));
  assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length, 0);
});

// Blocks: an all-dates entry missing or out of first place, a day listed without its count, or the search hint
// that still names the all-dates total after a day is chosen.
test('AC-1/AC-2: the date filter lists all dates first, then each day newest first with its count, and a chosen day names itself', async (t) => {
  taipei(t);
  const snapshot = { ...await snapshotFor(t, dayLog), health };
  const panel = await mountPanel(t, snapshot, 'zh-Hant');
  await panel.loadPage();
  const dateFilter = () => findElements(panel.render(), el => el.props.id === 'date')[0];
  const options = () => dateFilter().props.options as unknown[][];
  assert.deepEqual(options().map(option => option[0]), ['', '2026-12-06', '2026-12-05']);
  assert.match(String(options()[1][2]), /2 筆/);
  assert.match(String(options()[2][2]), /3 筆/);
  (dateFilter().props.choose as (day: string) => void)('2026-12-05');
  assert.equal(dateFilter().props.value, '2026-12-05');
  assert.match(String(dateFilter().props.label), /12\/05/);
});
