import { workspaceOf } from '../shared/need.ts';
import { ownership } from '../shared/ownership.ts';
import type { Work } from '../shared/work.ts';
import type { Seen } from './parent-stops.ts';

export const parentId = (agent: Seen) => agent.labels?.['paseo.parent-agent-id'];

// The register is host-wide. Each project's board read replaces only that project's starters.
export class Officers {
  private roots = new Map<string, string>();
  private starters = new Map<string, string[]>();
  private known = new Set<string>();

  scope(workspace: string, root: string) {
    if (this.roots.get(workspace) === root) return false;
    this.roots.set(workspace, root);
    return this.starters.has(root);
  }

  update(root: string, work?: Work) {
    // Only board records (including skipped lines) and the register contribute issues.
    // The broader failed list also covers unrelated cards, goals and history.
    if (!work || work.issues?.length || !work.boards.agents_read || work.register?.failed.length) {
      this.starters.delete(root);
      return;
    }
    for (const board of Object.keys(work.boards.starts ?? {})) {
      const workspace = workspaceOf(board);
      if (workspace) this.scope(workspace, root);
    }
    this.starters.set(root, work.boards.starters ?? []);
    this.known = new Set(ownership(work).officers);
    for (const ids of this.starters.values()) for (const id of ids) this.known.add(id);
  }

  // A helper may have no board of its own. Stop at the first mapped workspace, even on a failed read.
  for(worker: Seen, agents: Map<string, Seen>) {
    for (const agent of chain(worker, agents)) {
      const root = agent.workspaceId && this.roots.get(agent.workspaceId);
      if (root) return this.starters.has(root) ? this.known : undefined;
    }
  }
}

// A missing link gives us no authority to guess.
function* chain(worker: Seen, agents: Map<string, Seen>) {
  const seen = new Set<string>();
  let agent: Seen | undefined = worker;
  while (agent && !seen.has(agent.id)) {
    seen.add(agent.id);
    yield agent;
    const id = parentId(agent);
    agent = id ? agents.get(id) : undefined;
  }
}

// An unloaded process is still a conversation.
export function judgeOf(worker: Seen, agents: Map<string, Seen>, officers: Set<string>) {
  for (const agent of chain(worker, agents)) {
    if (agent === worker || agent.archivedAt) continue;
    if (!parentId(agent) || officers.has(agent.id)) return agent;
  }
}
