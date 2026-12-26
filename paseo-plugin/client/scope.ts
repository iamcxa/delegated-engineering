import type { Identity } from '../shared/recent.ts';
import { connectedServer } from './catalog.ts';

export type ScopeChoice = 'workspace' | 'repo' | 'all';
export type Lookup =
  { state: 'found'; workspaceId: string; archived: boolean } | { state: 'unknown' } | { state: 'failed' };
type Hosts = readonly { serverId: string; label: string; status: string }[];

/** What the exact-ID read says about one agent: no agent, another id or no workspace is a positive "unknown". */
export function classifyAgent(
  id: string,
  agent: { id: string; workspaceId?: string | null; archivedAt?: string | null } | null | undefined,
): Lookup {
  return agent && agent.id === id && agent.workspaceId
    ? { state: 'found', workspaceId: agent.workspaceId, archived: Boolean(agent.archivedAt) }
    : { state: 'unknown' };
}

// An agent id never contains "/", so host + "/" + id is unambiguous even when the host does.
const scopeKey = (identity: Identity) => identity.host + '/' + identity.id;

export const defaultScope = { choice: 'workspace' as ScopeChoice, archived: false };

export function lookupRef(
  identity: Identity,
  currentHost: string,
  hosts: Hosts,
): { ref: string; serverId: string } | null {
  const serverId = identity.id.trim() ? connectedServer(identity.host, currentHost, hosts) : undefined;
  return serverId ? { ref: serverId + '/' + identity.id, serverId } : null;
}

export function agentLookup(
  identity: Identity,
  currentHost: string,
  hosts: Hosts,
  lookups: ReadonlyMap<string, Lookup> | undefined,
): Lookup | undefined {
  const target = lookupRef(identity, currentHost, hosts);
  return target ? lookups?.get(target.ref) : { state: 'unknown' };
}

/**
 * Which agents a scope keeps, for Schedules. Membership is each agent's own workspace id, never its folder. `ready` is false until
 * the first lookups have settled; an agent not yet looked up after that is simply left out. `inScope` takes the key of an agent; a job
 * with no agent (no key) is in All only.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function scheduleScope({
  choice,
  archived,
  agents,
  currentHost,
  hosts,
  lookups,
  ready,
  workspaceId,
  projectOf,
  panelProject,
}: {
  choice: ScopeChoice;
  archived: boolean;
  agents: readonly Identity[];
  currentHost: string;
  hosts: Hosts;
  lookups: ReadonlyMap<string, Lookup> | undefined;
  ready: boolean;
  workspaceId: string;
  projectOf: (workspaceId: string) => string | undefined;
  panelProject: string | undefined;
}): { looking: boolean; failed: number; inScope: (key?: string) => boolean } {
  if (choice === 'all' && archived) return { looking: false, failed: 0, inScope: () => true };
  if (!ready) return { looking: true, failed: 0, inScope: () => false };
  const keep = new Set<string>();
  const drop = new Set<string>();
  let failed = 0;
  for (const identity of agents) {
    const lookup = agentLookup(identity, currentHost, hosts, lookups);
    if (lookup?.state === 'failed') failed++;
    if (choice === 'all' && !lookup) {
      drop.add(scopeKey(identity));
      continue;
    }
    if (lookup?.state !== 'found') continue;
    const target = lookupRef(identity, currentHost, hosts);
    const inside =
      target?.serverId === currentHost &&
      (choice === 'workspace'
        ? lookup.workspaceId === workspaceId
        : panelProject !== undefined && projectOf(lookup.workspaceId) === panelProject);
    if (lookup.archived) drop.add(scopeKey(identity));
    if (inside && (archived || !lookup.archived)) keep.add(scopeKey(identity));
  }
  const inScope = (key?: string) =>
    choice === 'all' ? key === undefined || !drop.has(key) : key !== undefined && keep.has(key);
  return { looking: false, failed, inScope };
}

/** A schedule's target is on the panel's own host; a job that starts a new agent has no agent and is in All only. */
export function scheduleInScope(
  inScope: (key?: string) => boolean,
  currentHost: string,
  target: { type: 'agent'; agentId: string } | { type: 'new-agent' },
): boolean {
  return inScope(target.type === 'agent' ? scopeKey({ host: currentHost, id: target.agentId }) : undefined);
}
