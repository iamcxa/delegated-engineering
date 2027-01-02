import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { PluginPaseoApi } from '@getpaseo/plugin/client';
import type { Halt } from '../client/work/halts.ts';
import * as rule from '../client/work/stop-press.ts';
import { holdFor } from '../shared/answer.ts';
import { compiled } from './compiled.ts';

type Handle = ReturnType<PluginPaseoApi['agents']['ref']>;
type Agent = NonNullable<Awaited<ReturnType<Handle['refresh']>>>['agent'];
type Request = Agent['pendingPermissions'][number];
const why = 'permission';
const cwd = '/work/receipts';
const request = {
  id: 'shell-1',
  kind: 'tool',
  provider: 'claude',
  name: 'Bash',
  description: 'Print the receipt',
  detail: { type: 'shell', command: 'cat receipt.txt', cwd },
} satisfies Request;
const long: Request = {
  ...request,
  detail: { ...request.detail, command: Array.from({ length: 18 }, () => 'pwd').join('\n') },
};
const file: Request = {
  id: 'file-2',
  kind: 'tool',
  provider: 'claude',
  name: 'Edit',
  detail: { type: 'edit', filePath: '/work/receipts/status.txt', oldString: 'Open', newString: 'Closed' },
};
const question: Request = { ...request, kind: 'question' };
const plan: Request = { ...request, kind: 'plan' };
const custom: Request = { ...request, actions: [{ id: 'yes', label: 'Approve', behavior: 'allow' }] };
const ended = { status: 'error', lastError: 'A provider failed\nFull error detail' } as const;

const { stopActions } = compiled('stop-actions.tsx', {
  react: { createContext: () => ({}) },
  './stop-press.ts': rule,
  '../../shared/answer.ts': { holdFor },
}) as typeof import('../client/work/stop-actions.tsx');

function setup(t: TestContext, requests: Request[], error = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10_000 });
  const row: Halt = {
    id: 'agent-1',
    workspaceId: 'space-1',
    since: new Date(0).toISOString(),
    name: 'Receipts',
    why: error ? 'error' : why,
  };
  let live: Agent | null = {
    id: row.id,
    status: 'idle',
    cwd,
    updatedAt: row.since,
    pendingPermissions: requests,
    ...(error && ended),
  } as Agent;
  let reading: Promise<unknown> | undefined;
  let sending: Promise<unknown> | undefined;
  const calls: unknown[] = [];
  const observers = new Set<Parameters<Handle['subscribe']>[0]>();
  const ref = {
    subscribe(listener: Parameters<Handle['subscribe']>[0]) {
      observers.add(listener);
      return () => observers.delete(listener);
    },
    async refresh() {
      if (reading) await reading;
      return live && { agent: live, project: null };
    },
    async respondToPermission(payload: unknown) {
      calls.push(payload);
      await sending;
    },
    async send(text: string) {
      calls.push(text);
    },
  };
  const actions = stopActions({ agents: { ref: () => ref } } as unknown as PluginPaseoApi, 'host-1');
  const entry = (index = 0) => {
    const found = actions.card(row.id)?.entries[index];
    assert.ok(found);
    return found;
  };
  const tick = async (elapsed: number) => {
    t.mock.timers.tick(elapsed);
    await setImmediate();
  };
  return {
    row,
    actions,
    calls,
    entry,
    tick,
    blockSend: (until: Promise<unknown>) => {
      sending = until;
    },
    blockRead: (until: Promise<unknown>) => {
      reading = until;
    },
    replace: (requests: Request[]) => {
      if (live) live = { ...live, pendingPermissions: requests };
    },
    update: (changes: Partial<Agent>) => {
      if (live) live = { ...live, ...changes };
    },
    publish: () => {
      if (live) for (const listener of observers) listener({ kind: 'upsert', agent: live });
    },
    unreadable: () => {
      live = null;
    },
    start: (action: rule.StopAction, index = 0) => actions.start(row.id, entry(index), action),
    open: async () => {
      await actions.read(row);
      actions.toggle(row, 'waiting');
      await tick(rule.pressGap);
    },
  };
}

