import type { RpcOutput } from '@getpaseo/plugin';
import type { Identity } from '../shared/activity.ts';
import type { recent } from '../shared/recent';
import { inProgress } from '../shared/page-merge.ts';
import { compareEvents, rowKey } from '../shared/event-order.ts';

type Snapshot = RpcOutput<typeof recent>;
export type Event = Snapshot['events'][number];
type Agent = Snapshot['catalog'][number];
export type Catalog = Snapshot['catalog'];

export const eventTypes = {
  idle: '◷',
  waiting: '▷',
  unwait: '✓',
  expired: '⌛︎',
  context: '△',
  look: '◎',
  renew: '↻',
  channel: '⇢',
  stop: '□',
  ack: '✓',
  sendFailed: '!',
  endsSoon: '◈',
  continuity: '≡',
  waitingNotice: '◴',
  cardActivity: '◇',
  other: '◇',
};

export type EventType = keyof typeof eventTypes;

export function eventType(event: Event): EventType {
  if (event.cardEvent) return 'cardActivity';
  switch (event.action) {
    case 'WAIT': return 'waiting';
    case 'LOOK': return 'look';
    case 'UNWAIT': return 'unwait';
    case 'RENEW': return 'renew';
    case 'CHANNEL': return 'channel';
    case 'STOP': return 'stop';
    case 'ACK': return 'ack';
    case 'SEND-FAILED': return 'sendFailed';
    case 'ALERT':
    case 'JOURNAL':
      switch (event.condition) {
        case 'idle':
        case 'expired':
        case 'context': return event.condition;
        case 'waiting': return 'waitingNotice';
        case 'ends-soon': return 'endsSoon';
        case 'continuity-note-request':
        case 'continuity-readback-request': return 'continuity';
      }
  }
  return 'other';
}

export function identityKey(identity: Identity | null): string {
  return identity ? JSON.stringify([identity.host, identity.id]) : 'unknown';
}

export function formatMessage(message: string, locale: string): string {
  const normalized = message.replace(/\r\n?|[\u2028\u2029]/gu, '\n');
  if (normalized.includes('\n')) return normalized;
  if (typeof Intl.Segmenter === 'function') {
    const sentences = new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(message);
    return Array.from(sentences, ({ segment }) => segment.trimEnd()).join('\n');
  }
  return message.replace(/([。！？]|[.!?](?=\s))[^\S\r\n]*(?=\S)/gu, '$1\n');
}

export function matchesEvent(
  event: Event, type: EventType | '', watched: string, keyword: string, labels: string[],
): boolean {
  if ((type && eventType(event) !== type) || (watched && identityKey(event.subject) !== watched)) return false;
  const term = keyword.trim().toLowerCase();
  return !term || [...labels, event.message].some((value) => value.toLowerCase().includes(term));
}

export { compareEvents, rowKey };

export function connectedServer(
  recordedHost: string, currentServerId: string, hosts: readonly {
    serverId: string; label: string; status: string;
  }[],
): string | undefined {
  if (recordedHost === 'local') {
    const current = hosts.find((host) => host.serverId === currentServerId);
    return !current || current.status === 'online' ? currentServerId : undefined;
  }
  const exact = hosts.find((host) => host.serverId === recordedHost);
  if (exact) return exact.status === 'online' ? exact.serverId : undefined;
  const byLabel = hosts.filter((host) => host.label === recordedHost);
  return byLabel.length === 1 && byLabel[0].status === 'online' ? byLabel[0].serverId : undefined;
}

export function indexCatalog(catalog: Agent[]): Map<string, Agent | null> {
  const entries = new Map<string, Agent | null>();
  for (const agent of catalog) {
    const key = identityKey(agent);
    entries.set(key, entries.has(key) ? null : agent);
  }
  return entries;
}

export function registrarKey(event: Event) {
  return event.registrar ? identityKey(event.registrar) : event.registrarSeat ? 'seat' : identityKey(null);
}

function groupIdentity(event: Event): Identity | null {
  return event.registrar ?? event.recipient;
}

