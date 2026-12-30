import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { Fragment, type ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import * as messages from '../client/messages.ts';
import { agentLookup, defaultScope, scheduleInScope, scheduleScope, type Lookup } from '../client/scope.ts';
import { connectedServer } from '../client/catalog.ts';
import { healthStatus, scheduleTime, watchTime } from '../client/time.ts';
import { sayIn, words } from '../client/work/words.ts';
import { legacyScope } from './legacy-scope.ts';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';
import { recent } from '../shared/recent.ts';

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

function visibleText(node: unknown): string {
  if (Array.isArray(node)) return node.map(visibleText).filter(Boolean).join(' ');
  if (!node || typeof node !== 'object' || !('props' in node))
    return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  return (node as Element).props['aria-hidden'] ? '' : visibleText((node as Element).props.children);
}

type Snapshot = z.infer<typeof recent.output>;
type ScopeLookups = {
  lookups: Map<string, Lookup>;
  ready: boolean;
  projectOf: (id: string) => string | undefined;
  own?: { projectId: string; name: string; project: string };
  repoReady: boolean;
  retry: () => void;
};

const baseSnapshot: Snapshot = {
  source: 'fixture',
  catalog: [],
  health: { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' },
};
const bridgePanel = () => null;
const liveAgents = () => null;

async function mountPanel(
  snapshotInput: Snapshot,
  t: TestContext,
  locale?: 'en' | 'zh-Hant',
  withScope?: { lookups: Partial<ScopeLookups> },
) {
  let snapshot = snapshotInput;
  let queryError = false;
  let updatedAt = Date.parse('2026-12-02T16:03:00Z');
  const now = Date.parse('2026-12-02T16:05:00Z');
  const runtime = locale && new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  if (runtime) t.after(() => runtime.dispose());
  const translate = runtime
    ? (runtime.t.bind(runtime) as (
        resource: typeof messages.messages,
        key: string,
        args?: Record<string, unknown>,
      ) => string)
    : undefined;
  let lookup: { agent: { id: string; status: string; archivedAt: string | null } } | null = null;
  let request: (() => unknown) | undefined;
  let scheduleFetch: (() => unknown) | undefined;
  const connection = { serverId: 'isolated', label: 'demo-desk.invalid', status: 'online' };
  const fetched: [string, string][] = [];
  const jumps: { agentId: string; serverId: string }[] = [];
  const state = new Map<number, unknown>();
  let position = 0;
  const reads: Record<string, unknown>[] = [];
  const scopeLookups: ScopeLookups = {
    lookups: new Map(),
    ready: true,
    projectOf: () => undefined,
    repoReady: true,
    retry: () => {},
    own: { projectId: 'proj-a', name: 'Workspace A1', project: 'Project A' },
    ...withScope?.lookups,
  };
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useEffect: () => {},
      useMemo: (calculate: () => unknown) => calculate(),
      useRef: (current: unknown) => ({ current }),
      useState: (initial: unknown) => {
        const index = position++;
        if (!state.has(index)) state.set(index, typeof initial === 'function' ? initial() : initial);
        return [
          state.get(index),
          (value: unknown) => {
            const next = typeof value === 'function' ? value(state.get(index)) : value;
            state.set(index, next);
          },
        ];
      },
    },
    'react-native': {
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      View: 'View',
    },
    '@tanstack/react-query': {
      useQuery: (options: { queryKey: string[]; queryFn: () => unknown; enabled: boolean }) => {
        if (options.queryKey[0] === 'watcher-preview-schedules') {
          scheduleFetch = options.queryFn;
          return { data: snapshot, isFetching: false, refetch: async () => ({}) };
        }
        if (options.queryKey[0] === 'watcher-preview-page')
          return { data: snapshot, dataUpdatedAt: updatedAt, isError: queryError, refetch: async () => ({}) };
        request = options.enabled ? options.queryFn : undefined;
        return { data: lookup };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: () => (input: Record<string, unknown>) => {
        reads.push(input);
        return snapshot;
      },
      useHosts: () =>
        withScope ? [connection, { serverId: 'preview', label: 'Preview', status: 'online' }] : [connection],
      getPaseoClient: (serverId: string) => ({
        agents: {
          ref: (id: string) => ({
            refresh: () => {
              fetched.push([serverId, id]);
              return lookup;
            },
          }),
        },
      }),
      useTranslation: () => ({
        locale,
        t: (key: string, args?: Record<string, unknown>) =>
          translate
            ? translate(messages.messages, key, args)
            : args?.host || args?.what
              ? key + ' ' + (args.host ?? args.what)
              : key,
      }),
    },
    '../shared/recent': { recent },
    './scope': withScope ? { agentLookup, defaultScope, scheduleInScope, scheduleScope } : legacyScope,
    './scope-lookup': {
      useScopeLookups: ({ identities }: { identities?: unknown }) => ({
        ...scopeLookups,
        ready: scopeLookups.ready && identities !== undefined,
      }),
    },
    './council': { CouncilPanel: () => null },
    './bridge': { BridgePanel: bridgePanel },
    './ledger': { LedgerPanel: () => null },
    './schedules': { Schedules: () => null },
    './catalog': { connectedServer },
    './messages': messages,
    './live-agents': { LiveAgentNames: liveAgents },
  };
  modules['./time'] = { healthStatus, scheduleTime, watchTime };
  const componentsFile = join(import.meta.dirname, '../client/components.tsx');
  const componentsCode = ts.transpileModule(await readFile(componentsFile, 'utf8'), {
    fileName: componentsFile,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const components = {} as { OpenAgent: (props: object) => unknown };
  compileFunction(componentsCode, ['exports', 'require'], {
    filename: componentsFile,
    contextExtensions: [{ requestAnimationFrame: (run: () => void) => run() }],
  })(components, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected shared import: ${name}`);
    return modules[name];
  });
  modules['./components'] = components;
  const filename = join(import.meta.dirname, '../client/panel.tsx');
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {} as {
    panelViews: { key: string }[];
    WatcherPanel: (props: object) => { type: (props: object) => unknown; props: object };
  };
  compileFunction(outputText, ['exports', 'require'], {
    filename,
    contextExtensions: [
      {
        Date: class extends Date {
          static now() {
            return now;
          }
        },
      },
    ],
  })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected panel import: ${name}`);
    return modules[name];
  });
  const panel = exports.WatcherPanel({
    theme: {
      colors: {
        statusSuccess: '#2a9d4b',
        statusWarning: '#d98a00',
        foregroundMuted: '#888888',
        border: '#333333',
        surface1: '#111111',
      },
    },
    layout: { compact: true },
    workspaceId: 'preview',
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent: (destination: (typeof jumps)[number]) => jumps.push(destination) },
  });
  const render = () => {
    position = 0;
    return panel.type(panel.props);
  };
  const renderChild = (element: Element) => {
    position = 1000;
    return (element.type as (props: object) => unknown)(element.props);
  };
  const bindMeasurement = (element: Element, box: [number, number, number, number]) => {
    const ref = element.props.ref as { current: unknown };
    ref.current = { measureInWindow: (callback: (...bounds: typeof box) => void) => callback(...box) };
  };
  const bindSurface = (tree: unknown) => bindMeasurement(byId(tree, 'watcher-tooltip-surface'), [30, 10, 350, 580]);
  const tooltipText = (element: Element) => (element.props.tip as { text?: string } | undefined)?.text;
  const dropdown = (id: string) => findElements(render(), el => el.props.id === id)[0];

  return {
    render,
    renderChild,
    connection,
    fetched,
    jumps,
    bindMeasurement,
    bindSurface,
    tooltipText,
    components,
    dropdown,
    request: () => request,
    scheduleFetch: () => scheduleFetch,
    reads,
    scopeLookups,
    settle: () => {
      render();
      return render();
    },
    lookup: (value: typeof lookup) => {
      lookup = value;
    },
    updateSnapshot: (value: Snapshot) => {
      snapshot = value;
    },
    setQueryError: (value: boolean) => {
      queryError = value;
    },
    updateRefreshTime: (value: number) => {
      updatedAt = value;
    },
  };
}

