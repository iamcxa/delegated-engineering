import { BridgePanel } from './bridge';
import { CouncilPanel } from './council';
import { cardEventLabel } from './council-rows';
import type { CardEvent } from '../shared/timeline';
import { Schedules } from './schedules';
import { LiveAgentNames } from './live-agents';
import { DetailField, FilterIcon, GroupHeading, HintText, MessageCard, OpenAgent, PanelRow, StateBadge, TimeLabel, Tooltip, useTooltip, useTooltipLayer, type TooltipLayer } from './components';
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentProps, type ElementRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { RpcInput, RpcOutput } from '@getpaseo/plugin';
import {
  useHosts, useRpc, useTranslation, type PluginWorkspacePanelProps,
} from '@getpaseo/plugin/client';
import type { Identity } from '../shared/activity';
import { activityPage, recent } from '../shared/recent';
import {
  applyWatches, compareEvents, eventType, eventTypes, formatMessage, groupByRegistrar, identityKey, indexCatalog, matchesEvent, registrarKey,
  insertAppended, registrarDirectory, rowKey, type Event, type EventType, type RegistrarGroup,
} from './events';
import { language, messages } from './messages';
import { activityDayKey } from '../shared/day-key';
import { scopeKey, type ScopeRequest } from '../shared/scope';
import { agentLookup, defaultScope, scheduleInScope, scopeRequest, type ScopeChoice } from './scope';
import { useScopeLookups } from './scope-lookup';
import { watchTime, healthStatus, reasonKey } from './time';

type Catalog = RpcOutput<typeof recent>['catalog'];
const empty = { events: [], catalog: [] as Catalog, incomplete: false };
const emptyPage: RpcOutput<typeof activityPage> = { ...empty, total: 0, generation: '', replace: true, seq: 0 };
const noLayer: TooltipLayer = { show: () => {}, hide: () => {} };
const monospace = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

type Filter = 'type' | 'agent' | 'date' | 'scope';
type DropdownId = Filter | 'council-scope';
type Mode = 'time' | 'agent';
type Control = ElementRef<typeof Pressable>;
type Colors = PluginWorkspacePanelProps['theme']['colors'];

function Dropdown({ id, label, fullLabel, hint, value, options, expanded, toggle, choose, colors, extra, retry }: {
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
  const current = Math.max(0, options.findIndex(([key]) => key === value));

  function keyboard(event: { key: string; preventDefault: () => void }, index: number) {
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      toggle();
      trigger.current?.focus();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!expanded) toggle();
      else choices.current.get((index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)?.focus();
    }
  }

  return (
    <View style={{ flexShrink: 1, minWidth: 0, zIndex: expanded ? 2 : 1, ...(id === 'scope' ? { maxWidth: 150 } : {}) }}>
      <Pressable ref={node => { trigger.current = node; hintAnchor.current = node; }} role="combobox" accessibilityLabel={fullLabel ?? label}
        {...hovering} {...(fullLabel ? { title: fullLabel } : {})}
        aria-expanded={expanded} aria-haspopup="listbox" aria-controls={expanded ? `watcher-${id}-options` : undefined}
        testID={`watcher-${id}`} onPress={toggle}
        {...{ onKeyDown: (event: Parameters<typeof keyboard>[0]) => keyboard(event, current) }}
        style={({ pressed }) => ({
          minHeight: id === 'council-scope' ? 31 : 36, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: id === 'council-scope' ? 10 : 8,
          borderWidth: 1, borderColor: colors.border, borderRadius: 8,
          backgroundColor: pressed || expanded ? colors.surface1 : colors.surface0,
        })}>
        {id !== 'council-scope' && <FilterIcon kind={id} color={colors.foregroundMuted} />}
        <Text testID={`watcher-${id}-label`} numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0, color: colors.foreground, fontSize: 13 }}>{label}</Text>
        <View aria-hidden testID={`watcher-${id}-arrow`}
          style={{ width: 14, height: 16, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 7, height: 7, borderRightWidth: 1.5, borderBottomWidth: 1.5,
            borderColor: colors.foregroundMuted,
            transform: [{ translateY: expanded ? 2 : -2 }, { rotate: expanded ? '225deg' : '45deg' }] }} />
        </View>
      </Pressable>
      {expanded && (
        <View role={'listbox' as ComponentProps<typeof View>['role']} nativeID={`watcher-${id}-options`} style={{
          position: 'absolute', top: id === 'council-scope' ? 30 : 40, ...(id === 'scope' ? { right: 0, width: 250 } : id === 'date' ? { right: 0, minWidth: 170, width: '100%' }
            : { left: 0, minWidth: id === 'council-scope' ? 140 : 124, width: '100%' }),
          borderWidth: 1, borderRadius: 6, borderColor: colors.border, backgroundColor: colors.surface1,
          maxHeight: 245,
        }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            {options.map(([key, name, note, reason], index) => (
              <Fragment key={key}>
              <Pressable ref={(node) => {
                if (node) {
                  choices.current.set(index, node);
                  if (index === current) requestAnimationFrame(() => node.focus());
                } else choices.current.delete(index);
              }}
                role="option" aria-selected={value === key} aria-disabled={!!reason} accessibilityLabel={note ? name + ' ' + note : name}
                {...{ onKeyDown: (event: Parameters<typeof keyboard>[0]) => keyboard(event, index) }}
                onPress={reason ? undefined : () => { choose(key); trigger.current?.focus(); }}
                style={({ pressed }) => ({
                  opacity: reason ? 0.5 : 1, ...(id === 'scope' ? { minHeight: 44, alignItems: 'center' } : {}),
                  paddingVertical: 8, paddingHorizontal: 9, paddingLeft: id === 'date' ? 25 : 9,
                  flexDirection: 'row', justifyContent: 'space-between', gap: 8,
                  backgroundColor: pressed || value === key ? colors.surface0 : colors.surface1,
                })}>
                <Text style={{ fontSize: 13, flexShrink: 1, color: colors.foreground }}>{name}</Text>
                {note && <Text numberOfLines={1} style={{ fontSize: 12, color: colors.foregroundMuted, flexShrink: 1 }}>{note}</Text>}
                {id === 'date' && value === key && (
                  <Text aria-hidden testID="watcher-date-checked" style={{ position: 'absolute', left: 8, top: 8,
                    color: colors.accent, fontSize: 13, fontWeight: '600' }}>✓</Text>
                )}
              </Pressable>
              {reason && <View style={{ paddingHorizontal: 9, paddingBottom: 8, gap: 2 }}>
                <Text testID={`watcher-${id}-reason`} style={{ fontSize: 12, color: colors.foregroundMuted }}>{reason}</Text>
                {retry && <Pressable testID={`watcher-${id}-retry`} accessibilityRole="button" onPress={retry.run}
                  style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, color: colors.accent }}>{retry.label}</Text>
                </Pressable>}
              </View>}
              </Fragment>
            ))}
            {extra}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

type MotionQuery = {
  matches: boolean;
  addEventListener(type: 'change', fn: () => void): void;
  removeEventListener(type: 'change', fn: () => void): void;
};

function useWaitPulse(enabled: boolean) {
  const [opacity] = useState(() => new Animated.Value(0.22));
  useEffect(() => {
    if (!enabled) return;
    let listening = true;
    let pulse: ReturnType<typeof Animated.loop> | undefined;
    function applyPreference(reduced: boolean) {
      if (!listening) return;
      pulse?.stop();
      opacity.setValue(0.22);
      if (reduced) return;
      const fade = (toValue: number) => Animated.timing(opacity, {
        toValue, duration: 1450, easing: Easing.inOut(Easing.sin),
        isInteraction: false, useNativeDriver: Platform.OS !== 'web',
      });
      pulse = Animated.loop(Animated.sequence([fade(0.48), fade(0.12)]));
      pulse.start();
    }

    const browser = globalThis as typeof globalThis & { matchMedia?: (query: string) => MotionQuery };
    const media = Platform.OS === 'web' ? browser.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
    const changed = () => applyPreference(media?.matches ?? true);
    let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
    if (media) {
      changed();
      media.addEventListener('change', changed);
    } else if (Platform.OS !== 'web') {
      let changedSinceMount = false;
      subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
        changedSinceMount = true;
        applyPreference(reduced);
      });
      void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
        if (!changedSinceMount) applyPreference(reduced);
      }).catch(() => undefined);
    }
    return () => {
      listening = false;
      media?.removeEventListener('change', changed);
      subscription?.remove();
      pulse?.stop();
      opacity.setValue(0.22);
    };
  }, [enabled, opacity]);
  return opacity;
}

