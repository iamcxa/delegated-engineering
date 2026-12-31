import type { PluginHandlerContext } from '@getpaseo/plugin/server';

export class Membership {
  private paseo: PluginHandlerContext['paseo'];

  constructor(paseo: PluginHandlerContext['paseo']) {
    this.paseo = paseo;
  }

  private projects = new Map<string, { until: number; result: Promise<string[]> }>();

  projectRoots(workspaceId: string) {
    const cached = this.projects.get(workspaceId);
    if (cached && cached.until > Date.now()) return cached.result;
    const result = this.loadProjects(workspaceId).catch(error => {
      this.projects.delete(workspaceId);
      throw error;
    });
    this.projects.set(workspaceId, { until: Date.now() + 30_000, result });
    return result;
  }

  private async loadProjects(workspaceId: string) {
    const roots = new Set<string>();
    let cursor: string | undefined;
    do {
      const list = await this.paseo.workspaces.list({
        filter: { idPrefix: workspaceId },
        includeBackground: true,
        page: { limit: 200, cursor },
      });
      for (const ws of list.entries) {
        if (ws.id === workspaceId && ws.projectRootPath) roots.add(ws.projectRootPath);
      }
      cursor = list.pageInfo?.hasMore ? (list.pageInfo.nextCursor ?? undefined) : undefined;
    } while (cursor);
    return [...roots].sort();
  }
}
