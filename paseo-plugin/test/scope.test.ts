import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyAgent, scheduleInScope, scopeRequest, type Lookup } from '../client/scope.ts';
import { activityPage } from '../shared/recent.ts';

const host = 'srv';
const hosts = [{ serverId: host, label: 'desk', status: 'online' }];
const agent = (id: string) => ({ id, host: 'local' });
const key = (id: string) => 'local/' + id;
const found = (workspaceId: string, archived = false): Lookup => ({ state: 'found', workspaceId, archived });
const projects: Record<string, string> = { A1: 'proj-a', A2: 'proj-a', B: 'proj-b' };
const lookups = new Map<string, Lookup>([
  [host + '/a1', found('A1')], [host + '/a2', found('A2')], [host + '/b', found('B')], [host + '/a1-old', found('A1', true)],
  [host + '/gone', { state: 'unknown' }], [host + '/broken', { state: 'failed' }],
]);
const agents = ['a1', 'a2', 'b', 'a1-old', 'gone', 'broken'].map(agent);
const self = ['local', host, 'desk'];
const only = (choice: 'workspace' | 'repo' | 'all', archived: boolean, workspaceId = 'A1') => ({ choice, workspaceId, archived, self });
const inScoped = (result: ReturnType<typeof scopeRequest>) => agents.filter(a => result.inScope(key(a.id))).map(a => key(a.id));
const ask = (choice: 'workspace' | 'repo' | 'all', archived = false, more: Partial<Parameters<typeof scopeRequest>[0]> = {}) => scopeRequest({
  choice, archived, agents, currentHost: host, hosts, lookups, ready: true, workspaceId: 'A1', projectOf: id => projects[id], panelProject: 'proj-a', ...more,
});

test('membership is each agent\'s own workspace; unresolved agents are in no workspace and stay under All', () => {
  // Blocks: placing an agent by folder, or putting an unknown or failed lookup into a workspace or repo.
  assert.deepEqual(inScoped(ask('workspace')), [key('a1')]);
  assert.deepEqual(inScoped(ask('workspace', true)), [key('a1'), key('a1-old')]);
  assert.deepEqual(inScoped(ask('repo')), [key('a1'), key('a2')]);
  assert.deepEqual(inScoped(ask('all')), ['a1', 'a2', 'b', 'gone', 'broken'].map(key));
  assert.equal(inScoped(ask('all', true)).length, agents.length);
  assert.deepEqual(inScoped(ask('repo', false, { panelProject: undefined })), []);
  const scoped = ask('workspace');
  assert.deepEqual([scoped.failed, scoped.archivedHidden], [1, 1]);
});

test('the request carries the choice and the panel host\'s own names, never agent ids', () => {
  // Blocks: a request that names agents or leaves out a name the server must recognise as this host (local, the server id, a unique label).
  assert.deepEqual(ask('workspace').request, only('workspace', false));
  assert.deepEqual(ask('all', true).request, only('all', true));
  assert.deepEqual(ask('repo').request, { ...only('repo', false), projectId: 'proj-a' });
  assert.deepEqual(ask('repo', false, { panelProject: undefined }).request, only('repo', false));
  const twin = [...hosts, { serverId: 'other', label: 'desk', status: 'online' }];
  assert.deepEqual((ask('workspace', false, { hosts: twin }).request as { self: string[] }).self, ['local', host]);
});

test('lookups that have not settled hide the list; an agent of another host is never inside the workspace', () => {
  // Blocks: showing an empty list as if the scope held nothing, or matching a workspace id from a host that is not this one.
  assert.deepEqual([ask('workspace', false, { ready: false }).request, ask('workspace', false, { ready: false }).looking], [{ pending: true }, true]);
  assert.deepEqual(ask('all', true, { ready: false }).request, only('all', true));
  const elsewhere = [{ id: 'a1', host: 'other-host' }];
  assert.deepEqual(inScoped(ask('workspace', false, { agents: elsewhere })), []);
});

test('a schedule follows its target agent, and a job that starts a new agent is in All only', () => {
  // Blocks: showing another workspace's schedules, or losing an unscoped job under All.
  const targets = ['a1', 'b'].map(id => ({ id, host }));
  const here = ask('workspace', false, { agents: targets }).inScope;
  assert.equal(scheduleInScope(here, host, { type: 'agent', agentId: 'a1' }), true);
  assert.equal(scheduleInScope(here, host, { type: 'agent', agentId: 'b' }), false);
  assert.equal(scheduleInScope(here, host, { type: 'new-agent' }), false);
  assert.equal(scheduleInScope(ask('all', true).inScope, host, { type: 'new-agent' }), true);
});

test('the exact-ID read is classified: only an agent with its own id and a workspace is found', () => {
  // Blocks: placing an agent by a read that returned nothing, another agent, or no workspace; or losing its archived state.
  assert.deepEqual(classifyAgent('a', { id: 'a', workspaceId: 'W', archivedAt: null }), { state: 'found', workspaceId: 'W', archived: false });
  assert.deepEqual(classifyAgent('a', { id: 'a', workspaceId: 'W', archivedAt: '2026-12-01T00:00:00Z' }), { state: 'found', workspaceId: 'W', archived: true });
  for (const read of [null, undefined, { id: 'other', workspaceId: 'W' }, { id: 'a', workspaceId: null }, { id: 'a' }]) {
    assert.deepEqual(classifyAgent('a', read), { state: 'unknown' });
  }
});

test('ts-1: under All, an agent first seen after the lookups settled is held back until its read ends', () => {
  // Blocks: a poll that names a new archived agent showing its rows under All (archived off) while its exact-ID read is still running.
  const fresh = agent('fresh');
  const withFresh = { agents: [...agents, fresh] };
  assert.equal(ask('all', false, withFresh).inScope(key('fresh')), false);
  assert.equal(ask('all', false, withFresh).inScope(key('a1-old')), false);
  const read = new Map(lookups).set(host + '/fresh', found('A2'));
  assert.equal(ask('all', false, { ...withFresh, lookups: read }).inScope(key('fresh')), true);
  assert.equal(ask('all', true, withFresh).inScope(key('fresh')), true);
});

test('sec2-1: scope request size does not grow with agents', () => {
  // Blocks: a request that lists agent ids, which passes 2000 keys once a machine has 2,000 archived agents and then fails every page read.
  const archived = Array.from({ length: 2002 }, (_, i) => agent('old-' + i));
  const many = new Map(archived.map((a): [string, Lookup] => [host + '/' + a.id, found('A1', true)]));
  for (const [choice, ticked] of [['all', false], ['workspace', true]] as const) {
    const { request } = ask(choice, ticked, { agents: [...archived, agent('new')], lookups: many });
    assert.equal(activityPage.input.safeParse({ kind: 'newest', scope: request }).success, true, choice);
  }
});