export function registrarDirectory(ordered: Event[], catalog: ReturnType<typeof indexCatalog>) {
  const identities = new Map<string, Identity>();
  const registrars = new Set<string>();
  for (const event of ordered) {
    const owner = groupIdentity(event);
    if (owner) identities.set(identityKey(owner), owner);
    if (event.registrar) registrars.add(registrarKey(event));
  }

  const parents = new Map<string, string>();
  // The newest recorded watcher relationship takes precedence over labels.
  for (const event of ordered) {
    if (!event.registrar || !event.subject) continue;
    const child = identityKey(event.subject);
    const parent = registrarKey(event);
    if (child !== parent && registrars.has(child) && !parents.has(child)) parents.set(child, parent);
  }
  for (const child of registrars) {
    const agent = catalog.get(child);
    const parentId = agent?.labels['paseo.parent-agent-id'];
    if (!agent || !parentId || parents.has(child)) continue;
    const parent = identityKey({ host: agent.host, id: parentId });
    if (child !== parent && registrars.has(parent)) parents.set(child, parent);
  }

  const checked = new Set<string>();
  for (const child of registrars) {
    const chain = new Set<string>();
    let key: string | undefined = child;
    while (key && !checked.has(key) && !chain.has(key)) {
      chain.add(key);
      key = parents.get(key);
    }
    if (key && chain.has(key)) {
      let member = key;
      do {
        const parent = parents.get(member)!;
        parents.delete(member);
        member = parent;
      } while (member !== key);
    }
    for (const member of chain) checked.add(member);
  }
  return { identities, parents };
}

export type RegistrarGroup = {
  key: string;
  identity: Identity | null;
  latest: Event;
  own: Event[];
  children: Map<string, RegistrarGroup>;
};

const nestedLevels = 5;

export function groupByRegistrar(ordered: Event[], { identities, parents }: ReturnType<typeof registrarDirectory>) {
  const roots = new Map<string, RegistrarGroup>();
  function group(groups: Map<string, RegistrarGroup>, key: string, latest: Event): RegistrarGroup {
    const existing = groups.get(key);
    if (existing) return existing;
    const created = { key, identity: identities.get(key) ?? null, latest, own: [], children: new Map() };
    groups.set(key, created);
    return created;
  }

  for (const event of ordered) {
    const key = identityKey(groupIdentity(event));
    const ancestors: string[] = [];
    for (let parent = parents.get(key); parent; parent = parents.get(parent)) ancestors.push(parent);
    let level = roots;
    for (const parent of ancestors.reverse().slice(0, nestedLevels)) level = group(level, parent, event).children;
    group(level, key, event).own.push(event);
  }
  return [...roots.values()];
}

export function liveCatalog(
  identities: readonly (Identity | null | undefined)[], currentServerId: string,
  hosts: readonly { serverId: string; label: string; status: string }[],
  snapshots: readonly { key: string; title?: string | null; items: readonly { id: string; hostId: string }[] }[],
): Agent[] {
  const catalog: Agent[] = [];
  const seen = new Set<string>();
  for (const identity of identities) {
    if (!identity || seen.has(identityKey(identity))) continue;
    seen.add(identityKey(identity));
    const serverId = connectedServer(identity.host, currentServerId, hosts);
    const entry = serverId && snapshots.find(group => group.items.some(item => item.id === identity.id && item.hostId === serverId));
    if (!entry) continue;
    const [, , parent]: [string, string, string | null] = JSON.parse(entry.key);
    const title = entry.title?.trim() || identity.id;
    catalog.push({ ...identity, title: { en: title, 'zh-Hant': title }, labels: parent ? { 'paseo.parent-agent-id': parent } : {} });
  }
  return catalog;
}

type WatchStates = Record<string, { subject: Event['subject']; registrar: Event['registrar']; currentWatch?: Event['currentWatch'] } | null>;

export function applyWatches(events: Event[], watches: WatchStates | undefined): Event[] {
  if (!watches) return events;
  return events.map(event => {
    const state = event.watchId === undefined ? undefined : watches[event.watchId];
    if (state === undefined || (!event.subject && !event.currentWatch)) return event;
    if (state === null) return event.inProgress ? { ...event, inProgress: false } : event;
    const next = { ...event, subject: state.subject, registrar: state.registrar, currentWatch: state.currentWatch };
    if (event.action === 'WAIT') next.inProgress = inProgress(state.currentWatch, event.waitId, event.time ? Date.parse(event.time) : NaN);
    return next;
  });
}

export function insertAppended(loaded: Event[], appended: Event[]): Event[] {
  const known = new Set(loaded.map(rowKey));
  const added = appended.filter(event => {
    const key = rowKey(event);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
  return added.length ? [...loaded, ...added].sort(compareEvents) : loaded;
}
