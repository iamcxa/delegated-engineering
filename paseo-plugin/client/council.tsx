import { useQuery } from '@tanstack/react-query';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { councilCards } from '../shared/council';
import type { CardEvent } from '../shared/timeline';
import { cardEventLabel, councilRow } from './council-rows';
import { messages } from './messages';

type Selection = { slug: string; projectKey: string; event?: CardEvent };
type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & {
  all: boolean;
  selection: Selection | null;
  select: (card: Selection | null) => void;
};

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function CouncilPanel({ theme, workspaceId, all, selection, select }: Props) {
  const { locale, t } = useTranslation(messages);
  const read = useRpc(councilCards);
  const colors = theme.colors;
  const query = useQuery({
    queryKey: ['council-cards', workspaceId, all],
    queryFn: () => read({ workspaceId, all }),
    retry: false,
    gcTime: 0,
    refetchInterval: 30_000,
    refetchOnReconnect: false,
  });
  // jscpd:ignore-start: the same text styles stand in bridge.tsx and ledger.tsx
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: colors.foreground, fontSize: 13, lineHeight: 20.8 } as const;
  const muted = { ...font, color: colors.foregroundMuted, fontSize: 12, lineHeight: 19.2 } as const;
  // jscpd:ignore-end
  const box = { borderWidth: 1, borderColor: colors.border, borderRadius: 8 } as const;
  const heading = { ...text, fontWeight: '600' } as const;
  const status = (label: string) => (
    <Text testID="council-status" style={{ ...muted, paddingVertical: 14 }}>
      {label}
    </Text>
  );
  const translate = (key: string, args?: object) => (t as (key: string, args: object) => string)(key, args ?? {});
  const stamp = (value: string | undefined) => {
    if (!value) return undefined;
    const date = new Date(value);
    const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (date.toDateString() === new Date().toDateString()) return clock.format(date);
    return (
      new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' }).format(date) + ' ' + clock.format(date)
    );
  };
  const tone = (state: string | undefined) =>
    state === 'ruled'
      ? colors.statusSuccess
      : state === 'his'
        ? colors.accent
        : state === 'unavailable'
          ? colors.statusWarning
          : colors.foregroundMuted;
  const listed = query.data?.cards.filter(card => !card.removed) ?? [];
  const picked =
    selection &&
    query.data?.cards.find(card => card.slug === selection.slug && card.projectKey === selection.projectKey);
  const card =
    picked ||
    (selection?.event && query.data
      ? {
          slug: selection.slug,
          title: selection.event.detail,
          choice: selection.event.choice,
          verdict: selection.event.verdict,
          status: undefined,
          options: [],
          steps: [selection.event],
          askedBy: undefined,
          appliedTo: undefined,
        }
      : undefined);
  return (
    <ScrollView
      testID={selection ? 'council-detail-scroll' : 'council-list'}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: selection ? 8 : 0 }}
    >
      <View style={{ width: '100%', maxWidth: 528 }}>
        {selection && (
          <Pressable
            onPress={() => select(null)}
            accessibilityRole="button"
            testID="council-back"
            style={{ marginBottom: 8, alignSelf: 'flex-start' }}
          >
            <Text style={{ ...text, color: colors.accent }}>{t('councilBack')}</Text>
          </Pressable>
        )}
        {query.isError && status(t('councilError'))}
        {query.data?.failed.map(entry => (
          <Text key={entry} testID="council-failed" style={{ ...muted, color: colors.statusWarning }}>
            {translate('fleetReadFailed', { names: entry })}
          </Text>
        ))}
        {!query.isError &&
          (!query.data ? (
            status(t('councilLoading'))
          ) : selection ? (
            card &&
            (() => {
              const row = councilRow(card, translate);
              return (
                <View testID="council-detail" style={{ ...box, padding: 12 }}>
                  <Text style={muted}>{[t('councilTitle'), row.askedBy].filter(Boolean).join(' · ')}</Text>
                  {row.title && (
                    <Text accessibilityRole="header" style={{ ...heading, fontSize: 15, lineHeight: 24 }}>
                      {row.title}
                    </Text>
                  )}
                  {card.options.length > 0 && (
                    <Text style={muted}>
                      {t('councilOptions', {
                        options: card.options.map(([key, value]) => key + ' ' + value).join('／'),
                      })}
                    </Text>
                  )}
                  {!!row.decision && (
                    <Text style={{ ...muted, fontWeight: '600', color: tone(row.tone), marginTop: 6 }}>
                      {row.decision}
                    </Text>
                  )}
                  <Text style={muted}>{row.appliedTo}</Text>
                  {card.steps.length > 0 && (
                    <View
                      style={{
                        borderLeftWidth: 1,
                        borderColor: colors.border,
                        marginVertical: 8,
                        marginLeft: 6,
                        paddingLeft: 12,
                      }}
                    >
                      {card.steps.map(step => (
                        <View key={step.id} style={{ marginVertical: 4 }}>
                          <View
                            style={{
                              position: 'absolute',
                              left: -16,
                              top: 8,
                              width: 7,
                              height: 7,
                              borderRadius: 4,
                              backgroundColor: colors.accent,
                            }}
                          />
                          <Text style={text}>
                            {cardEventLabel(step, translate)}
                            {'　'}
                            <Text style={muted}>{stamp(step.time)}</Text>
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                  <Text style={muted}>
                    {[
                      row.minutes !== undefined ? t('councilRecordTime', { minutes: row.minutes }) : undefined,
                      t('councilReadOnly'),
                    ]
                      .filter(Boolean)
                      .join('　·　')}
                  </Text>
                </View>
              );
            })()
          ) : query.data.state !== 'found' ? (
            status(t('councilNotAdopted'))
          ) : (
            <>
              {query.data.unreadable > 0 && (
                <Text testID="council-unreadable" style={muted}>
                  {t('councilUnreadable', { count: query.data.unreadable })}
                </Text>
              )}
              {!listed.length && !query.data.failed.length && status(t('councilEmpty'))}
              {listed.map(card => {
                const row = councilRow(card, translate);
                const byline = [stamp(row.opened), row.askedBy].filter(Boolean).join(' · ');
                return (
                  <Pressable
                    key={card.projectKey + '/' + card.slug}
                    testID={`council-row-${card.slug}`}
                    accessibilityRole="button"
                    onPress={() => select(card)}
                    style={({ pressed }) => ({
                      ...box,
                      borderColor: pressed ? colors.accent : box.borderColor,
                      padding: 10,
                      marginBottom: 8,
                    })}
                  >
                    {!!byline && <Text style={muted}>{byline}</Text>}
                    {row.title && <Text style={heading}>{row.title}</Text>}
                    {!!row.decision && (
                      <Text style={{ ...muted, color: tone(row.tone), fontWeight: '600' }}>{row.decision}</Text>
                    )}
                    <Text style={muted}>{row.appliedTo}</Text>
                  </Pressable>
                );
              })}
            </>
          ))}
      </View>
    </ScrollView>
  );
}