const say = (locale: 'en' | 'zh-Hant', key: string, args?: Record<string, unknown>) => {
  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  try {
    return runtime.t(messages.messages, key as never, args as never);
  } finally {
    runtime.dispose();
  }
};
const tabIds = (tree: unknown) =>
  findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-')).map(el => el.props.testID);

test('the panel opens on Stopped cards, then Schedules and Council, with no Activity tab or list controls, under the bilingual heading', async t => {
  for (const locale of ['en', 'zh-Hant'] as const) {
    const heading = say(locale, 'title');
    const panel = await mountPanel(baseSnapshot, t, locale);
    const tree = panel.render();
    assert.deepEqual(tabIds(tree), [
      'watcher-tab-overview',
      'watcher-tab-schedules',
      'watcher-tab-council',
      'watcher-tab-ledger',
    ]);
    assert.deepEqual(
      findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-')).map(renderedText),
      (['overview', 'schedules', 'councilTitle', 'ledger'] as const).map(key => say(locale, key)),
    );
    assert.equal(byId(tree, 'watcher-tab-overview').props['aria-selected'], true);
    assert.equal(findElements(tree, el => el.type === bridgePanel).length, 1);
    assert.ok(
      findElements(tree, el => el.props.accessibilityRole === 'header').some(el => renderedText(el) === heading),
    );
    byId(tree, 'watcher-health');
    for (const gone of [
      'watcher-by-time',
      'watcher-by-agent',
      'watcher-list',
      'watcher-search',
      'watcher-filter-area',
      'watcher-refresh',
    ]) {
      assert.equal(findElements(tree, el => el.props.testID === gone).length, 0, gone);
    }
  }
});

