import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('sec-2: the acceptance script has no live mode and refuses a home without the synthetic marker before any chmod', async () => {
  const script = await readFile(new URL('../preview/accept-real-read.mjs', import.meta.url), 'utf8');
  for (const gone of ['liveSix', 'live-evidence-dir', "ac === '6'", 'known-event']) assert.ok(!script.includes(gone), `live mode remnant: ${gone}`);
  assert.match(script, /assert\(\/\^\(all\|1\|3\|5\|7\)\$\/\.test\(ac\)/);
  const refuse = script.indexOf('assert(syntheticHome, `Refusing');
  assert.ok(refuse > 0, 'no top-level synthetic-home refusal');
  assert.ok(refuse < script.indexOf('chmod('), 'the refusal must come before the first chmod');
});
