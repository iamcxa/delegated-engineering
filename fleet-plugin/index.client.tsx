import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from '@getpaseo/plugin/client';
import { SidebarRow } from '@getpaseo/plugin/client/ui';
import { longestWaitFirst, type Row } from './shared/inventory.ts';
import { groupProducts, productsByWorkspace } from './shared/products.ts';
import { githubReadTime, Products, useProductReads } from './client/products.tsx';
import { readingTime, readTime, type Presentation } from './client/presentation.tsx';
import { Flow } from './client/flow.tsx';
import { Events } from './client/events.tsx';
import { openQuestionPanel } from './client/open-question.ts';
import { useInventory } from './client/use-inventory.ts';
import { createReadingCache } from './client/reading-state.ts';
import { noWatchNote, workspaceRoute } from './client/workspace-route.ts';

function Entry({ openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="ListChecks" label="Fleet" onPress={() => openScreen({ screenId: 'fleet' })} />;
}

const actionLabel = { progress: '看問題', permission: '看權限' };
const stateLabel = { progress: '有問題', permission: '要權限', stuck: '卡住' };

function luminance(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return NaN;
  const channels = [1, 3, 5].map(start => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function WaitingBorder({ color }: { color: string }) {
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    let mounted = true;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 2000, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.5, duration: 2000, useNativeDriver: true }),
    ]));
    const update = (reduced: boolean) => {
      if (!mounted) return;
      if (reduced) {
        animation.stop();
        opacity.setValue(0.75);
      } else {
        animation.start();
      }
    };
    void AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => {});
    const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    return () => { mounted = false; animation.stop(); preference.remove(); };
  }, [opacity]);
  return <Animated.View pointerEvents="none" style={[
    StyleSheet.absoluteFillObject, { opacity, borderColor: color, borderWidth: 1, borderRadius: 12 },
  ]} />;
}

