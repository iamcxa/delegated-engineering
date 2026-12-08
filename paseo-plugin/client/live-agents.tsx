import { useEffect } from 'react';
import { useAgents, useHosts } from '@getpaseo/plugin/client';
import type { Identity } from '../shared/activity.ts';
import { liveCatalog, type Catalog, type Event } from './events';

export function LiveAgentNames({ hostId, events, targets, onCatalog }: {
  hostId: string;
  events: Event[];
  targets: Identity[];
  onCatalog: (catalog: Catalog) => void;
}) {
  const hosts = useHosts();
  const snapshots = useAgents({ groupBy: (snapshot) => ({
    key: JSON.stringify([snapshot.hostId, snapshot.id, snapshot.parentAgentId]),
    title: snapshot.title ?? undefined,
  }) });
  useEffect(() => {
    onCatalog(liveCatalog([...events.flatMap(event => [event.subject, event.registrar, event.recipient]), ...targets], hostId, hosts, snapshots));
  }, [events, targets, hostId, hosts, snapshots, onCatalog]);
  return null;
}
