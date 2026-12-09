import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { bridgeCards, type BridgeCard } from '../shared/bridge';
import { cardEventLabel } from './council-rows';
import { messages } from './messages';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & { all: boolean };
type Missing = keyof BridgeCard['missing'];

export function BridgePanel({ theme, workspaceId, all }: Props) {
  const { locale, t } = useTranslation(messages);
  const read = useRpc(bridgeCards);
  const colors = theme.colors;
  const [selected, select] = useState<string | null>(null);
  const [oldOpen, setOldOpen] = useState(false);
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
  const absent = (card: BridgeCard, field: Missing) => t('bridgeMissing', { field: t(('bridgeField_' + field) as 'bridgeField_stage'), why: card.missing[field] ?? '' });
  const agent = (card: BridgeCard, field: 'worker' | 'firstOfficer') => {
    const value = card[field];
    return value ? [value.name ?? value.id, value.status].filter(Boolean).join(' · ') : absent(card, field);
  };
  const pr = (card: BridgeCard) => card.pr ? `#${card.pr.number} ${card.pr.state}${card.pr.draft ? ' draft' : ''}` : absent(card, 'pr');
  const noticeLine = (notice: BridgeCard['notices'][number]) => t('bridgeNotice', {
    queued: stamp(notice.queuedAt) ?? '', notified: stamp(notice.notifiedAt) ?? t('bridgeNone'), acknowledged: stamp(notice.acknowledgedAt) ?? t('bridgeNone'),
  });
  const status = (label: string, id = 'bridge-status') => <Text testID={id} style={{ ...muted, paddingVertical: 14 }}>{label}</Text>;
  const data = query.data;
  const key = (card: BridgeCard) => card.projectKey + '/' + card.workflow + '/' + card.slug;
  const card = data?.cards.find(entry => key(entry) === selected);
  const numbers = data && [
    ['stalled', t('bridgeStalled', { minutes: data.quietMinutes }), data.numbers.stalled],
    ['undelivered', t('bridgeUndelivered'), data.numbers.undelivered],
    ['idle', t('bridgeIdleOfficers'), data.numbers.idleFirstOfficers],
    ['today', t('bridgeDeliveredToday'), data.numbers.deliveredToday],
  ] as const;
  return (
    <ScrollView testID={card ? 'bridge-detail-scroll' : 'bridge-list'} style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 }}>
      <View style={{ width: '100%', maxWidth: 528 }}>
        {query.isError && status(t('bridgeError'))}
        {!query.isError && !data && status(t('bridgeLoading'))}
        {data && card && <>
          <Pressable onPress={() => select(null)} accessibilityRole="button" testID="bridge-back" style={{ marginBottom: 8, alignSelf: 'flex-start' }}>
            <Text style={{ ...text, color: colors.accent }}>{t('councilBack')}</Text>
          </Pressable>
          <View testID="bridge-card-detail" style={{ ...box, padding: 12 }}>
            <Text style={muted}>{card.workflow + '/' + card.slug}</Text>
            <Text accessibilityRole="header" style={{ ...heading, fontSize: 15, lineHeight: 24 }}>{card.title ?? card.slug}</Text>
            <Text style={muted}>{[card.stage ?? absent(card, 'stage'), age(card.stageSince) ?? absent(card, 'stageSince')].join(' · ')}</Text>
            <Text style={muted}>{t('bridgeWorker')}{'　'}{agent(card, 'worker')}</Text>
            <Text style={muted}>{t('bridgeOfficer')}{'　'}{agent(card, 'firstOfficer')}</Text>
            <Text style={muted}>{t('bridgePr')}{'　'}{pr(card)}</Text>
            {card.notices.map(notice => <Text key={notice.id} style={muted}>{noticeLine(notice)}</Text>)}
            {card.steps.length > 0 ? <View style={{ borderLeftWidth: 1, borderColor: colors.border, marginVertical: 8, marginLeft: 6, paddingLeft: 12 }}>
              {card.steps.map(step => <View key={step.id} style={{ marginVertical: 4 }}>
                <View style={{ position: 'absolute', left: -16, top: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent }} />
                <Text style={text}>{cardEventLabel(step, translate)}{'　'}<Text style={muted}>{stamp(step.time)}</Text></Text>
              </View>)}
            </View> : <Text style={{ ...muted, marginTop: 8 }}>{absent(card, 'stageSince')}</Text>}
          </View>
        </>}
        {data && !card && (data.state !== 'found' ? status(t('bridgeNotAdopted')) : <>
          {numbers && <View testID="bridge-numbers" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {numbers.map(([id, label, value]) => <View key={id} testID={`bridge-number-${id}`} style={{ ...box, padding: 8, minWidth: 118, flexGrow: 1 }}>
              <Text style={{ ...heading, fontSize: 20, lineHeight: 26 }}>{value}</Text>
              <Text style={muted}>{label}</Text>
            </View>)}
          </View>}
          {(data.missing.agents || data.missing.journal) && <Text testID="bridge-source-missing" style={muted}>
            {[data.missing.agents && t('bridgeAgentsMissing', { why: data.missing.agents }), data.missing.journal && t('bridgeJournalMissing', { why: data.missing.journal })].filter(Boolean).join(' · ')}</Text>}
          {data.unreadable > 0 && <Text style={muted}>{t('councilUnreadable', { count: data.unreadable })}</Text>}
          {!data.cards.length && status(t('bridgeEmpty'))}
          {data.cards.map(entry => <Pressable key={key(entry)} testID={`bridge-row-${entry.workflow}-${entry.slug}`}
            accessibilityRole="button" onPress={() => select(key(entry))}
            style={({ pressed }) => ({ ...box, borderColor: pressed ? colors.accent : entry.stalled ? colors.statusWarning : box.borderColor, padding: 10, marginBottom: 8 })}>
            <Text style={muted}>{entry.workflow + '/' + entry.slug}</Text>
            <Text style={heading}>{entry.title ?? entry.slug}</Text>
            <Text style={{ ...muted, color: entry.stalled ? colors.statusWarning : muted.color }}>
              {[entry.stage ?? absent(entry, 'stage'), age(entry.stageSince) ?? absent(entry, 'stageSince'), entry.stalled ? t('bridgeStalledMark') : undefined].filter(Boolean).join(' · ')}
            </Text>
            <Text style={muted}>{t('bridgeWorker')} {agent(entry, 'worker')}</Text>
            <Text style={muted}>{t('bridgeOfficer')} {agent(entry, 'firstOfficer')}</Text>
            <Text style={muted}>{t('bridgePr')} {pr(entry)}</Text>
            {entry.notices.slice(0, 1).map(notice => <Text key={notice.id} style={muted}>{noticeLine(notice)}</Text>)}
          </Pressable>)}
          <Pressable testID="bridge-old-watches" accessibilityRole="button" accessibilityState={{ expanded: oldOpen }}
            onPress={() => setOldOpen(!oldOpen)} style={{ ...box, padding: 10, marginTop: 8 }}>
            <Text style={heading}>{(oldOpen ? '▾ ' : '▸ ') + t('bridgeOldWatches', { date: data.oldWatches.before, count: data.oldWatches.count })}</Text>
          </Pressable>
          {oldOpen && data.oldWatches.rows.map(watch => <View key={watch.id} testID={`bridge-old-${watch.id}`} style={{ paddingVertical: 4, paddingHorizontal: 10 }}>
            <Text style={text}>{watch.id}{'　'}{watch.targetName ?? ''}</Text>
            <Text style={muted}>{[stamp(watch.createdAt), watch.registrar === 'seat' ? t('seatRegistrar') : watch.registrar?.slice(0, 8), watch.stopReason].filter(Boolean).join(' · ')}</Text>
          </View>)}
          {oldOpen && data.oldWatches.count > data.oldWatches.rows.length && <Text style={muted}>{t('bridgeOldMore', { shown: data.oldWatches.rows.length, count: data.oldWatches.count })}</Text>}
        </>)}
      </View>
    </ScrollView>
  );
}
