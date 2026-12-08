import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { compareEvents, connectedServer, formatMessage, groupByRegistrar, indexCatalog, identityKey, matchesEvent, registrarDirectory, type Event, type RegistrarGroup } from '../client/events.ts';
import { watchTime } from '../client/time.ts';

test('host-qualified registrars preserve filtered parents and keep invalid parent links independent', () => {
  // A newer child changes root order even when its parent's own event is filtered out.
  const identity = (seed: string, site = 'primary') => ({
    id: createHash('sha256').update(seed).digest('hex'),
    host: site + '.invalid',
  });
  const root = identity('root');
  const otherRoot = identity('root', 'secondary');
  const child = identity('child');
  const foreignChild = identity('foreign-child', 'third');
  const cycleA = identity('cycle-a');
  const cycleB = identity('cycle-b');
  const grandchild = identity('grandchild');
  const duplicate = identity('duplicate');
  const agent = (pair: typeof root, parent?: string): Parameters<typeof indexCatalog>[0][number] => ({
    ...pair, title: { en: 'Same title', 'zh-Hant': '同名代理' },
    labels: parent ? { 'paseo.parent-agent-id': parent } : {},
  });
  const catalog = indexCatalog([
    agent(root), agent(otherRoot), agent(child, root.id), agent(grandchild, child.id),
    agent(foreignChild, root.id), agent(cycleA, cycleB.id), agent(cycleB, cycleA.id),
    agent(duplicate), agent(duplicate),
  ]);
  const rows: Event[] = [
    root, otherRoot, child, grandchild, foreignChild, cycleA, cycleB, duplicate, null,
  ].map((registrar, id) => ({
    id, registrar, subject: null, raw: '', message: '', recipient: null,
    time: `2000-01-01T00:0${id < 3 ? id : 0}:00Z`,
  }));
  const ordered = [...rows].sort(compareEvents);
  const groups = groupByRegistrar(ordered.filter(({ id }) => id !== 0), registrarDirectory(ordered, catalog));
  const tree = (group: RegistrarGroup): unknown => [
    group.latest.id,
    group.own.map(({ id }) => id),
    [...group.children.values()].map(tree),
  ];
  assert.deepEqual(groups.map(tree), [
    [2, [], [[2, [2], [[3, [3], []]]]]], [1, [1], []], [4, [4], []],
    [5, [5], []], [6, [6], []], [7, [7], []], [8, [8], []],
  ]);
});

test('keyword search intersects with both dropdown filters and ignores case', () => {
  // Matching the message or a display label does not bypass the two dropdown filters.
  const subject = { id: 'synthetic-target', host: 'preview.invalid' };
  const event: Event = {
    id: 1, raw: 'header-only-prefix', message: 'Readiness notice', action: 'ALERT',
    condition: 'context', registrar: null, subject, recipient: null,
  };
  const labels = ['Context warning', 'Harbor coordinator', 'West agent'];
  const target = JSON.stringify([subject.host, subject.id]);
  for (const term of ['CONTEXT', ' harbor ', 'WEST', 'readiness', '']) {
    assert.equal(matchesEvent(event, 'context', target, term, labels), true);
  }
  assert.equal(matchesEvent(event, 'idle', target, 'readiness', labels), false);
  assert.equal(matchesEvent(event, 'context', 'unknown', 'readiness', labels), false);
  assert.equal(matchesEvent(event, 'context', target, 'header-only-prefix', labels), false);
});

test('message formatting separates watcher sentences and preserves decoded journal line breaks', () => {
  // Punctuation within agent names and decimal values is not a sentence boundary.
  const alert = 'Agent build.preview has waited 10.5 minutes. Its work is still running! Check again in 2 minutes.';
  assert.equal(formatMessage(alert, 'en'),
    'Agent build.preview has waited 10.5 minutes.\nIts work is still running!\nCheck again in 2 minutes.');
  const journal = JSON.parse('{"message":"First line. Still the same line.\\nSecond line.\\n\\nLast line."}');
  assert.equal(formatMessage(journal.message, 'en'), journal.message);
  assert.equal(formatMessage('First\u2028Second\u2029Third\r\nFourth', 'en'), 'First\nSecond\nThird\nFourth');
  assert.equal(formatMessage('看守仍在等待。稍後再檢查！', 'zh-Hant'), '看守仍在等待。\n稍後再檢查！');
});

test('watch host selects one connected server without guessing across hosts', () => {
  const hosts = [
    { serverId: 'one', label: 'demo', status: 'online' },
    { serverId: 'two', label: 'demo', status: 'offline' },
    { serverId: 'three', label: 'other', status: 'online' },
  ];
  // An online lookalike cannot rescue a disconnected exact match or an ambiguous name.
  assert.equal(connectedServer('local', 'current', hosts), 'current');
  assert.equal(connectedServer('one', 'current', hosts), 'one');
  assert.equal(connectedServer('two', 'current', hosts), undefined);
  assert.equal(connectedServer('demo', 'current', hosts), undefined);
  assert.equal(connectedServer('unlisted', 'current', hosts), undefined);
  assert.equal(connectedServer('other', 'current', hosts), 'three');
});