test('the workspace panels are the watcher, with its bilingual title, the DE panel and the workflow editor', async () => {
  const filename = join(import.meta.dirname, '../index.client.tsx');
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  for (const [language, tab, command] of [
    ['zh-TW', '流程編輯器', '開啟流程編輯器'],
    ['en-US', 'Workflow editor', 'Open workflow editor'],
  ]) {
    let removed = 0;
    const modules: Record<string, object> = {
      './client/messages': messages,
      './client/panel': { WatcherPanel: () => null },
      './client/flow.tsx': { FlowPanel: () => null },
      './client/work/panel.tsx': { WorkPanel: () => null },
      './client/work/words.ts': { sayIn, words },
      './client/work/pill.tsx': { addPill: () => () => removed++ },
      './client/work/stopped.ts': { watch: { start: () => () => removed++ } },
    };
    const module = {} as { default: (client: object) => () => void };
    compileFunction(outputText, ['exports', 'require', 'navigator'], { filename })(
      module,
      (name: string) => {
        if (name in modules) return modules[name];
        throw new Error(`Unexpected import ${name}`);
      },
      { language },
    );
    const titles = new Map<string, Parameters<PluginTranslationRuntime['resolve']>[0]>();
    const stop = module.default({
      addWorkspacePanel: (registration: { id: string; title: Parameters<PluginTranslationRuntime['resolve']>[0] }) => {
        titles.set(registration.id, registration.title);
        return () => {
          removed++;
        };
      },
      addCommandCenterItem: ({ id, title }: { id: string; title: string }) => {
        assert.equal(id, 'open-flow');
        assert.equal(title, command);
        return () => {
          removed++;
        };
      },
      paseo: {
        workspaces: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }), subscribe: () => () => {} },
      },
    });
    assert.deepEqual([...titles.keys()], ['activity', 'work', 'flow']);
    for (const locale of ['en', 'zh-Hant'] as const) {
      const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
      assert.equal(runtime.resolve(titles.get('activity')!), say(locale, 'title'));
      assert.equal(runtime.resolve(titles.get('flow')!), tab);
      runtime.dispose();
    }
    stop();
    assert.equal(removed, 6);
  }
});

test('views regression: Traditional Chinese health heading reads 巡檢狀態 and English keeps Watcher checks', async () => {
  const keys = ['healthRecent', 'healthOverdue', 'healthDegraded', 'healthMissing', 'healthUnreadable'] as const;
  for (const locale of ['zh-Hant', 'zh-TW'] as const) {
    const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
    try {
      for (const key of keys) assert.ok(runtime.t(messages.messages, key).startsWith('巡檢狀態｜'), `${locale} ${key}`);
      assert.equal(runtime.t(messages.messages, 'healthLoading'), '正在讀取巡檢狀態…');
    } finally {
      runtime.dispose();
    }
  }
  const en = new PluginTranslationRuntime({ getLocale: () => 'en', subscribe: () => () => {} });
  try {
    for (const key of keys) assert.ok(en.t(messages.messages, key).startsWith('Watcher checks'), key);
  } finally {
    en.dispose();
  }
});

test('a missing watcher folder shows the localized install guide on Schedules only and no tooltip surface', async t => {
  const expectedPath = '~/.local/state/delegated-engineering/watcher';
  const snapshot = recent.output.parse({ source: 'not-found', expectedPath, catalog: [] });
  for (const [locale, title] of [
    ['en', 'Watcher data not found'],
    ['zh-Hant', '看守資料找不到'],
  ] as const) {
    const panel = await mountPanel(snapshot, t, locale);
    const guide = (tree: unknown) => findElements(tree, el => el.props.testID === 'watcher-not-found');
    assert.equal(guide(panel.render()).length, 0, 'not on Stopped cards');
    activate(byId(panel.render(), 'watcher-tab-schedules'));
    const tree = panel.render();
    const text = renderedText(byId(tree, 'watcher-not-found'));
    for (const part of [
      title,
      expectedPath,
      'watcher/README.md',
      'Delegated Engineering',
      '/delegated-engineering/',
      '看守活動',
    ])
      assert.ok(text.includes(part), `${locale}: ${part}`);
    assert.deepEqual(
      findElements(tree, candidate => candidate.props.testID === 'watcher-tooltip-surface'),
      [],
    );
    assert.equal(findElements(tree, el => el.props.testID === 'watcher-health').length, 0);
    activate(byId(panel.render(), 'watcher-tab-council'));
    assert.equal(guide(panel.render()).length, 0, 'not on Council');
  }
});

test('a missing watcher folder still lists the schedules the host has, under the same guide', async t => {
  const schedules = { state: 'complete', source: 'default', zone: 'UTC', incomplete: false, items: [] };
  for (const [read, listed] of [
    [schedules, 1],
    [{ ...schedules, state: 'missing' }, 0],
  ] as const) {
    const panel = await mountPanel(
      recent.output.parse({ source: 'not-found', expectedPath: '~/state', catalog: [], schedules: read }),
      t,
    );
    activate(byId(panel.render(), 'watcher-tab-schedules'));
    const tree = panel.render();
    assert.equal(findElements(tree, el => el.props.testID === 'watcher-not-found').length, 1);
    assert.equal(findElements(tree, el => el.props.lookupFailed !== undefined).length, listed, read.state);
    assert.equal(findElements(tree, el => el.props.id === 'scope').length, listed, read.state);
  }
});

