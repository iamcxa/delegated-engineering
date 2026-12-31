import assert from 'node:assert/strict';
import test from 'node:test';
import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import { readMachine } from '../index.server.ts';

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
