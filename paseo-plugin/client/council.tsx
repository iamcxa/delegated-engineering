import { useQuery } from '@tanstack/react-query';
import { ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { councilCards } from '../shared/council';
import { councilRow } from './council-rows';
import { messages } from './messages';

export function CouncilPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const { t } = useTranslation(messages);
  const read = useRpc(councilCards);
  const colors = theme.colors;
  const query = useQuery({
    queryKey: ['council-cards', workspaceId],
    queryFn: () => read({ workspaceId }),
    retry: false,
    gcTime: 0,
    refetchInterval: 30_000,
    refetchOnReconnect: false,
  });
  const muted = { color: colors.foregroundMuted, fontSize: 12 } as const;
  const status = (text: string) => <Text testID="council-status" style={{ ...muted, padding: 14 }}>{text}</Text>;
  if (query.isError) return status(t('councilError'));
  if (!query.data) return status(t('councilLoading'));
  if (query.data.state !== 'found') return status(t('councilNotAdopted'));
  return (
    <ScrollView testID="council-list" contentContainerStyle={{ padding: 10, gap: 8 }}>
      {query.data.unreadable > 0 && <Text testID="council-unreadable" style={muted}>{t('councilUnreadable', { count: query.data.unreadable })}</Text>}
      {query.data.cards.length === 0 && <Text testID="council-empty" style={muted}>{t('councilEmpty')}</Text>}
      {query.data.cards.map(card => {
        const row = councilRow(card, (key, args) => (t as (key: string, args: object) => string)(key, args ?? {}));
        return (
          <View key={row.key} testID={`council-row-${row.key}`} style={{ gap: 3, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}>
            <Text style={muted}>{row.date} · {row.askedBy}</Text>
            <Text selectable style={{ color: colors.foreground, fontWeight: '600' }}>{row.title}</Text>
            <Text style={{ color: colors.foreground }}>{row.decision}</Text>
            <Text selectable style={muted}>{row.appliedTo}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}
