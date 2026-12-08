import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { ActivityIndex } from '../server/activity-index.ts';
import { Membership } from '../server/membership.ts';
import { scopeFilter, scopeKey, type ScopeRequest } from '../shared/scope.ts';

const stamp = (seconds: number) => new Date(Date.UTC(2026, 11, 2, 0, 0, seconds)).toISOString().replace('.000Z', 'Z');
const a1 = { id: 'agent-a1', host: 'local' };
const a2 = { id: 'agent-a2', host: 'local' };
const b = { id: 'agent-b', host: 'local' };
const ask = (choice: 'workspace' | 'repo' | 'all', archived = false, workspaceId = 'W1'): ScopeRequest => ({ choice, archived, workspaceId, self: ['local'] });
const membership = (agents: Record<string, { workspaceId: string; archived?: boolean }>) => { const read = new Membership({ agents: { async list() {
  return { entries: Object.entries(agents).map(([id, agent]) => ({ agent: { id, workspaceId: agent.workspaceId, archivedAt: agent.archived ? '2026-12-01T00:00:00Z' : null } })),
    pageInfo: { hasMore: false, nextCursor: null } };
} } } as never); return () => read; };
const watchOf = (name: string) => 'w-' + name.repeat(6).slice(0, 6);

async function watcher(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'scope-server-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'watches'));
  const watch = (name: string, subject: { id: string; host: string }, registrar = subject) =>
    writeFile(join(directory, 'watches', watchOf(name) + '.json'), JSON.stringify({
      id: watchOf(name), target: subject.id, host: subject.host, created_at: stamp(0), alert_to: registrar.id, alert_to_host: registrar.host,
    }));
  const alert = (name: string, seconds: number, text: string) =>
    `${stamp(seconds)} ALERT watch=${watchOf(name)} cond=idle -> agent-bo@local: ${text}\n`;
  return { directory, watch, alert };
}

test('the scope filters before the total, the day list and the cursors, and the agent list stays whole', async (t) => {
  // Blocks: filtering only the loaded page, which would leave a total, day counts and paging that still count every workspace.
  const { directory, watch, alert } = await watcher(t);
  await watch('a', a1); await watch('b', b);
  const log = Array.from({ length: 120 }, (_, i) => alert('a', 100 + i, `a-${i}`)).join('')
    + Array.from({ length: 30 }, (_, i) => alert('b', 300 + i, `b-${i}`)).join('')
    + alert('missing', 500, 'no watch file') + `${stamp(600)} CHANNEL-WAKE no agent\n`;
  await writeFile(join(directory, 'alerts.log'), log);
  const index = new ActivityIndex(directory);
  const members = membership({ [a1.id]: { workspaceId: 'W1' }, [b.id]: { workspaceId: 'W2' } });
  const scope = ask('workspace');

  let page = await index.read({ kind: 'newest', scope }, members);
  assert.deepEqual([page.total, page.events.length, page.hasOlder], [120, 50, true]);
  assert.deepEqual(page.days?.map(entry => entry.count), [120]);
  const seen = page.events.map(event => event.message);
  while (page.hasOlder) {
    page = await index.read({ kind: 'older', scope, generation: page.generation, cursor: page.tail }, members);
    seen.push(...page.events.map(event => event.message));
  }
  assert.equal(seen.length, 120);
  assert.ok(seen.every(message => message.startsWith('a-')));
  assert.deepEqual(page.agents?.map(scopeKey).sort(), [scopeKey(a1), scopeKey(b)].sort());

  const gone = membership({ [a1.id]: { workspaceId: 'W1', archived: true }, [b.id]: { workspaceId: 'W2' } });
  const all = await index.read({ kind: 'newest', scope: ask('all') }, gone);
  assert.equal(all.total, 30 + 2, 'All without archived keeps other agents, the row with no resolvable agent and the row with none');
  assert.equal((await index.read({ kind: 'newest', scope: ask('all', true) })).total, 152);
  const pending = await index.read({ kind: 'newest', scope: { pending: true } });
  assert.deepEqual([pending.total, pending.events.length, pending.days, pending.agents?.length], [0, 0, [], 2]);
  assert.equal((await index.read({ kind: 'newest', scope: ask('workspace', false, 'none') }, members)).total, 0);
});