const answer = (id: string, behavior: 'allow' | 'deny') => ({ requestId: id, response: { behavior } });
const changed: Request = { ...request, detail: { ...request.detail, command: 'cat posted.txt' } };

const cases = [
  { title: 'short shell allow', requests: [request], payload: answer(request.id, 'allow') },
  { title: 'short shell refuse', requests: [request], action: 'deny', payload: answer(request.id, 'deny') },
  { title: 'long shell with lines hidden', requests: [long] },
  { title: 'long shell after expanding all lines', requests: [long], whole: true, payload: answer(long.id, 'allow') },
  { title: 'long shell refuse with lines hidden', requests: [long], action: 'deny', payload: answer(long.id, 'deny') },
  { title: 'file edit', requests: [file], payload: answer(file.id, 'allow') },
  { title: 'question', requests: [question] },
  { title: 'plan', requests: [plan] },
  { title: 'tool with custom actions', requests: [custom] },
  { title: 'second request alone', requests: [request, file], index: 1, payload: answer(file.id, 'allow') },
  { title: 'stopped with an error', requests: [], error: true, action: 'retry', payload: '請再試一次。' },
  { title: 'already answered before pressing', replacement: [], phase: 'gone' },
  { title: 'same ID changes before pressing', replacement: [changed], phase: 'changed' },
  { title: 'same ID changes during countdown', during: [changed], phase: 'changed' },
  { title: 'different ID with the same content', during: [{ ...request, id: 'another' }], phase: 'gone' },
  { title: 'request goes away during countdown', during: [], phase: 'gone' },
  { title: 'agent becomes unreadable', unread: true },
  { title: 'double press', twice: true, payload: answer(request.id, 'allow') },
  { title: 'pane closes during countdown', close: true },
  { title: 'press is taken back during countdown', undo: true },
] satisfies {
  title: string;
  requests?: Request[];
  index?: number;
  action?: rule.StopAction;
  whole?: boolean;
  error?: boolean;
  replacement?: Request[];
  during?: Request[];
  phase?: string;
  unread?: boolean;
  twice?: boolean;
  close?: boolean;
  undo?: boolean;
  payload?: unknown;
}[];

for (const spec of cases) {
  test(spec.title, async t => {
    const pane = setup(t, spec.requests ?? [request], spec.error);
    await pane.open();
    const { actions, row } = pane;
    if (spec.whole) {
      actions.whole(row.id, pane.entry());
      await pane.tick(rule.pressGap);
    }
    if (spec.replacement) pane.replace(spec.replacement);
    const first = pane.entry(spec.index);
    pane.start(spec.action ?? 'allow', spec.index);
    if (spec.twice) {
      actions.start(row.id, first, 'allow');
      actions.undo(row.id, pane.entry());
    }
    if (spec.during) pane.replace(spec.during);
    if (spec.close) actions.close();
    if (spec.unread) pane.unreadable();
    await pane.tick(holdFor - 1);
    assert.deepEqual(pane.calls, []);
    if (spec.undo) actions.undo(row.id, pane.entry());
    await pane.tick(1);
    assert.deepEqual(pane.calls, spec.payload ? [spec.payload] : []);
    if (spec.phase) assert.equal(pane.entry().phase, spec.phase);
    if (spec.unread) assert.deepEqual(actions.card(row.id), { entries: [], unread: true });
  });
}

test('an agent the session cannot read supplies no request text or send', async t => {
  const pane = setup(t, [request]);
  pane.unreadable();
  await pane.open();
  assert.deepEqual(pane.actions.card(pane.row.id), { entries: [], unread: true });
  assert.deepEqual(pane.calls, []);
});