export const panelViews = [
  { key: 'cards', hasContent: true },
  { key: 'overview', hasContent: false },
  { key: 'activity', hasContent: true },
  { key: 'schedules', hasContent: true },
  { key: 'councilTitle', hasContent: true },
  { key: 'metrics', hasContent: false },
] as const;

type PanelView = typeof panelViews[number]['key'];
type AgentField = 'registrar' | 'subject' | 'recipient';

function WaitIndicator({ testID, waitingFor, opacity, colors, layer }: {
  testID: string; waitingFor?: string; opacity: Animated.Value; colors: Colors; layer: TooltipLayer;
}) {
  const { t } = useTranslation(messages);
  const description = waitingFor ? t('waitStillFor', { what: waitingFor }) : t('waitStill');
  const trigger = useTooltip(layer, description);
  return (
    <Pressable testID={testID} accessibilityLabel={description} hitSlop={6} {...trigger}
        style={{ height: 16, width: 16, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View aria-hidden pointerEvents="none"
          style={{ position: 'absolute', height: 16, width: 16, borderRadius: 8,
            backgroundColor: colors.accent, opacity }} />
        <View aria-hidden pointerEvents="none"
          style={{ height: 6, width: 6, borderRadius: 3, backgroundColor: colors.accent }} />
    </Pressable>
  );
}

export function WatcherPanel(props: PluginWorkspacePanelProps) {
  return <WorkspaceActivity key={JSON.stringify([props.host.id, props.workspaceId])} {...props} />;
}

function WorkspaceActivity({ theme, layout, workspaceId, host, navigation }: PluginWorkspacePanelProps) {
  const colors = theme.colors;
  const visibleViews = panelViews.filter(item => item.hasContent);
  const padding = layout.compact ? 12 : 16;
  const { locale, t } = useTranslation(messages);
  const lang = language(locale);
  const [councilDetail, setCouncilDetail] = useState<{ slug: string; projectKey: string; event?: CardEvent } | null>(null);
  const [view, setView] = useState<PanelView>('cards');
  const [healthPinned, setHealthPinned] = useState(false);
  const [healthHover, setHealthHover] = useState(false);
  const [healthDismissed, setHealthDismissed] = useState(false);
  const healthOpen = healthPinned || (healthHover && !healthDismissed);
  const closeHealth = () => { setHealthPinned(false); setHealthDismissed(true); };
  const [refreshFace, setRefreshFace] = useState({ hover: false, focus: false });
  const read = useRpc(activityPage);
  const readSchedules = useRpc(recent);
  type Page = RpcOutput<typeof activityPage>;
  const [loadedPage, setPage] = useState<Page>();
  const [days, setDays] = useState<NonNullable<Page['days']>>([]);
  const [scope, setScope] = useState<{ day: string; revision: number; filter: ScopeRequest }>({ day: '', revision: 0, filter: { pending: true } });
  const [choice, setChoice] = useState<ScopeChoice>(defaultScope.choice);
  const [archived, setArchived] = useState(defaultScope.archived);
  const [knownAgents, setKnownAgents] = useState<Identity[]>();
  const agentSignature = useRef('');
  const hosts = useHosts();
  const activeScope = useRef(scope);
  const day = scope.day;
  const snapshot = useRef<Page | undefined>(undefined);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const watchSeen = useRef<Record<string, number>>({});
  const [readingOlder, setReadingOlder] = useState(false);
  const paging = useRef(false);
  const [olderFailed, setOlderFailed] = useState(false);

  function fetchPage(kind: RpcInput<typeof activityPage>['kind']) {
    const asked = scope;
    const work = pending.current.then(async () => {
      if (kind === 'older' && activeScope.current !== asked) return;
      const last = activeScope.current === asked ? snapshot.current : undefined;
      if (kind === 'older' && (!last?.hasOlder || !last.tail)) return;
      const watchVersions = kind === 'newer' && last ? Object.fromEntries(last.events.flatMap(event => event.watchId ? [[event.watchId, watchSeen.current[event.watchId] ?? 0]] : [])) : undefined;
      const next = await read({
        kind: last ? kind : 'newest', day: asked.day || undefined, scope: asked.filter, cursor: kind === 'older' ? last?.tail : undefined,
        generation: last?.generation,
        oldest: kind === 'newer' ? last?.tail : undefined, since: kind === 'newer' ? last?.seq : undefined, watchVersions,
      });
      const signature = JSON.stringify((next.agents ?? []).map(scopeKey));
      if (signature !== agentSignature.current) {
        agentSignature.current = signature;
        setKnownAgents(next.agents ?? []);
      }
      if (activeScope.current !== asked) return;
      setDays(next.days ?? []);
      if (!last || next.replace) {
        snapshot.current = { ...next, events: insertAppended([], next.events) };
        watchSeen.current = {};
        setDetail(null);
        setSelected(null);
        scrollY.current = 0;
        nearEnd.current = false;
        list.current?.scrollTo({ y: 0, animated: false });
      } else {
        for (const [id, state] of Object.entries(next.watches ?? {})) {
          if (state) watchSeen.current[id] = state.version; else delete watchSeen.current[id];
        }
        snapshot.current = {
          ...next, events: applyWatches(insertAppended(last.events, next.events), next.watches),
          seq: kind === 'older' ? last.seq : next.seq,
          tail: kind === 'older' ? next.tail ?? last.tail : last.tail ?? next.tail,
          hasOlder: next.hasOlder ?? last.hasOlder,
        };
      }
      setPage(snapshot.current);
    });
    pending.current = work.catch(() => {});
    return work;
  }

  function fetchOlder() {
    if (view !== 'activity' || paging.current || !snapshot.current?.hasOlder) return false;
    paging.current = true;
    setReadingOlder(true);
    setOlderFailed(false);
    const asked = scope;
    void fetchPage('older').catch(() => {
      if (activeScope.current === asked) setOlderFailed(true);
    }).finally(() => {
      if (activeScope.current === asked) {
        paging.current = false;
        setReadingOlder(false);
      }
    });
    return true;
  }

  const query = useQuery({
    queryKey: ['watcher-preview-page', host.id, workspaceId, scope.day, scope.revision],
    queryFn: async () => {
      await fetchPage('newer');
      return snapshot.current ?? emptyPage;
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
    refetchOnReconnect: false,
  });
  const scheduleQuery = useQuery({
    queryKey: ['watcher-preview-schedules', host.id, workspaceId],
    queryFn: () => readSchedules({ schedulesOnly: true }),
    enabled: view === 'schedules',
    retry: false,
    gcTime: 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: true,
    refetchOnReconnect: false,
  });

  const page = loadedPage ?? query.data;
  const { events, incomplete } = page ?? empty;
  const source = page?.source;
  const [liveCatalog, setLiveCatalog] = useState<Catalog>([]);
  const catalog = source === 'fixed' ? liveCatalog : (page?.catalog ?? empty.catalog);
  const lastHealth = useRef(page?.health);
  if (page?.health) lastHealth.current = page.health;
  const health = page?.health ?? lastHealth.current;
  const lastRefresh = useRef(query.dataUpdatedAt);
  if (query.dataUpdatedAt) lastRefresh.current = query.dataUpdatedAt;
  const lastScheduleRefresh = useRef(scheduleQuery.dataUpdatedAt);
  if (scheduleQuery.dataUpdatedAt) lastScheduleRefresh.current = scheduleQuery.dataUpdatedAt;
  const showing = view === 'schedules' ? scheduleQuery : query;
  const refreshedAt = view === 'schedules' ? lastScheduleRefresh.current : lastRefresh.current;
  const agents = useMemo(() => indexCatalog(catalog), [catalog]);
  const scheduleItems = scheduleQuery.data?.schedules?.items;
  const scheduleTargets = useMemo(() => (scheduleItems ?? []).flatMap(item => item.target.type === 'agent' ? [{ host: host.id, id: item.target.agentId }] : []), [scheduleItems, host.id]);
  const lookupIdentities = useMemo(() => knownAgents || scheduleItems ? [...(knownAgents ?? []), ...scheduleTargets] : undefined, [knownAgents, scheduleItems, scheduleTargets]);
  const lookups = useScopeLookups({ hostId: host.id, workspaceId, identities: lookupIdentities });
  const effectiveChoice: ScopeChoice = choice === 'repo' && !lookups.repoReady ? 'workspace' : choice;
  const scopeInput = {
    choice: effectiveChoice, archived, currentHost: host.id, hosts, lookups: lookups.lookups,
    ready: lookups.ready, workspaceId, projectOf: lookups.projectOf, panelProject: lookups.own?.projectId,
  };
  // The page request depends on the agents the watcher names only, so opening Schedules never reloads Activity.
  const derived = scopeRequest({ ...scopeInput, ready: scopeInput.ready && knownAgents !== undefined, agents: knownAgents ?? [] });
  const scheduleDerived = scopeRequest({ ...scopeInput, agents: lookupIdentities ?? [] });
  const scheduleFailed = new Set(scheduleTargets.filter(target => agentLookup(target, host.id, hosts, lookups.lookups)?.state === 'failed').map(target => target.id)).size;
  const schedulesLooking = scheduleTargets.some(target => agentLookup(target, host.id, hosts, lookups.lookups) === undefined);
  const wanted = JSON.stringify(derived.request);
  const lookingUp = derived.looking || wanted !== JSON.stringify(scope.filter);
  useEffect(() => {
    if (wanted !== JSON.stringify(scope.filter)) changeScope({ filter: derived.request });
  });
  const scheduleData = scheduleQuery.data?.schedules && {
    ...scheduleQuery.data.schedules,
    items: scheduleQuery.data.schedules.items.filter(item => scheduleInScope(scheduleDerived.inScope, host.id, item.target)),
  };
  const ordered = useMemo(() => lookingUp ? [] : [...events].sort(compareEvents), [events, lookingUp]);
  const directory = useMemo(() => registrarDirectory(ordered, agents), [ordered, agents]);
  const subjects = useMemo(() => [...new Set(ordered.map((event) => identityKey(event.subject)))], [ordered]);
  const [type, setType] = useState<EventType | ''>('');
  const [agent, setAgent] = useState('');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<Mode>('time');
  const [dateEntry, setDateEntry] = useState('');
  const [filter, setFilter] = useState<Filter | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [selectedKey, setSelected] = useState<string | null>(null);
  const [detailKey, setDetail] = useState<string | null>(null);
  const selected = ordered.find((event) => rowKey(event) === selectedKey);
  const detail = detailKey === selectedKey ? selected : undefined;
  const [showRaw, setShowRaw] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const list = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const nearEnd = useRef(false);
  const listHeight = useRef(0);
  const nativeUsed = useRef(false);
  const lastWheel = useRef(0);
  const wheelUsed = useRef(false);
  const olderAction = useRef(fetchOlder);
  olderAction.current = fetchOlder;
  useEffect(() => {
    if (Platform.OS !== 'web' || source === 'not-found') return;
    type Wheel = { deltaY: number };
    const node = list.current?.getScrollableNode() as unknown as {
      scrollHeight: number; clientHeight: number; scrollTop: number;
      addEventListener(type: 'wheel', listener: (event: Wheel) => void, options: { passive: boolean }): void;
      removeEventListener(type: 'wheel', listener: (event: Wheel) => void): void;
    } | undefined;
    if (!node?.addEventListener) return;
    const wheel = (event: Wheel) => {
      const freshGesture = performance.now() - lastWheel.current > 160;
      lastWheel.current = performance.now();
      if (freshGesture) wheelUsed.current = false;
      if (freshGesture && event.deltaY > 0 && node.scrollHeight - node.clientHeight - node.scrollTop <= 96) {
        nearEnd.current = true;
        wheelUsed.current = olderAction.current();
      }
    };
    node.addEventListener('wheel', wheel, { passive: true });
    return () => node.removeEventListener('wheel', wheel);
  }, [source]);
  const row = useRef<Control>(null);
  const healthTrigger = useRef<Control>(null);
  const healthBox = useRef<Control>(null);
  type PointerInput = { nativeEvent?: object };
  const touchPointer = (event?: PointerInput) => (event?.nativeEvent as { pointerType?: string } | undefined)?.pointerType === 'touch';
  useEffect(() => {
    if (Platform.OS !== 'web' || !healthPinned) return;
    const outside = (event: { target: unknown }) => {
      const box = healthBox.current as unknown as { contains(node: unknown): boolean } | null;
      if (box && !box.contains(event.target)) closeHealth();
    };
    const doc = (globalThis as unknown as { document?: { addEventListener(type: 'pointerdown', listener: typeof outside): void;
      removeEventListener(type: 'pointerdown', listener: typeof outside): void } }).document;
    doc?.addEventListener('pointerdown', outside);
    return () => doc?.removeEventListener('pointerdown', outside);
  }, [healthPinned]);
  const close = useRef<Control>(null);

  const subjectLabel = (key: string) => agents.get(key)?.title[lang]
    ?? (source === 'fixed' ? ordered.find((event) => identityKey(event.subject) === key)?.subject?.id : undefined) ?? t('unknownSubject');
  const registrarLabel = (key: string) => key === 'seat' ? t('seatRegistrar') : agents.get(key)?.title[lang]
    ?? directory.identities.get(key)?.id ?? t('unknownRegistrar');
  const refetch = () => void query.refetch({ cancelRefetch: false });
  const refresh = () => void showing.refetch({ cancelRefetch: false });
  const keyForDay = useMemo(() => activityDayKey(page?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone), [page?.timeZone]);
  const dayOf = (event: Event) => keyForDay(event.time);
  const dateOf = (event: Event) => {
    const key = dayOf(event);
    if (!key) return t('unknownTime');
    const [, month, dayOfMonth] = key.split('-');
    return t('date', { month, day: dayOfMonth });
  };
  const dateMillis = Date.parse(dateEntry);
  const dateValid = /^\d{4}-\d{2}-\d{2}$/u.test(dateEntry) && Number.isFinite(dateMillis)
    && new Date(dateMillis).toISOString().startsWith(dateEntry);
  const jumpToDay = () => { if (dateValid) { applyDay(dateEntry); setDateEntry(''); } };
  const shortDay = day.slice(5).replace('-', '/');
  const scopeName = day ? shortDay : t('allDays');
  const searchPlaceholder = page?.total != null && !lookingUp ? t(day ? 'searchCountDay' : 'searchCount',
    { loaded: events.length, total: page.total.toLocaleString(locale), day: shortDay }) : t('search');
  const now = Date.now();
  const healthState = !health && query.isError ? 'unreadable' : healthStatus(health, now);
  const healthColor = healthState === 'recent' ? colors.statusSuccess : healthState === 'loading' ? colors.foregroundMuted : colors.statusWarning;
  const healthWord = t(({ recent: 'statusNormal', overdue: 'statusOverdue', degraded: 'statusDegraded',
    missing: 'statusMissing', unreadable: 'statusUnreadable', loading: 'statusLoading' } as const)[healthState]);
  const healthFace = { height: 22, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8,
    borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface1 } as const;
  const mainHint = useTooltipLayer();
  const detailHint = useTooltipLayer();
  const cardLabel = (event: CardEvent) => cardEventLabel(event, (key, args) => (t as (key: string, args: object) => string)(key, args ?? {}));
  const kindLabel = (event: Event) => event.cardEvent ? cardLabel(event.cardEvent) : eventType(event) === 'other' && event.condition
    ? event.condition : t(eventType(event));
  const agentAddress = (identity: Identity | null) => identity ? identity.id + '@' + identity.host : t('unknown');
  const recipientLabel = (identity: Identity | null) => agents.get(identityKey(identity))?.title[lang]
    ?? agentAddress(identity);
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const heading = { color: colors.foreground, fontWeight: '600' as const };
  const rail = { ...muted, textAlign: 'right' as const, fontVariant: ['tabular-nums' as const] };
  const rows = ordered.filter((event) => matches(event, type, agent));
  const waitOpacity = useWaitPulse(rows.some(event => event.action === 'WAIT' && event.inProgress));

  function matches(event: Event, nextType: EventType | '', nextAgent: string, term = search) {
    return matchesEvent(event, nextType, nextAgent, term, [
      kindLabel(event), registrarLabel(registrarKey(event)), subjectLabel(identityKey(event.subject)),
      ...(event.cardEvent?.returned ? [t('cardReturned')] : []),
      agentAddress(event.subject), agentAddress(event.recipient), recipientLabel(event.recipient),
    ]);
  }

  function searchFor(term: string) {
    setFilter(null);
    setSearch(term);
    if (selected && !matches(selected, type, agent, term)) setSelected(null);
    list.current?.scrollTo({ y: 0, animated: false });
  }

  function resetPosition() {
    setCollapsed(new Set());
    list.current?.scrollTo({ y: 0, animated: false });
  }

  function applyFilters(nextType: EventType | '', nextAgent: string) {
    setFilter(null);
    if (nextType === type && nextAgent === agent) return;
    setType(nextType);
    setAgent(nextAgent);
    if (selected && !matches(selected, nextType, nextAgent)) setSelected(null);
    resetPosition();
  }

  function applyDay(next: string) {
    setFilter(null);
    if (next === day) return;
    changeScope({ day: next });
  }

  function changeScope(change: Partial<typeof scope>) {
    const nextScope = { ...scope, ...change, revision: scope.revision + 1 };
    activeScope.current = nextScope;
    snapshot.current = undefined;
    paging.current = false;
    setReadingOlder(false);
    setOlderFailed(false);
    setPage(undefined);
    if (change.filter) setDays([]);
    setScope(nextScope);
    setDetail(null);
    setSelected(null);
    scrollY.current = 0;
    nearEnd.current = false;
    resetPosition();
  }

  function dismiss() {
    detailHint.layer.hide();
    setDetail(null);
    requestAnimationFrame(() => row.current?.focus());
  }

  function renderRow(event: Event) {
    const key = rowKey(event);
    if (event.cardEvent) {
      const entry = event.cardEvent;
      const council = entry.workflow === 'council';
      const color = entry.returned ? colors.statusWarning : council ? colors.accent : colors.foregroundMuted;
      const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
      const body = <>
        <Text style={{ ...muted, ...font, lineHeight: 19.2, width: 46, textAlign: 'right', fontVariant: ['tabular-nums'] }}>
          {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: page?.timeZone }).format(new Date(entry.time))}
        </Text>
        <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 20.8, ...font, flex: 1 }}>
          <Text style={{ color, fontSize: 11, borderWidth: 1, borderStyle: entry.returned ? 'dashed' : 'solid',
            borderRadius: 4, borderColor: entry.returned || council ? color : colors.border, paddingHorizontal: 5 }}>
            {entry.returned ? t('cardReturned') : council ? t('councilTitle') : entry.workflow}
          </Text>{'  '}{cardLabel(entry)}
          {entry.detail && <Text style={muted}>{'　'}{entry.detail}</Text>}
        </Text>
      </>;
      const style = { flexDirection: 'row', gap: 10, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6 } as const;
      return council && event.projectKey ? <Pressable key={key} testID={`watcher-row-${key}`} accessibilityRole="button"
        onPress={() => { setFilter(null); setCouncilDetail({ slug: entry.card, projectKey: event.projectKey!, event: entry }); }}
        style={({ pressed }) => ({ ...style, backgroundColor: pressed ? colors.surface1 : undefined })}>{body}</Pressable>
        : <View key={key} testID={`watcher-row-${key}`} style={style}>{body}</View>;
    }
    const kind = eventType(event);
    const isSelected = selectedKey === key;
    const subject = subjectLabel(identityKey(event.subject));
    const owner = registrarLabel(registrarKey(event));
    const waiting = event.action === 'WAIT' && event.inProgress;
    const named = [event.subject, event.registrar].filter((identity): identity is Identity => identity !== null);
    const unresolved = named.length > 0 && named.every(identity => agentLookup(identity, host.id, hosts, lookups.lookups)?.state !== 'found');
    const label = event.action === 'JOURNAL'
      ? mode === 'agent' && event.recipient ? t('receivedNotice')
        : t('journalSource') + ' · ' + t('recipient') + ' ' + recipientLabel(event.recipient)
      : mode === 'time' ? owner + ' → ' + subject : t('agentValue', { label: subject });
    const open = () => {
      mainHint.layer.hide(); setFilter(null); setShowRaw(false); setContentHeight(0); setViewportHeight(0);
      setSelected(key); setDetail(key);
    };
    return PanelRow({
      rowKey: key, testID: `watcher-row-${key}`, iconTestID: 'watcher-icon-slot', railTestID: 'watcher-time-rail',
      icon: eventTypes[kind], title: kindLabel(event), badge: unresolved ? StateBadge({ testID: 'watcher-no-workspace',
        style: { color: colors.foregroundMuted, fontSize: 10 }, children: t('scopeNoWorkspace') }) : undefined,
      subtitle: label, colors, selected: isSelected,
      label: `${kindLabel(event)} · ${label} · ${(event.time && watchTime(event.time, now)?.exact) ?? t('unknownTime')}${waiting ? ' · ' + t('active') : ''}`,
      rowRef: isSelected ? row : undefined,
      onPress: open,
      rail: [waiting ? <WaitIndicator testID="watcher-in-progress" waitingFor={event.currentWatch?.wait?.for}
        opacity={waitOpacity} colors={colors} layer={mainHint.layer} /> : null,
        <TimeLabel testID="watcher-time" value={event.time} now={now} style={rail} layer={mainHint.layer} onPress={open} />],
    });
  }

  type FieldValue = string | number | { time: string } | null | undefined;
  const fieldTime = (time?: string | null) => time ? { time } : undefined;
  const fieldText = { minWidth: 0, color: colors.foreground, fontSize: 13, lineHeight: 21 };
  function renderFields(fields: [string, FieldValue, AgentField?, (Identity | null)?][]) {
    return fields.map(([label, value, field, identity]) => value == null || value === '' ? null : DetailField({
      fieldKey: label, label, labelStyle: { ...muted, lineHeight: 21, width: field ? '32%' : '40%' },
      leading: field && identity ? <OpenAgent identity={identity} currentHost={host.id} field={field}
        navigation={navigation} colors={colors} layer={detailHint.layer} onOpen={dismiss} /> : null,
      value: typeof value === 'object'
        ? <TimeLabel value={value.time} style={fieldText} now={now} layer={detailHint.layer} />
        : <HintText numberOfLines={1} style={fieldText} layer={detailHint.layer}
            tooltip={typeof value === 'string' ? value : undefined}>{value}</HintText>,
    }));
  }

  function renderGroup(group: RegistrarGroup) {
    const expanded = !collapsed.has(group.key);
    const toggle = () => setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(group.key)) next.delete(group.key); else next.add(group.key);
      return next;
    });
    return (
      <View key={group.key} testID="watcher-agent-group">
        {GroupHeading({
          expanded, testID: 'watcher-group', nameID: 'watcher-group-name', label: registrarLabel(group.key), colors,
          onPress: toggle,
          right: <TimeLabel testID="watcher-latest-time" value={group.latest.time} now={now} style={rail}
            layer={mainHint.layer} prefix="latest" onPress={toggle} />,
          action: <OpenAgent identity={group.identity} currentHost={host.id} navigation={navigation} colors={colors} layer={mainHint.layer} />,
        })}
        {expanded && (
          <View style={{ borderLeftWidth: 1, borderColor: colors.border, marginLeft: 6, paddingLeft: 9 }}>
            {group.own.map(renderRow)}
            {[...group.children.values()].map(renderGroup)}
          </View>
        )}
      </View>
    );
  }

  const scopeText = [t(effectiveChoice === 'workspace' ? 'scopeWorkspace' : effectiveChoice === 'repo' ? 'scopeRepo' : 'all'),
    archived ? t('scopeArchivedMark') : ''].filter(Boolean).join(' ');
  const scopeDetail = effectiveChoice === 'workspace' ? lookups.own?.name : effectiveChoice === 'repo' ? lookups.own?.project : undefined;
  const scopeControl = (
    <Dropdown id="scope" value={effectiveChoice} label={scopeText}
      fullLabel={t('scopeButton', { scope: scopeDetail ? scopeText + ' · ' + scopeDetail : scopeText })} hint={mainHint.layer}
      options={[
        ['workspace', t('scopeWorkspace'), lookups.own?.name],
        ['repo', t('scopeRepo'), lookups.own?.project, lookups.repoReady ? undefined : t('scopeRepoUnavailable')],
        ['all', t('all')],
      ]}
      retry={{ label: t('retry'), run: lookups.retry }}
      expanded={filter === 'scope'} toggle={() => { closeHealth(); setFilter(filter === 'scope' ? null : 'scope'); }}
      choose={key => { setChoice(key as ScopeChoice); setFilter(null); }} colors={colors}
      extra={<>
        <View aria-hidden style={{ height: 1, backgroundColor: colors.border, marginVertical: 2 }} />
        <Pressable testID="watcher-scope-archived" role={'checkbox' as ComponentProps<typeof Pressable>['role']} aria-checked={archived}
          accessibilityLabel={t('scopeArchived')} onPress={() => setArchived(!archived)}
          style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9,
            backgroundColor: pressed ? colors.surface0 : colors.surface1 })}>
          <View aria-hidden style={{ width: 16, height: 16, borderWidth: 1, borderRadius: 3, borderColor: colors.border,
            alignItems: 'center', justifyContent: 'center', backgroundColor: archived ? colors.accent : 'transparent' }}>
            {archived && <Text style={{ color: colors.surface0, fontSize: 11, lineHeight: 13 }}>✓</Text>}
          </View>
          <Text style={{ fontSize: 13, color: colors.foreground }}>{t('scopeArchived')}</Text>
        </Pressable>
      </>} />
  );
  const seeAll = () => { setChoice('all'); };
  const clearFilters = () => { setSearch(''); applyFilters('', ''); applyDay(''); };
  const lookupFailed = derived.failed > 0 && effectiveChoice !== 'all' && !lookingUp;
  const scopeNote = lookupFailed ? t('scopeLookupFailed', { count: derived.failed })
    : effectiveChoice === 'all' && !archived && rows.length > 0 ? t('scopeNoArchived') : undefined;
  const dayEmptied = Boolean(day) && page?.total === 0 && days.length > 0;
  const scopedEmpty = page && rows.length === 0 && !lookingUp && page.total === 0 && !dayEmptied;

  return (
    <View testID="watcher-panel" style={{ flex: 1, minHeight: 0, backgroundColor: colors.surface0 }}>
      <View testID="watcher-title-row" style={{ zIndex: 4, columnGap: 8, alignItems: 'center', flexDirection: 'row',
        paddingHorizontal: padding, paddingVertical: 5, backgroundColor: colors.surface0 }}
        {...{ onKeyDown: (event: { key: string }) => {
          if (event.key === 'Escape' && healthOpen) { closeHealth(); healthTrigger.current?.focus(); }
        } }}>
        <Text accessibilityRole="header" style={{ ...heading, flex: 1, fontSize: 17 }}>{t('title')}</Text>
        {source !== 'not-found' && <>
          <View ref={healthBox} testID="watcher-health-box"
            onPointerEnter={(event?: PointerInput) => { if (touchPointer(event)) return; setHealthHover(true); setHealthDismissed(false); }}
            onPointerLeave={(event?: PointerInput) => { if (touchPointer(event)) return; setHealthHover(false); setHealthDismissed(false); }}
            style={{ position: 'relative', minWidth: 0, flexShrink: 1 }}>
          <Pressable ref={healthTrigger} testID="watcher-health" accessibilityRole="button" accessibilityLabel={healthWord} aria-expanded={healthOpen}
            aria-controls={healthOpen ? 'watcher-health-details' : undefined}
            onPress={() => { setFilter(null); if (healthPinned) closeHealth(); else setHealthPinned(true); }}
            style={{ minHeight: 44, minWidth: 0, justifyContent: 'center' }}>
            <View testID={healthState === 'recent' ? 'watcher-health-reserve' : undefined} aria-hidden={healthState === 'recent'}
              style={{ ...healthFace, opacity: healthState === 'recent' ? 0 : 1 }}>
              <View testID={healthState === 'recent' ? undefined : 'watcher-health-dot'} aria-hidden
                style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: healthState === 'recent' ? 'transparent' : healthColor }} />
              <Text testID={healthState === 'recent' ? undefined : 'watcher-health-state'} numberOfLines={1} style={{ ...heading, fontSize: 12 }}>{healthWord}</Text>
            </View>
            {healthState === 'recent' && <View testID="watcher-health-face" aria-hidden style={{ ...healthFace, position: 'absolute', right: 0,
              width: 22, justifyContent: 'center', paddingHorizontal: 0 }}>
              <View testID="watcher-health-dot" style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: healthColor }} />
            </View>}
          </Pressable>
          {healthOpen && <View testID="watcher-health-details" nativeID="watcher-health-details" style={{
            position: 'absolute', right: -52, top: '100%', width: 260, gap: 4, padding: 10,
            backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
          }}>
            {refreshedAt
              ? <TimeLabel plain testID="watcher-refreshed-at" value={refreshedAt} now={now}
                  layer={mainHint.layer} style={{ ...heading, fontSize: 13 }} prefix="refreshed" />
              : <Text testID="watcher-refreshed-at" style={{ ...heading, fontSize: 13 }}>{t('unknownTime')}</Text>}
            <Text testID="watcher-health-description" style={{ ...heading, fontSize: 13, color: healthColor }}>
              {t(({ recent: 'healthRecent', overdue: 'healthOverdue', degraded: 'healthDegraded', missing: 'healthMissing', unreadable: 'healthUnreadable', loading: 'healthLoading' } as const)[healthState])}
            </Text>
            {(healthState === 'recent' || healthState === 'overdue' || healthState === 'degraded') && health?.finished && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                <Text style={{ ...heading, fontSize: 13 }}>{t(healthState === 'degraded' ? 'healthFinished' : 'healthSuccess')}</Text>
                <HintText layer={mainHint.layer} tooltip={watchTime(health.finished, now)?.exact} style={{ ...heading, fontSize: 13 }}>{watchTime(health.finished, now)?.exact.split(' ')[1] ?? ''}</HintText>
                <TimeLabel healthAge testID="watcher-health-time" value={health.finished} now={now} layer={mainHint.layer} style={{ ...heading, fontSize: 13 }} />
              </View>
            )}
            {healthState !== 'recent' && healthState !== 'overdue' && <Text style={{ ...heading, fontSize: 13 }}>{t('healthUnknownSuccess')}</Text>}
            {healthState !== 'loading' && <Text style={muted}>{t('healthSource')}</Text>}
            {health?.gap ? <Text testID="watcher-health-gap" style={muted}>{t('healthGap', { count: health.gap.minutes })}</Text>
              : <Text style={muted}>{t('healthNoGap')}</Text>}
            {query.isError && page && <Text style={muted}>{t('healthRefreshFailed')}</Text>}
          </View>}
          </View>
          {view !== 'councilTitle' && view !== 'cards' && !councilDetail && <Pressable testID="watcher-refresh" accessibilityRole="button" accessibilityLabel={t('refresh')}
            accessibilityState={{ busy: showing.isFetching }} onPress={refresh}
            onHoverIn={() => setRefreshFace(face => ({ ...face, hover: true }))} onHoverOut={() => setRefreshFace(face => ({ ...face, hover: false }))}
            onFocus={() => setRefreshFace(face => ({ ...face, focus: true }))} onBlur={() => setRefreshFace(face => ({ ...face, focus: false }))}
            style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
            <View testID="watcher-refresh-face" style={{ width: 24, height: 22, alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderRadius: 5, borderColor: refreshFace.focus ? colors.accent : 'transparent',
              backgroundColor: refreshFace.hover || refreshFace.focus ? colors.surface1 : 'transparent' }}>
              <Text aria-hidden style={{ color: colors.accent, fontSize: 15, lineHeight: 18 }}>↻</Text>
            </View>
          </Pressable>}
        </>}
      </View>
      <View testID="watcher-navigation-row" style={{ zIndex: filter === 'scope' ? 3 : 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: padding, paddingVertical: 5, borderBottomWidth: 1, borderColor: colors.border }}>
        <View testID="watcher-views" accessibilityRole="tablist" accessibilityLabel={t('views')} style={{ flexDirection: 'row' }}>
          {visibleViews.map(({ key: tab }) => (
            <Pressable key={tab} testID={`watcher-tab-${tab === 'councilTitle' ? 'council' : tab}`} accessibilityRole="tab" aria-selected={view === tab}
              onPress={() => {
                closeHealth();
                setCouncilDetail(null);
                setFilter(null);
                if (tab !== 'activity') {
                  setDetail(null); setShowRaw(false);
                  mainHint.layer.hide(); detailHint.layer.hide();
                }
                setView(tab);
              }}
              style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderBottomWidth: 2,
                borderColor: view === tab ? colors.accent : 'transparent' }}>
              <Text style={view === tab ? { ...heading, color: colors.accent } : muted}>{t(tab)}</Text>
            </Pressable>
          ))}
        </View>
        {view === 'activity' && !councilDetail && source !== 'not-found' &&
          <View testID="watcher-grouping" accessibilityRole="tablist" accessibilityLabel={t('grouping')}
            style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View pointerEvents="none" style={{ position: 'absolute', top: 11, bottom: 11, left: 0, right: 0,
              borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface1 }} />
            {(['time', 'agent'] as const).map((choice) => (
              <Pressable key={choice} accessibilityRole="tab" aria-selected={choice === mode}
                testID={`watcher-by-${choice}`} onPress={() => {
                  setFilter(null);
                  closeHealth();
                  if (choice !== mode) {
                    setMode(choice);
                    resetPosition();
                  }
                }}
                style={{ minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' }}>
                <View style={{ height: 20, paddingHorizontal: 7, justifyContent: 'center', borderRadius: 24,
                  backgroundColor: choice === mode ? colors.surface0 : 'transparent' }}>
                  <Text style={choice === mode ? { ...heading, color: colors.accent } : muted}>
                    {t(choice === 'time' ? 'groupTime' : 'groupAgent')}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>}
        {view === 'schedules' && source !== 'not-found' && scopeControl}
      </View>
      {source === 'fixed' && <LiveAgentNames hostId={host.id} events={events} targets={scheduleTargets} onCatalog={setLiveCatalog} />}
      {source === 'not-found' && view !== 'councilTitle' && view !== 'cards' && <View testID="watcher-not-found" style={{ padding, gap: 4 }}>
        <Text accessibilityRole="header" style={heading}>{t('sourceNotFound')}</Text>
        <Text style={muted}>{t('expectedPath', { path: page?.expectedPath ?? '' })}</Text>
        <Text style={muted}>{t('installWatcherHint')}</Text>
      </View>}
      {source !== 'not-found' && view === 'schedules' && <Schedules data={scheduleData} scoped={effectiveChoice !== 'all'} lookupFailed={effectiveChoice !== 'all' ? scheduleFailed : 0} retry={lookups.retry} catalog={catalog} loading={scheduleQuery.isPending || scheduleDerived.looking || schedulesLooking} error={scheduleQuery.isError} theme={theme} layout={layout} host={host} navigation={navigation} />}
      {(view === 'councilTitle' || view === 'cards') && !councilDetail && <View style={{ zIndex: 3, flexDirection: 'row', marginTop: 6, marginBottom: 10, paddingHorizontal: 16 }}>
        <Dropdown id="council-scope" value={effectiveChoice === 'all' ? 'all' : 'project'}
          label={t('scopeButton', { scope: t(effectiveChoice === 'all' ? 'councilScopeAll' : 'councilScopeHere') })}
          options={[[ 'project', t('councilScopeHere') ], [ 'all', t('councilScopeAll') ]]}
          expanded={filter === 'scope'} toggle={() => setFilter(filter === 'scope' ? null : 'scope')}
          choose={value => { setChoice(value === 'all' ? 'all' : 'workspace'); setFilter(null); }} colors={colors} />
      </View>}
      {view === 'cards' && <BridgePanel theme={theme} workspaceId={workspaceId} all={effectiveChoice === 'all'} />}
      {(view === 'councilTitle' || councilDetail) && <CouncilPanel theme={theme} workspaceId={workspaceId}
        all={effectiveChoice === 'all'} selection={councilDetail} select={setCouncilDetail} />}
      {view !== 'activity' && view !== 'schedules' && view !== 'councilTitle' && view !== 'cards' && <Text testID="watcher-purpose" style={{ ...muted, padding: padding }}>{t(({ overview: 'overviewPurpose', schedules: 'schedulesPurpose', metrics: 'metricsPurpose' } as const)[view])}</Text>}
      {source !== 'not-found' && <View ref={mainHint.surface} testID="watcher-tooltip-surface" collapsable={false} accessibilityElementsHidden={!!detail || !!councilDetail || view !== 'activity'}
        importantForAccessibility={detail || councilDetail || view !== 'activity' ? 'no-hide-descendants' : 'auto'}
        pointerEvents={detail || councilDetail || view !== 'activity' ? 'none' : 'auto'} style={{ flex: 1, minHeight: 0, display: view === 'activity' && !councilDetail ? 'flex' : 'none' }}>
        <View style={{ zIndex: 1, backgroundColor: colors.surface0 }}>
          <View testID="watcher-filter-area" style={{ paddingHorizontal: padding, paddingVertical: 8, gap: 6,
            borderBottomWidth: 1, borderColor: colors.border }}>
            <View testID="watcher-search-row" style={{ zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ minWidth: 146, flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface0 }}>
              <TextInput testID="watcher-search" accessibilityLabel={t('search')} placeholder={searchPlaceholder}
                accessibilityHint={page?.total != null && !lookingUp ? t('searchHint', { loaded: events.length, total: page.total, scope: scopeName }) : undefined}
                placeholderTextColor={colors.foregroundMuted} value={search} onChangeText={searchFor}
                onFocus={() => { setFilter(null); closeHealth(); }}
                autoCapitalize="none" autoCorrect={false} returnKeyType="search"
                style={{ minHeight: 36, paddingLeft: 32, paddingRight: 10, color: colors.foreground, fontSize: 13 }} />
              <View pointerEvents="none" style={{ position: 'absolute', left: 10, top: 0, bottom: 0, justifyContent: 'center' }}>
                <FilterIcon kind="search" color={colors.foregroundMuted} />
              </View>
            </View>
            {view === 'activity' && scopeControl}
            </View>
            <View testID="watcher-filter-row" style={{ zIndex: 1, flexDirection: 'row', alignItems: 'center', maxWidth: '100%', flexShrink: 1, gap: 5 }}>
              <Dropdown id="type" value={type} label={type ? t('typeValue', { label: t(type) }) : t('filterType')}
                options={[[ '', t('all') ], ...(Object.keys(eventTypes) as EventType[]).map((key): [string, string] => [key, t(key)])]}
                expanded={filter === 'type'} toggle={() => { closeHealth(); setFilter(filter === 'type' ? null : 'type'); }}
                choose={(value) => applyFilters(value as EventType | '', agent)} colors={colors} />
              <Dropdown id="agent" value={agent} label={agent ? t('agentValue', { label: subjectLabel(agent) }) : t('filterAgent')}
                options={[[ '', t('all') ], ...subjects.map((key): [string, string] => [key, subjectLabel(key)])]}
                expanded={filter === 'agent'} toggle={() => { closeHealth(); setFilter(filter === 'agent' ? null : 'agent'); }}
                choose={(key) => applyFilters(type, key)} colors={colors} />
              <Dropdown id="date" value={day} label={day ? t('dayValue', { day: shortDay }) : t('dayFilter')}
                options={[[ '', t('allDays') ], ...(lookingUp ? [] : days).map(({ day: key, count }): [string, string, string] =>
                  [key, key.replaceAll('-', '/'), t('dayTotal', { count })])]}
                expanded={filter === 'date'} toggle={() => { closeHealth(); setFilter(filter === 'date' ? null : 'date'); }}
                choose={applyDay} colors={colors} extra={
                  <View style={{ padding: 8, gap: 6, borderTopWidth: 1, borderColor: colors.border }}>
                    <TextInput testID="watcher-date-entry" value={dateEntry} onChangeText={setDateEntry} onSubmitEditing={jumpToDay}
                      accessibilityLabel={t('dayEntry')} placeholder="YYYY-MM-DD" placeholderTextColor={colors.foregroundMuted}
                      autoCapitalize="none" autoCorrect={false} style={{ color: colors.foreground, fontSize: 13 }} />
                    <Pressable testID="watcher-date-go" accessibilityRole="button" disabled={!dateValid}
                      accessibilityState={{ disabled: !dateValid }} onPress={jumpToDay}>
                      <Text style={{ color: dateValid ? colors.accent : colors.foregroundMuted, fontSize: 13 }}>{t('dayGo')}</Text>
                    </Pressable>
                  </View>
                } />
            </View>
          </View>
        </View>
        <ScrollView ref={list} testID="watcher-list" onScroll={({ nativeEvent }) => {
          mainHint.layer.hide();
          const y = nativeEvent.contentOffset.y;
          const near = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - y <= 96;
          const wheelGesture = Platform.OS === 'web' && performance.now() - lastWheel.current <= 160;
          const alreadyUsed = Platform.OS === 'web' ? wheelGesture && wheelUsed.current : nativeUsed.current;
          if (near && !nearEnd.current && y > scrollY.current && !alreadyUsed && fetchOlder()) {
            if (wheelGesture) wheelUsed.current = true;
            if (Platform.OS !== 'web') nativeUsed.current = true;
          }
          nearEnd.current = near;
          scrollY.current = y;
        }}
          onContentSizeChange={(_, height) => {
            if (height > listHeight.current) nearEnd.current = false;
            listHeight.current = height;
          }}
          scrollEventThrottle={32} onScrollBeginDrag={() => { nativeUsed.current = false; setFilter(null); }}
          style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: padding, paddingBottom: padding }}>
          {query.isPending && !lookingUp && <Text testID="watcher-loading" style={{ ...muted, paddingVertical: 12 }}>{t('loading')}</Text>}
          {lookingUp && <Text testID="watcher-scope-looking" accessibilityLiveRegion="polite" style={{ ...muted, paddingVertical: 12 }}>{t('scopeLookingUp')}</Text>}
          {!lookingUp && scopeNote && <View testID="watcher-scope-note" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12 }}>
            <Text style={{ ...muted, paddingTop: 8 }}>{scopeNote}</Text>
            {lookupFailed && <Pressable testID="watcher-scope-retry" accessibilityRole="button" onPress={lookups.retry}
              style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.accent, fontSize: 13 }}>{t('retry')}</Text></Pressable>}
            {lookupFailed && <Pressable testID="watcher-scope-all-note" accessibilityRole="button" onPress={seeAll}
              style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.accent, fontSize: 13 }}>{t('scopeSeeAll')}</Text></Pressable>}
          </View>}
          {query.isError && (
            <View style={{ gap: 8, paddingVertical: 12 }}>
              <Text style={muted}>{t('error')}</Text>
              <Pressable accessibilityRole="button" onPress={refetch}>
                <Text style={{ color: colors.accent }}>{t('retry')}</Text>
              </Pressable>
            </View>
          )}
          {incomplete && <Text accessibilityRole="alert" style={{ ...muted, paddingVertical: 8 }}>{t('incomplete')}</Text>}
          {page && rows.length === 0 && !lookingUp && !lookupFailed && <View testID="watcher-empty" style={{ gap: 2, paddingVertical: 12 }}>
            <Text style={muted}>{t(
              page.total === 0 && !dayEmptied ? (effectiveChoice === 'all' ? 'noActivity' : archived ? 'scopeEmptyArchived' : 'scopeEmpty')
                : page.hasOlder ? 'emptyLoaded' : 'empty'
            )}</Text>
            {scopedEmpty && effectiveChoice !== 'all' && <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}>
              <Pressable testID="watcher-scope-all" accessibilityRole="button" onPress={seeAll} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ color: colors.accent, fontSize: 13 }}>{t('scopeSeeAll')}</Text></Pressable>
              {!archived && derived.archivedHidden > 0 && <Pressable testID="watcher-scope-include-archived" accessibilityRole="button" onPress={() => setArchived(true)}
                style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.accent, fontSize: 13 }}>{t('scopeArchived')}</Text></Pressable>}
            </View>}
            {(page.total > 0 || dayEmptied) && <Pressable testID="watcher-clear-filters" accessibilityRole="button" onPress={clearFilters} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: colors.accent, fontSize: 13 }}>{t('scopeClear')}</Text></Pressable>}
          </View>}
          {mode === 'time' ? rows.map((event, index) => (
            <Fragment key={rowKey(event)}>
              {(index === 0 || dayOf(event) !== dayOf(rows[index - 1])) &&
                <Text accessibilityRole="header" style={{ ...muted, fontWeight: '600', paddingTop: 10, paddingBottom: 4 }}>{dateOf(event)}</Text>}
              {renderRow(event)}
            </Fragment>
          )) : groupByRegistrar(rows, directory).map((group) => (
            <View key={group.key} style={{ borderBottomWidth: 1, borderColor: colors.border, paddingBottom: 5 }}>
              {renderGroup(group)}
            </View>
          ))}
          {readingOlder && <Text testID="watcher-older-loading" accessibilityLiveRegion="polite" style={{ ...muted, paddingVertical: 12 }}>{t('loadingOlder')}</Text>}
          {olderFailed && <Text testID="watcher-older-error" accessibilityRole="alert" style={{ ...muted, paddingVertical: 12 }}>{t('olderFailed')}</Text>}
          {!!page && !lookingUp && !page.hasOlder && events.length > 0 && (
            <Text testID="watcher-history-end" style={{ ...muted, paddingVertical: 12, textAlign: 'center' }}>{t('historyEnd')}</Text>
          )}
        </ScrollView>
        {mainHint.tip && <Tooltip key={mainHint.tip.text} tip={mainHint.tip} colors={colors} />}
      </View>}
      {source !== 'not-found' && view === 'activity' && detail && (
        <Modal transparent visible animationType="none" onRequestClose={dismiss}
          onShow={() => close.current?.focus()}>
          <View style={{ flex: 1, padding: 14, justifyContent: 'center', alignItems: 'flex-end' }}>
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: colors.surface0, opacity: 0.6 }} />
            <View ref={detailHint.surface} collapsable={false} accessibilityViewIsModal testID="watcher-dialog"
              style={{ height: layout.compact ? '84%' : '70%', width: '100%', maxWidth: 420, backgroundColor: colors.surface1,
                borderColor: colors.border, borderWidth: 1, borderRadius: 12, overflow: 'hidden' }}>
              <View style={{ padding: 14, flexDirection: 'row', justifyContent: 'space-between',
                alignItems: 'flex-start', gap: 8, borderBottomWidth: 1, borderColor: colors.border }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text accessibilityRole="header" style={{ ...heading, fontSize: 18 }}>{kindLabel(detail)}</Text>
                  <TimeLabel value={detail.time} now={now} style={muted} layer={detailHint.layer} testID="watcher-detail-time" />
                  {viewportHeight > 0 && contentHeight > viewportHeight && <Text style={muted}>{t('scroll')}</Text>}
                </View>
                <Pressable ref={close} accessibilityRole="button" accessibilityLabel={t('close')} onPress={dismiss}
                  style={{ minHeight: 36, minWidth: 40, alignItems: 'center', justifyContent: 'center',
                    borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}>
                  <Text aria-hidden style={{ color: colors.foreground, fontSize: 17 }}>×</Text>
                </Pressable>
              </View>
              <ScrollView testID="watcher-detail-scroll" style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }} persistentScrollbar
                onScroll={() => detailHint.layer.hide()} scrollEventThrottle={32}
                onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
                onContentSizeChange={(_, height) => setContentHeight(height)}>
                <View testID="watcher-detail-fields" style={{ gap: 10, paddingBottom: 20 }}>
                  {renderFields(detail.action === 'JOURNAL' ? [
                    // A journal notice carries no registrar, watched agent, watch or provider: only what it has is shown.
                    [t('source'), t('journalSource')],
                    [t('recipient'), detail.recipient ? recipientLabel(detail.recipient) + ' · ' + detail.recipient.host
                      : undefined, 'recipient', detail.recipient],
                    [t('type'), detail.condition],
                    [t('recipientId'), detail.recipient?.id],
                  ] : [
                    [t('source'), t('legacySource')],
                    [t('registrar'), registrarLabel(registrarKey(detail)), 'registrar', detail.registrar],
                    [t('agent'), detail.subject ? subjectLabel(identityKey(detail.subject)) : t('unknownSubject'),
                      'subject', detail.subject],
                    [t('recipient'), detail.recipient ? recipientLabel(detail.recipient) + ' · ' + detail.recipient.host
                      : detail.arrow ?? t('unknown'), 'recipient', detail.recipient],
                    [t('watchHost'), detail.currentWatch ? undefined : detail.subject?.host ?? t('unknown')],
                    [t('watchId'), detail.currentWatch ? undefined : detail.watchId ?? t('unknown')],
                    [t('recipientId'), detail.currentWatch ? undefined : detail.recipient?.id],
                  ])}
                </View>
                {detail.currentWatch && (
                  <View style={{ gap: 9, paddingBottom: 20 }}>
                    <Text accessibilityRole="header" style={heading}>{t('currentWatch')}</Text>
                    {renderFields([
                      [t('watchHost'), detail.subject?.host ?? t('unknown')],
                      [t('watchId'), detail.watchId],
                      [t('watchStatus'), detail.currentWatch.status === 'active' ? t('active')
                        : detail.currentWatch.status === 'stopped' ? t('stop') : undefined],
                      [t('intendedRecipient'), detail.currentWatch.recipient
                        && recipientLabel(detail.currentWatch.recipient) + ' · ' + detail.currentWatch.recipient.host],
                      [t('agentId'), detail.subject?.id],
                      [t('recipientId'), detail.recipient?.id],
                      [t('watchConditions'), detail.currentWatch.alert_on?.join(', ')],
                      [t('watchExpiry'), fieldTime(detail.currentWatch.expire_at)],
                      [t('lastObservation'), detail.currentWatch.last_obs],
                      [t('lastTick'), fieldTime(detail.currentWatch.last_tick)],
                      [t('measuredContext'), [
                        detail.currentWatch.ctx_last?.pct == null ? '' : detail.currentWatch.ctx_last.pct + '%',
                        detail.currentWatch.ctx_last?.used == null ? '' : detail.currentWatch.ctx_last.used + ' tokens',
                      ].filter(Boolean).join(' · ')],
                    ])}
                    {detail.currentWatch.status === 'stopped' && (
                      <View testID="watcher-stop-reason" style={{ flexDirection: 'row', gap: 8 }}>
                        <Text style={{ ...muted, lineHeight: 21, width: '40%' }}>{t('stopReason')}</Text>
                        <Text selectable style={{ ...fieldText, flex: 1 }}>{reasonKey(detail.currentWatch.stop_reason)
                          ? t(reasonKey(detail.currentWatch.stop_reason)!) : detail.currentWatch.stop_reason || t('unknown')}</Text>
                      </View>
                    )}
                  </View>
                )}
                {!detail.currentWatch && detail.action === 'STOP' && detail.watchId && (
                  <View testID="watcher-stop-reason" style={{ flexDirection: 'row', gap: 8, paddingBottom: 20 }}>
                    <Text style={{ ...muted, width: '40%' }}>{t('stopReason')}</Text><Text style={fieldText}>{t('unknown')}</Text>
                  </View>
                )}
                {detail.currentWatch?.wait && (
                  <View style={{ gap: 9, paddingBottom: 20 }}>
                    <Text accessibilityRole="header" style={heading}>{t('currentWait')}</Text>
                    {renderFields([
                      [t('waitFor'), detail.currentWatch.wait.for],
                      [t('boxEnd'), fieldTime(detail.currentWatch.wait.box_until)],
                      [t('nextLook'), fieldTime(detail.currentWatch.wait.next_look)],
                      [t('looks'), detail.currentWatch.wait.looks],
                    ])}
                  </View>
                )}
                {MessageCard({ label: t('message'), value: formatMessage(detail.message, lang) || '—', testID: 'watcher-detail-message', colors })}
                <Pressable testID="watcher-detail-raw-toggle" accessibilityRole="button" aria-expanded={showRaw}
                  onPress={() => setShowRaw(!showRaw)}
                  style={{ minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  <Text aria-hidden style={{ color: colors.accent }}>{showRaw ? '⌄' : '›'}</Text>
                  <Text style={heading}>{t(detail.action === 'JOURNAL' ? 'journalRecord' : 'raw')}</Text>
                </Pressable>
                {showRaw && (
                  <Text testID="watcher-detail-raw" selectable style={{ color: colors.foreground,
                    fontFamily: monospace, fontSize: 12, lineHeight: 18 }}>{detail.raw}</Text>
                )}
              </ScrollView>
              {detailHint.tip && <Tooltip key={detailHint.tip.text} tip={detailHint.tip} colors={colors} />}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
