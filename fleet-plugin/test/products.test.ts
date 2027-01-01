import assert from 'node:assert/strict';
import test from 'node:test';
import { groupEvents, type FleetEvent } from '../shared/events.ts';
import type { Workspace } from '../shared/inventory.ts';
import { groupProducts, productsByWorkspace, unassignedProduct } from '../shared/products.ts';

function workspace(workspaceId: string, overrides: Partial<Workspace> = {}): Workspace {
  return {
    workspaceId, workspace: workspaceId, serverId: 'local', machine: 'Fixture', remote: false,
    project: 'Sample', projectId: 'sample', repository: null, repositoryUnread: false,
    state: 'parked', stateIncomplete: false, ...overrides,
  };
}

test('products merge repository worktrees and machines while distinguishing absent and unread origins', () => {
  const repository = 'example/sample';
  const root = workspace('root', { repository, project: 'checkout-root' });
  const worktree = workspace('worktree', { repository, project: 'checkout-copy' });
  const remote = workspace('remote', { serverId: 'remote', projectId: 'other-sample', repository });
  const noOrigin = workspace('no-origin');
  const otherProject = workspace('other', { projectId: 'other' });
  const unknown = workspace('unknown', { projectId: 'unknown', project: 'Unread origin', repositoryUnread: true });
  const items = groupProducts([root, worktree, remote, noOrigin, otherProject, unknown], []);
  assert.equal(items.length, 3);
  assert.equal(items.find(item => item.repository === repository)?.name, 'sample');
  assert.deepEqual(items.find(item => item.id === 'repo:' + repository)?.workspaces, [root, worktree, remote]);
  assert.deepEqual(items.at(-1), {
    ...unassignedProduct, repository: null, repositoryUnread: false, workspaces: [noOrigin, otherProject], emptyProjects: [],
  });
  assert.deepEqual(items.find(item => item.repositoryUnread)?.workspaces, [unknown]);
});

test('the unassigned product keeps the names of occupied and empty non-git projects', () => {
  const occupied = { serverId: 'local', projectId: 'sample', name: 'Occupied fixture', git: false };
  const empty = { serverId: 'local', projectId: 'empty', name: 'Empty fixture', git: false };
  const [item] = groupProducts([workspace('workspace title', { project: occupied.name })], [occupied, empty]);
  assert.equal(item.id, unassignedProduct.id);
  assert.equal(item.workspaces[0].project, occupied.name);
  assert.deepEqual(item.emptyProjects, [empty]);
  assert.deepEqual(groupProducts([], [empty])[0].emptyProjects, [empty]);
});

test('two owners of the same short repository name get distinct labels across products, rows and events', () => {
  const upstream = 'example/alpha';
  const fork = 'other-owner/alpha';
  const items = groupProducts([
    workspace('upstream', { repository: upstream, project: 'upstream checkout' }),
    workspace('upstream-copy', { serverId: 'remote', repository: upstream }),
    workspace('fork', { repository: fork, project: 'fork checkout' }),
    workspace('unique', { repository: 'example/beta' }),
  ], []);
  assert.deepEqual(items.map(item => item.name).sort(), ['beta', upstream, fork]);
  const byWorkspace = productsByWorkspace(items);
  assert.equal(byWorkspace.get('local/upstream')?.name, upstream);
  assert.equal(byWorkspace.get('remote/upstream-copy')?.name, upstream);
  assert.equal(byWorkspace.get('local/fork')?.name, fork);
  const at = '2027-01-01T00:00:00Z';
  const groups = groupEvents([
    { id: 'ask', kind: 'ask', at, title: 'Sample question', serverId: 'local', workspaceId: 'upstream' },
    { id: 'merge', kind: 'merge', at, title: 'Sample merge', repository: fork },
    { id: 'release', kind: 'release', at, title: 'Sample release', repository: 'example/beta' },
  ], items);
  assert.deepEqual(groups.map(group => [group.repository, group.name]),
    items.map(item => [item.repository, item.name]));
});

test('events use the product key and retain every source and kind, including release bot issues', () => {
  const repository = 'example/sample';
  const items = groupProducts([
    workspace('shared-id', { repository }),
    workspace('worktree', { repository }),
    workspace('shared-id', { serverId: 'remote' }),
    workspace('unknown', { projectId: 'unknown', repositoryUnread: true }),
  ], []);
  const at = '2027-01-01T00:00:00Z';
  const events: FleetEvent[] = [
    { id: 'ask', kind: 'ask', at, title: 'A question', serverId: 'local', workspaceId: 'shared-id' },
    { id: 'answer', kind: 'answer', at, title: 'An answer', serverId: 'local', workspaceId: 'worktree' },
    { id: 'merge', kind: 'merge', at, title: 'A merge', repository },
    { id: 'issue', kind: 'issue', at, title: 'A release issue', repository, releaseBot: true },
    { id: 'remote', kind: 'finished', at, title: 'No remote repository', serverId: 'remote', workspaceId: 'shared-id' },
    { id: 'unknown', kind: 'deliverable', at, title: 'An unread origin', serverId: 'local', workspaceId: 'unknown' },
  ];
  const groups = groupEvents(events, items);
  assert.equal(groups.find(group => group.repository === repository)?.name, 'sample');
  assert.equal(groupEvents([{ ...events[2], repository: 'example/another' }], items)[0].name, 'another');
  const grouped = new Map(groups.map(group => [group.id, group.events]));
  assert.deepEqual(grouped.get('repo:' + repository), events.slice(0, 4));
  assert.deepEqual(grouped.get(unassignedProduct.id), [events[4]]);
  assert.deepEqual(grouped.get('unread:local/unknown'), [events[5]]);
});
