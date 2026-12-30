import type { Caller } from './senders.ts';
type Projects = { root: string }[];

// The pane only reads the selected workspace, even when a prefix matches more than one.
export class Membership {
  private cache = new Map<string, { until: number; session?: string; pending: Promise<Projects> }>();
  projectRoots(id: string, { paseo, origin }: Caller) {
    const session = origin?.sessionId;
    const hit = this.cache.get(id);
    if (hit && hit.session === session && hit.until > Date.now()) return hit.pending;
    const pending = this.lookup(id, paseo).catch(error => {
      if (this.cache.get(id)?.pending === pending) this.cache.delete(id);
      throw error;
    });
    this.cache.set(id, { pending, session, until: Date.now() + 30000 });
    return pending;
  }
  private async lookup(id: string, paseo: Caller['paseo']): Promise<Projects> {
    let cursor: string | undefined;
    do {
      const { entries, pageInfo } = await paseo.workspaces.list({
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
