import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import contribute, { readMachine } from '../index.server.ts';
import { inventory } from '../shared/inventory.ts';

const at = '2025-01-01T00:00:00Z';
const parent = { id: 'parent', workspaceId: 'sample', status: 'idle', updatedAt: at };
const worker = {
  id: 'worker', workspaceId: 'sample', status: 'idle', updatedAt: at,
  labels: { 'paseo.parent-agent-id': parent.id }, pendingPermissions: [{ id: 'request' }],
};
const machine = { serverId: 'remote', machine: 'Fixture', remote: true };
const workspace = { id: 'sample', name: 'Sample', status: 'done', statusEnteredAt: '2025-01-01T01:00:00Z' };

function api(first: unknown, later?: unknown, status = 'done') {
  return {
    workspaces: { list: async () => ({ entries: [{ ...workspace, status }] }) },
    agents: { list: async ({ page }: { page: { cursor?: string } }) => page.cursor
      ? { entries: [{ agent: later }], pageInfo: { hasMore: false } }
      : { entries: [{ agent: first }], pageInfo: { hasMore: Boolean(later), nextCursor: later ? 'next' : null } } },
  } as unknown as PluginHandlerContext['paseo'];
}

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

test('an unarchived closed worker error keeps the idle workspace stuck until the error clears', async () => {
  const errored = { ...worker, status: 'closed', pendingPermissions: [], lastError: 'Fixture failed' };
  const { rows } = await readMachine(api(errored), machine);
  assert.deepEqual(rows[0].target, { kind: 'stuck' });
  assert.equal(rows[0].since, at);
  assert.deepEqual((await readMachine(api({ ...errored, archivedAt: at }), machine)).rows, []);
  assert.deepEqual((await readMachine(api({ ...errored, lastError: null }), machine)).rows, []);
  assert.equal((await readMachine(api({ ...worker, lastError: 'Fixture failed' }), machine)).rows[0].target.kind, 'permission');
});

test('a stuck row uses the same agent error time before and after the workspace loses failed status', async () => {
  const agent = { ...parent, status: 'error', lastError: 'Fixture failed' };
  const before = await readMachine(api(agent, undefined, 'failed'), machine);
  const after = await readMachine(api(agent), machine);
  assert.equal(before.rows[0].since, at);
  assert.equal(after.rows[0].since, at);
  assert.equal(before.workspaces[0].state, 'stuck');
  assert.equal(after.workspaces[0].state, 'stuck');
});

test('a stuck row keeps its place without an age when no trustworthy error time is available', async () => {
  const host = api(parent, undefined, 'failed');
  const { rows } = await readMachine(host, machine);
  assert.equal(rows[0].target.kind, 'stuck');
  assert.equal(rows[0].since, null);
  for (const updatedAt of ['invalid', '2025-01-02T00:00:00Z']) {
    const agent = { ...parent, updatedAt, lastError: 'Fixture failed' };
    const result = await readMachine(api(agent), machine, Date.parse(at));
    assert.equal(result.rows[0].target.kind, 'stuck');
    assert.equal(result.rows[0].since, null);
  }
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
