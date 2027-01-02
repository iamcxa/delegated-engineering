import assert from 'node:assert/strict';
import test from 'node:test';
import { environmentManager, QueryObserver } from '@tanstack/react-query';
import { createReadingCache, hostReading, readFarInventory, unreadReading } from '../client/reading-state.ts';

const noReading = {
  data: undefined, dataUpdatedAt: 0, errorUpdatedAt: 0,
  isError: false, isFetching: false, isFetchedAfterMount: false,
};

test('a host that is off at start is unreachable even while its app connection is trying', () => {
  for (const status of ['idle', 'offline', 'connecting'] as const) {
    const result = hostReading(status, noReading);
    assert.equal(result.unavailable, true);
    assert.equal(result.pending, false);
    assert.deepEqual(unreadReading({ ...result, machine: 'Other machine', remote: true }), ['Other machine']);
  }
  assert.equal(hostReading('online', noReading).pending, false);
  assert.equal(hostReading('online', { ...noReading, isFetching: true }).pending, true);
});

test('an unreachable host stays unreachable during a retry until a fresh reply', () => {
  const retry = { ...noReading, isFetching: true };
  for (const result of [
    hostReading('connecting', retry, 100),
    hostReading('online', retry, 100),
    hostReading('online', { ...retry, errorUpdatedAt: 100 }),
  ]) {
    assert.equal(result.unavailable, true);
    assert.equal(result.pending, false);
  }
  const fresh = { ...noReading, data: [], dataUpdatedAt: 120, errorUpdatedAt: 100, isFetchedAfterMount: true };
  assert.deepEqual(hostReading('online', fresh, 100).current, []);
  assert.equal(hostReading('online', fresh, 100).unavailable, false);
});

test('a failed selected-machine read still blocks empty messages, even when it has a kept reading', () => {
  const failed = { ...noReading, isError: true, errorUpdatedAt: 100 };
  for (const query of [failed, { ...failed, data: { unread: [] }, dataUpdatedAt: 50 }]) {
    const reading = hostReading('online', query);
    const unread = unreadReading({ ...reading, machine: 'Selected machine', remote: false });
    assert.deepEqual(unread, ['Selected machine']);
    assert.equal(reading.current, undefined);
  }
});

test('only a far host with a kept reading skips the unread notice; a partial current reply keeps it', async () => {
  const kept = { ...noReading, dataUpdatedAt: 100, data: { unread: [] }, isFetchedAfterMount: true };
  const machine = { machine: 'Far machine', remote: true };
  assert.deepEqual(unreadReading({ ...hostReading('offline', kept), ...machine }), []);
  const client = {
    workspaces: { list: async () => ({ entries: [{ id: 'workspace', name: 'Fixture', projectId: null, status: 'done' }] }) },
    agents: { list: async () => { throw new Error('Agent list unavailable'); } },
  } as unknown as Parameters<typeof readFarInventory>[1];
  const data = await readFarInventory({ ...machine, serverId: 'far' }, client);
  assert.equal(data.workspaces[0].stateIncomplete, true);
  const partial = { ...kept, data };
  assert.deepEqual(unreadReading({ ...hostReading('online', partial), ...machine }), ['Far machine的代理']);
});

test('a last reading outlives five and a half minutes off screen, but a returning host needs a fresh response', t => {
  const wasServer = environmentManager.isServer();
  environmentManager.setIsServer(() => false);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cache = createReadingCache();
  t.after(() => { cache.clear(); environmentManager.setIsServer(() => wasServer); });

  const queryKey = ['inventory', 'remote-fixture', 'far'];
  const observer = new QueryObserver(cache, { queryKey, enabled: false });
  const unmount = observer.subscribe(() => {});
  const oldRows = ['Old workspace'];
  cache.setQueryData(queryKey, oldRows, { updatedAt: 100 });
  unmount();
  t.mock.timers.tick(330_000);

  // A new observer has no connection history. It must treat even an online host's cached data as old.
  const returned = new QueryObserver(cache, { queryKey, enabled: false });
  const stop = returned.subscribe(() => {});
  t.after(stop);
  const cached = returned.getCurrentResult();
  assert.deepEqual(hostReading('offline', cached), {
    current: undefined, old: oldRows, readAt: 100, pending: false, unavailable: true,
  });
  assert.deepEqual(hostReading('connecting', cached), {
    current: undefined, old: oldRows, readAt: 100, pending: false, unavailable: true,
  });
  assert.deepEqual(hostReading('online', { ...cached, isFetching: true }), {
    current: undefined, old: oldRows, readAt: 100, pending: true, unavailable: false,
  });
  cache.setQueryData(queryKey, ['Fresh workspace'], { updatedAt: 300 });
  const fresh = returned.getCurrentResult();
  assert.deepEqual(hostReading('online', fresh, 200).current, ['Fresh workspace']);
  assert.equal(hostReading('online', fresh, 300).current, undefined);
});