function elapsed(since: string | null) {
  const minutes = since ? Math.floor((Date.now() - Date.parse(since)) / 60_000) : NaN;
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 1) return '剛剛';
  if (minutes < 60) return `${minutes} 分鐘前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小時前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

export default function contribute(client: PluginClientContext) {
  const readingCache = createReadingCache();
  const lastDisconnected = new Map<string, number>();
  function Screen({ theme, host, navigation, layout }: PluginScreenProps) {
    const { width } = useWindowDimensions();
    const compact = layout.compact || width < 600;
    const scan = useInventory(host.id, readingCache, lastDisconnected);
    const workspaces = scan.data.flatMap(result => result.workspaces);
    const oldReadings = scan.readings.filter(read => read.old && read.readAt !== null);
    const oldByHost = new Map(oldReadings.map(read => [read.serverId, read.readAt!]));
    const productsList = groupProducts([...workspaces, ...oldReadings.flatMap(read => read.old!.workspaces)], scan.projects);
    const workspaceProducts = productsByWorkspace(productsList);
    const { reads: productReads, refresh: refreshGitHub } = useProductReads(host.id, productsList);
    const [failed, setFailed] = useState<string | null>(null);
    const [withoutWatch, setWithoutWatch] = useState<ReadonlySet<string>>(() => new Set());
    const [machinesOpen, setMachinesOpen] = useState(false);
    const colors = theme.colors;
    const light = theme.appearance === 'light';
    const canvas = light ? colors.surface2 : colors.surface0;
    const groupGround = light ? colors.surface0 : colors.surface1;
    const cardGround = light ? colors.surface1 : colors.surface2;
    const softAction = /^#[0-9a-f]{6}$/i.test(colors.foreground)
      ? colors.foreground + '12'
      : groupGround === cardGround ? canvas : groupGround;
    const wait = '#bc815f';
    const waitInk = light ? '#8a5231' : '#cf9674';
    const body = { color: colors.foreground, fontSize: 14, lineHeight: 21 } as const;
    const mutedOn = (ground: string) => {
      const a = luminance(ground);
      const b = luminance(colors.foregroundMuted);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5
        ? colors.foregroundMuted : colors.foreground;
    };
    const small = { color: mutedOn(cardGround), fontSize: 12, lineHeight: 18 } as const;
    const heading = { color: colors.foreground, fontSize: 18, lineHeight: 28, fontWeight: '600' } as const;
    const ui: Presentation = {
      text: body, small: { ...small, color: mutedOn(groupGround) }, heading, border: colors.border,
      group: { gap: 8, minWidth: 0, padding: 12, borderWidth: 1, borderColor: colors.border,
        borderRadius: 12, backgroundColor: groupGround },
      status: { waiting: waitInk, stuck: colors.statusDanger, running: light ? '#47474e' : '#d0d0ce', parked: mutedOn(groupGround) },
    };
    const { unread, projectsUnread } = scan;
    const countsPartial = scan.pending || unread.length > 0;
    const rows = scan.data.flatMap(result => result.rows);
    const waiting = longestWaitFirst(rows.filter(row => row.target.kind !== 'stuck'))
      .sort((a, b) => Number(a.remote) - Number(b.remote));
    const stuck = rows.filter(row => row.target.kind === 'stuck');
    const oldRows = oldReadings.flatMap(read => read.old!.rows);
    const productsPending = scan.pending || scan.projectsPending;
    const productsIncomplete = countsPartial || projectsUnread.length > 0;
    const empty = !productsPending && !productsIncomplete && !productsList.length;
    const sideBySide = !compact && width >= 1500;
    const eventSection = <Events ui={ui} internal={scan.data.flatMap(result => result.events)}
      products={productsList} reads={productReads} wide={sideBySide}
      pending={productsPending} internalPending={scan.localPending}
      workspaceUnread={Boolean(scan.local?.progressUnread || unread.length)}
      catalogUnread={unread.length > 0 || projectsUnread.length > 0} />;
    const current = scan.readings.filter(read => read.current);
    const unavailable = scan.readings.filter(read => read.unavailable);
    const pendingCount = scan.readings.filter(read => read.pending || read.projectsPending).length;
    const lastCurrent = Math.max(0, ...current.map(read => read.readAt ?? 0));
    const machineLabel = (read: (typeof scan.readings)[number]) => {
      if (read.unavailable) return `${read.machine} 連不上${read.readAt ? ' · 停在 ' + readingTime(read.readAt) : ''}`;
      if (read.pending || read.projectsPending) return read.machine + ' 讀取中…';
      return read.machine + (read.readAt ? ' · ' + readingTime(read.readAt) : '');
    };
    const hasOneUnavailable = unavailable.length === 1;
    const shortSummary = compact && hasOneUnavailable && (pendingCount > 0 || unavailable[0].machine.length > 22);
    const machineSummary = [
      current.length ? `${current.length} 台${current.length === scan.readings.length && !pendingCount ? '都' : ''}讀到了${shortSummary ? '' : ' · ' + readTime(new Date(lastCurrent).toISOString())}` : null,
      pendingCount ? `還有 ${pendingCount} 台在讀…` : null,
    ].filter(Boolean).join(' · ');
    const unavailableSummary = hasOneUnavailable ? machineLabel(unavailable[0])
      : unavailable.length > 1 ? `${unavailable.length} 台連不上` : '';
    const machineLine = [machineSummary, unavailableSummary].filter(Boolean).join(' · ');
    const footer = [
      scan.remoteReadsPending ? '其他機器讀取完會補進來。' : null,
      unread.length ? '未讀取：' + unread.join('、') : null,
      projectsUnread.length ? '專案清單未讀取：' + projectsUnread.join('、') : null,
      githubReadTime(productReads),
    ].filter(Boolean).join(' · ');

    function openDetails({ serverId, workspaceId }: Pick<Row, 'serverId' | 'workspaceId'>) {
      if (!navigation) return;
      const key = serverId + '/' + workspaceId;
      try {
        setFailed(null);
        if (workspaceRoute(serverId !== host.id, withoutWatch.has(key)).kind === 'workspace') {
          navigation.openWorkspace({ workspaceId, serverId });
          return;
        }
        const workspace = client.workspaceLayout(workspaceId);
        if (!openQuestionPanel(workspace)) {
          setWithoutWatch(previous => new Set([...previous, key]));
          return;
        }
        if (layout.compact) {
          navigation.openWorkspace({ workspaceId, serverId });
          // The phone's shared Explorer closes as navigation changes screens.
          requestAnimationFrame(() => requestAnimationFrame(() => {
            try { workspace.explorer.show(); } catch { setFailed(key); }
          }));
          return;
        }
        workspace.explorer.show();
        navigation.openWorkspace({ workspaceId, serverId });
      } catch {
        setFailed(key);
      }
    }

    function open(row: Row) {
      if (row.target.kind !== 'permission') {
        openDetails(row);
        return;
      }
      try {
        setFailed(null);
        navigation?.openAgent({ agentId: row.target.agentId, serverId: row.serverId });
      } catch {
        setFailed(row.serverId + '/' + row.workspaceId);
      }
    }

    function group(title: string, items: Row[], waits: boolean) {
      const accent = waits ? waitInk : colors.statusDanger;
      const previous = oldRows.filter(row => (row.target.kind !== 'stuck') === waits);
      return <View style={{
        flex: compact ? undefined : 1, minWidth: 0, padding: 12, gap: 8, borderWidth: 1, borderRadius: 12,
        borderColor: colors.border, backgroundColor: groupGround,
      }}>
        {waits && items.length > 0 && <WaitingBorder color={wait} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[body, { color: accent }]}>{waits ? '●' : '▲'}</Text>
          <Text accessibilityRole="header" style={heading}>{title}</Text>
          {scan.data.length > 0 && <Text style={[small, {
            minWidth: 24, lineHeight: 24, textAlign: 'center', borderRadius: 12,
            backgroundColor: waits ? wait : colors.surface1, color: waits ? '#1b1410' : colors.foreground,
          }]}>{items.length}</Text>}
          {scan.data.length > 0 && countsPartial && <Text style={small}>暫計</Text>}
          {previous.length > 0 && <Text style={small}>另有 {previous.length} 筆舊的</Text>}
        </View>
        {!items.length && !previous.length && <Text style={[small, { color: mutedOn(groupGround), paddingVertical: 12 }]}>
          {scan.pending ? '讀取中…' : unread.length ? '有資料未讀取' : waits ? '目前沒有工作區等你' : '目前沒有工作區卡住'}
        </Text>}
        {[...items, ...previous].map((row, index) => {
          const key = row.serverId + '/' + row.workspaceId;
          const product = workspaceProducts.get(key);
          const project = product?.repository ? product.name : row.project;
          const oldAt = oldByHost.get(row.serverId);
          const filled = waits && index === 0 && !row.remote && !oldAt && Boolean(navigation);
          const watchMissing = row.target.kind !== 'permission' && withoutWatch.has(key);
          const label = row.target.kind === 'stuck' || watchMissing
            ? workspaceRoute(row.remote, watchMissing).label : actionLabel[row.target.kind];
          const questionTitle = waits ? row.title : null;
          const headline = questionTitle ?? row.workspace;
          const card = {
            flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56,
            paddingVertical: 12, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8,
            borderColor: colors.border, backgroundColor: cardGround,
          } as const;
          const content = <>
            <Text style={[body, { color: accent, width: compact ? 12 : 48 }]}>{waits ? '●' : '▲'}</Text>
            <View style={{ minWidth: 0, flex: 1 }}>
              <Text style={[body, { fontWeight: '600' }]}>{headline}</Text>
              {row.target.kind === 'stuck' && row.target.reason &&
                <Text numberOfLines={compact ? undefined : 1} style={[small, { color: accent }]}>{row.target.reason}</Text>}
              <Text numberOfLines={compact ? undefined : 2} style={small}>
                {[row.remote ? row.machine : null, waits ? stateLabel[row.target.kind] : null, project,
                  questionTitle !== null ? row.workspace : null, row.remote ? null : row.machine,
                  oldAt ? readingTime(oldAt) + ' 讀到的' : elapsed(row.since)].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {!oldAt && navigation && <View style={{ alignItems: 'center', flexShrink: 0, maxWidth: 128 }}>
              <Text style={[body, {
                paddingHorizontal: 12, lineHeight: compact ? 44 : 32, borderRadius: 8,
                backgroundColor: filled ? wait : softAction,
                color: filled ? '#1b1410' : colors.foreground,
              }]}>{'↗ ' + label}</Text>
              {watchMissing && <Text style={small}>{noWatchNote}</Text>}
              {key === failed && <Text style={small}>打不開</Text>}
            </View>}
          </>;
          return oldAt || !navigation
            ? <View key={key} style={[card, oldAt ? { opacity: 0.6 } : null]}>{content}</View>
            : <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${label}，${headline}`}
              onPress={() => open(row)} style={({ pressed }) => [card, pressed && { opacity: 0.85 }]}>{content}</Pressable>;
        })}
        {waits && <Text style={[small, { color: mutedOn(groupGround) }]}>別台的題目還看不到，只有權限請求。</Text>}
      </View>;
    }

    return <ScrollView style={{ flex: 1, backgroundColor: canvas }}
      contentContainerStyle={{ padding: compact ? 12 : 24, gap: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 16 }}>
          {scan.data.length > 0 && !empty && <Text style={[small, { color: mutedOn(canvas) }]}>
            ◌ 在動 {workspaces.filter(ws => ws.state === 'running').length} · 停著 {workspaces.filter(ws => ws.state === 'parked').length}
            {countsPartial || workspaces.some(ws => !ws.state) ? ' · 暫計' : ''}
          </Text>}
          {empty && <Text style={[small, { color: mutedOn(canvas) }]}>還沒有登記工作區</Text>}
        </View>
        <Pressable accessibilityRole="button" onPress={() => {
          scan.refresh();
          void refreshGitHub();
        }}>
          <Text style={[small, { color: mutedOn(canvas), lineHeight: compact ? 44 : 32 }]}>{scan.localPending ? '讀取中…' : '↻ 重新讀取'}</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={machineLine} accessibilityState={{ expanded: machinesOpen }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        onPress={() => setMachinesOpen(open => !open)}>
        {machineSummary.length > 0 && <Text numberOfLines={1} style={[small, { minWidth: 0, flexShrink: 1, color: mutedOn(canvas) }]}>
          {machineSummary} {machinesOpen ? '▾' : '▸'}
        </Text>}
        {unavailableSummary.length > 0 && <Text numberOfLines={1} style={[small, { maxWidth: '100%', flexShrink: 0, color: colors.statusDanger }]}>
          {unavailableSummary}{machineSummary ? '' : machinesOpen ? ' ▾' : ' ▸'}
        </Text>}
      </Pressable>
      {machinesOpen && <View style={{ gap: 4 }}>
        {scan.readings.map(read => <Text key={read.serverId} style={[small, {
          color: read.unavailable ? colors.statusDanger : mutedOn(canvas),
        }]}>{machineLabel(read)}</Text>)}
      </View>}
      <View style={{ flexDirection: sideBySide ? 'row' : 'column', alignItems: 'stretch', gap: 16 }}>
        <View style={{ flex: sideBySide ? 1 : undefined, minWidth: 0, gap: 16 }}>
          <View style={{ flexDirection: compact ? 'column' : 'row', gap: 16 }}>
            {group('等你', waiting, true)}
            {group('卡住', stuck, false)}
          </View>
          <Products items={productsList} reads={productReads} ui={ui}
            wide={!compact && width >= (sideBySide ? 1950 : 1200)}
            pending={productsPending} unread={productsIncomplete} oldByHost={oldByHost} failed={failed} withoutWatch={withoutWatch}
            onOpen={navigation && openDetails} />
          {!sideBySide && eventSection}
          <Flow ui={ui} reads={productReads} stacked={compact || width < 900} empty={empty}
            incomplete={productsIncomplete || productsList.some(product => product.repositoryUnread)}
            pending={productsPending} answers={scan.local?.answers} answersUnread={scan.localError || Boolean(scan.local?.answersUnread)} />
        </View>
        {sideBySide && <View style={{ width: '30%', maxWidth: 660 }}>{eventSection}</View>}
      </View>
      {footer && <Text style={[small, { color: mutedOn(canvas) }]}>{footer}</Text>}
    </ScrollView>;
  }

  const removeScreen = client.addScreen({ id: 'fleet', title: 'Fleet', Component: Screen });
  const removeEntry = client.addSidebarHeaderItem({ id: 'fleet', title: 'Fleet', Component: Entry });
  return () => { removeEntry(); removeScreen(); readingCache.clear(); };
}
