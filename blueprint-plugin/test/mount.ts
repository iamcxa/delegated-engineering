import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import type { ReactElement } from 'react';
import * as react from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import * as zod from 'zod';
import * as plugin from '@getpaseo/plugin';
import type { CardRecord } from '../shared/card.ts';

export type Element = ReactElement<Record<string, any>>;

export function find(node: unknown, matches: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => find(child, matches));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return [...(matches(element) ? [element] : []), ...find(element.props.children, matches)];
}
export const all = (tree: unknown, id: string) => find(tree, element => element.props.testID === id);
export function one(tree: unknown, id: string) {
  const [element] = all(tree, id);
  assert.ok(element, `Expected ${id} on screen`);
  return element;
}
export const ids = (tree: unknown, prefix: string) => find(tree, element => String(element.props.testID ?? '').startsWith(prefix)).map(element => element.props.testID as string);
export const said = (node: unknown): string => Array.isArray(node) ? node.map(said).join('')
  : typeof node === 'string' || typeof node === 'number' ? String(node)
    : node && typeof node === 'object' && 'props' in node ? said((node as Element).props.children) : '';

const client = fileURLToPath(new URL('../client/', import.meta.url));
const theme = { colors: { surface0: '#000', surface1: '#111', surface2: '#222', border: '#333', foreground: '#fff', foregroundMuted: '#888', accent: '#48f', accentForeground: '#000', statusSuccess: '#2a9', statusWarning: '#d90', statusDanger: '#e55' } };

type Read = { data?: unknown; isError?: boolean; error?: Error };
export type Screen = {
  layout: { focusedTabId: string | null; tabs: { id: string; panelId: string; params: Record<string, string | number | undefined> }[] };
  agents: Record<string, { title: string | null; parentAgentId: string | null }>;
  // What a read returns, by its query key joined with `/` (`blueprint/record/<agent>/<card>`, `blueprint/list/<agent>`).
  reads: Record<string, Read>;
  replies: Record<string, unknown>;
  params: Record<string, string | undefined>;
  revision: number;
};

// The client's modules compiled as the bundler would, run with the host's hooks replaced by this screen's values.
export function mount(file: 'pane.tsx' | 'pill.tsx', name: string, screen: Partial<Screen> = {}) {
  const at: Screen = { layout: { focusedTabId: null, tabs: [] }, agents: {}, reads: {}, replies: {}, params: {}, revision: 0, ...screen };
  const state = new Map<number, unknown>();
  let position = 0;
  const hook = (initial: unknown) => {
    const index = position++;
    if (!state.has(index)) state.set(index, initial);
    return [state.get(index), (value: unknown) => { state.set(index, value); }];
  };
  const seen = { asked: [] as string[], rpc: [] as { name: string; input: any }[], opened: [] as { target: any; options: any }[], explorer: 0, reread: 0, refetched: 0, popovers: [] as unknown[] };
  const workspace = {
    open: (target: unknown, options: unknown) => { seen.opened.push({ target, options }); },
    explorer: { show: () => { seen.explorer += 1; } },
  };
  const outside: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: { ...react, useState: hook, useEffect: (run: () => void) => { run(); } },
    'react-native': { Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View' },
    zod,
    '@getpaseo/plugin': plugin,
    '@getpaseo/plugin/client/ui': { ComposerPill: 'ComposerPill' },
    '@tanstack/react-query': {
      useQueryClient: () => ({ invalidateQueries: async () => { seen.reread += 1; } }),
      useQuery: (query: { queryKey: unknown[]; enabled?: boolean }) => {
        const key = query.queryKey.map(part => part ?? '').join('/');
        const refetch = () => { seen.refetched += 1; };
        if (query.enabled === false) return { data: undefined, isPending: true, isError: false, refetch };
        seen.asked.push(key);
        const read = at.reads[key] ?? {};
        return { data: read.data, isPending: read.data === undefined && !read.isError, isError: !!read.isError, error: read.error, refetch };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: (contract: { name: string }) => async (input: unknown) => { seen.rpc.push({ name: contract.name, input }); return at.replies[contract.name]; },
      useWorkspaceLayout: (_: string, selector?: (layout: Screen['layout']) => unknown) => (selector ? selector(at.layout) : workspace),
      useAgent: (id: string, selector: (agent: object) => unknown) => (at.agents[id] ? selector(at.agents[id]) : null),
      useTabState: (_tab: unknown, _schema: unknown, initial: unknown) => hook(initial),
    },
  };
  const loaded = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    if (loaded.has(path)) return loaded.get(path)!;
    const exports: Record<string, unknown> = {};
    loaded.set(path, exports);
    const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    compileFunction(outputText, ['exports', 'require'], { filename: path })(exports, (wanted: string) => {
      if (wanted.startsWith('.')) return load(join(dirname(path), wanted));
      assert.ok(Object.hasOwn(outside, wanted), `Unexpected import: ${wanted}`);
      return outside[wanted];
    });
    return exports;
  };
  const Component = load(join(client, file))[name] as (props: object) => unknown;
  const props = () => ({
    theme, layout: { compact: false, platform: 'web' }, workspaceId: 'ws', agentId: at.params.agentId, params: at.params, revision: at.revision, tab: {},
    openPopover: (content: unknown) => { seen.popovers.push(content); }, close: () => {},
  });
  return {
    screen: at,
    seen,
    render: () => { position = 0; return Component(props()); },
    // Runs the handler of what is on screen, waits for it, and draws again.
    async press(id: string, event = 'onPress', ...args: unknown[]) {
      position = 0;
      const element = one(Component(props()), id);
      assert.notEqual(element.props.disabled, true, `${id} is disabled`);
      await element.props[event](...args);
      position = 0;
      return Component(props());
    },
  };
}

export const agentTab = (agent: string) => ({ id: `tab-${agent}`, panelId: 'paseo/agent', params: { agentId: agent } });

export function recordOf(card: string, more: Partial<Extract<CardRecord, { state: 'record' }>['record']> = {}, own = true, origin: 'binding' | 'dispatch' = 'binding'): CardRecord {
  return { state: 'record', origin, own, record: { card: { id: card, name: `Name of ${card}` }, tickets: [], questions: [], activity: [], deliverables: [], stuck: [], next: 'next', ...more } };
}
