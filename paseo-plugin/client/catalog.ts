import type { RpcOutput } from '@getpaseo/plugin';
import type { Identity, recent } from '../shared/recent';

type Agent = RpcOutput<typeof recent>['catalog'][number];
export type Catalog = Agent[];

export function identityKey(identity: Identity | null): string {
  return identity ? JSON.stringify([identity.host, identity.id]) : 'unknown';
}

export function connectedServer(
  recordedHost: string,
  currentServerId: string,
  hosts: readonly {
    serverId: string;
    label: string;
    status: string;
  }[],
): string | undefined {
  if (recordedHost === 'local') {
    const current = hosts.find(host => host.serverId === currentServerId);
    return !current || current.status === 'online' ? currentServerId : undefined;
  }
  const exact = hosts.find(host => host.serverId === recordedHost);
  if (exact) return exact.status === 'online' ? exact.serverId : undefined;
  const byLabel = hosts.filter(host => host.label === recordedHost);
  return byLabel.length === 1 && byLabel[0].status === 'online' ? byLabel[0].serverId : undefined;
}

export function liveCatalog(
  identities: readonly (Identity | null | undefined)[],
  currentServerId: string,
  hosts: readonly { serverId: string; label: string; status: string }[],
  snapshots: readonly { key: string; title?: string | null; items: readonly { id: string; hostId: string }[] }[],
): Agent[] {
  const catalog: Agent[] = [];
  const seen = new Set<string>();
  for (const identity of identities) {
    if (!identity || seen.has(identityKey(identity))) continue;
    seen.add(identityKey(identity));
    const serverId = connectedServer(identity.host, currentServerId, hosts);
    const entry =
      serverId &&
      snapshots.find(group => group.items.some(item => item.id === identity.id && item.hostId === serverId));
    if (!entry) continue;
    const [, , parent]: [string, string, string | null] = JSON.parse(entry.key);
    const title = entry.title?.trim() || identity.id;
    catalog.push({
      ...identity,
      title: { en: title, 'zh-Hant': title },
      labels: parent ? { 'paseo.parent-agent-id': parent } : {},
    });
  }
  return catalog;
}
