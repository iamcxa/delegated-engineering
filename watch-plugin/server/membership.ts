import type { PluginHandlerContext } from '@getpaseo/plugin/server';
type Projects = { root: string }[];

// The pane only reads the selected workspace, even when a prefix matches more than one.
export class Membership {
  private paseo: PluginHandlerContext['paseo'];
  private cache = new Map<string, { until: number; pending: Promise<Projects> }>();
  constructor(paseo: PluginHandlerContext['paseo']) {
    this.paseo = paseo;
  }
  projectRoots(id: string) {
    const hit = this.cache.get(id);
    if (hit && hit.until > Date.now()) return hit.pending;
    const pending = this.lookup(id).catch(error => {
      this.cache.delete(id);
      throw error;
    });
    this.cache.set(id, { pending, until: Date.now() + 30000 });
    return pending;
  }
  private async lookup(id: string): Promise<Projects> {
    let cursor: string | undefined;
    do {
      const { entries, pageInfo } = await this.paseo.workspaces.list({
        includeBackground: true,
        page: { cursor, limit: 200 },
        filter: { idPrefix: id },
      });
      const match = entries.find(entry => entry.id === id);
      if (match?.projectRootPath) return [{ root: match.projectRootPath }];
      cursor = pageInfo?.hasMore ? (pageInfo.nextCursor ?? undefined) : undefined;
    } while (cursor);
    return [];
  }
}
