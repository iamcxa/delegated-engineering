import assert from 'node:assert/strict';
import test from 'node:test';
import { githubRepository } from '../shared/github.ts';
import { GitHubReader, readMetrics } from '../server/github.ts';

test('origin identities deduplicate HTTPS and SSH without accepting other hosts', () => {
  assert.equal(githubRepository('https://github.com/Example/Test.git'), 'example/test');
  assert.equal(githubRepository('git@github.com:example/test.git'), 'example/test');
  assert.equal(githubRepository('https://github.com.invalid/example/test.git'), null);
  assert.equal(githubRepository('https://github.com/example/..'), null);
});

test('a failed list stays unknown while successful empty lists count as zero', async () => {
  const now = new Date(2025, 5, 12, 14);
  const today = new Date(2025, 5, 12, 9).toISOString();
  const read = await readMetrics('example/test', now, async args => {
    assert.equal(args[1], 'list');
    assert.equal(args[3], 'github.com/example/test');
    if (args[0] === 'pr' && args.includes('merged')) return [{ mergedAt: today, number: 2, title: 'Align sample' }];
    if (args[0] === 'issue') return [{ createdAt: today, number: 1, title: 'Prepare a release', author: { login: 'release-please[bot]' } }];
    if (args[0] === 'run') throw new Error('unavailable');
    return [];
  });
  assert.equal(read.merges?.length, 14);
  assert.equal(read.merges?.at(-1), 1);
  assert.equal(read.lastMerge, today);
  assert.equal(read.releases?.at(-1), 0);
  assert.equal(read.releaseBotIssues, 1);
  assert.equal(read.failedRuns, null);
  assert.deepEqual(read.events.map(event => [event.kind, Boolean(event.releaseBot)]), [['merge', false], ['issue', true]]);
});

test('concurrent reads of one repository share a cached promise and expire', async () => {
  let now = new Date(2025, 5, 12, 14);
  const reader = new GitHubReader(async () => [], () => now);
  const first = reader.get('example/test');
  assert.equal(reader.get('example/test'), first);
  await first;
  now = new Date(now.getTime() + 120_000);
  assert.notEqual(reader.get('example/test'), first);
});
