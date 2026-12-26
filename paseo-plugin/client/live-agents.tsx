import { useEffect } from 'react';
import { useAgents, useHosts } from '@getpaseo/plugin/client';
import type { Identity } from '../shared/recent.ts';
import { liveCatalog, type Catalog } from './catalog';

export function LiveAgentNames({
  hostId,
  targets,
  onCatalog,
}: {
  hostId: string;
  targets: Identity[];
  onCatalog: (catalog: Catalog) => void;
}) {
  const hosts = useHosts();
  const snapshots = useAgents({
    groupBy: snapshot => ({
      key: JSON.stringify([snapshot.hostId, snapshot.id, snapshot.parentAgentId]),
      title: snapshot.title ?? undefined,
    }),
  });
  useEffect(() => {
    onCatalog(liveCatalog(targets, hostId, hosts, snapshots));
  }, [targets, hostId, hosts, snapshots, onCatalog]);
  return null;
}
