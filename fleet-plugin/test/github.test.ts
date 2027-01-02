import assert from 'node:assert/strict';
import test from 'node:test';
import { github, githubRefreshMs, githubRepository } from '../shared/github.ts';
import { GitHubReader, readMetrics } from '../server/github.ts';

test('origin identities deduplicate HTTPS and SSH without accepting other hosts', () => {
  assert.equal(githubRepository('https://github.com/Example/Test.git'), 'example/test');
  assert.equal(githubRepository('git@github.com:example/test.git'), 'example/test');
  assert.equal(githubRepository('https://github.com.invalid/example/test.git'), null);
  assert.equal(githubRepository('https://github.com/example/..'), null);
});

test('malformed repository IDs from other hosts are rejected before invoking gh', () => {
  let calls = 0;
  const reader = new GitHubReader(async () => { calls++; return []; });
  for (const repository of ['example/name;fixture', 'example/name&fixture', 'example/..',
    '../example', 'example/group/name', 'example/' + 'a'.repeat(180), 'example/name\n']) {
    assert.equal(github.input.safeParse({ repository }).success, false, repository);
    assert.throws(() => reader.get(repository), { name: 'ZodError' });
  }
  assert.equal(calls, 0);
});

test('a failed list stays unknown while successful empty lists count as zero', async () => {
  const now = new Date(2025, 5, 12, 14);
  const today = new Date(2025, 5, 12, 9).toISOString();
  const read = await readMetrics('example/test', now, async args => {
    if (args[0] === 'repo') return { nameWithOwner: 'example/test' };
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

test('empty searches cannot report zeros for a repository gh cannot read', async () => {
  const calls: string[][] = [];
  const read = await readMetrics('example/missing', new Date(2025, 5, 12, 14), async args => {
    calls.push(args);
    if (args.includes('--search')) return [];
    throw new Error('repository not found');
  });
  assert.deepEqual(calls, [['repo', 'view', 'github.com/example/missing', '--json', 'nameWithOwner']]);
  for (const metric of ['readAt', 'merges', 'releases', 'issues', 'openedPRs', 'openPRs', 'failedRuns', 'lastMerge'] as const) {
    assert.equal(read[metric], null, metric);
  }
  assert.equal(read.lastMergeUnread, true);
  assert.deepEqual(read.events, []);
});

test('successful reads share a pending promise, stay cached across midnight and can be forced', async () => {
  let now = new Date(2025, 5, 12, 23, 55);
  let lookups = 0;
  const reader = new GitHubReader(async args => {
    if (args[0] !== 'repo') return [];
    lookups++;
    return { nameWithOwner: 'example/test' };
  }, () => now);
  const first = reader.get('example/test');
  assert.equal(reader.get('example/test'), first);
  assert.equal(reader.get('example/test', true), first);
  assert.equal((await first).readAt, now.toISOString());
  now = new Date(now.getTime() + githubRefreshMs - 1);
  assert.equal(reader.get('example/test'), first);
  const forced = reader.get('example/test', true);
  assert.notEqual(forced, first);
  assert.equal((await forced).readAt, now.toISOString());
  now = new Date(now.getTime() + githubRefreshMs);
  assert.notEqual(reader.get('example/test'), forced);
  assert.equal(lookups, 3);
});

test('a failed repository read backs off for fifteen minutes from completion', async () => {
  let now = new Date(2025, 5, 12, 14);
  let attempts = 0;
  const reader = new GitHubReader(async () => {
    attempts++;
    now = new Date(now.getTime() + 10_000);
    throw new Error('repository not found');
  }, () => now);
  const failure = reader.get('example/test');
  assert.equal((await failure).readAt, null);
  now = new Date(now.getTime() + githubRefreshMs - 1);
  assert.equal(reader.get('example/test'), failure);
  now = new Date(now.getTime() + 1);
  assert.notEqual(reader.get('example/test'), failure);
  assert.equal(attempts, 2);
});
