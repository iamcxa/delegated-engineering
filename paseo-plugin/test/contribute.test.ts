import assert from 'node:assert/strict';
import { test } from 'node:test';
import contribute from '../index.server.ts';

test('Paseo can activate the contribution and call its cleanup', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});
