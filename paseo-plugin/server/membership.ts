import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import type { Members } from '../shared/scope.ts';

type Agents = Map<string, { workspaceId: string; archived: boolean }>;
const repoTtl = 60_000;

export class Membership {
  private paseo: PluginHandlerContext['paseo'];
  private agents: Agents | undefined;
  private missing = new Set<string>();
  private repos = new Map<string, { at: number; workspaces: Set<string> }>();

  constructor(paseo: PluginHandlerContext['paseo']) {
    this.paseo = paseo;
  }

  /** `own` are the agent ids of the panel's host; the agent list is read once, then again once when one of them is neither known nor already missing. */
  async read(own: readonly string[], projectId: string | undefined): Promise<Members> {
    let agents = this.agents ??= await this.loadAgents();
    const unseen = own.filter(id => !agents.has(id) && !this.missing.has(id));
    if (unseen.length) {
      agents = this.agents = await this.loadAgents();
      this.missing = new Set([...this.missing, ...unseen].filter(id => !agents.has(id)));
    }
    return { agents, repoWorkspaces: projectId === undefined ? undefined : await this.repoWorkspaces(projectId) };
  }

  private async loadAgents() {
    const agents: Agents = new Map();
    let cursor: string | undefined;
    do {
      const result = await this.paseo.agents.list({ filter: { includeArchived: true, includeBackground: true }, page: { limit: 200, cursor } });
      for (const { agent } of result.entries) {
        if (agent.workspaceId) agents.set(agent.id, { workspaceId: agent.workspaceId, archived: Boolean(agent.archivedAt) });
      }
      cursor = result.pageInfo.hasMore ? result.pageInfo.nextCursor ?? undefined : undefined;
    } while (cursor);
    return agents;
  }

  private async repoWorkspaces(projectId: string) {
    const cached = this.repos.get(projectId);
    if (cached && Date.now() - cached.at < repoTtl) return cached.workspaces;
    const workspaces = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await this.paseo.workspaces.list({ filter: { projectId }, includeBackground: true, page: { limit: 200, cursor } });
      for (const entry of result.entries) workspaces.add(entry.id);
      cursor = result.pageInfo.hasMore ? result.pageInfo.nextCursor ?? undefined : undefined;
    } while (cursor);
    this.repos.set(projectId, { at: Date.now(), workspaces });
    return workspaces;
  }
}
