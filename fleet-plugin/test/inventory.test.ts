import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import contribute, { readMachine } from '../index.server.ts';
import { inventory, longestWaitFirst, machines, type Row } from '../shared/inventory.ts';

const at = '2025-01-01T00:00:00Z';
const parent = { id: 'parent', workspaceId: 'sample', status: 'idle', updatedAt: at, title: null };
const worker = {
  id: 'worker', workspaceId: 'sample', status: 'idle', updatedAt: at,
  labels: { 'paseo.parent-agent-id': parent.id }, pendingPermissions: [{ id: 'request' }], title: null,
};
const machine = { serverId: 'remote', machine: 'Fixture', remote: true };
const workspace = { id: 'sample', name: 'Sample', status: 'done', statusEnteredAt: '2025-01-01T01:00:00Z', projectId: null };

function api(first: unknown, later?: unknown, status = 'done') {
  return {
    workspaces: { list: async () => ({ entries: [{ ...workspace, status }] }) },
    agents: { list: async ({ page }: { page: { cursor?: string } }) => page.cursor
      ? { entries: [{ agent: later }], pageInfo: { hasMore: false } }
      : { entries: [{ agent: first }], pageInfo: { hasMore: Boolean(later), nextCursor: later ? 'next' : null } } },
  } as unknown as PluginHandlerContext['paseo'];
}

test('the oldest known wait comes first, with unknown ages last', () => {
  const question = (workspaceId: string, since: string | null): Row => ({
    ...machine, workspaceId, workspace: workspaceId, project: null, title: null, since, target: { kind: 'progress' },
  });
  const rows = [question('missing', null), question('newer', '2025-01-02T00:00:00Z'),
    question('older', at), question('invalid', 'invalid')];
  assert.deepEqual(longestWaitFirst(rows).map(row => row.workspaceId), ['older', 'newer', 'missing', 'invalid']);
});

test('a worker with a live parent on the next page waits thirteen minutes, even in an idle workspace', async () => {
  const host = api(worker, parent);
  const start = Date.parse(at);
  assert.deepEqual((await readMachine(host, machine, start + 13 * 60_000 - 1)).rows, []);
  const { rows } = await readMachine(host, machine, start + 13 * 60_000);
  assert.deepEqual(rows[0].target, { kind: 'permission', agentId: worker.id });
  assert.equal(rows[0].since, at);
});

test('missing, closed and archived parents leave the worker permission to the user immediately', async () => {
  for (const unavailable of [undefined, { ...parent, status: 'closed' }, { ...parent, archivedAt: at }]) {
    const { rows } = await readMachine(api(worker, unavailable), machine, Date.parse(at));
    assert.deepEqual(rows[0].target, { kind: 'permission', agentId: worker.id });
  }
});

test('an unarchived closed worker error shows its first line until the error clears', async () => {
  const errored = { ...worker, status: 'closed', pendingPermissions: [], lastError: '  Fixture failed  \r\nMore details' };
  const { rows } = await readMachine(api(errored), machine);
  assert.deepEqual(rows[0].target, { kind: 'stuck', reason: '代理停在錯誤：Fixture failed' });
  assert.equal(rows[0].since, at);
  assert.deepEqual((await readMachine(api({ ...errored, archivedAt: at }), machine)).rows, []);
  assert.deepEqual((await readMachine(api({ ...errored, lastError: null }), machine)).rows, []);
  assert.equal((await readMachine(api({ ...worker, lastError: 'Fixture failed' }), machine)).rows[0].target.kind, 'permission');
});

test('a stuck row uses the same agent error time before and after the workspace loses failed status', async () => {
  const agent = { ...parent, status: 'error', lastError: 'Fixture failed' };
  const before = await readMachine(api(agent, undefined, 'failed'), machine);
  const after = await readMachine(api(agent), machine);
  assert.deepEqual(before.rows[0].target, { kind: 'stuck', reason: '代理停在錯誤：Fixture failed' });
  assert.deepEqual(after.rows[0].target, { kind: 'stuck', reason: '代理停在錯誤：Fixture failed' });
  assert.equal(before.rows[0].since, at);
  assert.equal(after.rows[0].since, at);
  assert.equal(before.workspaces[0].state, 'stuck');
  assert.equal(after.workspaces[0].state, 'stuck');
});