test('closing also stops a send waiting on the final read', async t => {
  const pane = setup(t, [request]);
  await pane.open();
  let finish = () => {};
  const wait = new Promise<void>(resolve => {
    finish = resolve;
  });
  pane.blockRead(wait);
  pane.start('allow');
  await pane.tick(holdFor);
  pane.actions.close();
  finish();
  await pane.tick(1);
  assert.deepEqual(pane.calls, []);
});

test('the two cards share one countdown and one send', async t => {
  const pane = setup(t, [request, file]);
  await pane.open();
  pane.start('allow');
  const first = pane.entry();
  pane.actions.toggle(pane.row, 'progress');
  assert.equal(pane.actions.open()?.surface, 'progress');
  assert.equal(pane.entry(), first);
  await pane.tick(holdFor);
  assert.deepEqual(pane.calls, [answer(request.id, 'allow')]);
  assert.equal(pane.entry(1).phase, 'ready');
});

test('renders the request location, changed file lines and invisible characters', async t => {
  const pane = setup(t, [long, file]);
  await pane.open();
  assert.equal(rule.hiddenLines(pane.entry().text), 6);
  assert.equal(pane.entry().text.path, cwd);
  assert.deepEqual(pane.entry(1).text.text.split('\n'), ['-Open', '+Closed']);
  assert.equal(rule.visibleMarks('first\t\u202e\u200b\nlast'), 'first⇥[U+202E][U+200B]\nlast');
});

test('a request seen to disappear stays canceled if the host reuses its ID', async t => {
  const pane = setup(t, [request]);
  await pane.open();
  pane.start('allow');
  pane.replace([]);
  await pane.actions.read(pane.row);
  assert.equal(pane.entry().phase, 'gone');
  pane.replace([request]);
  await pane.tick(holdFor);
  assert.deepEqual(pane.calls, []);
});

for (const action of ['allow', 'deny', 'retry'] as const) {
  test(`the open card keeps the sent ${action} receipt until the stop leaves`, async t => {
    const retry = action === 'retry';
    const pane = setup(t, retry ? [] : [request], retry);
    await pane.open();
    pane.start(action);
    await pane.tick(holdFor);
    pane.update({ pendingPermissions: [], status: 'running' });
    await pane.actions.read(pane.row);
    assert.deepEqual(
      pane.actions.card(pane.row.id)?.entries.map(entry => entry.phase),
      ['sent'],
    );
    pane.actions.depart(pane.row);
    assert.equal(pane.actions.open(), undefined);
    assert.equal(pane.actions.card(pane.row.id), undefined);
    assert.deepEqual(pane.calls, [retry ? rule.retryText : answer(request.id, action)]);
  });
}

test('retry followed immediately by the same error opens a fresh, ready error', async t => {
  const pane = setup(t, [], true);
  await pane.open();
  const previous = pane.entry().text;
  pane.start('retry');
  await pane.tick(holdFor);
  const updatedAt = new Date(Date.now()).toISOString();
  pane.update({ ...ended, updatedAt });
  pane.publish();
  assert.equal(pane.entry().phase, 'ready');
  assert.equal(pane.entry().text.text, previous.text);
  assert.notEqual(pane.entry().text.mark, previous.mark);
  assert.equal(pane.entry().text.at, updatedAt);
  assert.equal(pane.entry().previous, undefined);
  assert.deepEqual(pane.calls, [rule.retryText]);
});

test('Claude Bash labels stay out of the command while execution options remain', async t => {
  const input = {
    command: request.detail.command,
    workdir: cwd,
    description: 'Read the receipt',
    timeout: 2000,
    run_in_background: false,
    dangerouslyDisableSandbox: false,
    otherOption: 'keep',
  };
  const pane = setup(t, [{ ...request, input }]);
  await pane.open();
  const [command, options] = pane.entry().text.text.split('\n\n');
  assert.equal(command, request.detail.command);
  assert.deepEqual(JSON.parse(options), {
    timeout: 2000,
    run_in_background: false,
    dangerouslyDisableSandbox: false,
    otherOption: 'keep',
  });
});

