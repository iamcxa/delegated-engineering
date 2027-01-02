import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { groupEvents, groupTimeline, inTimeline, type FleetEvent } from '../shared/events.ts';
import { dayKey, daysThrough } from '../shared/github-day.ts';
import type { Product } from '../shared/products.ts';
import type { ProductReads } from './products.tsx';
import { noRecord, notRead, readTime, type Presentation } from './presentation.tsx';

const eventLabels = {
  issue: 'issue', merge: '合併', release: '發版', ask: '問你',
  answer: '你答了', finished: '做完了', deliverable: '產出',
};
const eventKinds = Object.keys(eventLabels) as FleetEvent['kind'][];
const pageSize = 30;

function EventRow({ event, ui, repositoryLabel }: { event: FleetEvent; ui: Presentation; repositoryLabel?: string }) {
  const detail = [event.workspace ? repositoryLabel ?? event.project : null, event.workspace, event.machine,
    event.releaseBot ? '發版機器人' : null, event.unread ? '未讀' : null]
    .filter(Boolean).join(' · ');
  return <View style={{ minHeight: 36, flexDirection: 'row', gap: 8, paddingBottom: 4 }}>
    <Text style={[ui.small, { width: 48 }]}>{event.kind === 'release' ? '◇ 發版' : eventLabels[event.kind]}</Text>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[ui.text, { fontWeight: '600' }]}>{event.ref ? event.ref + ' ' : ''}{event.title}</Text>
      {detail && <Text style={ui.small}>{detail}</Text>}
    </View>
    <Text style={ui.small} accessibilityLabel={new Date(event.at).toLocaleString('zh-TW')}>{readTime(event.at)}</Text>
  </View>;
}

function EventList({ events, ui, now, repositoryLabel }: {
  events: FleetEvent[]; ui: Presentation; now: Date; repositoryLabel?: string;
}) {
  const [visible, setVisible] = useState(pageSize);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = groupTimeline(events);
  const recent = daysThrough(now, 2);
  return <>
    {groups.slice(0, visible).map((group, index) => {
      const current = group[0];
      const day = dayKey(new Date(current.at));
      const previous = index ? dayKey(new Date(groups[index - 1][0].at)) : null;
      const open = expanded[current.id] ?? false;
      return <View key={current.id} style={{ gap: 4 }}>
        {previous !== day && <Text style={ui.small}>{day === recent[1] ? '今天' : day === recent[0] ? '昨天' : day}</Text>}
        {group.length === 1 ? <EventRow event={current} ui={ui} repositoryLabel={repositoryLabel} /> : <>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
            accessibilityLabel={`合併 ${group.length} 個 PR`}
            onPress={() => setExpanded(states => ({ ...states, [current.id]: !open }))}
            style={{ flexDirection: 'row', gap: 8, minHeight: 44, alignItems: 'center' }}>
            <Text style={[ui.small, { width: 48 }]}>{open ? '▾' : '▸'} 合併</Text>
            <Text style={[ui.text, { flex: 1 }]}>{group.length} 個 PR</Text>
            <Text style={ui.small}>{readTime(group.at(-1)!.at)}–{readTime(current.at)}</Text>
          </Pressable>
          {open && <View style={{ paddingLeft: 8 }}>
            {group.map(event => <EventRow key={event.id} event={event} ui={ui} repositoryLabel={repositoryLabel} />)}
          </View>}
        </>}
      </View>;
    })}
    {groups.length > visible && <Pressable accessibilityRole="button" onPress={() => setVisible(visible + pageSize)}
      style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={ui.small}>顯示更多事件</Text>
    </Pressable>}
  </>;
}

export function Events({ ui, internal, products, reads, wide, pending, internalPending, workspaceUnread, catalogUnread }: {
  ui: Presentation;
  internal: FleetEvent[];
  products: Product[];
  reads: ProductReads;
  wide: boolean;
  pending: boolean;
  internalPending: boolean;
  workspaceUnread: boolean;
  catalogUnread: boolean;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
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
  const inside = internal.filter(event => inTimeline(event.at, now));
  const internalIds = new Set(inside.map(event => event.id));
  const groups = groupEvents([...inside, ...outside], products);

  return <View style={ui.group}>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
      <Text accessibilityRole="header" style={ui.heading}>事件</Text>
      <Text style={ui.small}>按 repo · 昨天起</Text>
    </View>
    <Text style={ui.small}>問你、做完了只有這台機器的；其他機器只列 GitHub。</Text>
    {workspaceUnread && <Text style={ui.small}>部分工作區或 Progress 事件未讀取。</Text>}
    {externalUnread && <Text style={ui.small}>部分 GitHub 事件未讀取。</Text>}
    {!inside.length && <Text style={ui.small}>工作區事件 · {internalPending ? '讀取中…' : workspaceUnread ? notRead : '昨天起沒有紀錄'}</Text>}
    {!outside.length && <Text style={ui.small}>GitHub 事件 · {externalPending ? '讀取中…' : externalUnread ? notRead :
      !sources.length ? noRecord : '昨天起沒有紀錄'}</Text>}
    {botIssues > 0 && <Text style={ui.small}>發版機器人開了 {botIssues} 個 issue</Text>}
    {groups.map(group => {
      const open = expanded[group.id] ?? (wide && Boolean(group.repository));
      const partial = (internalPending || workspaceUnread) && group.events.some(event => internalIds.has(event.id));
      const counts = eventKinds.flatMap(kind => {
        const count = group.events.filter(event => event.kind === kind).length;
        return count ? [`${eventLabels[kind]} ${count}`] : [];
      }).join(' · ');
      return <View key={group.id} style={{ borderTopWidth: 1, borderTopColor: ui.border }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
          accessibilityLabel={`${group.name}，${counts}${partial ? '，暫計' : ''}`}
          onPress={() => setExpanded(states => ({ ...states, [group.id]: !open }))}
          style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, minHeight: 44, paddingVertical: 10 }}>
          <Text style={[ui.text, { fontWeight: '600', flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%' }]}>
            {open ? '▾' : '▸'} {group.name}
          </Text>
          <Text style={[ui.small, { flexShrink: 1 }]}>{counts}{partial ? '（暫計）' : ''}</Text>
        </Pressable>
        {open && <EventList events={group.events} ui={ui} now={now} repositoryLabel={group.repository ? group.name : undefined} />}
      </View>;
    })}
  </View>;
}
