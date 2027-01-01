import { z } from 'zod';
import { dayKey, daysThrough } from './github-day.ts';
import { productsByWorkspace, repositoryNames, unassignedProduct, type Product } from './products.ts';

const timestamp = z.iso.datetime({ offset: true });
export const fleetEvent = z.object({
  id: z.string(),
  kind: z.enum(['issue', 'merge', 'release', 'ask', 'answer', 'finished', 'deliverable']),
  at: timestamp,
  title: z.string(),
  ref: z.string().optional(),
  workspace: z.string().optional(),
  workspaceId: z.string().optional(),
  serverId: z.string().optional(),
  project: z.string().optional(),
  repository: z.string().optional(),
  machine: z.string().optional(),
  unread: z.boolean().optional(),
  releaseBot: z.boolean().optional(),
});

export type FleetEvent = z.infer<typeof fleetEvent>;

export function groupEvents(events: FleetEvent[], products: Product[]) {
  const byWorkspace = productsByWorkspace(products);
  const byRepository = new Map<string, Product>();
  for (const product of products) {
    if (product.repository) byRepository.set(product.repository, product);
  }
  const names = repositoryNames([...byRepository.keys(), ...events.flatMap(event => event.repository ?? [])]);
  const groups = new Map<string, { id: string; name: string; repository: string | null; events: FleetEvent[] }>();
  for (const event of events) {
    const workspace = event.serverId && event.workspaceId ? byWorkspace.get(event.serverId + '/' + event.workspaceId) : undefined;
    const product = workspace ?? (event.repository ? byRepository.get(event.repository) : undefined);
    const id = product?.id ?? (event.repository ? 'repo:' + event.repository : unassignedProduct.id);
    const repository = product?.repository ?? event.repository ?? null;
    const name = repository ? names.get(repository) ?? repository : product?.name ?? unassignedProduct.name;
    const group = groups.get(id) ?? { id, name, repository, events: [] };
    group.events.push(event);
    groups.set(id, group);
  }
  const ordered = [...products.flatMap(product => groups.get(product.id) ?? [])];
  for (const product of products) groups.delete(product.id);
  return [...ordered, ...groups.values()];
}

export function inTimeline(at: string, now: Date) {
  if (!timestamp.safeParse(at).success) return false;
  const time = new Date(at);
  return time.getTime() <= now.getTime() && dayKey(time) >= daysThrough(now, 2)[0];
}

export function groupTimeline(events: FleetEvent[]) {
  const sorted = [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const groups: FleetEvent[][] = [];
  for (const event of sorted) {
    const last = groups.at(-1)?.[0];
    if (event.kind === 'merge' && last?.kind === 'merge' &&
      (last.repository ?? last.project) === (event.repository ?? event.project) &&
      dayKey(new Date(last.at)) === dayKey(new Date(event.at))) groups.at(-1)!.push(event);
    else groups.push([event]);
  }
  return groups;
}