test('Stopped cards and Council share one scope choice, which survives a tab round trip, and Stopped cards reads cards for it', async t => {
  const panel = await mountPanel(baseSnapshot, t, 'en');
  const overviewScope = () => findElements(panel.render(), el => el.props.id === 'council-scope')[0];
  const bridgeProps = () => findElements(panel.render(), el => el.type === bridgePanel)[0].props;
  assert.equal(bridgeProps().all, false);
  assert.equal(overviewScope().props.value, 'project');
  (overviewScope().props.choose as (value: string) => void)('all');
  assert.equal(bridgeProps().all, true);
  activate(byId(panel.render(), 'watcher-tab-council'));
  assert.equal(overviewScope().props.value, 'all');
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  activate(byId(panel.render(), 'watcher-tab-overview'));
  assert.equal(bridgeProps().all, true);
});

test('switching from Council to Schedules closes the scope dropdown', async t => {
  const panel = await mountPanel(baseSnapshot, t);
  activate(byId(panel.render(), 'watcher-tab-council'));
  activate(panel.dropdown('council-scope'), 'toggle');
  assert.equal(panel.dropdown('council-scope').props.expanded, true);
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  assert.equal(panel.dropdown('scope').props.expanded, false);
});

test('the status capsule shows the health read from the server on every tab, and its details never call an abnormal check successful', async t => {
  // Blocks: details that stay open after a second press, or a degraded or unreadable check shown as the last success.
  const finished = '2026-12-02T16:04:00Z';
  const panel = await mountPanel(
    {
      ...baseSnapshot,
      health: {
        state: 'complete',
        finished,
        result: 'error',
        gap: { from: '2026-12-02T15:00:00Z', to: '2026-12-02T15:19:00Z', minutes: 19 },
      },
    },
    t,
    'en',
  );
  for (const tab of ['overview', 'schedules', 'council']) {
    activate(byId(panel.render(), 'watcher-tab-' + tab));
    assert.equal(renderedText(byId(panel.render(), 'watcher-health-state')), 'Degraded', tab);
  }
  activate(byId(panel.render(), 'watcher-health'));
  const opened = renderedText(byId(panel.render(), 'watcher-health-details'));
  assert.ok(opened.includes(say('en', 'healthDegraded')));
  assert.ok(opened.includes(say('en', 'healthFinished')));
  assert.ok(opened.includes(say('en', 'healthUnknownSuccess')));
  assert.ok(!opened.includes(say('en', 'healthSuccess')));
  assert.ok(opened.includes(say('en', 'healthGap', { count: 19 })));
  panel.setQueryError(true);
  assert.ok(renderedText(byId(panel.render(), 'watcher-health-details')).includes(say('en', 'healthRefreshFailed')));
  activate(byId(panel.render(), 'watcher-health'));
  assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length, 0);
});

test('a failed health read with nothing read yet is Unreadable, and missing or unreadable heartbeat files keep the panel usable', async t => {
  const panel = await mountPanel({ ...baseSnapshot, health: undefined }, t, 'en');
  assert.equal(renderedText(byId(panel.render(), 'watcher-health-state')), 'Loading');
  panel.setQueryError(true);
  assert.equal(renderedText(byId(panel.render(), 'watcher-health-state')), 'Unreadable');
  panel.setQueryError(false);
  for (const [state, word] of [
    ['missing', 'Missing'],
    ['unreadable', 'Unreadable'],
  ] as const) {
    panel.updateSnapshot({ ...baseSnapshot, health: { state } });
    const tree = panel.render();
    assert.equal(renderedText(byId(tree, 'watcher-health-state')), word);
    byId(tree, 'watcher-tab-overview');
    assert.equal(findElements(tree, el => el.type === bridgePanel).length, 1);
  }
});

test('health age keeps parentheses tight in both locales and exposes the exact time on hover', async t => {
  // Separate siblings in the flex row add gap inside the parentheses.
  const snapshot: Snapshot = {
    ...baseSnapshot,
    health: { state: 'complete', finished: '2026-12-02T16:03:00Z', result: 'ok' },
  };
  for (const [locale, expected] of [
    ['en', '(2 min)'],
    ['zh-Hant', '(2 分)'],
  ] as const) {
    const panel = await mountPanel(snapshot, t, locale);
    activate(byId(panel.render(), 'watcher-health'));
    const tree = panel.render();
    const age = byId(tree, 'watcher-health-time');
    const rendered = byId(panel.renderChild(panel.renderChild(age) as Element), 'watcher-health-time');
    assert.equal(renderedText(rendered), expected);
    panel.bindSurface(tree);
    panel.bindMeasurement(rendered, [275, 106, 55, 24]);
    activate(rendered, 'onHoverIn');
    assert.equal(findElements(panel.render(), el => panel.tooltipText(el) === '2026-12-03 00:03:00 UTC+8').length, 1);
    activate(rendered, 'onHoverOut');
  }
});

