import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { bridgeCards, type BridgeCard } from '../shared/bridge';
import { rowUnknownNote, sourceUnknownNote, type UnknownNote } from './bridge-rows';
import { messages } from './messages';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'workspaceId'> & { all: boolean };

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function BridgePanel({ theme, workspaceId, all }: Props) {
  const { t } = useTranslation(messages);
  const read = useRpc(bridgeCards);
  const colors = theme.colors;
  const red = (colors as Record<string, string>).statusDanger ?? '#e5484d';
  const [unreadableOpen, setUnreadableOpen] = useState(false);
  const [unjudgedOpen, setUnjudgedOpen] = useState(false);
  const query = useQuery({
    queryKey: ['bridge-cards', workspaceId, all],
    queryFn: () => read({ workspaceId, all }),
    retry: false,
    gcTime: 0,
    refetchInterval: 30_000,
    refetchOnReconnect: false,
  });
  // jscpd:ignore-start: the same text styles stand in council.tsx and ledger.tsx
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: colors.foreground, fontSize: 13, lineHeight: 20.8 } as const;
  const muted = { ...font, color: colors.foregroundMuted, fontSize: 12, lineHeight: 19.2 } as const;
  // jscpd:ignore-end
  const heading = { ...text, fontWeight: '600' } as const;
  const box = { borderWidth: 1, borderColor: colors.border, borderRadius: 8 } as const;
  const say = (key: string, args?: object) => (t as (key: string, args: object) => string)(key, args ?? {});
  const reason = (code: string) => say('bridgeReason_' + code);
  const prText = (card: BridgeCard) =>
    card.pr
      ? ['PR', `#${card.pr.number}`, card.pr.state, card.pr.draft ? 'draft' : undefined].filter(Boolean).join(' ')
      : card.prMissing === 'prReadFailed' || card.prMissing === 'prNoState'
        ? 'PR ' + say('bridgePrUnavailable')
        : card.prMissing === 'prUnparsed'
          ? 'PR ' + say('bridgePrUnparsed')
          : say('bridgeNoPr');
  const quietParts = (minutes: number) => {
    const days = Math.floor(minutes / 1440),
      hours = Math.floor((minutes % 1440) / 60),
      rest = minutes % 60;
    const parts: [number, string][] = days
      ? [
          [days, 'Day'],
          [hours, 'Hour'],
        ]
      : hours
        ? [
            [hours, 'Hour'],
            [rest, 'Minute'],
          ]
        : [[rest, 'Minute']];
    return parts
      .filter(([count], index) => index === 0 || count > 0)
      .map(([count, unit]) => ({ count, unit: say('bridgeUnit' + unit) }));
  };
  const film = 'rgba(229,72,77,0.09)';
  const person = (label: string, value: BridgeCard['worker'], id: string) => (
    <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Text style={muted}>{label}</Text>
      {value ? (
        <>
          <View
            testID={`bridge-dot-${id}`}
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              borderWidth: 1,
              borderColor: value.status === 'running' ? colors.statusSuccess : '#8a8a8a',
              backgroundColor: value.status === 'running' ? colors.statusSuccess : 'transparent',
            }}
          />
          <Text style={muted}>
            <Text style={{ color: '#c9c9c9' }}>{value.name ?? value.id}</Text>
            {value.status ? ' ' + value.status : ''}
          </Text>
        </>
      ) : (
        <Text style={muted}>{say('bridgeDash')}</Text>
      )}
    </View>
  );
  const problemLine = (problem: NonNullable<BridgeCard['waitingProblem']>) =>
    say('bridgeWaitingProblem_' + problem.cause, { value: problem.value }) + ' ' + say('bridgeWaitingExpected');
  const unknownLine = (note: UnknownNote | undefined) =>
    note && (
      <Text testID={note.testID} style={{ ...muted, color: colors.statusWarning }}>
        {say('bridgeWaitingMissing', { why: [say(note.whyKey), note.detail].filter(Boolean).join(' · ') })}
      </Text>
    );
  const status = (label: string) => (
    <Text testID="bridge-status" style={{ ...muted, paddingVertical: 14 }}>
      {label}
    </Text>
  );
  const data = query.data;
  const row = (entry: BridgeCard) => (
    <View
      key={entry.projectKey + '/' + entry.workflow + '/' + entry.slug}
      testID={`bridge-row-${entry.workflow}-${entry.slug}`}
      style={{ backgroundColor: film, borderRadius: 8, padding: 10, marginBottom: 8, flexDirection: 'row', gap: 10 }}
    >
      <View testID={`bridge-time-${entry.slug}`} style={{ width: 84 }}>
        <Text style={{ color: '#f0787b', fontSize: 20, lineHeight: 24, fontWeight: '600' }}>
          {quietParts(entry.quietMinutes ?? 0).map((part, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts have no state and are drawn anew from the minutes
            <Text key={index}>
              {part.count}
              <Text style={{ fontSize: 12, fontWeight: '400' }}>{part.unit}</Text>
            </Text>
          ))}
        </Text>
        <Text style={{ color: '#f0787b', fontSize: 12, lineHeight: 16 }}>{say('bridgeQuiet')}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={heading}>{entry.title ?? entry.slug}</Text>
        <Text style={muted}>
          {[entry.workflow + '/' + entry.slug, entry.stage, prText(entry)].filter(Boolean).join(' · ')}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 2 }}>
          {person(say('bridgeWorker'), entry.worker, 'worker-' + entry.slug)}
          {person(say('bridgeOfficer'), entry.firstOfficer, 'officer-' + entry.slug)}
        </View>
      </View>
    </View>
  );
  let body: ReactNode = null;
  if (data && data.state !== 'found') body = status(say('bridgeNotAdopted'));
  else if (data) {
    const stalled = data.cards
      .filter(entry => entry.stalled)
      .sort((a, b) => (b.quietMinutes ?? 0) - (a.quietMinutes ?? 0));
    const problems = data.cards.filter(entry => entry.waitingProblem);
    const unknowns = data.cards.filter(entry => entry.waitingUnknown);
    const unjudged = data.cards.filter(entry => entry.stalled === null);
    const judged = data.cards.filter(entry => entry.stalled === false);
    const unreadable = data.unreadable + problems.length + unknowns.length;
    body = (
      <>
        <View
          testID="bridge-number-stalled"
          style={{
            backgroundColor: stalled.length > 0 ? film : undefined,
            ...(stalled.length > 0 ? {} : box),
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            marginBottom: 8,
            flexDirection: 'row',
            alignItems: 'baseline',
            gap: 8,
          }}
        >
          <Text
            style={{ ...heading, fontSize: 20, lineHeight: 26, color: stalled.length > 0 ? red : colors.foreground }}
          >
            {stalled.length}
          </Text>
          <Text style={muted}>
            {data.quietMinutes === null
              ? say('bridgeStalledTileNoLimit')
              : say('bridgeStalledTile', { minutes: data.quietMinutes })}
          </Text>
        </View>
        {(data.missing.agents || data.missing.journal) && (
          <Text testID="bridge-source-missing" style={muted}>
            {[
              data.missing.agents && say('bridgeAgentsMissing', { why: data.missing.agents }),
              data.missing.journal && say('bridgeJournalMissing', { why: data.missing.journal }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        )}
        {unknownLine(sourceUnknownNote(data.missing))}
        {data.failed.map(entry => (
          <Text key={entry} testID="bridge-failed" style={{ ...muted, color: colors.statusWarning, marginBottom: 8 }}>
            {say('fleetReadFailed', { names: entry })}
          </Text>
        ))}
        {unreadable > 0 && (
          <View>
            <Pressable
              testID="bridge-group-unreadable"
              accessibilityRole="button"
              accessibilityState={{ expanded: unreadableOpen }}
              onPress={() => setUnreadableOpen(!unreadableOpen)}
              style={{ ...box, padding: 10, marginBottom: 8 }}
            >
              <Text style={heading}>
                {(unreadableOpen ? '▾ ' : '▸ ') + say('bridgeUnreadable', { count: unreadable })}
              </Text>
            </Pressable>
            {unreadableOpen && (
              <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
                {problems.map(entry => (
                  <Text
                    key={entry.projectKey + entry.workflow + entry.slug}
                    testID={`bridge-problem-${entry.slug}`}
                    style={{ ...muted, color: colors.statusWarning }}
                  >{`${entry.workflow}/${entry.slug} · ${say('bridgeWaitingFieldProblem')} · ${
                    // biome-ignore lint/style/noNonNullAssertion: `problems` holds only cards with a waitingProblem
                    problemLine(entry.waitingProblem!)
                  }`}</Text>
                ))}
                {unknowns.map(entry => (
                  <Text key={entry.projectKey + entry.workflow + entry.slug} style={muted}>
                    {`${entry.workflow}/${entry.slug} · `}
                    {unknownLine(rowUnknownNote(entry))}
                  </Text>
                ))}
                {data.unreadableCards.map(entry => (
                  <Text
                    key={entry.workflow + entry.slug}
                    style={muted}
                  >{`${entry.slug ? entry.workflow + '/' + entry.slug : entry.workflow} · ${reason(entry.reason)}`}</Text>
                ))}
              </View>
            )}
          </View>
        )}
        {!data.cards.length && !data.failed.length && status(say('bridgeEmpty'))}
        {stalled.length > 0
          ? stalled.map(row)
          : judged.length > 0 &&
            !data.failed.length && (
              <Text testID="bridge-all-clear" style={{ ...text, color: colors.statusSuccess, marginBottom: 8 }}>
                {say('bridgeAllClear')}
              </Text>
            )}
        {unjudged.length > 0 && (
          <View>
            <Pressable
              testID="bridge-group-unjudged"
              accessibilityRole="button"
              accessibilityState={{ expanded: unjudgedOpen }}
              onPress={() => setUnjudgedOpen(!unjudgedOpen)}
              style={{ ...box, padding: 10, marginBottom: 8 }}
            >
              <Text style={heading}>
                {(unjudgedOpen ? '▾ ' : '▸ ') + say('bridgeNotJudgedGroup', { count: unjudged.length })}
              </Text>
            </Pressable>
            {unjudgedOpen && (
              <View style={{ paddingHorizontal: 10, marginBottom: 8 }}>
                {unjudged.map(entry => (
                  <Text
                    key={entry.projectKey + entry.workflow + entry.slug}
                    testID={`bridge-unjudged-${entry.workflow}-${entry.slug}`}
                    style={muted}
                  >
                    {[entry.workflow + '/' + entry.slug, entry.stage, say('bridgeNotJudged')]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}
      </>
    );
  }
  return (
    <ScrollView
      testID="bridge-list"
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 8 }}
    >
      <View style={{ width: '100%', maxWidth: 528 }}>
        {query.isError && status(say('bridgeError'))}
        {!query.isError && !data && status(say('bridgeLoading'))}
        {body}
      </View>
    </ScrollView>
  );
}
