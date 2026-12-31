import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { groupTimeline, inTimeline, type FleetEvent } from '../shared/events.ts';
import { dayKey, daysThrough } from '../shared/github-day.ts';
import type { Product, ProductReads } from './products.tsx';
import { noRecord, notRead, readTime, type Presentation } from './presentation.tsx';

const eventLabels = {
  issue: 'issue', merge: '合併', release: '發版', ask: '問你',
  answer: '你答了', finished: '做完了', deliverable: '產出',
};
const eventMarks = { issue: '●', merge: '⑂', release: '◇', ask: '?', answer: '✓', finished: '✓', deliverable: '□' };
const pageSize = 30;

function EventList({ events, ui, now }: { events: FleetEvent[]; ui: Presentation; now: Date }) {
  const [visible, setVisible] = useState(pageSize);
  const groups = groupTimeline(events);
  const recent = daysThrough(now, 2);
  return <>
    {groups.slice(0, visible).map((group, index) => {
      const current = group[0];
      const day = dayKey(new Date(current.at));
      const previous = index ? dayKey(new Date(groups[index - 1][0].at)) : null;
      const next = index + 1 < Math.min(visible, groups.length) ? dayKey(new Date(groups[index + 1][0].at)) : null;
      const folded = group.length > 1;
      const title = folded ? `${current.project ?? '產品'} 合併 ${group.length} 個 PR` : current.title;
      const ref = folded ? group.length + ' 個' : current.ref;
      const detail = folded ? readTime(group.at(-1)!.at) + '–' + readTime(current.at)
        : [current.project, current.workspace, current.machine, eventLabels[current.kind], current.unread ? '未讀' : null]
          .filter(Boolean).join(' · ');
      return <View key={current.id} style={{ gap: 4 }}>
        {previous !== day && <Text style={ui.small}>{day === recent[1] ? '今天' : day === recent[0] ? '昨天' : day}</Text>}
        <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'stretch', gap: 8, paddingBottom: 4 }}>
          <View style={{ width: 16, alignItems: 'center' }}>
            <Text style={ui.small}>{eventMarks[current.kind]}</Text>
            {next === day && <View style={{ flex: 1, minHeight: 6, width: 1, backgroundColor: ui.small.color, opacity: 0.35 }} />}
          </View>
          {ref && <Text style={[ui.small, { width: 40, fontWeight: '600' }]}>{ref}</Text>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[ui.text, { fontWeight: '600' }]}>{title}</Text>
            <Text style={ui.small}>{detail}</Text>
          </View>
          <Text style={ui.small} accessibilityLabel={new Date(current.at).toLocaleString('zh-TW')}>{readTime(current.at)}</Text>
        </View>
      </View>;
    })}
    {groups.length > visible && <Pressable accessibilityRole="button" onPress={() => setVisible(visible + pageSize)}
      style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={ui.small}>顯示更多事件</Text>
    </Pressable>}
  </>;
}

export function Events({ ui, internal, products, reads, pending, internalPending, workspaceUnread, catalogUnread }: {
  ui: Presentation;
  internal: FleetEvent[];
  products: Product[];
  reads: ProductReads;
  pending: boolean;
  internalPending: boolean;
  workspaceUnread: boolean;
  catalogUnread: boolean;
}) {
  const [showInternal, setShowInternal] = useState(false);
  const now = new Date();
  const sources = [...reads.values()];
  const externalPending = pending || sources.some(source => source.pending);
  const externalUnread = catalogUnread || products.some(product => product.repositoryUnread) ||
    sources.some(source => source.unread || (source.metrics &&
      (!source.metrics.issues || !source.metrics.merges || !source.metrics.releases)));
  const outside = products.flatMap(product => {
    const repo = product.repository;
    const metrics = repo ? reads.get(repo)?.metrics : undefined;
    return (metrics?.events ?? []).filter(event => inTimeline(event.at, now))
      .map(event => ({ ...event, project: product.name, repository: repo ?? undefined }));
  });
  const botIssues = outside.filter(event => event.kind === 'issue' && event.releaseBot).length;
  const external = outside.filter(event => !(event.kind === 'issue' && event.releaseBot));
  const inside = internal.filter(event => inTimeline(event.at, now));

  return <View style={ui.group}>
    <Text accessibilityRole="header" style={ui.heading}>事件</Text>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: showInternal }}
      onPress={() => setShowInternal(!showInternal)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8,
        borderTopWidth: 1, borderTopColor: ui.border, minHeight: 44 }}>
      <Text style={[ui.text, { fontWeight: '600' }]}>對內</Text>
      <Text style={[ui.small, { flex: 1 }]}>
        {inside.length > 0 ? `${inside.length} 筆${internalPending || workspaceUnread ? '（暫計）' : ''} · ` : ''}
        問你、你答了、做完了、產出（昨天起）
      </Text>
      <Text style={ui.small}>{showInternal ? '⌃' : '⌄'}</Text>
    </Pressable>
    {showInternal && <>
      {workspaceUnread && <Text style={ui.small}>部分工作區或 Progress 事件未讀取。</Text>}
      {inside.length ? <EventList events={inside} ui={ui} now={now} />
        : <Text style={ui.small}>{internalPending ? '讀取中…' : workspaceUnread ? notRead : '昨天起沒有對內事件'}</Text>}
    </>}
    <View style={{ borderTopWidth: 1, borderTopColor: ui.border, paddingTop: 8, gap: 8 }}>
      <Text accessibilityRole="header" style={[ui.text, { fontWeight: '600' }]}>對外</Text>
      <Text style={ui.small}>
        issue、合併、發版（昨天起）{botIssues ? ` · 發版機器人開了 ${botIssues} 個 issue` : ''}
      </Text>
      {externalUnread && <Text style={ui.small}>部分 GitHub 事件未讀取。</Text>}
      {external.length ? <EventList events={external} ui={ui} now={now} />
        : <Text style={ui.small}>{externalPending ? '讀取中…' : externalUnread ? notRead :
          !sources.length ? noRecord : botIssues ? '其他對外事件沒有紀錄' : '昨天起沒有對外事件'}</Text>}
    </View>
  </View>;
}