test('health strip names heartbeat at the exact stale boundary and only shows a recorded outage', async t => {
  // Eight minutes is still recent; treating it as overdue misstates watcher liveness.
  const snapshot: Snapshot = {
    ...baseSnapshot,
    health: { state: 'complete', finished: '2026-12-02T15:57:00Z', result: 'ok' },
  };
  const panel = await mountPanel(snapshot, t, 'en');
  activate(byId(panel.render(), 'watcher-health'));
  let view = panel.render();
  assert.ok(renderedText(byId(view, 'watcher-health-details')).includes(say('en', 'healthRecent')));
  assert.equal(findElements(view, el => el.props.testID === 'watcher-health-gap').length, 0);
  panel.updateSnapshot({ ...snapshot, health: { ...snapshot.health!, finished: '2026-12-02T15:56:59.999Z' } });
  view = panel.render();
  assert.ok(renderedText(byId(view, 'watcher-health-details')).includes(say('en', 'healthOverdue')));
});

test('the refresh header uses natural English and Traditional Chinese relative wording', async t => {
  // A timestamp shown in the right locale can still use the absolute-time header incorrectly.
  for (const [locale, ago, now] of [
    ['en', 'Refreshed 2m ago', 'Refreshed just now'],
    ['zh-Hant', '2 分前更新', '剛剛更新'],
  ] as const) {
    const panel = await mountPanel(baseSnapshot, t, locale);
    activate(byId(panel.render(), 'watcher-health'));
    const header = () => {
      const element = byId(panel.render(), 'watcher-refreshed-at');
      if (typeof element.type !== 'function') return renderedText(element);
      return renderedText(panel.renderChild(element) as Element);
    };
    assert.equal(header(), ago);
    panel.updateRefreshTime(Date.parse('2026-12-02T16:05:00Z'));
    assert.equal(header(), now);
  }
});

test('the header is two rows: status capsule on top, the refresh button only on Schedules, and tabs below', async t => {
  // Blocks: a leftover standalone refresh row or always-visible check block, or controls landing in the wrong row.
  const panel = await mountPanel(baseSnapshot, t, 'zh-Hant');
  const tree = panel.render();
  const within = (owner: string, child: string) =>
    findElements(byId(panel.render(), owner), el => el.props.testID === child).length === 1;
  assert.ok(within('watcher-title-row', 'watcher-health'));
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-refresh').length, 0);
  assert.ok(within('watcher-navigation-row', 'watcher-views'));
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-health-details').length, 0);
  assert.equal(visibleText(byId(tree, 'watcher-health')), '');
  activate(byId(tree, 'watcher-tab-schedules'));
  assert.ok(within('watcher-title-row', 'watcher-refresh'));
  assert.ok(within('watcher-navigation-row', 'scope-placeholder') === false);
  assert.equal(findElements(byId(panel.render(), 'watcher-navigation-row'), el => el.props.id === 'scope').length, 1);
});

test('AC-1: the resting status is a dot and one word; hover shows the refresh time and check details and leaving closes them', async t => {
  // Blocks: a refresh time left inline at rest, details that need a press, or hover details that stay after the pointer leaves.
  const panel = await mountPanel(baseSnapshot, t, 'en');
  const has = (id: string) => findElements(panel.render(), el => el.props.testID === id).length === 1;
  assert.equal(visibleText(byId(panel.render(), 'watcher-health')), '');
  assert.ok(!has('watcher-refreshed-at') && !has('watcher-health-details'));
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(has('watcher-health-details') && has('watcher-refreshed-at'));
  assert.equal(byId(panel.render(), 'watcher-health').props['aria-expanded'], true);
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  assert.ok(!has('watcher-health-details') && !has('watcher-refreshed-at'));
});

test('AC-1: a press holds hover-opened details until the status is pressed again, and Escape closes them even while hovered', async t => {
  // Blocks: a press during hover that toggles the details shut, or an Escape that the still-present pointer reopens.
  const panel = await mountPanel(baseSnapshot, t, 'en');
  const open = () => findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length === 1;
  // biome-ignore lint/suspicious/noShadowRestrictedNames: the old global escape is not used here
  const escape = () =>
    (byId(panel.render(), 'watcher-title-row').props.onKeyDown as (event: { key: string }) => void)({ key: 'Escape' });
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  activate(byId(panel.render(), 'watcher-health'));
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  assert.ok(open(), 'pressed details stay after the pointer leaves');
  activate(byId(panel.render(), 'watcher-health'));
  assert.ok(!open());
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(open());
  escape();
  assert.ok(!open(), 'Escape closes hover details');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(open(), 'a new hover opens them again');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  activate(byId(panel.render(), 'watcher-health'));
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  assert.ok(!open(), 'changing view closes pressed details');
});