test('watch relationships cap nesting, retain deep registrars, and file journal notices under recipients', () => {
  const agents = Array.from({ length: 8 }, (_, i) => ({ id: 'agent-' + i, host: 'fixture.invalid' }));
  const formerParent = { id: 'former-parent', host: agents[0].host };
  const recipientOnly = { id: 'recipient-only', host: 'other.invalid' };
  const catalog = indexCatalog([
    { ...agents[1], title: { en: 'Labelled', 'zh-Hant': '已命名' }, labels: { 'paseo.parent-agent-id': formerParent.id } },
    { ...recipientOnly, title: { en: 'Recipient', 'zh-Hant': '收件代理' }, labels: { 'paseo.parent-agent-id': agents[0].id } },
  ]);
  const legacy = (id: number, registrar: Event['registrar'], subject: Event['subject'] = null): Event =>
    ({ id, raw: '', message: '', registrar, subject, recipient: null });
  const notice = (id: string, recipient: Event['recipient']): Event =>
    ({ id, action: 'JOURNAL', raw: '', message: '', registrar: null, subject: null, recipient });
  const ordered = [
    ...agents.map((agent, i) => legacy(i, agent, agents[i + 1] ?? null)),
    legacy(8, formerParent), notice('known', agents[6]), notice('recipient', recipientOnly), notice('missing', null),
  ];
  // Labels must lose to explicit watch edges, and depths beyond five must not drop any group.
  const directory = registrarDirectory(ordered, catalog);
  const roots = groupByRegistrar(ordered.slice(1), directory);
  assert.equal(roots[0].identity?.id, agents[0].id);
  let level = roots[0];
  for (const agent of agents.slice(1, 5)) {
    assert.deepEqual([...level.children.keys()], [identityKey(agent)]);
    level = level.children.get(identityKey(agent))!;
  }
  assert.deepEqual([...level.children.values()].map(group => [
    group.identity?.id, group.children.size, group.own.map(event => event.id),
  ]), [['agent-5', 0, [5]], ['agent-6', 0, [6, 'known']], ['agent-7', 0, [7]]]);
  assert.deepEqual(roots.slice(1).map(group => [group.identity?.id, group.own[0].id]),
    [['former-parent', 8], ['recipient-only', 'recipient'], [undefined, 'missing']]);

  const cyclic = [legacy(0, agents[0], agents[1]), legacy(1, agents[1], agents[0]), legacy(2, agents[1], agents[2]),
    legacy(3, agents[2])];
  assert.deepEqual([...registrarDirectory(cyclic, catalog).parents], [[identityKey(agents[2]), identityKey(agents[1])]]);
});


test('watch time crosses local midnight and changes units only at 24 hours', () => {
  const now = Date.parse('2026-12-02T16:05:00Z');
  const recent = watchTime('2026-12-02T15:59:00Z', now);
  assert.deepEqual(recent, {
    exact: '2026-12-02 23:59:00 UTC+8', absolute: '2026-12-02 23:59',
    relative: [{ key: 'compactMinutes', count: 6 }],
  });
  const age = (minutes: number) => watchTime(now - minutes * 60_000, now)?.relative;
  assert.deepEqual(age(0), [{ key: 'compactNow', count: 0 }]);
  assert.deepEqual(age(130), [{ key: 'compactHours', count: 2 }, { key: 'compactMinutes', count: 10 }]);
  assert.deepEqual(age(24 * 60 - 1), [{ key: 'compactHours', count: 23 }, { key: 'compactMinutes', count: 59 }]);
  assert.deepEqual(age(24 * 60), [{ key: 'compactDays', count: 1 }]);
  assert.deepEqual(age(27 * 60 + 45), [{ key: 'compactDays', count: 1 }, { key: 'compactHours', count: 3 }]);
  assert.deepEqual(age(3 * 24 * 60), [{ key: 'compactDays', count: 3 }]);
  assert.equal(age(-1), undefined);
  assert.equal(watchTime('invalid', now), undefined);
});

test('event times are shown in the viewer zone, labelled by its offset', () => {
  const run = (zone: string) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { watchTime } from ${JSON.stringify(new URL('../client/time.ts', import.meta.url).href)};`
    + `process.stdout.write(watchTime('2026-12-02T15:59:00Z', 0).exact);`], { env: { ...process.env, TZ: zone }, encoding: 'utf8' });
  assert.equal(run('Asia/Kolkata'), '2026-12-02 21:29:00 UTC+5:30');
  assert.equal(run('America/Los_Angeles'), '2026-12-02 07:59:00 UTC-8');
  const switched = execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { watchTime } from ${JSON.stringify(new URL('../client/time.ts', import.meta.url).href)};`
    + `process.env.TZ = 'America/Los_Angeles'; process.stdout.write(watchTime('2026-12-02T15:59:00Z', 0).exact);`],
  { env: { ...process.env, TZ: 'Asia/Kolkata' }, encoding: 'utf8' });
  assert.equal(switched, '2026-12-02 07:59:00 UTC-8');
});
