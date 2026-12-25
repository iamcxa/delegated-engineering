import { useQuery } from '@tanstack/react-query';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { fleetLedger } from '../shared/ledger';
import { messages } from './messages';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & { all: boolean };

const day = (value: string) =>
  value.length === 10 || Number.isNaN(Date.parse(value))
    ? value
    : new Intl.DateTimeFormat('en-CA').format(new Date(value));
const prLabel = (value: string | undefined) => {
  const number = value && /(\d+)\D*$/u.exec(value.trim())?.[1];
  return number ? `#${number}` : value;
};

export function LedgerPanel({ theme, workspaceId, all }: Props) {
  const { t } = useTranslation(messages);
  const read = useRpc(fleetLedger);
  const colors = theme.colors;
  const query = useQuery({
    queryKey: ['fleet-ledger', workspaceId, all],
    queryFn: () => read({ workspaceId, all }),
    retry: false,
    gcTime: 0,
  });
  const say = (key: string, args?: object) => (t as (key: string, args: object) => string)(key, args ?? {});
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: colors.foreground, fontSize: 13, lineHeight: 20.8 } as const;
  const muted = { ...font, color: colors.foregroundMuted, fontSize: 12, lineHeight: 19.2 } as const;
  const data = query.data;
  return (
    <ScrollView
      testID="ledger-list"
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 }}
    >
      <View style={{ width: '100%', maxWidth: 528 }}>
        {(query.isError || !data) && (
          <Text testID="ledger-status" style={{ ...muted, paddingVertical: 14 }}>
            {say(query.isError ? 'bridgeError' : 'bridgeLoading')}
          </Text>
        )}
        {data && (
          <>
            {data.failed.length > 0 && (
              <Text testID="ledger-failed" style={{ ...muted, color: colors.statusWarning }}>
                {say('ledgerFailed', { names: data.failed.join(', ') })}
              </Text>
            )}
            {data.rows.map(entry => (
              <Text
                key={entry.projectKey + '/' + entry.workflow + '/' + entry.slug}
                testID={`ledger-row-${entry.workflow}-${entry.slug}`}
                style={{ ...muted, paddingVertical: 3 }}
              >
                {[
                  day(entry.completed),
                  entry.seat ?? say('bridgeDash'),
                  entry.goal + (entry.verdict?.toLowerCase() === 'rejected' ? ` (${say('ledgerRejected')})` : ''),
                  prLabel(entry.pr) ?? say('bridgeDash'),
                ].join(' · ')}
              </Text>
            ))}
            <Text testID="ledger-no-seat" style={{ ...text, paddingTop: 8 }}>
              {say('ledgerNoSeat', { count: data.noSeat, total: data.rows.length })}
            </Text>
          </>
        )}
      </View>
    </ScrollView>
  );
}