const chipStates = [
  ['recent', { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' }, 'Normal', '正常'],
  ['overdue', { state: 'complete', finished: '2026-12-02T15:50:00Z', result: 'ok' }, 'Overdue', '逾時'],
  ['degraded', { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'error' }, 'Degraded', '異常'],
  ['missing', { state: 'missing' }, 'Missing', '缺資料'],
  ['unreadable', { state: 'unreadable' }, 'Unreadable', '讀取失敗'],
  ['loading', undefined, 'Loading', '讀取中'],
] as const;

const chipFor = (t: TestContext, health: (typeof chipStates)[number][1], locale: 'en' | 'zh-Hant') =>
  mountPanel({ ...baseSnapshot, health }, t, locale);

test('status chip: Normal face is one success-colored dot in the outline and no visible word, in both locales', async t => {
  // Blocks: a Normal word painted or exposed again, a dot in the wrong color, or the outline dropped.
  for (const [locale, index] of [
    ['en', 2],
    ['zh-Hant', 3],
  ] as const) {
    const panel = await chipFor(t, chipStates[0][1], locale);
    const chip = byId(panel.render(), 'watcher-health');
    assert.equal(visibleText(chip), '');
    assert.ok(
      renderedText(byId(chip, 'watcher-health-reserve')).includes(chipStates[0][index]),
      'width reserved by the localized word',
    );
    const face = byId(chip, 'watcher-health-face');
    assert.equal(
      (byId(face, 'watcher-health-dot').props.style as { backgroundColor: string }).backgroundColor,
      '#2a9d4b',
    );
    assert.equal((face.props.style as { borderColor: string }).borderColor, '#333333');
    assert.equal(
      findElements(
        panel.render(),
        el => el.props.testID === 'watcher-health-details' || el.props.testID === 'watcher-refreshed-at',
      ).length,
      0,
    );
  }
});

test('status chip: other state faces keep their localized word, dot style and layout, in both locales', async t => {
  // Blocks: a word removed from an abnormal state, a face shrunk like Normal's, or one state mapped to Normal.
  for (const [locale, index] of [
    ['en', 2],
    ['zh-Hant', 3],
  ] as const) {
    for (const [state, health, ...words] of chipStates.slice(1)) {
      const chip = byId((await chipFor(t, health, locale)).render(), 'watcher-health');
      assert.equal(visibleText(chip), words[index - 2], state);
      const dot = byId(chip, 'watcher-health-dot').props.style as { backgroundColor: string };
      assert.equal(dot.backgroundColor, state === 'loading' ? '#888888' : '#d98a00', state);
      assert.equal(
        findElements(chip, el => ['watcher-health-reserve', 'watcher-health-face'].includes(String(el.props.testID)))
          .length,
        0,
        state,
      );
    }
  }
});

test('status chip: existing disclosure opens by hover and press from Normal and an abnormal state', async t => {
  // Blocks: the compact Normal face losing an opener, the refresh time or the check description.
  for (const [, health] of [chipStates[0], chipStates[2]]) {
    const panel = await chipFor(t, health, 'en');
    const view = () => panel.render();
    const open = () => findElements(view(), el => el.props.testID === 'watcher-health-details').length === 1;
    activate(byId(view(), 'watcher-health-box'), 'onPointerEnter');
    assert.ok(open());
    assert.notEqual(
      renderedText(byId(view(), 'watcher-refreshed-at')),
      renderedText(byId(view(), 'watcher-health-description')),
    );
    activate(byId(view(), 'watcher-health-box'), 'onPointerLeave');
    assert.ok(!open());
    activate(byId(view(), 'watcher-health'));
    assert.ok(open() && byId(view(), 'watcher-health').props['aria-expanded'] === true);
    activate(byId(view(), 'watcher-health'));
    assert.ok(!open());
  }
});

test('status chip: accessible state names the button in every state and locale and hides the layout-only word', async t => {
  // Blocks: a Normal button left unnamed, or the reserved-width word exposed to assistive technology.
  for (const [locale, index] of [
    ['en', 2],
    ['zh-Hant', 3],
  ] as const) {
    for (const [state, health, ...words] of chipStates) {
      const chip = byId((await chipFor(t, health, locale)).render(), 'watcher-health');
      assert.equal(chip.props.accessibilityLabel, words[index - 2], state);
      const exposedWords = findElements(
        chip,
        el =>
          typeof el.props.children === 'string' &&
          !el.props['aria-hidden'] &&
          findElements(
            chip,
            parent => parent.props['aria-hidden'] === true && findElements(parent, e => e === el).length > 0,
          ).length === 0,
      );
      assert.equal(exposedWords.length, state === 'recent' ? 0 : 1, state);
    }
  }
});

test('status chip: retained target keeps the 44-unit press area and the pre-change face width contributors for Normal', async t => {
  // Blocks: a Normal press or hover area that collapses to the 22-unit dot, or a reserved row that no longer matches today's face.
  for (const [locale, index] of [
    ['en', 2],
    ['zh-Hant', 3],
  ] as const) {
    const normal = byId((await chipFor(t, chipStates[0][1], locale)).render(), 'watcher-health');
    const degraded = byId((await chipFor(t, chipStates[2][1], locale)).render(), 'watcher-health');
    assert.equal((normal.props.style as { minHeight: number }).minHeight, 44);
    assert.deepEqual(normal.props.style, degraded.props.style);
    const { opacity, ...reserve } = byId(normal, 'watcher-health-reserve').props.style as Record<string, unknown>;
    const { opacity: shown, ...today } = findElements(
      degraded,
      el => Boolean(el.props.style) && (el.props.style as { borderRadius?: number }).borderRadius === 24,
    )[0].props.style as Record<string, unknown>;
    assert.equal(opacity, 0);
    assert.equal(shown, 1);
    assert.deepEqual(reserve, today);
    assert.equal(renderedText(byId(normal, 'watcher-health-reserve')), chipStates[0][index]);
    const face = byId(normal, 'watcher-health-face').props.style as { position: string; right: number; height: number };
    assert.deepEqual([face.position, face.right, face.height], ['absolute', 0, 22]);
  }
});

const scopeAgents = ['scope-a1', 'scope-a1-old', 'scope-b'];
const scopeFound = new Map<string, Lookup>([
  ['preview/scope-a1', { state: 'found', workspaceId: 'preview', archived: false }],
  ['preview/scope-a1-old', { state: 'found', workspaceId: 'preview', archived: true }],
  ['preview/scope-b', { state: 'found', workspaceId: 'B', archived: false }],
]);
void scopeAgents;

const scheduleTarget = (id: string) => ({
  id,
  name: id,
  prompt: 'p',
  target: { type: 'agent' as const, agentId: id },
  cadence: { type: 'interval' as const, everyMs: 60000 },
  status: 'active' as const,
  runs: [],
  incompleteRuns: false,
});
const withSchedules = (items: unknown[]) =>
  recent.output.parse({
    ...baseSnapshot,
    schedules: { state: 'complete', source: 'default', zone: 'UTC', incomplete: false, items },
  });
const shownSchedules = (panel: Awaited<ReturnType<typeof mountPanel>>) =>
  findElements(panel.render(), el => 'scoped' in el.props)[0];
const ids = (shown: Element) => (shown.props.data as { items: { id: string }[] }).items.map(item => item.id);

test('Schedules are scoped by their target agent: this workspace by default, All on choice, a new-agent job in All only', async t => {
  // Blocks: showing another workspace's schedules, or losing an unscoped job under All.
  const snapshot = withSchedules([
    scheduleTarget('sched-here'),
    scheduleTarget('sched-b'),
    { ...scheduleTarget('job'), target: { type: 'new-agent', config: { provider: 'claude' } } },
  ]);
  const lookups = new Map(scopeFound)
    .set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-b', { state: 'found', workspaceId: 'B', archived: false });
  const panel = await mountPanel(snapshot, t, undefined, { lookups: { lookups, ready: true } });
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  assert.deepEqual(ids(shownSchedules(panel)), ['sched-here']);
  const button = panel.dropdown('scope');
  assert.deepEqual(
    [button.props.label, button.props.value, button.props.expanded],
    ['scopeWorkspace', 'workspace', false],
  );
  (button.props.choose as (key: string) => void)('all');
  panel.settle();
  assert.deepEqual(ids(shownSchedules(panel)), ['sched-here', 'sched-b', 'job']);
  assert.equal(shownSchedules(panel).props.scoped, false);
});

test('the 範圍 menu lists the three scopes, keeps its archived checkbox open, and greys the repo when its project is unreadable', async t => {
  // Blocks: a menu that closes on the checkbox, or shows the repo choice without its reason.
  const panel = await mountPanel(withSchedules([]), t, undefined, {
    lookups: { lookups: scopeFound, ready: true, repoReady: false },
  });
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  (panel.dropdown('scope').props.toggle as () => void)();
  const open = panel.dropdown('scope');
  assert.equal(open.props.expanded, true);
  assert.deepEqual(
    (open.props.options as string[][]).map(([key, , , reason]) => [key, Boolean(reason)]),
    [
      ['workspace', false],
      ['repo', true],
      ['all', false],
    ],
  );
  const menu = panel.renderChild(open);
  assert.ok(renderedText(byId(menu, 'watcher-scope-reason')).includes('scopeRepoUnavailable'));
  byId(menu, 'watcher-scope-retry');
  assert.equal(byId(open.props.extra, 'watcher-scope-archived').props['aria-checked'], false);
  (open.props.choose as (key: string) => void)('all');
  (panel.dropdown('scope').props.toggle as () => void)();
  activate(byId(panel.dropdown('scope').props.extra, 'watcher-scope-archived'));
  const ticked = panel.dropdown('scope');
  assert.equal(ticked.props.expanded, true, 'ticking archived leaves the menu open');
  assert.equal(byId(ticked.props.extra, 'watcher-scope-archived').props['aria-checked'], true);
  assert.deepEqual(String(ticked.props.label).split(' '), ['all', 'scopeArchivedMark']);
});

test('Schedules resolves its own targets: it lists what is in scope and leaves the spinner once they are looked up', async t => {
  // Blocks: the lookups never settling, which leaves Schedules loading forever.
  const snapshot = withSchedules([scheduleTarget('sched-here'), scheduleTarget('sched-b')]);
  const lookups = new Map(scopeFound)
    .set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-b', { state: 'found', workspaceId: 'B', archived: false });
  const panel = await mountPanel(snapshot, t, undefined, { lookups: { lookups, ready: true } });
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  assert.equal(shownSchedules(panel).props.loading, false);
  assert.deepEqual(ids(shownSchedules(panel)), ['sched-here']);
});

test("Schedules shows the lookup-failed note and Retry when a target's membership read failed", async t => {
  // Blocks: a schedule whose target read failed vanishing from a scope as if it were known to be outside it, with no note and no Retry.
  const snapshot = withSchedules([scheduleTarget('sched-here'), scheduleTarget('sched-broken')]);
  const lookups = new Map(scopeFound)
    .set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-broken', { state: 'failed' });
  const panel = await mountPanel(snapshot, t, undefined, { lookups: { lookups, ready: true } });
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  assert.deepEqual(ids(shownSchedules(panel)), ['sched-here']);
  assert.equal(shownSchedules(panel).props.lookupFailed, 1);
  assert.equal(shownSchedules(panel).props.retry, panel.scopeLookups.retry);
  (panel.dropdown('scope').props.choose as (key: string) => void)('all');
  panel.settle();
  assert.equal(
    shownSchedules(panel).props.lookupFailed,
    0,
    'under All a failed target stays listed, so there is nothing to explain',
  );
});

test('Schedules asks the server for schedules, and the live names are looked up for the agents the schedules target', async t => {
  const snapshot = {
    ...withSchedules([
      scheduleTarget('sched-here'),
      { ...scheduleTarget('job'), target: { type: 'new-agent', config: { provider: 'claude' } } },
    ]),
    source: 'fixed' as const,
  };
  const panel = await mountPanel(snapshot, t, undefined, { lookups: { ready: true } });
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.render();
  await panel.scheduleFetch()!();
  assert.deepEqual(panel.reads, [{ schedules: true }]);
  const live = () => findElements(panel.render(), el => el.type === liveAgents)[0];
  assert.deepEqual(live().props.targets, [{ host: 'preview', id: 'sched-here' }]);
  assert.equal(live().props.hostId, 'preview');
});

test('Open distinguishes archived, closed and unavailable agents by full host and ID', async t => {
  // Two closed records differ by archive state. Offline and missing identities must never dispatch navigation.
  const panel = await mountPanel(baseSnapshot, t);
  const layer = { show() {}, hide() {} };
  const colors = {
    border: '#333333',
    surface0: '#000000',
    surface1: '#111111',
    foreground: '#ffffff',
    foregroundMuted: '#888888',
    statusWarning: '#d98a00',
  };
  const open = (identity: { id: string; host: string } | null) => {
    const element = {
      type: panel.components.OpenAgent,
      props: {
        identity,
        currentHost: 'preview',
        navigation: {
          openAgent: (destination: { agentId: string; serverId: string }) => panel.jumps.push(destination),
        },
        colors,
        layer,
      },
    } as unknown as Element;
    const tree = panel.renderChild(element);
    return { tree, button: byId(tree, 'watcher-open-agent') };
  };
  const id = 'demo-harbor';
  const host = panel.connection.label;
  const missing = open(null);
  assert.equal(missing.button.props.onPress, undefined);
  assert.equal(missing.button.props.accessibilityHint, 'unknownAgent');
  assert.equal(panel.request(), undefined);

  const unknown = open({ id, host }).button.props;
  assert.equal(unknown.accessibilityHint, 'unknownAgent');
  assert.deepEqual(unknown.accessibilityState, { disabled: true });
  assert.equal(unknown.onPress, undefined);
  panel.request()!();
  assert.deepEqual(panel.fetched, [[panel.connection.serverId, id]]);

  panel.lookup({ agent: { id, status: 'closed', archivedAt: '2026-12-01T00:00:00Z' } });
  const archived = open({ id, host });
  assert.ok(findElements(archived.tree, element => element.props.testID === 'watcher-agent-archived').length);
  assert.deepEqual(archived.button.props.accessibilityState, { disabled: false });
  activate(archived.button);
  assert.deepEqual(panel.jumps, [{ agentId: id, serverId: panel.connection.serverId }]);

  panel.lookup({ agent: { id, status: 'closed', archivedAt: null } });
  const closed = open({ id, host });
  assert.ok(findElements(closed.tree, element => element.props.testID === 'watcher-agent-restart').length);
  assert.equal(findElements(closed.tree, element => element.props.testID === 'watcher-agent-archived').length, 0);
  assert.equal(closed.button.props.accessibilityHint, 'closedAgent');
  activate(closed.button);
  assert.equal(panel.jumps.length, 2);

  panel.lookup({ agent: { id, status: 'idle', archivedAt: null } });
  panel.connection.status = 'offline';
  const offline = open({ id, host });
  assert.equal(offline.button.props.accessibilityHint, 'unreachableHost ' + host);
  assert.equal(offline.button.props.onPress, undefined);
  assert.equal(panel.request(), undefined);
});

test('server code imports no Paseo package a GitHub install leaves out', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = [
    'index.server.ts',
    ...(await readdir(join(root, 'server'))).map(name => join('server', name)),
    ...(await readdir(join(root, 'shared'))).map(name => join('shared', name)),
  ];
  for (const file of files.filter(name => /\.tsx?$/u.test(name))) {
    assert.doesNotMatch(await readFile(join(root, file), 'utf8'), /from ['"]@getpaseo\/client['"]/u, file);
  }
});