test('a failed setup remains stuck even when Paseo reports the workspace as done', async () => {
  const host = { ...api(parent), workspaces: {
    list: async () => ({ entries: [{ ...workspace, setupStatus: 'failed' }] }),
  } } as unknown as PluginHandlerContext['paseo'];
  const { rows } = await readMachine(host, machine);
  assert.deepEqual(rows[0].target, { kind: 'stuck', reason: '工作區建立失敗' });
  assert.equal(rows[0].since, null);
  assert.equal((await readMachine(host, machine)).workspaces[0].state, 'stuck');
});

test('a workspace with failed status and unread agents stays stuck without a setup diagnosis', async () => {
  const host = { ...api(parent, undefined, 'failed'), agents: {
    list: async () => { throw new Error('Fixture agents unreadable'); },
  } } as unknown as PluginHandlerContext['paseo'];
  const { rows, workspaces, unread } = await readMachine(host, machine);
  assert.deepEqual(rows[0].target, { kind: 'stuck', reason: null });
  assert.equal(rows[0].since, null);
  assert.equal(workspaces[0].state, 'stuck');
  assert.equal(workspaces[0].stateIncomplete, true);
  assert.deepEqual(unread, ['Fixture的代理']);
});

test('a stuck row keeps its place without an age when no trustworthy error time is available', async () => {
  for (const updatedAt of ['invalid', '2025-01-02T00:00:00Z']) {
    const agent = { ...parent, updatedAt, lastError: 'Fixture failed' };
    const result = await readMachine(api(agent), machine, Date.parse(at));
    assert.equal(result.rows[0].target.kind, 'stuck');
    assert.equal(result.rows[0].since, null);
  }
});

test('an explicitly absent Git remote is different from unread repository data', async () => {
  const git = { ...workspace, projectKind: 'git' };
  const host = { ...api(parent), workspaces: { list: async () => ({ entries: [
    { ...git, gitRuntime: { remoteUrl: null } }, { ...git, id: 'unread' },
  ] }) } } as unknown as PluginHandlerContext['paseo'];
  const { workspaces } = await readMachine(host, machine);
  assert.deepEqual(workspaces.map(space => [space.repository, space.repositoryUnread]), [[null, false], [null, true]]);
});

test('a currently read remote machine supplies finished events with its machine name', async () => {
  const finished = { ...parent, attentionReason: 'finished', attentionTimestamp: at, requiresAttention: true };
  const { events } = await readMachine(api(finished), machine, Date.parse(at));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'finished');
  assert.equal(events[0].machine, machine.machine);
  assert.equal(events[0].serverId, machine.serverId);
});

test('remote inventory completes per machine using workspace and agent state without local events', async () => {
  const handlers = new Map<string, (input: unknown, context: unknown) => Promise<unknown>>();
  contribute({
    host: { id: 'local' },
    handle: (contract: { name: string }, handler: (input: unknown, context: unknown) => Promise<unknown>) => {
      handlers.set(contract.name, handler);
    },
  } as unknown as PluginServerContext);
  const disposed: string[] = [];
  const fast = {
    ...api(parent, undefined, 'running'), dispose: async () => { disposed.push('fast'); },
  };
  let releaseSlow!: (remote: typeof fast) => void;
  const slowRemote = new Promise<typeof fast>(resolve => { releaseSlow = resolve; });
  const paseo = { hosts: {
    list: async () => ({ hosts: [
      { serverId: 'slow', label: 'Slow fixture', status: 'online' },
      { serverId: 'fast', label: 'Fast fixture', status: 'online' },
      { serverId: 'offline', label: 'Offline fixture', status: 'offline' },
    ] }),
    client: (serverId: string) => serverId === 'fast' ? Promise.resolve(fast) : slowRemote,
  } };
  const context = { paseo };
  const directory = machines.output.parse(await handlers.get(machines.name)!({}, context));
  assert.deepEqual(directory.hosts.map(host => host.serverId), ['slow', 'fast']);
  assert.deepEqual(directory.unread, ['Offline fixture']);
  const read = (serverId: string) => handlers.get(inventory.name)!({ scope: 'connected', serverId }, context)
    .then(value => inventory.output.parse(value));
  let slowDone = false;
  const slow = read('slow').then(value => { slowDone = true; return value; });
  try {
    const result = await read('fast');
    assert.equal(slowDone, false);
    assert.equal(result.workspaces[0].serverId, 'fast');
    assert.equal(result.workspaces[0].state, 'running');
    assert.equal(result.workspaces[0].stateIncomplete, false);
    assert.deepEqual(result.events, []);
    assert.equal(result.progressUnread, false);
    assert.deepEqual(disposed, ['fast']);
  } finally {
    releaseSlow({ ...api(worker), dispose: async () => { disposed.push('slow'); } });
    await slow;
  }
  const result = await slow;
  assert.equal(result.workspaces[0].state, 'waiting');
  assert.equal(result.rows[0].target.kind, 'permission');
  assert.equal(result.progressUnread, false);
  assert.deepEqual(disposed, ['fast', 'slow']);
});

