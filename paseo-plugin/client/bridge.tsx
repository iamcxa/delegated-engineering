import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { bridgeCards, type BridgeCard } from '../shared/bridge';
import { cardEventLabel } from './council-rows';
import { messages } from './messages';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & { all: boolean };
type Missing = keyof BridgeCard['missing'];
type Filter = 'stalled' | 'undelivered' | 'idle';
const fields: Missing[] = ['stage', 'stageSince', 'worker', 'firstOfficer', 'pr'];

export function BridgePanel({ theme, workspaceId, all }: Props) {
  const { locale, t } = useTranslation(messages);
  const read = useRpc(bridgeCards);
  const colors = theme.colors;
  const red = (colors as Record<string, string>).statusDanger ?? '#e5484d';
  const [selected, select] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (name: string) => setOpen(value => ({ ...value, [name]: !value[name] }));
  const query = useQuery({
    queryKey: ['bridge-cards', workspaceId, all],
    queryFn: () => read({ workspaceId, all }),
    retry: false,
    gcTime: 0,
    refetchInterval: 30_000,
    refetchOnReconnect: false,
  });
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: colors.foreground, fontSize: 13, lineHeight: 20.8 } as const;
  const muted = { ...font, color: colors.foregroundMuted, fontSize: 12, lineHeight: 19.2 } as const;
  const heading = { ...text, fontWeight: '600' } as const;
  const box = { borderWidth: 1, borderColor: colors.border, borderRadius: 8 } as const;
  const translate = (key: string, args?: object) => (t as (key: string, args: object) => string)(key, args ?? {});
  const say = translate;
  const reason = (code: string) => say('bridgeReason_' + code);
  const stamp = (value: string | undefined) => {
    if (!value) return undefined;
    const date = new Date(value);
    const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (date.toDateString() === new Date().toDateString()) return clock.format(date);
    return new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' }).format(date) + ' ' + clock.format(date);
  };
  const age = (value: string | undefined) => {
    const minutes = value ? Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000)) : undefined;
    if (minutes === undefined || Number.isNaN(minutes)) return undefined;
    if (minutes < 60) return t('compactMinutes', { count: minutes });
    if (minutes < 1440) return t('compactHours', { count: Math.floor(minutes / 60) });
    return t('compactDays', { count: Math.floor(minutes / 1440) });
  };
  const agent = (value: BridgeCard['worker']) => value ? [value.name ?? value.id, value.status].filter(Boolean).join(' · ') : undefined;
  const prNumber = (value: string | undefined) => { const number = value && /(\d+)\D*$/u.exec(value.trim())?.[1]; return number ? `#${number}` : value; };
  const pr = (card: BridgeCard) => card.pr ? [`#${card.pr.number}`, card.pr.state, card.pr.draft ? 'draft' : undefined].filter(Boolean).join(' ') : undefined;
  const noticeLine = (notice: BridgeCard['notices'][number]) => say('bridgeNoticeLine', {
    queued: stamp(notice.queuedAt) ?? '', notified: stamp(notice.notifiedAt) ?? say('bridgeNone'), acknowledged: stamp(notice.acknowledgedAt) ?? say('bridgeNone'),
  });
  const status = (label: string, id = 'bridge-status') => <Text testID={id} style={{ ...muted, paddingVertical: 14 }}>{label}</Text>;
  const data = query.data;
  const key = (card: BridgeCard) => card.projectKey + '/' + card.workflow + '/' + card.slug;
  const card = data?.cards.find(entry => key(entry) === selected);
  const counts = (entry: BridgeCard, name: Filter) => name === 'stalled' ? entry.stalled : name === 'undelivered' ? entry.undelivered > 0 : entry.idleOfficer;
  const tile = (name: Filter, label: string, value: number) => <Pressable key={name} testID={`bridge-number-${name}`} accessibilityRole="button"
    accessibilityState={{ selected: filter === name }} onPress={() => setFilter(filter === name ? null : name)}
    style={{ ...box, borderColor: filter === name ? colors.accent : value > 0 && name === 'stalled' ? red : box.borderColor, padding: 8, minWidth: 100, flexGrow: 1, flexBasis: 0 }}>
    <Text style={{ ...heading, fontSize: 20, lineHeight: 26, color: value > 0 && name === 'stalled' ? red : colors.foreground }}>{value}</Text>
    <Text style={muted}>{label}</Text>
  </Pressable>;
  const badge = (label: string, id: string) => <View testID={id} style={{ backgroundColor: red, borderRadius: 4, paddingHorizontal: 6, alignSelf: 'flex-start' }}>
    <Text style={{ ...muted, color: '#ffffff', fontWeight: '600' }}>{label}</Text>
  </View>;
  const group = (name: string, label: string, content: ReactNode) => <View key={name}>
    <Pressable testID={`bridge-group-${name}`} accessibilityRole="button" accessibilityState={{ expanded: !!open[name] }} onPress={() => toggle(name)}
      style={{ ...box, padding: 10, marginBottom: 8 }}>
      <Text style={heading}>{(open[name] ? '▾ ' : '▸ ') + label}</Text>
    </Pressable>
    {open[name] && content}
  </View>;
  const row = (entry: BridgeCard) => {
    const owner = agent(entry.worker);
    return <Pressable key={key(entry)} testID={`bridge-row-${entry.workflow}-${entry.slug}`} accessibilityRole="button" onPress={() => select(key(entry))}
      style={({ pressed }) => ({ ...box, borderColor: pressed ? colors.accent : box.borderColor, borderLeftWidth: entry.stalled ? 4 : 1,
        borderLeftColor: entry.stalled ? red : box.borderColor, padding: 10, marginBottom: 8 })}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={muted}>{entry.workflow + '/' + entry.slug}</Text>
        {entry.stalled && badge(say('bridgeBadge', { count: entry.quietMinutes ?? 0 }), `bridge-badge-${entry.slug}`)}
      </View>
      <Text style={heading}>{entry.title ?? entry.slug}</Text>
      <Text style={muted}>{[entry.stage, age(entry.stageSince)].filter(Boolean).join(' · ')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <Text style={muted}>{say('bridgeWorker')}</Text>
        {owner ? <Text style={muted}>{owner}</Text> : entry.dispatched ? <View testID={`bridge-noowner-${entry.slug}`} style={{ backgroundColor: red, borderRadius: 4, paddingHorizontal: 6 }}>
          <Text style={{ ...muted, color: '#ffffff', fontWeight: '600' }}>{say('bridgeNoOwner')}</Text></View> : <Text style={muted}>{say('bridgeDash')}</Text>}
        <Text style={muted}>{say('bridgeOfficer') + ' ' + (agent(entry.firstOfficer) ?? say('bridgeDash'))}</Text>
        <Text style={muted}>{say('bridgePr') + ' ' + (pr(entry) ?? say('bridgeDash'))}</Text>
      </View>
      {entry.notices.slice(0, 1).map(notice => <Text key={notice.id} style={muted}>{noticeLine(notice)}</Text>)}
    </Pressable>;
  };
  const day = (value: string) => value.length === 10 ? value : new Intl.DateTimeFormat('en-CA').format(new Date(value));
  const ledger = (value: NonNullable<typeof data>['ledger']) => group('ledger', say('bridgeLedger', { count: value.rows.length }), <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
    {value.failed.length > 0 && <Text testID="bridge-ledger-failed" style={{ ...muted, color: red }}>{say('bridgeLedgerFailed', { names: value.failed.join(', ') })}</Text>}
    {value.rows.map(entry => <Text key={entry.projectKey + entry.workflow + entry.slug} testID={`bridge-ledger-${entry.workflow}-${entry.slug}`} style={{ ...muted, paddingVertical: 2 }}>
      {[day(entry.completed), entry.seat ?? say('bridgeDash'), entry.goal + (entry.verdict?.toLowerCase() === 'rejected' ? ` (${say('bridgeLedgerRejected')})` : ''),
        prNumber(entry.pr) ?? say('bridgeDash')].join(' · ')}</Text>)}
    <Text testID="bridge-ledger-noseat" style={{ ...text, paddingTop: 6 }}>{say('bridgeLedgerNoSeat', { count: value.noSeat, total: value.rows.length })}</Text>
  </View>);
  let body: ReactNode = null;
  if (data && data.state !== 'found') body = status(say('bridgeNotAdopted'));
  else if (data) {
    const rows = filter ? data.cards.filter(entry => counts(entry, filter)) : data.cards;
    const stalled = data.cards.filter(entry => entry.stalled).sort((a, b) => (b.quietMinutes ?? 0) - (a.quietMinutes ?? 0));
    const healthy = data.cards.filter(entry => !entry.stalled);
    body = <>
      <View testID="bridge-numbers" style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
        {tile('stalled', say('bridgeStalledTile', { minutes: data.quietMinutes }), data.numbers.stalled)}
        {tile('undelivered', say('bridgeUndelivered'), data.numbers.undelivered)}
        {tile('idle', say('bridgeIdleOfficers'), data.numbers.idleFirstOfficers)}
      </View>
      <Text testID="bridge-delivered-today" style={{ ...muted, marginBottom: 8 }}>{say('bridgeDeliveredFoot', { count: data.numbers.deliveredToday })}</Text>
      {(data.missing.agents || data.missing.journal) && <Text testID="bridge-source-missing" style={muted}>
        {[data.missing.agents && say('bridgeAgentsMissing', { why: data.missing.agents }), data.missing.journal && say('bridgeJournalMissing', { why: data.missing.journal })].filter(Boolean).join(' · ')}</Text>}
      {data.unreadable + data.unrootedNotices.length > 0 && group('unreadable', say('bridgeUnreadable', { count: data.unreadable + data.unrootedNotices.length }), <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
        {data.unreadableCards.map(entry => <Text key={entry.workflow + entry.slug} style={muted}>{`${entry.slug ? entry.workflow + '/' + entry.slug : entry.workflow} · ${reason(entry.reason)}`}</Text>)}
        {data.unrootedNotices.map(entry => <Text key={entry.id} style={muted}>{`${entry.kind} · ${stamp(entry.queuedAt) ?? ''} · ${reason(entry.reason)}`}</Text>)}
      </View>)}
      {filter && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <Text style={muted}>{say('bridgeFilter', { name: filter === 'stalled' ? say('bridgeStalledTile', { minutes: data.quietMinutes }) : filter === 'undelivered' ? say('bridgeUndelivered') : say('bridgeIdleOfficers') })}</Text>
        <Pressable testID="bridge-clear-filter" accessibilityRole="button" onPress={() => setFilter(null)}><Text style={{ ...muted, color: colors.accent }}>{say('bridgeClearFilter')}</Text></Pressable>
      </View>}
      {filter === 'idle' && <Text testID="bridge-idle-names" style={{ ...text, marginBottom: 8 }}>
        {say('bridgeIdleNames', { names: data.idleOfficers.map(officer => officer.name ?? officer.id).join('、') || say('bridgeNone') })}</Text>}
      {!data.cards.length && status(say('bridgeEmpty'))}
      {filter ? <>{rows.map(row)}{filter === 'undelivered' && data.orphanNotices.map(entry => <View key={entry.id} testID={`bridge-orphan-${entry.id}`} style={{ ...box, padding: 10, marginBottom: 8 }}>
        <Text style={muted}>{say('bridgeOrphan', { name: [entry.workflow, entry.slug].filter(Boolean).join('/') || entry.id, notified: stamp(entry.notifiedAt) ?? '' })}</Text></View>)}</> : <>
        {stalled.length > 0 ? stalled.map(row) : data.cards.length > 0 && <Text testID="bridge-all-clear" style={{ ...text, color: colors.statusSuccess, marginBottom: 8 }}>{say('bridgeAllClear')}</Text>}
        {healthy.length > 0 && group('healthy', say('bridgeHealthy', { count: healthy.length }), healthy.map(row))}
        {data.unclassified.length > 0 && group('unclassified', say('bridgeUnclassified', { count: data.unclassified.length }), <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
          {data.unclassified.map(entry => <Text key={entry.workflow + entry.slug} style={muted}>{`${entry.workflow}/${entry.slug} · ${entry.title ?? ''} · ${reason(entry.reason)}`}</Text>)}
        </View>)}
      </>}
      {ledger(data.ledger)}
      {group('old', say('bridgeOldWatches', { date: data.oldWatches.before, count: data.oldWatches.count }), <View>
        {data.oldWatches.rows.map(watch => <View key={watch.id} testID={`bridge-old-${watch.id}`} style={{ paddingVertical: 4, paddingHorizontal: 10 }}>
          <Text style={text}>{watch.id}{'　'}{watch.targetName ?? ''}</Text>
          <Text style={muted}>{[stamp(watch.createdAt), watch.registrar === 'seat' ? say('seatRegistrar') : watch.registrar?.slice(0, 8), watch.stopReason].filter(Boolean).join(' · ')}</Text>
        </View>)}
      </View>)}
    </>;
  }
  const lastStage = card && [...card.steps].reverse().find(step => step.event === 'opened' || step.event === 'stage');
  return (
    <ScrollView testID={card ? 'bridge-detail-scroll' : 'bridge-list'} style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 }}>
      <View style={{ width: '100%', maxWidth: 528 }}>
        {query.isError && status(say('bridgeError'))}
        {!query.isError && !data && status(say('bridgeLoading'))}
        {data && card && <>
          <Pressable onPress={() => select(null)} accessibilityRole="button" testID="bridge-back" style={{ marginBottom: 8, alignSelf: 'flex-start' }}>
            <Text style={{ ...text, color: colors.accent }}>{t('councilBack')}</Text>
          </Pressable>
          <View testID="bridge-card-detail" style={{ ...box, padding: 12 }}>
            <Text style={muted}>{card.workflow + '/' + card.slug}</Text>
            <Text accessibilityRole="header" style={{ ...heading, fontSize: 15, lineHeight: 24 }}>{card.title ?? card.slug}</Text>
            <Text style={muted}>{say('bridgeNow') + '　' + card.stage + (age(card.stageSince) ? '　' + age(card.stageSince) : '')}</Text>
            {card.stalled && badge(say('bridgeBadge', { count: card.quietMinutes ?? 0 }), 'bridge-detail-badge')}
            <Text style={muted}>{say('bridgeWorker')}{'　'}{agent(card.worker) ?? say('bridgeDash')}</Text>
            <Text style={muted}>{say('bridgeOfficer')}{'　'}{agent(card.firstOfficer) ?? say('bridgeDash')}</Text>
            <Text style={muted}>{say('bridgePr')}{'　'}{pr(card) ?? say('bridgeDash')}</Text>
            {fields.filter(field => card.missing[field]).map(field => <Text key={field} testID={`bridge-missing-${field}`} style={muted}>
              {say('bridgeField_' + field)}{'　'}{reason(card.missing[field]!)}</Text>)}
            {card.notices.length ? card.notices.map(notice => <Text key={notice.id} style={muted}>{noticeLine(notice)}</Text>)
              : <Text testID="bridge-no-notice" style={muted}>{say('bridgeNoNotice')}</Text>}
            {card.steps.length > 0 && <View style={{ borderLeftWidth: 1, borderColor: colors.border, marginVertical: 8, marginLeft: 6, paddingLeft: 12 }}>
              {card.steps.map(step => <View key={step.id} style={{ marginVertical: 4 }}>
                <View style={{ position: 'absolute', left: -16, top: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: step === lastStage ? red : colors.accent }} />
                <Text style={text}>{cardEventLabel(step, translate)}{'　'}<Text style={muted}>{stamp(step.time)}</Text>
                  {step === lastStage && <Text style={{ ...muted, fontWeight: '600' }}>{'　' + say('bridgeCurrent', { age: age(step.time) ?? '' })}</Text>}</Text>
              </View>)}
            </View>}
          </View>
        </>}
        {data && !card && body}
      </View>
    </ScrollView>
  );
}
