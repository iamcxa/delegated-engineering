import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Pressable, Text, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { average7, github, githubRefreshMs, sum, type Metrics } from '../shared/github.ts';
import { workspaceStates, type Project, type Workspace } from '../shared/inventory.ts';
import { noRecord, notRead, readTime, Sparkline, stateMarks, stateWords, type Presentation } from './presentation.tsx';

export type Product = {
  id: string;
  name: string;
  repository: string | null;
  repositoryUnread: boolean;
  workspaces: Workspace[];
};
type ProductRead = { metrics?: Metrics; pending: boolean; unread: boolean };
const waitingReads: Array<() => void> = [];
let activeReads = 0;

async function rateLimited<T>(read: () => Promise<T>, signal: AbortSignal) {
  if (activeReads < 2) activeReads++;
  else await new Promise<void>(resolve => waitingReads.push(resolve));
  try {
    if (signal.aborted) throw new Error('GitHub read cancelled');
    return await read();
  } finally {
    const next = waitingReads.shift();
    if (next) next();
    else activeReads--;
  }
}

export function groupProducts(workspaces: Workspace[], projects: Project[]) {
  const byProject = new Map<string, string | null>();
  const occupied = new Set<string>();
  for (const space of workspaces) {
    if (space.projectId) occupied.add(space.serverId + '/' + space.projectId);
    if (space.projectId && space.repository) {
      const id = space.serverId + '/' + space.projectId;
      const previous = byProject.get(id);
      byProject.set(id, previous === undefined || previous === space.repository ? space.repository : null);
    }
  }
  const products = new Map<string, Product>();
  for (const space of workspaces) {
    const project = space.projectId ? space.serverId + '/' + space.projectId : null;
    const repository = space.repository ?? (project && byProject.get(project)) ?? null;
    const id = repository ? 'repo:' + repository : project ?? 'unassigned';
    const product = products.get(id) ?? {
      id, name: space.project ?? repository ?? '未歸屬', repository, repositoryUnread: false, workspaces: [],
    };
    product.workspaces.push(space);
    product.repositoryUnread ||= !repository && space.repositoryUnread;
    products.set(id, product);
  }
  for (const project of projects) {
    const id = project.serverId + '/' + project.projectId;
    if (!occupied.has(id)) products.set(id, {
      id, name: project.name, repository: null, repositoryUnread: project.git, workspaces: [],
    });
  }
  return [...products.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
}

export function useProductReads(host: string, products: Product[]) {
  const readGitHub = useRpc(github);
  const client = useQueryClient();
  const repos = [...new Set(products.flatMap(product => product.repository ? [product.repository] : []))];
  const options = (repository: string, force = false) => ({
    queryKey: ['fleet', 'github', host, repository],
    queryFn: ({ signal }: { signal: AbortSignal }) => rateLimited(() => readGitHub({ repository, force }), signal),
    staleTime: force ? 0 : githubRefreshMs,
    refetchInterval: githubRefreshMs,
    retry: false,
  });
  const queries = useQueries({ queries: repos.map(repository => options(repository)) });
  const reads = new Map<string, ProductRead>();
  repos.forEach((repo, index) => {
    const query = queries[index];
    reads.set(repo, { metrics: query.data, pending: query.isPending, unread: query.isError || query.data?.readAt === null });
  });
  return { reads, refresh: () => Promise.allSettled(repos.map(repository => client.fetchQuery(options(repository, true)))) };
}

export type ProductReads = ReturnType<typeof useProductReads>['reads'];

export function githubReadTime(reads: ProductReads) {
  const times = [...reads.values()].flatMap(read => read.metrics?.readAt ? [read.metrics.readAt] : []).sort();
  if (!times.length) return null;
  return `GitHub 讀取 ${readTime(times[0])}${times.at(-1) === times[0] ? '' : '–' + readTime(times.at(-1)!)}`;
}

function valueText(value: string | number | null | undefined, fallback: string) {
  return value == null ? fallback : String(value);
}

const columns = [
  { title: '產品', weight: 1.23 },
  { title: '工作區', weight: 1.7 },
  { title: '每天合併 14 天', weight: 1.18 },
  { title: '7 日均', weight: 0.52 },
  { title: '發版 14 天', weight: 0.66 },
  { title: '開著的 PR', weight: 1.0 },
  { title: 'issue 14 天', weight: 0.86 },
  { title: 'CI 失敗 7 天', weight: 0.82 },
  { title: '上次合併', weight: 0.9 },
];

export function Products({ items, reads, ui, wide, pending, unread, onOpen }: {
  items: Product[];
  reads: ProductReads;
  ui: Presentation;
  wide: boolean;
  pending: boolean;
  unread: boolean;
  onOpen?: (workspace: Workspace) => void;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);

  function row(product: Product) {
    const read = product.repository ? reads.get(product.repository) : undefined;
    const metrics = read?.metrics;
    const fallback = read?.pending ? '讀取中…' : product.repository || product.repositoryUnread ? notRead : noRecord;
    const opened = expanded.includes(product.id);
    const counts = workspaceStates.map(state => ({ state, count: product.workspaces.filter(ws => ws.state === state).length }));
    const states = <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
      {counts.filter(({ count }) => count).map(({ state, count }) =>
        <Text key={state} style={[ui.small, { color: ui.status[state] }]}>{stateMarks[state]} {stateWords[state]} {count}</Text>)}
      {!product.workspaces.length && <Text style={ui.small}>{pending ? '讀取中…' : unread ? notRead : '沒有工作區'}</Text>}
      {product.workspaces.some(ws => ws.stateIncomplete) && <Text style={ui.small}>部分未讀取</Text>}
    </View>;
    const cell = (text: string | number | null | undefined) => <Text style={ui.small}>{valueText(text, fallback)}</Text>;
    const cells: ReactNode[] = [
      <Text style={[ui.text, { fontWeight: '600' }]}>{product.name}</Text>,
      states,
      metrics?.merges ? <Sparkline values={metrics.merges} days={metrics.days} ui={ui} /> : cell(null),
      cell(metrics?.merges && average7(metrics.merges)),
      cell(metrics?.releases && sum(metrics.releases)),
      metrics?.openPRs ? cell(`${metrics.openPRs.total} · 草稿 ${metrics.openPRs.draft} · 超過 7 天 ${metrics.openPRs.older}`) : cell(null),
      metrics?.issues ? cell(`${sum(metrics.issues)}${metrics.releaseBotIssues ? `（發版機器人 ${metrics.releaseBotIssues}）` : ''}`) : cell(null),
      cell(metrics?.failedRuns),
      cell(metrics?.lastMerge ? new Date(metrics.lastMerge).toLocaleDateString('zh-TW') :
        metrics && !metrics.lastMergeUnread ? noRecord : null),
    ];
    return <View key={product.id}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: opened }}
        accessibilityLabel={`${product.name}，${opened ? '收合' : '展開'}`}
        onPress={() => setExpanded(previous => opened ? previous.filter(id => id !== product.id) : [...previous, product.id])}
        style={{ flexDirection: 'row', alignItems: 'center', flexWrap: wide ? 'nowrap' : 'wrap',
          gap: wide ? 8 : 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: ui.border, minHeight: 44 }}>
        {cells.map((content, index) => <View key={columns[index].title} style={wide
          ? { flex: columns[index].weight, minWidth: 0 }
          : { minWidth: 0, flexBasis: index < 3 ? '88%' : '42%', flexGrow: 1 }}>
          {!wide && index > 1 && <Text style={ui.small}>{columns[index].title}</Text>}
          {content}
        </View>)}
        <Text style={ui.small}>{opened ? '⌃' : '⌄'}</Text>
      </Pressable>
      {opened && <View style={{ paddingBottom: 8, gap: 4 }}>
        {product.workspaces.filter(ws => ws.state === 'running' || ws.state === 'parked' || !ws.state).map(ws =>
          <Pressable key={ws.serverId + '/' + ws.workspaceId} accessibilityRole="button" disabled={!onOpen}
            onPress={() => onOpen?.(ws)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 }}>
            <Text style={[ui.small, ws.state && { color: ui.status[ws.state] }]}>
              {ws.state ? `${stateMarks[ws.state]} ${stateWords[ws.state]}` : notRead}
            </Text>
            <Text style={[ui.text, { flex: 1 }]} numberOfLines={1}>{ws.workspace}{ws.remote ? ' · ' + ws.machine : ''}</Text>
            <View>
              <Text style={ui.small}>↗ 開工作區</Text>
              {(ws.remote || !onOpen) && <Text style={ui.small}>還沒試過能不能開</Text>}
            </View>
          </Pressable>)}
        {product.workspaces.some(ws => ws.state === 'waiting' || ws.state === 'stuck') &&
          <Text style={ui.small}>等你和卡住的工作區列在上面。</Text>}
        {!product.workspaces.length && <Text style={ui.small}>{pending ? '讀取中…' : unread ? notRead : '沒有工作區'}</Text>}
      </View>}
    </View>;
  }

  return <View style={ui.group}>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 }}>
      <Text accessibilityRole="header" style={ui.heading}>各產品</Text>
      {items.length > 0 && <Text style={ui.small}>
        {unread ? '工作區數字暫計 · ' : ''}每天合併的長條，每列各自計算比例
      </Text>}
    </View>
    {!items.length && <Text style={ui.small}>{pending ? '讀取中…' : unread ? '有資料未讀取' : '登記工作區後，這裡會列出各產品。'}</Text>}
    {items.length > 0 && wide && <View style={{ flexDirection: 'row', gap: 8, paddingRight: 14 }}>
      {columns.map(column => <Text key={column.title} style={[ui.small, { flex: column.weight, minWidth: 0 }]}>{column.title}</Text>)}
    </View>}
    {items.map(row)}
  </View>;
}