test('the inventory RPC renders a synthetic waiting workspace without calling GitHub', async t => {
  const home = await mkdtemp(join(tmpdir(), 'fleet-inventory-'));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const folder = join(home, '.local', 'state', 'paseo-progress', 'sample');
  await mkdir(folder, { recursive: true });
  const ts = new Date(Date.now() - 1000).toISOString();
  await writeFile(join(folder, 'progress.jsonl'), JSON.stringify({
    type: 'question.ask', ws: 'sample', ts, id: 'Q1', title: 'Pick a sample',
  }) + '\n');
  const handlers = new Map<string, (input: unknown, context: unknown) => Promise<unknown>>();
  contribute({
    host: { id: 'local' },
    handle: (contract: { name: string }, handler: (input: unknown, context: unknown) => Promise<unknown>) => {
      handlers.set(contract.name, handler);
    },
  } as unknown as PluginServerContext);
  const paseo = {
    workspaces: { list: async () => ({ entries: [{
      id: 'sample', name: 'Sample', projectId: 'project', projectDisplayName: 'Fixture',
      projectKind: 'git', status: 'done', gitRuntime: { remoteUrl: 'git@github.com:example/sample.git' },
    }] }) },
    agents: { list: async () => ({ entries: [] }) },
    hosts: { list: async () => ({ hosts: [{ label: 'Offline fixture', status: 'offline' }] }) },
  };
  const response = inventory.output.parse(await handlers.get(inventory.name)!({}, { paseo }));
  assert.equal(response.rows[0].target.kind, 'progress');
  assert.equal(response.events[0].kind, 'ask');
  assert.equal(response.events[0].serverId, 'local');
  assert.equal(response.events[0].workspaceId, 'sample');
  assert.equal(response.workspaces[0].repository, 'example/sample');
  assert.deepEqual(response.unread, ['Offline fixture']);

  let releaseHosts!: (value: Awaited<ReturnType<typeof paseo.hosts.list>>) => void;
  let connectedDone = false;
  const delayed = {
    ...paseo, hosts: {
      list: () => new Promise<Awaited<ReturnType<typeof paseo.hosts.list>>>(resolve => { releaseHosts = resolve; }),
    },
  };
  const read = handlers.get(inventory.name)!;
  const connected = read({ scope: 'connected' }, { paseo: delayed }).then(result => {
    connectedDone = true;
    return inventory.output.parse(result);
  });
  try {
    const local = inventory.output.parse(await read({ scope: 'local' }, { paseo: delayed }));
    assert.equal(local.rows[0].workspaceId, 'sample');
    assert.equal(local.rows[0].remote, false);
    assert.deepEqual(local.unread, []);
    assert.equal(connectedDone, false);
  } finally {
    releaseHosts(await paseo.hosts.list());
  }
  const other = await connected;
  assert.deepEqual(other.rows, []);
  assert.deepEqual(other.unread, ['Offline fixture']);
});
