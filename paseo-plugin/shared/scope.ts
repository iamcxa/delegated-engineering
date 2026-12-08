import { z } from 'zod';
import type { Identity } from './activity.ts';

export const scopeRequest = z.union([
  z.strictObject({ pending: z.literal(true) }),
  z.strictObject({
    choice: z.enum(['workspace', 'repo', 'all']), workspaceId: z.string().max(128), projectId: z.string().max(128).optional(),
    archived: z.boolean(), self: z.array(z.string().max(512)).max(3),
  }),
]);
export type ScopeRequest = z.infer<typeof scopeRequest>;

/** What the plugin server read from Paseo: the workspace and archived state of the panel host's own agents. */
export type Members = {
  agents: ReadonlyMap<string, { workspaceId: string; archived: boolean }>;
  repoWorkspaces?: ReadonlySet<string>;
};
export const noMembers: Members = { agents: new Map() };

// An agent id never contains "/", so host + "/" + id is unambiguous even when the host does.
export const scopeKey = (identity: Identity) => identity.host + '/' + identity.id;

/** A row with no agent is in no workspace: only All keeps it. An agent of another host or one not read is never inside a workspace. */
export function scopeFilter(scope: ScopeRequest | undefined, members: Members): (agents: readonly string[]) => boolean {
  if (!scope) return () => true;
  if ('pending' in scope) return () => false;
  if (scope.choice === 'all' && scope.archived) return () => true;
  const known = (key: string) => {
    const at = key.lastIndexOf('/');
    return scope.self.includes(key.slice(0, at)) ? members.agents.get(key.slice(at + 1)) : undefined;
  };
  if (scope.choice === 'all') return agents => !agents.length || agents.some(key => !known(key)?.archived);
  const inside = (workspaceId: string) => scope.choice === 'workspace' ? workspaceId === scope.workspaceId : Boolean(members.repoWorkspaces?.has(workspaceId));
  return agents => agents.some(key => {
    const member = known(key);
    return member !== undefined && inside(member.workspaceId) && (scope.archived || !member.archived);
  });
}