test('when the stop leaves before the send call resolves, let the installed went-on row stand alone', async t => {
  const pane = setup(t, [request]);
  await pane.open();
  pane.start('allow');
  let finish = () => {};
  pane.blockSend(
    new Promise<void>(resolve => {
      finish = resolve;
    }),
  );
  await pane.tick(holdFor);
  pane.actions.depart(pane.row);
  assert.equal(pane.entry().phase, 'checking');
  finish();
  await pane.tick(1);
  assert.equal(pane.actions.open(), undefined);
  assert.equal(pane.actions.holds(pane.row.id), false);
  assert.deepEqual(pane.calls, [answer(request.id, 'allow')]);
});

function codexPatch(unifiedDiff: string): Request {
  return {
    id: 'patch-1',
    kind: 'tool',
    provider: 'codex',
    name: 'CodexFileChange',
    title: 'Apply file changes: a.txt',
    detail: { type: 'edit', filePath: 'a.txt', unifiedDiff },
  };
}

test('a Codex approval lists two complete paths and puts the new file under its own heading', async t => {
  const patch = [
    'diff --git a/a.txt b/a.txt',
    '--- a/a.txt',
    '+++ b/a.txt',
    '@@ -1 +1 @@',
    '-Old',
    '+Edited',
    '',
    'diff --git a/b.txt b/b.txt',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/b.txt',
    '@@ -0,0 +1 @@',
    '+New',
  ].join('\n');
  const pane = setup(t, [codexPatch(patch)]);
  await pane.open();
  const { files, text } = pane.entry().text;
  assert.deepEqual(files, [`${cwd}/a.txt`, `${cwd}/b.txt`]);
  assert.deepEqual(text.split('\n'), [
    `  ${cwd}/a.txt`,
    '-Old',
    '+Edited',
    '',
    `  ${cwd}/b.txt`,
    'new file mode 100644',
    '+New',
  ]);
});

test('content resembling patch headers survives, along with rename targets and mode changes', async t => {
  const patch = [
    'diff --git a/a.txt b/new name.txt',
    'old mode 100644',
    'new mode 100755',
    'rename from a.txt',
    'rename to new name.txt',
    '--- a/a.txt',
    '+++ b/new name.txt',
    '@@ -1 +1 @@',
    '--- x',
    '+++ x',
  ].join('\n');
  const pane = setup(t, [codexPatch(patch)]);
  await pane.open();
  const { files, text } = pane.entry().text;
  assert.deepEqual(files, [`${cwd}/a.txt`, `${cwd}/new name.txt`]);
  assert.deepEqual(text.split('\n'), [
    `  ${cwd}/a.txt`,
    `  ${cwd}/new name.txt`,
    'old mode 100644',
    'new mode 100755',
    'rename from a.txt',
    'rename to new name.txt',
    '--- x',
    '+++ x',
  ]);
});

test('an unparseable Codex patch is kept verbatim without colouring its headers', async t => {
  const patch = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n--- x\n+++ x\n ';
  const pane = setup(t, [codexPatch(patch)]);
  await pane.open();
  const view = pane.entry().text;
  assert.equal(view.text, patch);
  assert.equal(view.diff, undefined);
});

for (const action of ['allow', 'retry'] as const) {
  test(`take back ignores a second press on ${action} until the guard expires`, async t => {
    const isRetry = action === 'retry';
    const pane = setup(t, isRetry ? [] : [request], isRetry);
    await pane.open();
    pane.start(action);
    await pane.tick(rule.pressGap - 1);
    pane.actions.undo(pane.row.id, pane.entry());
    assert.equal(pane.entry().phase, 'holding');
    await pane.tick(1);
    pane.actions.undo(pane.row.id, pane.entry());
    assert.equal(pane.entry().phase, 'ready');
    await pane.tick(holdFor);
    assert.deepEqual(pane.calls, []);
  });
}
