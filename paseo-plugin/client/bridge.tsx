import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { bridgeCards, type BridgeCard } from '../shared/bridge';
import { messages } from './messages';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & { all: boolean };

export function BridgePanel({ theme, workspaceId, all }: Props) {
  const { locale, t } = useTranslation(messages);
  const read = useRpc(bridgeCards);
  const colors = theme.colors;
  const red = (colors as Record<string, string>).statusDanger ?? '#e5484d';
  const [unreadableOpen, setUnreadableOpen] = useState(false);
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
  const say = (key: string, args?: object) => (t as (key: string, args: object) => string)(key, args ?? {});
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
  const pr = (card: BridgeCard) => card.pr ? [`#${card.pr.number}`, card.pr.state, card.pr.draft ? 'draft' : undefined,
    card.prMissing === 'prReadFailed' || card.prMissing === 'prNoState' ? say('bridgePrUnavailable') : undefined].filter(Boolean).join(' ') : undefined;
  const problemLine = (problem: NonNullable<BridgeCard['waitingProblem']>) =>
    say('bridgeWaitingProblem_' + problem.cause, { value: problem.value }) + ' ' + say('bridgeWaitingExpected');
  const status = (label: string) => <Text testID="bridge-status" style={{ ...muted, paddingVertical: 14 }}>{label}</Text>;
  const data = query.data;
  const row = (entry: BridgeCard) => <View key={entry.projectKey + '/' + entry.workflow + '/' + entry.slug}
    testID={`bridge-row-${entry.workflow}-${entry.slug}`}
    style={{ ...box, borderLeftWidth: 4, borderLeftColor: red, padding: 10, marginBottom: 8 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
      <Text style={muted}>{entry.workflow + '/' + entry.slug}</Text>
      <View testID={`bridge-badge-${entry.slug}`} style={{ backgroundColor: red, borderRadius: 4, paddingHorizontal: 6, alignSelf: 'flex-start' }}>
        <Text style={{ ...muted, color: '#ffffff', fontWeight: '600' }}>{say('bridgeBadge', { count: entry.quietMinutes ?? 0 })}</Text>
      </View>
    </View>
    <Text style={heading}>{entry.title ?? entry.slug}</Text>
    <Text style={muted}>{[entry.stage, age(entry.stageSince)].filter(Boolean).join(' · ')}</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      <Text style={muted}>{say('bridgeWorker') + ' ' + (agent(entry.worker) ?? say('bridgeDash'))}</Text>
      <Text style={muted}>{say('bridgeOfficer') + ' ' + (agent(entry.firstOfficer) ?? say('bridgeDash'))}</Text>
      <Text style={muted}>{say('bridgePr') + ' ' + (pr(entry) ?? say('bridgeDash'))}</Text>
    </View>
  </View>;
  let body: ReactNode = null;
  if (data && data.state !== 'found') body = status(say('bridgeNotAdopted'));
  else if (data) {
    const stalled = data.cards.filter(entry => entry.stalled).sort((a, b) => (b.quietMinutes ?? 0) - (a.quietMinutes ?? 0));
    const problems = data.cards.filter(entry => entry.waitingProblem);
    const unreadable = data.unreadable + data.unrootedNotices.length + problems.length;
    body = <>
      <View testID="bridge-number-stalled" style={{ ...box, borderColor: stalled.length > 0 ? red : box.borderColor, padding: 8, marginBottom: 8 }}>
        <Text style={{ ...heading, fontSize: 20, lineHeight: 26, color: stalled.length > 0 ? red : colors.foreground }}>{stalled.length}</Text>
        <Text style={muted}>{say('bridgeStalledTile', { minutes: data.quietMinutes })}</Text>
      </View>
      {(data.missing.agents || data.missing.journal) && <Text testID="bridge-source-missing" style={muted}>
        {[data.missing.agents && say('bridgeAgentsMissing', { why: data.missing.agents }), data.missing.journal && say('bridgeJournalMissing', { why: data.missing.journal })].filter(Boolean).join(' · ')}</Text>}
      {unreadable > 0 && <View>
        <Pressable testID="bridge-group-unreadable" accessibilityRole="button" accessibilityState={{ expanded: unreadableOpen }}
          onPress={() => setUnreadableOpen(!unreadableOpen)} style={{ ...box, padding: 10, marginBottom: 8 }}>
          <Text style={heading}>{(unreadableOpen ? '▾ ' : '▸ ') + say('bridgeUnreadable', { count: unreadable })}</Text>
        </Pressable>
        {unreadableOpen && <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
          {problems.map(entry => <Text key={entry.projectKey + entry.workflow + entry.slug} testID={`bridge-problem-${entry.slug}`} style={{ ...muted, color: colors.statusWarning }}>{`${entry.workflow}/${entry.slug} · ${say('bridgeWaitingFieldProblem')} · ${problemLine(entry.waitingProblem!)}`}</Text>)}
          {data.unreadableCards.map(entry => <Text key={entry.workflow + entry.slug} style={muted}>{`${entry.slug ? entry.workflow + '/' + entry.slug : entry.workflow} · ${reason(entry.reason)}`}</Text>)}
          {data.unrootedNotices.map(entry => <Text key={entry.id} style={muted}>{`${entry.kind} · ${stamp(entry.queuedAt) ?? ''} · ${reason(entry.reason)}`}</Text>)}
        </View>}
      </View>}
      {!data.cards.length && status(say('bridgeEmpty'))}
      {stalled.length > 0 ? stalled.map(row) : data.cards.length > 0 && <Text testID="bridge-all-clear" style={{ ...text, color: colors.statusSuccess, marginBottom: 8 }}>{say('bridgeAllClear')}</Text>}
    </>;
  }
  return (
    <ScrollView testID="bridge-list" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 }}>
      <View style={{ width: '100%', maxWidth: 528 }}>
        {query.isError && status(say('bridgeError'))}
        {!query.isError && !data && status(say('bridgeLoading'))}
        {body}
      </View>
    </ScrollView>
  );
}