test('an event is in scope when its subject or its registrar is, and All hides it only when every agent on it is archived', async (t) => {
  // Blocks: judging by the subject alone, which would lose an event whose registrar is this workspace's agent.
  const { directory, watch, alert } = await watcher(t);
  await watch('a', a1, a2);
  await writeFile(join(directory, 'alerts.log'), alert('a', 1, 'one'));
  const index = new ActivityIndex(directory);
  const apart = membership({ [a1.id]: { workspaceId: 'W1' }, [a2.id]: { workspaceId: 'W2' } });
  assert.equal((await index.read({ kind: 'newest', scope: ask('workspace', false, 'W2') }, apart)).total, 1);
  const oneGone = membership({ [a1.id]: { workspaceId: 'W1', archived: true }, [a2.id]: { workspaceId: 'W2' } });
  assert.equal((await index.read({ kind: 'newest', scope: ask('all') }, oneGone)).total, 1);
  const bothGone = membership({ [a1.id]: { workspaceId: 'W1', archived: true }, [a2.id]: { workspaceId: 'W2', archived: true } });
  assert.equal((await index.read({ kind: 'newest', scope: ask('all') }, bothGone)).total, 0);
});

test('sec2-1: the server reads membership itself, reloads once for an agent it has not seen, and the request names no agents', async (t) => {
  // Blocks: archived or other-workspace agents reaching the page because the server trusts no list, or a new archived agent shown under All while it is unread.
  const { directory } = await watcher(t);
  const ids = [...Array.from({ length: 2002 }, (_, i) => 'old-' + i), 'live', 'new'];
  const hex = (i: number) => 'w-' + i.toString(16).padStart(6, '0');
  await Promise.all(ids.map((id, i) => writeFile(join(directory, 'watches', hex(i) + '.json'), JSON.stringify({
    id: hex(i), target: id, host: 'local', created_at: stamp(0), alert_to: id, alert_to_host: 'local',
  }))));
  await writeFile(join(directory, 'alerts.log'), ids.map((_, i) => `${stamp(10 + i)} ALERT watch=${hex(i)} cond=idle -> agent-bo@local: m-${i}\n`).join(''));
  let loads = 0;
  const paseo = { agents: { async list(options: { page: { cursor?: string } }) {
    if (!options.page.cursor) loads++;
    const roster = ids.filter(id => id !== 'new' || loads > 1);
    const at = Number(options.page.cursor ?? 0);
    const entries = roster.slice(at, at + 200).map(id => ({ agent: { id, workspaceId: 'A1', archivedAt: id === 'live' ? null : '2026-12-01T00:00:00Z' } }));
    return { entries, pageInfo: { hasMore: at + 200 < roster.length, nextCursor: String(at + 200) } };
  } } };
  const only = new Membership(paseo as never);
  const members = () => only;
  const index = new ActivityIndex(directory);
  const base = { kind: 'newest' as const };
  const hidden = await index.read({ ...base, scope: ask('all', false, 'A1') }, members);
  assert.equal(hidden.total, 1);
  assert.deepEqual(hidden.events.map(event => event.message), ['m-2002']);
  assert.equal(loads, 2);
  const shown = await index.read({ ...base, scope: ask('workspace', true, 'A1') }, members);
  assert.equal(shown.total, 2004);
});

test('a host name with a slash still splits from the agent id, and an agent of another host is never inside a workspace', () => {
  // Blocks: splitting the key at its first "/", which reads host "ssh:" and id "/desk/agent" and so loses an agent of an ssh host.
  const members = { agents: new Map([['agent', { workspaceId: 'W1', archived: false }]]) };
  const scope = { ...ask('workspace'), self: ['ssh://desk'] };
  assert.equal(scopeFilter(scope, members)(['ssh://desk/agent']), true);
  assert.equal(scopeFilter(scope, members)(['ssh://other/agent']), false);
});
