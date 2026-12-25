import { BridgePanel } from './bridge';
import { CouncilPanel } from './council';
import { LedgerPanel } from './ledger';
import type { CardEvent } from '../shared/timeline';
import { Schedules } from './schedules';
import { LiveAgentNames } from './live-agents';
import { FilterIcon, HintText, Tooltip, TimeLabel, useTooltip, useTooltipLayer, type TooltipLayer } from './components';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ElementRef,
  type ReactNode,
} from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useHosts, useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { recent } from '../shared/recent';
import type { Catalog } from './catalog';
import { messages } from './messages';
import { agentLookup, defaultScope, scheduleInScope, scheduleScope, type ScopeChoice } from './scope';
import { useScopeLookups } from './scope-lookup';
import { watchTime, healthStatus } from './time';

const noLayer: TooltipLayer = { show: () => {}, hide: () => {} };

type DropdownId = 'scope' | 'council-scope';
type Control = ElementRef<typeof Pressable>;
type Colors = PluginWorkspacePanelProps['theme']['colors'];

function Dropdown({
  id,
  label,
  fullLabel,
  hint,
  value,
  options,
  expanded,
  toggle,
  choose,
  colors,
  extra,
  retry,
}: {
  id: DropdownId;
  label: string;
  fullLabel?: string;
  hint?: TooltipLayer;
  value: string;
  // The fourth entry is a reason the option is unavailable; it is shown under the option with `retry`.
  options: [string, string, string?, string?][];
  expanded: boolean;
  toggle: () => void;
  choose: (value: string) => void;
  colors: Colors;
  extra?: ReactNode;
  retry?: { label: string; run: () => void };
}) {
  const trigger = useRef<Control>(null);
  const { ref: hintAnchor, ...hovering } = useTooltip(hint ?? noLayer, hint ? fullLabel : undefined);
  const choices = useRef(new Map<number, Control>());
  const current = Math.max(
    0,
    options.findIndex(([key]) => key === value),
  );

  function keyboard(event: { key: string; preventDefault: () => void }, index: number) {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      toggle();
      trigger.current?.focus();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!expanded) toggle();
      else
        choices.current.get((index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)?.focus();
    }
  }

  return (
    <View
      style={{ flexShrink: 1, minWidth: 0, zIndex: expanded ? 2 : 1, ...(id === 'scope' ? { maxWidth: 150 } : {}) }}
    >
      <Pressable
        ref={node => {
          trigger.current = node;
          hintAnchor.current = node;
        }}
        role="combobox"
        accessibilityLabel={fullLabel ?? label}
        {...hovering}
        {...(fullLabel ? { title: fullLabel } : {})}
        aria-expanded={expanded}
        aria-haspopup="listbox"
        aria-controls={expanded ? `watcher-${id}-options` : undefined}
        testID={`watcher-${id}`}
        onPress={toggle}
        {...{ onKeyDown: (event: Parameters<typeof keyboard>[0]) => keyboard(event, current) }}
        style={({ pressed }) => ({
          minHeight: id === 'council-scope' ? 31 : 36,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          paddingHorizontal: id === 'council-scope' ? 10 : 8,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 8,
          backgroundColor: pressed || expanded ? colors.surface1 : colors.surface0,
        })}
      >
        {id !== 'council-scope' && <FilterIcon color={colors.foregroundMuted} />}
        <Text
          testID={`watcher-${id}-label`}
          numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0, color: colors.foreground, fontSize: 13 }}
        >
          {label}
        </Text>
        <View
          aria-hidden
          testID={`watcher-${id}-arrow`}
          style={{ width: 14, height: 16, alignItems: 'center', justifyContent: 'center' }}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRightWidth: 1.5,
              borderBottomWidth: 1.5,
              borderColor: colors.foregroundMuted,
              transform: [{ translateY: expanded ? 2 : -2 }, { rotate: expanded ? '225deg' : '45deg' }],
            }}
          />
        </View>
      </Pressable>
      {expanded && (
        <View
          role={'listbox' as ComponentProps<typeof View>['role']}
          nativeID={`watcher-${id}-options`}
          style={{
            position: 'absolute',
            top: id === 'council-scope' ? 30 : 40,
            ...(id === 'scope' ? { right: 0, width: 250 } : { left: 0, minWidth: 140, width: '100%' }),
            borderWidth: 1,
            borderRadius: 6,
            borderColor: colors.border,
            backgroundColor: colors.surface1,
            maxHeight: 245,
          }}
        >
          <ScrollView keyboardShouldPersistTaps="handled">
            {options.map(([key, name, note, reason], index) => (
              <Fragment key={key}>
                <Pressable
                  ref={node => {
                    if (node) {
                      choices.current.set(index, node);
                      if (index === current) requestAnimationFrame(() => node.focus());
                    } else choices.current.delete(index);
                  }}
                  role="option"
                  aria-selected={value === key}
                  aria-disabled={!!reason}
                  accessibilityLabel={note ? name + ' ' + note : name}
                  {...{ onKeyDown: (event: Parameters<typeof keyboard>[0]) => keyboard(event, index) }}
                  onPress={
                    reason
                      ? undefined
                      : () => {
                          choose(key);
                          trigger.current?.focus();
                        }
                  }
                  style={({ pressed }) => ({
                    opacity: reason ? 0.5 : 1,
                    ...(id === 'scope' ? { minHeight: 44, alignItems: 'center' } : {}),
                    paddingVertical: 8,
                    paddingHorizontal: 9,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    gap: 8,
                    backgroundColor: pressed || value === key ? colors.surface0 : colors.surface1,
                  })}
                >
                  <Text style={{ fontSize: 13, flexShrink: 1, color: colors.foreground }}>{name}</Text>
                  {note && (
                    <Text numberOfLines={1} style={{ fontSize: 12, color: colors.foregroundMuted, flexShrink: 1 }}>
                      {note}
                    </Text>
                  )}
                </Pressable>
                {reason && (
                  <View style={{ paddingHorizontal: 9, paddingBottom: 8, gap: 2 }}>
                    <Text testID={`watcher-${id}-reason`} style={{ fontSize: 12, color: colors.foregroundMuted }}>
                      {reason}
                    </Text>
                    {retry && (
                      <Pressable
                        testID={`watcher-${id}-retry`}
                        accessibilityRole="button"
                        onPress={retry.run}
                        style={{ minHeight: 44, justifyContent: 'center' }}
                      >
                        <Text style={{ fontSize: 13, color: colors.accent }}>{retry.label}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </Fragment>
            ))}
            {extra}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

export const panelViews = [
  { key: 'overview' },
  { key: 'schedules' },
  { key: 'councilTitle' },
  { key: 'ledger' },
] as const;

type PanelView = (typeof panelViews)[number]['key'];

export function WatcherPanel(props: PluginWorkspacePanelProps) {
  return <WorkspacePanel key={JSON.stringify([props.host.id, props.workspaceId])} {...props} />;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
function WorkspacePanel({ theme, layout, workspaceId, host, navigation }: PluginWorkspacePanelProps) {
  const colors = theme.colors;
  const padding = layout.compact ? 12 : 16;
  const { t } = useTranslation(messages);
  const [councilDetail, setCouncilDetail] = useState<{ slug: string; projectKey: string; event?: CardEvent } | null>(
    null,
  );
  const [view, setView] = useState<PanelView>('overview');
  const [healthPinned, setHealthPinned] = useState(false);
  const [healthHover, setHealthHover] = useState(false);
  const [healthDismissed, setHealthDismissed] = useState(false);
  const healthOpen = healthPinned || (healthHover && !healthDismissed);
  const closeHealth = () => {
    setHealthPinned(false);
    setHealthDismissed(true);
  };
  const [refreshFace, setRefreshFace] = useState({ hover: false, focus: false });
  const readRecent = useRpc(recent);
  const [choice, setChoice] = useState<ScopeChoice>(defaultScope.choice);
  const [archived, setArchived] = useState(defaultScope.archived);
  const [scopeOpen, setScopeOpen] = useState(false);
  const hosts = useHosts();

  const query = useQuery({
    queryKey: ['watcher-preview-page', host.id, workspaceId],
    queryFn: () => readRecent({}),
    retry: false,
    gcTime: 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
    refetchOnReconnect: false,
  });
  const scheduleQuery = useQuery({
    queryKey: ['watcher-preview-schedules', host.id, workspaceId],
    queryFn: () => readRecent({ schedules: true }),
    enabled: view === 'schedules',
    retry: false,
    gcTime: 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
    refetchOnReconnect: false,
  });

  const page = query.data;
  const source = page?.source;
  const [liveCatalog, setLiveCatalog] = useState<Catalog>([]);
  const catalog = source === 'fixed' || source === 'not-found' ? liveCatalog : (page?.catalog ?? []);
  const lastHealth = useRef(page?.health);
  if (page?.health) lastHealth.current = page.health;
  const health = page?.health ?? lastHealth.current;
  const lastRefresh = useRef(query.dataUpdatedAt);
  if (query.dataUpdatedAt) lastRefresh.current = query.dataUpdatedAt;
  const lastScheduleRefresh = useRef(scheduleQuery.dataUpdatedAt);
  if (scheduleQuery.dataUpdatedAt) lastScheduleRefresh.current = scheduleQuery.dataUpdatedAt;
  const refreshedAt = view === 'schedules' ? lastScheduleRefresh.current : lastRefresh.current;
  const scheduleItems = scheduleQuery.data?.schedules?.items;
  const scheduleTargets = useMemo(
    () =>
      (scheduleItems ?? []).flatMap(item =>
        item.target.type === 'agent' ? [{ host: host.id, id: item.target.agentId }] : [],
      ),
    [scheduleItems, host.id],
  );
  const lookupIdentities = useMemo(
    () => (scheduleItems ? scheduleTargets : undefined),
    [scheduleItems, scheduleTargets],
  );
  const lookups = useScopeLookups({ hostId: host.id, workspaceId, identities: lookupIdentities });
  const effectiveChoice: ScopeChoice = choice === 'repo' && !lookups.repoReady ? 'workspace' : choice;
  const scheduleDerived = scheduleScope({
    choice: effectiveChoice,
    archived,
    currentHost: host.id,
    hosts,
    lookups: lookups.lookups,
    ready: lookups.ready,
    workspaceId,
    projectOf: lookups.projectOf,
    panelProject: lookups.own?.projectId,
    agents: lookupIdentities ?? [],
  });
  const scheduleFailed = new Set(
    scheduleTargets
      .filter(target => agentLookup(target, host.id, hosts, lookups.lookups)?.state === 'failed')
      .map(target => target.id),
  ).size;
  const schedulesLooking = scheduleTargets.some(
    target => agentLookup(target, host.id, hosts, lookups.lookups) === undefined,
  );
  const scheduleData = scheduleQuery.data?.schedules && {
    ...scheduleQuery.data.schedules,
    items: scheduleQuery.data.schedules.items.filter(item =>
      scheduleInScope(scheduleDerived.inScope, host.id, item.target),
    ),
  };
  // With no watcher folder the guide stays, and Paseo's own schedules are still listed when the host has any.
  const schedulesShown =
    source !== 'not-found' || (!!scheduleQuery.data?.schedules && scheduleQuery.data.schedules.state !== 'missing');
  const healthTrigger = useRef<Control>(null);
  const healthBox = useRef<Control>(null);
  type PointerInput = { nativeEvent?: object };
  const touchPointer = (event?: PointerInput) =>
    (event?.nativeEvent as { pointerType?: string } | undefined)?.pointerType === 'touch';
  // biome-ignore lint/correctness/useExhaustiveDependencies: closeHealth only calls state setters, so an old copy does the same
  useEffect(() => {
    if (Platform.OS !== 'web' || !healthPinned) return;
    const outside = (event: { target: unknown }) => {
      const box = healthBox.current as unknown as { contains(node: unknown): boolean } | null;
      if (box && !box.contains(event.target)) closeHealth();
    };
    const doc = (
      globalThis as unknown as {
        document?: {
          addEventListener(type: 'pointerdown', listener: typeof outside): void;
          removeEventListener(type: 'pointerdown', listener: typeof outside): void;
        };
      }
    ).document;
    doc?.addEventListener('pointerdown', outside);
    return () => doc?.removeEventListener('pointerdown', outside);
  }, [healthPinned]);

  const refresh = () => void scheduleQuery.refetch({ cancelRefetch: false });
  const now = Date.now();
  const healthState = !health && query.isError ? 'unreadable' : healthStatus(health, now);
  const healthColor =
    healthState === 'recent'
      ? colors.statusSuccess
      : healthState === 'loading'
        ? colors.foregroundMuted
        : colors.statusWarning;
  const healthWord = t(
    (
      {
        recent: 'statusNormal',
        overdue: 'statusOverdue',
        degraded: 'statusDegraded',
        missing: 'statusMissing',
        unreadable: 'statusUnreadable',
        loading: 'statusLoading',
      } as const
    )[healthState],
  );
  const healthFace = {
    height: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    backgroundColor: colors.surface1,
  } as const;
  const mainHint = useTooltipLayer();
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const heading = { color: colors.foreground, fontWeight: '600' as const };

  const scopeText = [
    t(effectiveChoice === 'workspace' ? 'scopeWorkspace' : effectiveChoice === 'repo' ? 'scopeRepo' : 'all'),
    archived ? t('scopeArchivedMark') : '',
  ]
    .filter(Boolean)
    .join(' ');
  const scopeDetail =
    effectiveChoice === 'workspace' ? lookups.own?.name : effectiveChoice === 'repo' ? lookups.own?.project : undefined;
  const scopeControl = (
    <Dropdown
      id="scope"
      value={effectiveChoice}
      label={scopeText}
      fullLabel={t('scopeButton', { scope: scopeDetail ? scopeText + ' · ' + scopeDetail : scopeText })}
      hint={mainHint.layer}
      options={[
        ['workspace', t('scopeWorkspace'), lookups.own?.name],
        ['repo', t('scopeRepo'), lookups.own?.project, lookups.repoReady ? undefined : t('scopeRepoUnavailable')],
        ['all', t('all')],
      ]}
      retry={{ label: t('retry'), run: lookups.retry }}
      expanded={scopeOpen}
      toggle={() => {
        closeHealth();
        setScopeOpen(!scopeOpen);
      }}
      choose={key => {
        setChoice(key as ScopeChoice);
        setScopeOpen(false);
      }}
      colors={colors}
      extra={
        <>
          <View aria-hidden style={{ height: 1, backgroundColor: colors.border, marginVertical: 2 }} />
          <Pressable
            testID="watcher-scope-archived"
            role={'checkbox' as ComponentProps<typeof Pressable>['role']}
            aria-checked={archived}
            accessibilityLabel={t('scopeArchived')}
            onPress={() => setArchived(!archived)}
            style={({ pressed }) => ({
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 9,
              backgroundColor: pressed ? colors.surface0 : colors.surface1,
            })}
          >
            <View
              aria-hidden
              style={{
                width: 16,
                height: 16,
                borderWidth: 1,
                borderRadius: 3,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: archived ? colors.accent : 'transparent',
              }}
            >
              {archived && <Text style={{ color: colors.surface0, fontSize: 11, lineHeight: 13 }}>✓</Text>}
            </View>
            <Text style={{ fontSize: 13, color: colors.foreground }}>{t('scopeArchived')}</Text>
          </Pressable>
        </>
      }
    />
  );

  return (
    <View testID="watcher-panel" style={{ flex: 1, minHeight: 0, backgroundColor: colors.surface0 }}>
      <View
        testID="watcher-title-row"
        style={{
          zIndex: 4,
          columnGap: 8,
          alignItems: 'center',
          flexDirection: 'row',
          paddingHorizontal: padding,
          paddingVertical: 5,
          backgroundColor: colors.surface0,
        }}
        {...{
          onKeyDown: (event: { key: string }) => {
            if (event.key === 'Escape' && healthOpen) {
              closeHealth();
              healthTrigger.current?.focus();
            }
          },
        }}
      >
        <Text accessibilityRole="header" style={{ ...heading, flex: 1, fontSize: 17 }}>
          {t('title')}
        </Text>
        {source !== 'not-found' && (
          <>
            <View
              ref={healthBox}
              testID="watcher-health-box"
              onPointerEnter={(event?: PointerInput) => {
                if (touchPointer(event)) return;
                setHealthHover(true);
                setHealthDismissed(false);
              }}
              onPointerLeave={(event?: PointerInput) => {
                if (touchPointer(event)) return;
                setHealthHover(false);
                setHealthDismissed(false);
              }}
              style={{ position: 'relative', minWidth: 0, flexShrink: 1 }}
            >
              <Pressable
                ref={healthTrigger}
                testID="watcher-health"
                accessibilityRole="button"
                accessibilityLabel={healthWord}
                aria-expanded={healthOpen}
                aria-controls={healthOpen ? 'watcher-health-details' : undefined}
                onPress={() => {
                  setScopeOpen(false);
                  if (healthPinned) closeHealth();
                  else setHealthPinned(true);
                }}
                style={{ minHeight: 44, minWidth: 0, justifyContent: 'center' }}
              >
                <View
                  testID={healthState === 'recent' ? 'watcher-health-reserve' : undefined}
                  aria-hidden={healthState === 'recent'}
                  style={{ ...healthFace, opacity: healthState === 'recent' ? 0 : 1 }}
                >
                  <View
                    testID={healthState === 'recent' ? undefined : 'watcher-health-dot'}
                    aria-hidden
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: healthState === 'recent' ? 'transparent' : healthColor,
                    }}
                  />
                  <Text
                    testID={healthState === 'recent' ? undefined : 'watcher-health-state'}
                    numberOfLines={1}
                    style={{ ...heading, fontSize: 12 }}
                  >
                    {healthWord}
                  </Text>
                </View>
                {healthState === 'recent' && (
                  <View
                    testID="watcher-health-face"
                    aria-hidden
                    style={{
                      ...healthFace,
                      position: 'absolute',
                      right: 0,
                      width: 22,
                      justifyContent: 'center',
                      paddingHorizontal: 0,
                    }}
                  >
                    <View
                      testID="watcher-health-dot"
                      style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: healthColor }}
                    />
                  </View>
                )}
              </Pressable>
              {healthOpen && (
                <View
                  testID="watcher-health-details"
                  nativeID="watcher-health-details"
                  style={{
                    position: 'absolute',
                    right: -52,
                    top: '100%',
                    width: 260,
                    gap: 4,
                    padding: 10,
                    backgroundColor: colors.surface1,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 8,
                  }}
                >
                  {refreshedAt ? (
                    <TimeLabel
                      plain
                      testID="watcher-refreshed-at"
                      value={refreshedAt}
                      now={now}
                      layer={mainHint.layer}
                      style={{ ...heading, fontSize: 13 }}
                      prefix="refreshed"
                    />
                  ) : (
                    <Text testID="watcher-refreshed-at" style={{ ...heading, fontSize: 13 }}>
                      {t('unknownTime')}
                    </Text>
                  )}
                  <Text testID="watcher-health-description" style={{ ...heading, fontSize: 13, color: healthColor }}>
                    {t(
                      (
                        {
                          recent: 'healthRecent',
                          overdue: 'healthOverdue',
                          degraded: 'healthDegraded',
                          missing: 'healthMissing',
                          unreadable: 'healthUnreadable',
                          loading: 'healthLoading',
                        } as const
                      )[healthState],
                    )}
                  </Text>
                  {(healthState === 'recent' || healthState === 'overdue' || healthState === 'degraded') &&
                    health?.finished && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                        <Text style={{ ...heading, fontSize: 13 }}>
                          {t(healthState === 'degraded' ? 'healthFinished' : 'healthSuccess')}
                        </Text>
                        <HintText
                          layer={mainHint.layer}
                          tooltip={watchTime(health.finished, now)?.exact}
                          style={{ ...heading, fontSize: 13 }}
                        >
                          {watchTime(health.finished, now)?.exact.split(' ')[1] ?? ''}
                        </HintText>
                        <TimeLabel
                          healthAge
                          testID="watcher-health-time"
                          value={health.finished}
                          now={now}
                          layer={mainHint.layer}
                          style={{ ...heading, fontSize: 13 }}
                        />
                      </View>
                    )}
                  {healthState !== 'recent' && healthState !== 'overdue' && (
                    <Text style={{ ...heading, fontSize: 13 }}>{t('healthUnknownSuccess')}</Text>
                  )}
                  {healthState !== 'loading' && <Text style={muted}>{t('healthSource')}</Text>}
                  {health?.gap ? (
                    <Text testID="watcher-health-gap" style={muted}>
                      {t('healthGap', { count: health.gap.minutes })}
                    </Text>
                  ) : (
                    <Text style={muted}>{t('healthNoGap')}</Text>
                  )}
                  {[...new Set([...(page?.failed ?? []), ...(scheduleQuery.data?.failed ?? [])])].map(entry => (
                    <Text key={entry} testID="watcher-health-failed" style={{ ...muted, color: colors.statusWarning }}>
                      {t('fleetReadFailed', { names: entry })}
                    </Text>
                  ))}
                  {query.isError && page && <Text style={muted}>{t('healthRefreshFailed')}</Text>}
                </View>
              )}
            </View>
            {view === 'schedules' && !councilDetail && (
              <Pressable
                testID="watcher-refresh"
                accessibilityRole="button"
                accessibilityLabel={t('refresh')}
                accessibilityState={{ busy: scheduleQuery.isFetching }}
                onPress={refresh}
                onHoverIn={() => setRefreshFace(face => ({ ...face, hover: true }))}
                onHoverOut={() => setRefreshFace(face => ({ ...face, hover: false }))}
                onFocus={() => setRefreshFace(face => ({ ...face, focus: true }))}
                onBlur={() => setRefreshFace(face => ({ ...face, focus: false }))}
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <View
                  testID="watcher-refresh-face"
                  style={{
                    width: 24,
                    height: 22,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderRadius: 5,
                    borderColor: refreshFace.focus ? colors.accent : 'transparent',
                    backgroundColor: refreshFace.hover || refreshFace.focus ? colors.surface1 : 'transparent',
                  }}
                >
                  <Text aria-hidden style={{ color: colors.accent, fontSize: 15, lineHeight: 18 }}>
                    ↻
                  </Text>
                </View>
              </Pressable>
            )}
          </>
        )}
      </View>
      <View
        testID="watcher-navigation-row"
        style={{
          zIndex: scopeOpen ? 3 : 0,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: padding,
          paddingVertical: 5,
          borderBottomWidth: 1,
          borderColor: colors.border,
        }}
      >
        <View
          testID="watcher-views"
          accessibilityRole="tablist"
          accessibilityLabel={t('views')}
          style={{ flexDirection: 'row' }}
        >
          {panelViews.map(({ key: tab }) => (
            <Pressable
              key={tab}
              testID={`watcher-tab-${tab === 'councilTitle' ? 'council' : tab}`}
              accessibilityRole="tab"
              aria-selected={view === tab}
              onPress={() => {
                closeHealth();
                setCouncilDetail(null);
                setScopeOpen(false);
                mainHint.layer.hide();
                setView(tab);
              }}
              style={{
                minHeight: 44,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderBottomWidth: 2,
                borderColor: view === tab ? colors.accent : 'transparent',
              }}
            >
              <Text style={view === tab ? { ...heading, color: colors.accent } : muted}>{t(tab)}</Text>
            </Pressable>
          ))}
        </View>
        {view === 'schedules' && schedulesShown && scopeControl}
      </View>
      {(source === 'fixed' || source === 'not-found') && (
        <LiveAgentNames hostId={host.id} targets={scheduleTargets} onCatalog={setLiveCatalog} />
      )}
      {source === 'not-found' && view === 'schedules' && (
        <View testID="watcher-not-found" style={{ padding, gap: 4 }}>
          <Text accessibilityRole="header" style={heading}>
            {t('sourceNotFound')}
          </Text>
          <Text style={muted}>{t('expectedPath', { path: page?.expectedPath ?? '' })}</Text>
          <Text style={muted}>{t('installWatcherHint')}</Text>
          {scheduleQuery.data?.failed?.map(entry => (
            <Text key={entry} testID="watcher-schedules-failed" style={{ ...muted, color: colors.statusWarning }}>
              {t('fleetReadFailed', { names: entry })}
            </Text>
          ))}
        </View>
      )}
      {schedulesShown && view === 'schedules' && (
        <Schedules
          data={scheduleData}
          scoped={effectiveChoice !== 'all'}
          lookupFailed={effectiveChoice !== 'all' ? scheduleFailed : 0}
          retry={lookups.retry}
          catalog={catalog}
          loading={scheduleQuery.isPending || scheduleDerived.looking || schedulesLooking}
          error={scheduleQuery.isError}
          theme={theme}
          layout={layout}
          host={host}
          navigation={navigation}
        />
      )}
      {(view === 'councilTitle' || view === 'overview' || view === 'ledger') && !councilDetail && (
        <View style={{ zIndex: 3, flexDirection: 'row', marginTop: 6, marginBottom: 10, paddingHorizontal: 16 }}>
          <Dropdown
            id="council-scope"
            value={effectiveChoice === 'all' ? 'all' : 'project'}
            label={t('scopeButton', { scope: t(effectiveChoice === 'all' ? 'councilScopeAll' : 'councilScopeHere') })}
            options={[
              ['project', t('councilScopeHere')],
              ['all', t('councilScopeAll')],
            ]}
            expanded={scopeOpen}
            toggle={() => setScopeOpen(!scopeOpen)}
            choose={value => {
              setChoice(value === 'all' ? 'all' : 'workspace');
              setScopeOpen(false);
            }}
            colors={colors}
          />
        </View>
      )}
      {view === 'overview' && <BridgePanel theme={theme} workspaceId={workspaceId} all={effectiveChoice === 'all'} />}
      {view === 'ledger' && <LedgerPanel theme={theme} workspaceId={workspaceId} all={effectiveChoice === 'all'} />}
      {(view === 'councilTitle' || councilDetail) && (
        <CouncilPanel
          theme={theme}
          workspaceId={workspaceId}
          all={effectiveChoice === 'all'}
          selection={councilDetail}
          select={setCouncilDetail}
        />
      )}
      {(source !== 'not-found' || (view === 'schedules' && schedulesShown)) && (
        <View
          ref={mainHint.surface}
          testID="watcher-tooltip-surface"
          collapsable={false}
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        >
          {mainHint.tip && <Tooltip key={mainHint.tip.text} tip={mainHint.tip} colors={colors} />}
        </View>
      )}
    </View>
  );
}
