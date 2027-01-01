import assert from 'node:assert/strict';
import test from 'node:test';
import { groupEvents, type FleetEvent } from '../shared/events.ts';
import type { Workspace } from '../shared/inventory.ts';
import { groupProducts, unassignedProduct } from '../shared/products.ts';

function workspace(workspaceId: string, overrides: Partial<Workspace> = {}): Workspace {
  return {
    workspaceId, workspace: workspaceId, serverId: 'local', machine: 'Fixture', remote: false,
    project: 'Sample', projectId: 'sample', repository: null, repositoryUnread: false,
    state: 'parked', stateIncomplete: false, ...overrides,
  };
}

test('products merge repository worktrees and machines while distinguishing absent and unread origins', () => {
  const repository = 'example/sample';
  const root = workspace('root', { repository });
  const worktree = workspace('worktree', { repository });
  const remote = workspace('remote', { serverId: 'remote', projectId: 'other-sample', repository });
  const noOrigin = workspace('no-origin');
  const otherProject = workspace('other', { projectId: 'other' });
  const unknown = workspace('unknown', { projectId: 'unknown', project: 'Unread origin', repositoryUnread: true });
  const items = groupProducts([root, worktree, remote, noOrigin, otherProject, unknown], []);
  assert.equal(items.length, 3);
  assert.deepEqual(items.find(item => item.id === 'repo:' + repository)?.workspaces, [root, worktree, remote]);
  assert.deepEqual(items.at(-1), {
    ...unassignedProduct, repository: null, repositoryUnread: false, workspaces: [noOrigin, otherProject],
  });
  assert.deepEqual(items.find(item => item.repositoryUnread)?.workspaces, [unknown]);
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
  const grouped = new Map(groupEvents(events, items).map(group => [group.id, group.events]));
  assert.deepEqual(grouped.get('repo:' + repository), events.slice(0, 4));
  assert.deepEqual(grouped.get(unassignedProduct.id), [events[4]]);
  assert.deepEqual(grouped.get('unread:local/unknown'), [events[5]]);
});
