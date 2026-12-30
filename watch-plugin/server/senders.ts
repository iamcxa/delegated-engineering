import { tell, teller, type Paseo } from './send-answer.ts';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';

// Before Paseo 0.23 every handler got the shared host session.
export type Caller = PluginHandlerContext & { account?: { permissions: string[] }; origin?: { sessionId: string } };
export function background(server: PluginServerContext, legacy: Paseo) {
  return (server as PluginServerContext & { paseo?: Paseo }).paseo ?? legacy;
}

export type Sender = typeof tell;

export class Senders {
  private live = new Map<string, Set<Paseo>>();
  private scoped: boolean;
  constructor(server: PluginServerContext) {
    this.scoped = 'paseo' in server;
  }

  listen({ origin, paseo, signal }: Caller & { signal: AbortSignal }) {
    const id = origin?.sessionId;
    if (!id || signal.aborted) return;
    const open = this.live.get(id) ?? new Set<Paseo>();
    open.add(paseo);
    this.live.set(id, open);
    signal.addEventListener(
      'abort',
      () => {
        open.delete(paseo);
        if (!open.size) this.live.delete(id);
      },
      { once: true },
    );
  }

  // Only the permitted destinations and session ID travel with the timer. A scoped session may see fewer agents.
  async forPress({ account, origin, paseo }: Caller, ...ids: (string | null)[]): Promise<Sender> {
    if (!account && !this.scoped) return tell;
    if (!account?.permissions.includes('workspace.write')) throw new Error('Sending requires workspace.write');
    const allowed = new Map<string, string | null>();
    for (const id of ids) {
      if (!id) continue;
      const agent = paseo.agents.ref(id);
      if (await agent.refresh()) allowed.set(id, agent.workspaceId);
    }
    if (!allowed.size && ids.some(Boolean)) throw new Error('No visible recipient');
    const session = origin?.sessionId;
    return teller(agent => {
      if (!allowed.has(agent.id) || allowed.get(agent.id) !== agent.workspaceId)
        throw new Error('Recipient outside the sending session');
      // Decide after the last board read. Never retry an uncertain send as the service.
      const active = session && this.live.get(session)?.values().next().value;
      return active ? active.agents.ref(agent.id) : agent;
    });
  }
}
