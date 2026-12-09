import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import type { ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import * as bridgeRows from '../client/bridge-rows.ts';
import * as councilRows from '../client/council-rows.ts';
import { messages } from '../client/messages.ts';
import { bridgeCards, type BridgeCard } from '../shared/bridge.ts';

async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'bridge-wiring-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  await mkdir(join(root, 'docs', 'dev'), { recursive: true });
  await writeFile(join(root, 'docs', 'dev', 'README.md'), ['---', 'entity-type: demo', 'id-style: slug', 'trunk: main', 'stages:', '  states:',
    '    - name: intake', '      initial: true', '    - name: build', '    - name: done', '      terminal: true', '---', ''].join('\n'));
  await writeFile(join(root, 'docs', 'dev', 'w.md'), '---\ntitle: W\nstatus: build\nwaiting: a reply until 2099-01-01T00:00:00Z\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record');
  return root;
}

async function endpoint(t: TestContext, root: string) {
  const state = await mkdtemp(join(tmpdir(), 'bridge-state-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  await writeFile(join(state, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(state, 'service-notices.jsonl'), '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = state;
  t.after(() => { if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES; else process.env.WATCHER_PREVIEW_FIXTURES = previous; });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({ handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn) } as unknown as PluginServerContext);
  const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: 'one', projectRootPath: root }] }) }, agents: { list: async () => ({ entries: [], pageInfo: {} }) } } };
  const call = async () => bridgeCards.output.parse(await handlers.get(bridgeCards)!({ workspaceId: 'one', all: false }, context));
  const publish = (value: unknown) => writeFile(join(state, 'waiting-decisions.json'), JSON.stringify(value));
  return { call, publish };
}

test('the bridge endpoint hands the panel the watcher decision, the project listing error, and the panel-level cause when no decision exists', async t => {
  const root = await project(t);
  const { call, publish } = await endpoint(t, root);
  const at = () => new Date().toISOString();
  const entry = async () => { const read = await call(); return { card: read.cards.find(card => card.slug === 'w')!, missing: read.missing }; };

  assert.deepEqual((await call()).missing.waiting, { cause: 'notWritten' });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'notWritten' });

  await publish({ decided_at: at(), projects: [{ root, listed: false, error: 'status failed' }], cards: [] });
  const unlisted = await entry();
  assert.equal(unlisted.missing.waiting, undefined);
  assert.deepEqual(unlisted.card.waitingUnknown, { cause: 'notListed', detail: 'status failed' });
  assert.equal(unlisted.card.stalled, false);

  await publish({ decided_at: at(), projects: [], cards: [] });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'absent' });

  await publish({ decided_at: at(), projects: [{ root, listed: true }], cards: [{ root, workflow: 'dev', slug: 'w', state: 'unreadable', cause: 'containment', reason: 'outside' }] });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'containment', detail: 'outside' });

  const until = '2099-01-01T00:00:00+00:00';
  await publish({ decided_at: at(), projects: [{ root, listed: true }], cards: [{ root, workflow: 'dev', slug: 'w', state: 'waiting', reason: 'a reply', until }] });
  const held = await entry();
  assert.equal(held.card.waitingUnknown, undefined);
  assert.deepEqual(held.card.waiting, { reason: 'a reply', until: new Date(until).toISOString() });
});

type Element = ReactElement<Record<string, unknown>>;
function find(node: unknown, id: string): Element | undefined {
  if (Array.isArray(node)) return node.map(child => find(child, id)).find(Boolean);
  if (!node || typeof node !== 'object' || !('props' in node)) return undefined;
  const element = node as Element;
  return element.props.testID === id ? element : find(element.props.children, id);
}
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? textOf((node as Element).props.children) : '';
}

async function renderBridge(data: unknown, state: { selected?: string; open?: Record<string, boolean> }) {
  const resources = (messages as unknown as { resources: Record<string, Record<string, string>> }).resources.en;
  const t = (key: string, args: Record<string, unknown> = {}) => (resources[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(args[name] ?? ''));
  const filename = fileURLToPath(new URL('../client/bridge.tsx', import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let call = 0;
  const initial = [state.selected ?? null, null, state.open ?? {}];
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: { useState: () => [initial[call++], () => {}] },
    'react-native': { Platform: { OS: 'ios' }, Pressable: 'Pressable', Text: 'Text', View: 'View', ScrollView: 'ScrollView' },
    '@tanstack/react-query': { useQuery: () => ({ data, isError: false }) },
    '@getpaseo/plugin/client': { useRpc: () => async () => data, useTranslation: () => ({ locale: 'en', t }) },
    '../shared/bridge': { bridgeCards },
    './council-rows': councilRows,
    './bridge-rows': bridgeRows,
    './messages': { messages },
  };
  const exports = {} as { BridgePanel: (props: object) => unknown };
  compileFunction(outputText, ['exports', 'require'], { filename })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected import: ${name}`);
    return modules[name];
  });
  const theme = { colors: { foreground: '#fff', foregroundMuted: '#888', border: '#333', accent: '#08f', statusWarning: '#d98a00', statusSuccess: '#2a9' } };
  return { tree: exports.BridgePanel({ theme, workspaceId: 'one', all: false }), t };
}

test('the bridge panel renders the unknown waiting state on the row, in the detail view and in the source line, with its detail', async () => {
  const detail = 'status failed';
  const card = {
    projectKey: 'k', workflow: 'dev', slug: 'w', title: 'W', stage: 'build', stalled: false, dispatched: false, idleOfficer: false,
    waitingUnknown: { cause: 'notListed', detail }, undelivered: 0, steps: [], notices: [], missing: {},
  } as unknown as BridgeCard;
  const data = {
    state: 'found', cards: [card], unclassified: [], unreadableCards: [], unrootedNotices: [], idleOfficers: [], orphanNotices: [], unreadable: 0,
    quietMinutes: 30, missing: { waiting: { cause: 'notWritten' } }, numbers: { stalled: 0, undelivered: 0, idleFirstOfficers: 0, deliveredToday: 0 },
    oldWatches: { before: '2026-12-09', count: 0, rows: [] },
  };
  const expected = (cause: string, extra?: string) => (t: (key: string, args?: Record<string, unknown>) => string) =>
    t('bridgeWaitingMissing', { why: [t('bridgeWaitingWhy_' + cause), extra].filter(Boolean).join(' · ') });

  const list = await renderBridge(data, { open: { healthy: true } });
  assert.equal(textOf(find(list.tree, 'bridge-waiting-unknown-w')), expected('notListed', detail)(list.t));
  assert.equal(textOf(find(list.tree, 'bridge-source-waiting-unknown')), expected('notWritten')(list.t));

  const opened = await renderBridge(data, { selected: 'k/dev/w' });
  assert.equal(textOf(find(opened.tree, 'bridge-detail-waiting-unknown')), expected('notListed', detail)(opened.t));
});
