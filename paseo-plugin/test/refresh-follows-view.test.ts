import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { Fragment } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import { legacyLookups, legacyScope } from './legacy-scope.ts';

// biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
type Node = { type: unknown; props: Record<string, any> };

// Blocks: Schedules showing, refresh pressed -> the health query is refetched and the "refreshed" time is
// the health query's, while the schedule list got neither a refetch nor a time.
test('the refresh button exists only on Schedules, refetches the schedule query and its time follows that query', () => {
  const HEALTH_AT = Date.parse('2026-12-02T16:00:00Z');
  const SCHEDULES_AT = Date.parse('2026-12-02T16:04:00Z');
  const refetched: string[] = [];
  const hooks = new Map<number, unknown>();
  let position = 0;
  const query = (name: string, updatedAt: number) => ({
    data: {
      catalog: [],
      schedules: { state: 'complete', source: 'configured', zone: 'UTC', incomplete: false, items: [] },
    },
    isPending: false,
    isError: false,
    isFetching: false,
    dataUpdatedAt: updatedAt,
    refetch: () => {
      refetched.push(name);
      return Promise.resolve({});
    },
  });
  const fakes: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useMemo: (calculate: () => unknown) => calculate(),
      useEffect: () => {},
      useRef: (initial: unknown) => {
        const key = position++;
        if (!hooks.has(key)) hooks.set(key, { current: initial });
        return hooks.get(key);
      },
      useState: (initial: unknown) => {
        const key = position++;
        if (!hooks.has(key)) hooks.set(key, typeof initial === 'function' ? initial() : initial);
        return [
          hooks.get(key),
          (value: unknown) => hooks.set(key, typeof value === 'function' ? value(hooks.get(key)) : value),
        ];
      },
    },
    'react-native': {
      AccessibilityInfo: {},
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
      ActivityIndicator: 'ActivityIndicator',
    },
    '@tanstack/react-query': {
      useQuery: ({ queryKey }: { queryKey: string[] }) =>
        queryKey[0] === 'watcher-preview-schedules' ? query('schedules', SCHEDULES_AT) : query('health', HEALTH_AT),
    },
    '@getpaseo/plugin/client': {
      defineTranslations: (value: unknown) => value,
      useRpc: () => () => ({}),
      useHosts: () => [{ serverId: 'preview', label: 'Preview', status: 'online' }],
      getPaseoClient: () => ({}),
      useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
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
          globalThis: { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) },
        },
      ],
    })(exports, (name: string) => {
      if (Object.hasOwn(fakes, name)) return fakes[name];
      assert.ok(name.startsWith('.'), `Unexpected import ${name}`);
      const path = ['.ts', '.tsx']
        .map(extension => resolve(dirname(file), name.replace(/\.tsx?$/, '') + extension))
        .find(existsSync);
      assert.ok(path, `Missing module ${name}`);
      return load(path);
    });
    return exports;
  }
  const root = (
    load(fileURLToPath(new URL('../client/panel.tsx', import.meta.url))).WatcherPanel as (props: object) => Node
  )({
    theme: { colors: {} },
    layout: { compact: false },
    workspaceId: 'preview',
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent() {} },
  });
  const render = (): Node => {
    position = 0;
    return (root.type as (props: object) => Node)(root.props);
  };
  // biome-ignore lint/suspicious/noExplicitAny: reads any React element tree
  const find = (node: any, id: string): Node[] =>
    Array.isArray(node)
      ? node.flatMap(child => find(child, id))
      : !node || typeof node !== 'object' || !('props' in node)
        ? []
        : [...(node.props.testID === id ? [node as Node] : []), ...find(node.props.children, id)];
  const one = (id: string) => {
    const [element] = find(render(), id);
    assert.ok(element, `Expected ${id}`);
    return element;
  };

  assert.equal(find(render(), 'watcher-refreshed-at').length, 0);
  one('watcher-health').props.onPress();
  assert.equal(one('watcher-refreshed-at').props.value, HEALTH_AT);
  assert.equal(find(render(), 'watcher-refresh').length, 0);

  one('watcher-tab-schedules').props.onPress();
  one('watcher-health').props.onPress();
  assert.equal(one('watcher-refreshed-at').props.value, SCHEDULES_AT);
  one('watcher-refresh').props.onPress();
  assert.deepEqual(refetched, ['schedules']);
});
