import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import type { PluginPaseoApi } from '@getpaseo/plugin/client';
import type { Halt } from '../client/work/halts.ts';
import * as rule from '../client/work/stop-press.ts';
import { sayIn } from '../client/work/words.ts';
import { holdFor } from '../shared/answer.ts';
import { compiled, textReader } from './compiled.ts';

const cwd = '/work/receipts';
const row: Halt = {
  id: 'agent-1',
  workspaceId: 'w',
  since: new Date(0).toISOString(),
  name: 'Receipts',
  why: 'permission',
};
const read = textReader(['children', 'word']);

async function card(request: object, expanded = false) {
  const agent = {
    id: row.id,
    status: 'idle',
    cwd,
    updatedAt: row.since,
    pendingPermissions: [{ id: 'r1', kind: 'tool', provider: 'claude', ...request }],
  };
  const { stopActions } = compiled('stop-actions.tsx', {
    react: { createContext: () => ({}) },
    './stop-press.ts': rule,
    '../../shared/answer.ts': { holdFor },
  }) as typeof import('../client/work/stop-actions.tsx');
  const actions = stopActions(
    {
      agents: { ref: () => ({ refresh: async () => ({ agent, project: null }), subscribe: () => () => {} }) },
    } as unknown as PluginPaseoApi,
    'host-1',
  );
  await actions.read(row);
  actions.toggle(row, 'waiting');
  await new Promise(resolve => setImmediate(resolve));
  const first = actions.card(row.id)?.entries[0];
  if (expanded && first) actions.whole(row.id, first);

  const pass = ({ children }: { children?: unknown }) => children;
  const { useStopPanel: renderPanel } = compiled('stop-panel.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { Platform: { OS: 'web' }, View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: () => null },
    './acts.tsx': { IconButton: 'IconButton', waitAction: {} },
    './model.ts': { dayTime: () => '' },
    './parts.tsx': {
      Words: pass,
      Press: pass,
      isDark: () => true,
      useScreen: () => ({ say: sayIn(false), colors: {}, width: 390, work: { at: row.since } }),
    },
    './stop-actions.tsx': { useStopCard: () => actions },
    './stop-press.ts': rule,
  }) as typeof import('../client/work/stop-panel.tsx');
  const panel = renderPanel(row, 'waiting', () => {});
  return read([panel?.act, panel?.detail]).join('\n');
}

const mayAllow = (text: string) => text.includes('Allow once');

test('a request to delete a path is never offered for approval without naming the tool', async () => {
  const text = await card({ name: 'mcp__box__delete_path', input: { path: '/work/ledger.csv' } });
  assert.ok(!mayAllow(text) || text.includes('delete_path'), text);
});

test('a command for another machine names its tool and is not said to run in the local folder', async () => {
  const text = await card({ name: 'mcp__box__remote_run', input: { command: 'systemctl restart billing' } });
  assert.ok(!mayAllow(text) || text.includes('remote_run'), text);
  assert.ok(!text.includes(`Runs in ${cwd}`), text);
});

test('a request to read a file says that it reads', async () => {
  const text = await card({
    name: 'Read',
    input: { file_path: '/etc/hosts' },
    detail: { type: 'read', filePath: '/etc/hosts' },
  });
  assert.ok(!mayAllow(text) || /read/i.test(text), text);
});

test('control: a shell command and a file edit still read as they do today', async () => {
  const shell = await card({ name: 'Bash', input: { command: 'pwd' }, detail: { type: 'shell', command: 'pwd', cwd } });
  assert.ok(mayAllow(shell) && shell.includes(`Runs in ${cwd}`) && shell.includes('pwd'), shell);
  const edit = await card({
    name: 'Edit',
    detail: { type: 'edit', filePath: '/work/a.txt', oldString: 'Open', newString: 'Closed' },
  });
  assert.ok(mayAllow(edit) && edit.includes('/work/a.txt') && edit.includes('−Open') && edit.includes('+Closed'), edit);
});

test('MCP requests keep the full tool name even when their details resemble shell or file details', async () => {
  const shellName = 'mcp__workspace__run_command';
  const shell = await card({
    name: shellName,
    detail: { type: 'shell', command: 'pwd', cwd },
    input: { command: 'pwd', cwd },
  });
  assert.ok(shell.includes(shellName));
  assert.ok(!shell.includes(`Runs in ${cwd}`));

  const fileName = 'mcp__workspace__update_record';
  const file = await card({
    name: fileName,
    detail: { type: 'edit', filePath: '/work/a.txt' },
    input: { path: '/work/a.txt' },
  });
  assert.ok(file.includes(fileName));
});

test('Codex permission envelopes keep their shell and patch previews', async () => {
  const shell = await card({
    provider: 'codex',
    name: 'CodexBash',
    input: { command: 'pwd', cwd },
    detail: { type: 'shell', command: 'pwd', cwd },
  });
  assert.ok(mayAllow(shell) && shell.includes(`Runs in ${cwd}`) && shell.includes('pwd'), shell);
  const patch = await card({
    provider: 'codex',
    name: 'CodexFileChange',
    detail: { type: 'edit', filePath: '/work/a.txt', unifiedDiff: '@@ -1 +1 @@\n-Open\n+Closed' },
  });
  assert.ok(
    mayAllow(patch) && patch.includes('/work/a.txt') && patch.includes('−Open') && patch.includes('+Closed'),
    patch,
  );
});

test('a Claude write still shows its file and new contents', async () => {
  const text = await card({
    name: 'Write',
    input: { file_path: '/work/a.txt', content: 'Closed' },
    detail: { type: 'write', filePath: '/work/a.txt', content: 'Closed' },
  });
  assert.ok(mayAllow(text) && text.includes('/work/a.txt') && text.includes('+Closed'), text);
});

const fileChange = {
  provider: 'codex',
  name: 'CodexFileChange',
  detail: {
    type: 'edit',
    filePath: 'a.txt',
    unifiedDiff: ['@@ -0,0 +1,16 @@', ...Array.from({ length: 16 }, (_, i) => '+line ' + i)].join('\n'),
  },
};
const otherTool = {
  name: 'mcp__workspace__update_record',
  input: { rows: Array.from({ length: 16 }, (_, i) => 'line ' + i) },
};
for (const tool of [fileChange, otherTool]) {
  test(`${tool.name} offers approval only after expanding long text`, async () => {
    const short = await card(tool);
    assert.ok(!mayAllow(short));
    assert.ok(!short.includes('line 15'));
    const full = await card(tool, true);
    assert.ok(mayAllow(full));
    assert.ok(full.includes('line 15'));
  });
}
