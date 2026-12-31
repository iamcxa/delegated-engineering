import { createInterface } from 'node:readline';
import type { ChildProcess } from 'node:child_process';
import type { Paseo } from './send-answer.ts';

type Agents = Paseo['agents'];
type Agent = Awaited<ReturnType<Agents['list']>>['entries'][number]['agent'];

async function current(api: Agents) {
  const all = new Map<string, Agent>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const { entries, pageInfo } = await api.list({ includeBackground: true, page: { limit: 200, cursor } });
    for (const { agent } of entries) all.set(agent.id, agent);
    if (!pageInfo.hasMore) return all;
    cursor = pageInfo.nextCursor ?? undefined;
    if (!cursor || seen.has(cursor)) throw Error('Incomplete agent list');
    seen.add(cursor);
  }
}

// Only a complete service listing plus a lookup can establish that an absent signer is gone.
// An archived signer can still connect an old run to its owner.
async function complete(api: Agents, all: Map<string, Agent>, ids: string[]) {
  const seen = new Set(ids);
  for (let i = 0; i < ids.length; ) {
    const batch = ids.slice(i, i + 2);
    await Promise.all(
      batch.map(async id => {
        const agent = all.get(id) ?? (await api.ref(id).refresh())?.agent;
        if (!agent) return;
        if (agent.id !== id || (!all.has(id) && !agent.archivedAt)) throw Error('Agent list changed');
        all.set(id, agent);
        const parent = agent.labels?.['paseo.parent-agent-id'];
        if (parent && !seen.has(parent)) {
          seen.add(parent);
          ids.push(parent);
        }
      }),
    );
    i += batch.length;
  }
  return [...all.values()].map(({ id, title, status, createdAt, archivedAt, workspaceId, labels }) => ({
    id,
    name: title,
    status,
    createdAt,
    archivedAt,
    workspaceId,
    labels,
  }));
}

export function roster(api: Agents) {
  const open = current(api).catch(() => undefined);
  return (child: ChildProcess) => {
    if (!child.stderr) return child.stdin?.end();
    const lines = createInterface({ input: child.stderr });
    lines.once('line', line => {
      const prefix = 'watch-agents ';
      if (!line.startsWith(prefix)) return child.stdin?.end('null\n');
      void open
        .then(all => all && complete(api, all, JSON.parse(line.slice(prefix.length))))
        .catch(() => undefined)
        .then(rows => child.stdin?.end(JSON.stringify(rows ?? null) + '\n'));
    });
  };
}
