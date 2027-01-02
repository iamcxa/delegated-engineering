import assert from 'node:assert/strict';
import test from 'node:test';
import { environmentManager, QueryObserver } from '@tanstack/react-query';
import { createReadingCache, hostReading } from '../client/reading-state.ts';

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
  for (const status of ['connecting', 'online'] as const) {
    assert.deepEqual(hostReading(status, cached), {
      current: undefined, old: oldRows, readAt: 100, pending: true, unavailable: false,
    });
  }
  cache.setQueryData(queryKey, ['Fresh workspace'], { updatedAt: 300 });
  const fresh = returned.getCurrentResult();
  assert.deepEqual(hostReading('online', fresh, 200).current, ['Fresh workspace']);
  assert.equal(hostReading('online', fresh, 300).current, undefined);
});
