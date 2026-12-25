import { createHash } from 'node:crypto';
import type { PluginHandlerContext } from '@getpaseo/plugin/server';

type Project = { root: string; key: string };

export class Membership {
  private paseo: PluginHandlerContext['paseo'];

  constructor(paseo: PluginHandlerContext['paseo']) {
    this.paseo = paseo;
  }

  private projects = new Map<string, { until: number; result: Promise<Project[]> }>();

  projectRoots(workspaceId?: string) {
    const key = workspaceId ?? '';
    const cached = this.projects.get(key);
    if (cached && cached.until > Date.now()) return cached.result;
    const result = this.loadProjects(workspaceId).catch(error => {
      this.projects.delete(key);
      throw error;
    });
    this.projects.set(key, { until: Date.now() + 30_000, result });
    return result;
  }

  private async loadProjects(workspaceId?: string) {
    const roots = new Set<string>();
    let cursor: string | undefined;
    do {
      const list = await this.paseo.workspaces.list({
        filter: workspaceId ? { idPrefix: workspaceId } : undefined,
        includeBackground: true,
        page: { limit: 200, cursor },
      });
      for (const ws of list.entries) {
        if ((!workspaceId || ws.id === workspaceId) && ws.projectRootPath) roots.add(ws.projectRootPath);
      }
      cursor = list.pageInfo?.hasMore ? (list.pageInfo.nextCursor ?? undefined) : undefined;
    } while (cursor);
    return [...roots].sort().map(root => ({ root, key: createHash('sha256').update(root).digest('hex') }));
  }
}
