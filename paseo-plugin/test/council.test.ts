import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { councilRow } from '../client/council-rows.ts';
import { readCouncil } from '../server/council.ts';
import { councilCards } from '../shared/council.ts';

const card = (fields: Record<string, string>) =>
  '---\n' + Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join('\n') + '\n---\n\n## Question\n\nq\n';

async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'council-panel-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = join(root, 'docs/council/.spacedock-state');
  await mkdir(state, { recursive: true });
  await writeFile(join(root, 'docs/council/README.md'), '---\nstates: []\n---\n');
  await writeFile(join(state, 'README.md'), '---\ntitle: not a card\nstatus: done\nverdict: ruled\n---\n');
  await writeFile(join(state, 'old-ruled.md'), card({ title: 'Old question', status: 'done', verdict: 'ruled', choice: 'B',
    decided: '2026-12-07', asked_by: 'task alpha' }));
  await writeFile(join(state, 'new-his.md'), card({ title: 'New question', status: 'done', verdict: 'his', choice: 'A',
    decided: '2026-12-08', asked_by: 'review pr-3', applied_to: 'Progress Q109 # the question to him' }));
  await writeFile(join(state, 'open.md'), card({ title: 'Still deliberating', status: 'deliberate', verdict: '' }));
  await writeFile(join(state, 'broken.md'), 'no frontmatter here\n');
  await writeFile(join(root, 'docs/council/old-ruled.md'), card({ title: 'Stale copy beside the page', status: 'done', verdict: 'ruled' }));
  return root;
}

test('council cards: only finished ones, newest decision first, the state checkout before the page folder', async t => {
  const read = await readCouncil(await project(t));
  assert.ok(read);
  assert.deepEqual(read.cards.map(card => [card.slug, card.title, card.verdict, card.choice, card.decided, card.askedBy, card.appliedTo]), [
    ['new-his', 'New question', 'his', 'A', '2026-12-08', 'review pr-3', 'Progress Q109'],
    ['old-ruled', 'Old question', 'ruled', 'B', '2026-12-07', 'task alpha', undefined],
  ]);
  assert.equal(read.unreadable, 1);
});

test('a project without docs/council has no council', async t => {
  const root = await mkdtemp(join(tmpdir(), 'council-panel-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(await readCouncil(root), null);
});

test('a row says what the card records and says so when a field is missing', () => {
  const t = (key: string, args?: Record<string, string>) => key + (args ? ' ' + Object.values(args).join(' ') : '');
  assert.deepEqual(councilRow({ slug: 's', title: 'T', verdict: 'ruled', choice: 'A', decided: '2026-12-08', askedBy: 'task x', appliedTo: 'PR 3' }, t), {
    key: 's', date: '2026-12-08', askedBy: 'councilAskedBy task x', title: 'T', decision: 'councilRuled A', appliedTo: 'councilAppliedTo PR 3',
  });
  const bare = councilRow({ slug: 's', title: 'T', verdict: 'unavailable' }, t);
  assert.deepEqual([bare.date, bare.askedBy, bare.decision, bare.appliedTo],
    ['councilDateMissing', 'councilAskedByMissing', 'councilUnavailable councilChoiceMissing', 'councilAppliedMissing']);
  assert.equal(councilRow({ slug: 's', title: 'T', verdict: 'his', choice: 'C' }, t).decision, 'councilHis C');
});

test('the server reads the cards of the panel workspace project, and nothing for an unknown workspace', async t => {
  const root = await project(t);
  let handler: ((input: { workspaceId: string }, context: unknown) => Promise<unknown>) | undefined;
  contribute({ handle(contract: unknown, run: typeof handler) { if (contract === councilCards) handler = run; } } as unknown as PluginServerContext);
  assert.ok(handler);
  const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: 'ws-a1', projectRootPath: root }, { id: 'ws-a10', projectRootPath: '/nowhere' }] }) } } };
  const found = councilCards.output.parse(await handler({ workspaceId: 'ws-a1' }, context));
  assert.equal(found.state, 'found');
  assert.deepEqual(found.cards.map(card => card.slug), ['new-his', 'old-ruled']);
  assert.equal(councilCards.output.parse(await handler({ workspaceId: 'ws-zz' }, context)).state, 'no-workspace');
});

async function renderPanel(data: unknown, isError = false) {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { compileFunction } = await import('node:vm');
  const ts = (await import('typescript')).default;
  const jsxRuntime = await import('react/jsx-runtime');
  const file = fileURLToPath(new URL('../client/council.tsx', import.meta.url));
  const code = ts.transpileModule(await readFile(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    '@tanstack/react-query': { useQuery: () => ({ data, isError }) },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@getpaseo/plugin/client': { useRpc: () => () => data, useTranslation: () => ({ t: (key: string, args?: Record<string, unknown>) => key + (args ? ' ' + Object.values(args).join(' ') : '') }) },
    '../shared/council': { councilCards },
    './council-rows': { councilRow },
    './messages': { messages: {} },
  };
  const exports: Record<string, (props: unknown) => unknown> = {};
  compileFunction(code, ['exports', 'require'], { filename: file })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), 'Unexpected import ' + name);
    return modules[name];
  });
  const text = (node: unknown): string => Array.isArray(node) ? node.map(text).filter(Boolean).join(' ')
    : typeof node === 'string' || typeof node === 'number' ? String(node)
    : node && typeof node === 'object' && 'props' in node ? text((node as { props: { children?: unknown } }).props.children) : '';
  return text(exports.CouncilPanel({ theme: { colors: { foreground: '#000', foregroundMuted: '#666', border: '#ccc' } }, workspaceId: 'ws-a1' }));
}

test('the panel shows each card in a row and says when there is nothing to show', async () => {
  const shown = await renderPanel({ state: 'found', unreadable: 1, cards: [
    { slug: 'new-his', title: 'New question', verdict: 'his', choice: 'A', decided: '2026-12-08', askedBy: 'review pr-3', appliedTo: 'Progress Q109' },
  ] });
  for (const part of ['councilUnreadable 1', '2026-12-08', 'councilAskedBy review pr-3', 'New question', 'councilHis A', 'councilAppliedTo Progress Q109']) {
    assert.ok(shown.includes(part), part + ' in ' + shown);
  }
  assert.equal(await renderPanel({ state: 'found', unreadable: 0, cards: [] }), 'councilEmpty');
  assert.equal(await renderPanel({ state: 'not-adopted', unreadable: 0, cards: [] }), 'councilNotAdopted');
  assert.equal(await renderPanel(undefined), 'councilLoading');
  assert.equal(await renderPanel(undefined, true), 'councilError');
});

async function cards(t: TestContext, files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'council-panel-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
  const read = await readCouncil(root);
  assert.ok(read);
  return read.cards;
}

test('a field the card does not record stays unrecorded, never filled from another field or the file name', async t => {
  const [read, comment] = await cards(t, { 'docs/council/bare.md': card({ status: 'done', verdict: 'ruled', completed: '2026-12-08', asked_by: 'null', applied_to: '~' }), 'docs/council/comment.md': card({ status: 'done', verdict: 'ruled', title: 'C', asked_by: '# task unknown', applied_to: '# pending write-back' }) });
  assert.deepEqual(read, { slug: 'bare', verdict: 'ruled', title: undefined, decided: undefined, askedBy: undefined, choice: undefined, choiceText: undefined, appliedTo: undefined });
  assert.deepEqual([comment.slug, comment.askedBy, comment.appliedTo], ['comment', undefined, undefined]);
  const t2 = (key: string) => key;
  const row = councilRow(read, t2);
  assert.deepEqual([row.title, row.date, row.askedBy, row.decision, row.appliedTo],
    ['councilTitleMissing', 'councilDateMissing', 'councilAskedByMissing', 'councilRuled', 'councilAppliedMissing']);
  assert.equal(councilRow(read, (key, args) => key + (args ? ' ' + Object.values(args).join(' ') : '')).decision, 'councilRuled councilChoiceMissing');
});

test('quoted values read as the workflow reads them', async t => {
  const read = await cards(t, { 'docs/council/q.md': card({ title: '"A: quoted # title"', status: '"done"', verdict: "'ruled'", choice: 'A' }) });
  assert.deepEqual(read.map(card => [card.slug, card.title, card.verdict]), [['q', 'A: quoted # title', 'ruled']]);
});

test('the state checkout copy decides, even when it is not finished', async t => {
  const read = await cards(t, {
    'docs/council/.spacedock-state/stale.md': card({ title: 'Current', status: 'deliberate' }),
    'docs/council/stale.md': card({ title: 'Obsolete', status: 'done', verdict: 'ruled', choice: 'A' }),
  });
  assert.deepEqual(read, []);
});

test('decisions are ordered by the instant they record, whatever their offset', async t => {
  const read = await cards(t, {
    'docs/council/east.md': card({ title: 'East', status: 'done', verdict: 'ruled', decided: '2026-12-08T12:00:00+08:00' }),
    'docs/council/utc.md': card({ title: 'UTC', status: 'done', verdict: 'ruled', decided: '2026-12-08T05:30:00Z' }),
    'docs/council/undated.md': card({ title: 'Undated', status: 'done', verdict: 'ruled' }),
  });
  assert.deepEqual(read.map(card => card.slug), ['utc', 'east', 'undated']);
});

test('the decision shows what the chosen option says on its card', async t => {
  const question = (a: string) => '---\ntitle: What should we do with the file?\nstatus: done\nverdict: ruled\nchoice: A\n---\n\n## Question\n\n'
    + '```\n- A. a fenced decoy\n```\n\n- **A.** ' + a + '\n- B. Leave it\n\n## Ruling\n\n- A. not the question\n';
  const read = await cards(t, { 'docs/council/keep.md': question('Keep the existing file'), 'docs/council/drop.md': question('Delete the existing file') });
  const t2 = (key: string, args?: Record<string, string>) => key + (args ? ' ' + Object.values(args).join(' ') : '');
  assert.deepEqual(read.map(card => councilRow(card, t2).decision).sort(),
    ['councilRuled A — Delete the existing file', 'councilRuled A — Keep the existing file']);
});
