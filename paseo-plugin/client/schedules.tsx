import { useEffect, useRef, useState, type ElementRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useHosts, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import type { z } from 'zod';
import type { catalog as catalogSchema } from '../shared/recent';
import type { Schedule, ScheduleResult } from '../shared/schedules';
import { language, messages } from './messages';
import {
  DetailField,
  GroupHeading,
  HintText,
  MessageCard,
  OpenAgent,
  PanelRow,
  PulseIcon,
  StateBadge,
  TimeLabel,
  Tooltip,
  useTooltipLayer,
} from './components';
import { nextRelative, scheduleTime } from './time';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'layout' | 'host' | 'navigation'> & {
  data?: ScheduleResult;
  catalog: z.infer<typeof catalogSchema>;
  loading: boolean;
  error: boolean;
  scoped?: boolean;
  lookupFailed?: number;
  retry?: () => void;
};
const valid = (value?: string | null) => (value && Number.isFinite(Date.parse(value)) ? value : undefined);
const last = (item: Schedule) =>
  valid(item.lastRunAt) ??
  item.runs
    .map(run => valid(run.startedAt))
    .filter((v): v is string => !!v)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];

export function compareUpcoming(a: Schedule, b: Schedule): number {
  const left = valid(a.nextRunAt);
  const right = valid(b.nextRunAt);
  return (
    (left ? Date.parse(left) : Infinity) - (right ? Date.parse(right) : Infinity) ||
    (a.name ?? a.id).localeCompare(b.name ?? b.id) ||
    a.id.localeCompare(b.id)
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function Schedules({
  data,
  scoped,
  lookupFailed = 0,
  retry,
  catalog,
  loading,
  error,
  theme,
  layout,
  host,
  navigation,
}: Props) {
  const { t, locale } = useTranslation(messages);
  const colors = theme.colors;
  const hosts = useHosts();
  const mainHint = useTooltipLayer();
  const detailHint = useTooltipLayer();
  const now = Date.now();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [endedOpen, setEndedOpen] = useState(false);
  const [detail, setDetail] = useState<Schedule | null>(null);
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    const browser = globalThis as typeof globalThis & {
      matchMedia?: (query: string) => {
        matches: boolean;
        addEventListener: (event: 'change', callback: () => void) => void;
        removeEventListener: (event: 'change', callback: () => void) => void;
      };
    };
    const media = Platform.OS === 'web' ? browser.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
    if (media) {
      const update = () => setReducedMotion(media.matches);
      update();
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    }
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (active) setReducedMotion(value);
      })
      .catch(() => {});
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const selected = useRef<string | null>(null);
  const rowRefs = useRef(new Map<string, ElementRef<typeof Pressable>>());
  const dismiss = () => {
    detailHint.layer.hide();
    setDetail(null);
    // biome-ignore lint/style/noNonNullAssertion: checked on this line; only opening another row changes it
    if (selected.current) requestAnimationFrame(() => rowRefs.current.get(selected.current!)?.focus());
  };
  const close = useRef<ElementRef<typeof Pressable>>(null);
  const muted = { color: colors.foregroundMuted, fontSize: 12 } as const;
  const heading = { color: colors.foreground, fontWeight: '600' as const };
  const railStyle = { ...muted, textAlign: 'right' as const, fontVariant: ['tabular-nums' as const] };
  const time = (value?: string | null) =>
    value && data?.zone
      ? (scheduleTime(value, now, data.zone, locale)?.absolute ?? t('scheduleMissingTime'))
      : t('scheduleMissingTime');
  const knownAgent = (item: Schedule) => {
    if (item.target.type !== 'agent') return undefined;
    const id = item.target.agentId;
    const matches = catalog.filter(agent => {
      if (agent.id !== id) return false;
      if (agent.host === 'local' || agent.host === host.id) return true;
      const matchesByLabel = hosts.filter(candidate => candidate.label === agent.host);
      return matchesByLabel.length === 1 && matchesByLabel[0].serverId === host.id;
    });
    return matches.length === 1 ? matches[0] : undefined;
  };
  const target = (item: Schedule) =>
    item.target.type === 'agent'
      ? (knownAgent(item)?.title[language(locale)] ?? item.target.agentId)
      : [t('scheduleNewAgent'), item.target.config?.provider].filter(Boolean).join(' · ');
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  const cadence = (item: Schedule) => {
    if (item.maxRuns === 1) {
      const planned =
        item.status === 'completed' ? item.runs.find(r => valid(r.scheduledFor))?.scheduledFor : item.nextRunAt;
      const actual = item.status === 'completed' && !valid(planned) ? last(item) : undefined;
      return `${t('scheduleOnce')} · ${actual ? t('scheduleActual') + ' ' : ''}${time(planned ?? actual)}`;
    }
    const c = item.cadence;
    const parts = c.expression?.split(/\s+/) ?? [];
    let label = t('scheduleCustom');
    if (c.everyMs)
      label =
        c.everyMs % 3600000 === 0
          ? t('scheduleIntervalHours', { count: c.everyMs / 3600000 })
          : c.everyMs % 60000 === 0
            ? t('scheduleIntervalMinutes', { count: c.everyMs / 60000 })
            : t('scheduleEvery', { count: c.everyMs });
    else if (parts.length === 5) {
      const [minute, hour, day, month, weekday] = parts;
      if (/^\*\/\d+$/.test(minute) && hour === '*' && day === '*' && month === '*' && weekday === '*')
        label = t('scheduleIntervalMinutes', { count: Number(minute.slice(2)) });
      else if (
        minute === '0' &&
        (hour === '*' || /^\*\/\d+$/.test(hour)) &&
        day === '*' &&
        month === '*' &&
        weekday === '*'
      )
        label = t('scheduleIntervalHours', { count: hour === '*' ? 1 : Number(hour.slice(2)) });
      else if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && day === '*' && month === '*') {
        label = t(weekday === '*' ? 'scheduleDaily' : /^[0-6]$/.test(weekday) ? 'scheduleWeekly' : 'scheduleCustom');
        if ((c.timezone ?? 'UTC') === data?.zone && (weekday === '*' || /^[0-6]$/.test(weekday))) {
          const dayName =
            weekday === '*'
              ? ''
              : new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
                  new Date(Date.UTC(2026, 0, 4 + Number(weekday))),
                ) + ' ';
          label += ` ${dayName}${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
        }
      }
    }
    if (label === t('scheduleCustom') && c.expression) label += ` · ${c.expression}`;
    return item.maxRuns ? `${label} · ${t('scheduleMax', { count: item.maxRuns })}` : label;
  };
  const state = (item: Schedule) =>
    t(
      item.status === 'paused' ? 'schedulePaused' : item.status === 'completed' ? 'scheduleComplete' : 'scheduleActive',
    );
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  const row = (item: Schedule) => {
    const label = item.name || item.id;
    const open = () => {
      mainHint.layer.hide();
      selected.current = item.id;
      setDetail(item);
    };
    const secondary =
      item.status === 'completed'
        ? `${target(item)} · ${t('scheduleLast')} ${time(last(item))}`
        : `${target(item)} · ${cadence(item)}`;
    const next =
      item.status === 'active' && data?.zone ? (
        <View testID={`schedule-next-${item.id}`} style={{ alignItems: 'flex-end' }}>
          <Text style={muted}>{t('scheduleNext')}</Text>
          {!(
            layout.compact &&
            item.maxRuns === 1 &&
            valid(item.nextRunAt) &&
            // biome-ignore lint/style/noNonNullAssertion: `valid` above is false for a missing time
            !nextRelative(item.nextRunAt!, now, locale)
          ) && (
            <TimeLabel
              testID={`schedule-time-${item.id}`}
              onPress={open}
              value={item.nextRunAt}
              now={now}
              style={railStyle}
              layer={mainHint.layer}
              schedule={{ zone: data.zone, locale }}
            />
          )}
        </View>
      ) : null;
    return PanelRow({
      rowKey: item.id,
      testID: `schedule-row-${item.id}`,
      iconTestID: 'schedule-icon-slot',
      railTestID: 'schedule-time-rail',
      icon: item.target.type === 'agent' ? <PulseIcon color={colors.accent} /> : '◷',
      title: label,
      subtitle:
        item.status === 'completed' ? (
          <HintText
            onPress={open}
            layer={mainHint.layer}
            // biome-ignore lint/style/noNonNullAssertion: checked on this line
            tooltip={last(item) && data?.zone ? scheduleTime(last(item)!, now, data.zone, locale)?.exact : undefined}
            style={muted}
            numberOfLines={2}
          >
            {secondary}
          </HintText>
        ) : (
          secondary
        ),
      subtitleLines: 2,
      colors,
      label: `${label} · ${secondary}`,
      rowRef: node => {
        if (node) rowRefs.current.set(item.id, node);
        else rowRefs.current.delete(item.id);
      },
      onPress: open,
      rail: [
        item.status === 'paused'
          ? StateBadge({
              children: t('schedulePaused'),
              style: {
                ...muted,
                color: colors.statusWarning,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 4,
                paddingHorizontal: 4,
              },
            })
          : null,
        next,
      ],
    });
  };
  const items = data?.items ?? [];
  const active = items.filter(item => item.status !== 'completed').sort(compareUpcoming);
  const ended = items
    .filter(item => item.status === 'completed')
    .sort(
      (a, b) =>
        // biome-ignore lint/style/noNonNullAssertion: checked on this line
        (last(b) ? Date.parse(last(b)!) : 0) - (last(a) ? Date.parse(last(a)!) : 0) ||
        (a.name ?? a.id).localeCompare(b.name ?? b.id) ||
        a.id.localeCompare(b.id),
    );
  const groups = new Map<string, Schedule[]>();
  active
    .filter(item => item.target.type === 'agent')
    .forEach(item => {
      if (item.target.type === 'agent')
        groups.set(item.target.agentId, [...(groups.get(item.target.agentId) ?? []), item]);
    });
  const source = data?.source === 'default' ? '~/.paseo/schedules' : '$PASEO_HOME/schedules';
  return (
    <View ref={mainHint.surface} collapsable={false} style={{ flex: 1, minHeight: 0 }} testID="schedules-view">
      {loading ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('scheduleLoading')}
          style={{ flexDirection: 'row', gap: 8, padding: 16 }}
        >
          {reducedMotion ? (
            <Text aria-hidden testID="schedule-spinner-static" style={{ color: colors.accent, fontSize: 18 }}>
              ◌
            </Text>
          ) : (
            <ActivityIndicator testID="schedule-spinner" color={colors.accent} />
          )}
          <Text style={muted}>{t('scheduleLoading')}</Text>
        </View>
      ) : (
        <ScrollView
          testID="schedule-list"
          accessibilityElementsHidden={!!detail}
          importantForAccessibility={detail ? 'no-hide-descendants' : 'auto'}
          pointerEvents={detail ? 'none' : 'auto'}
          onScroll={() => mainHint.layer.hide()}
          scrollEventThrottle={32}
          contentContainerStyle={{ padding: layout.compact ? 12 : 16, paddingBottom: 30 }}
        >
          {(error || !data || data.state !== 'complete' || !items.length || data.incomplete) && (
            <Text style={muted}>
              {host.label ?? host.id} · {t('scheduleSource', { source })}
            </Text>
          )}
          {(error || !data) && <Text style={muted}>{t('scheduleConnection')}</Text>}
          {data?.state === 'missing' && <Text style={muted}>{t('scheduleFolderMissing')}</Text>}
          {data?.state === 'unreadable' && <Text style={muted}>{t('scheduleUnreadable')}</Text>}
          {lookupFailed > 0 && (
            <View
              testID="schedule-scope-note"
              style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12 }}
            >
              <Text style={muted}>{t('scopeLookupFailed', { count: lookupFailed })}</Text>
              <Pressable
                testID="schedule-scope-retry"
                accessibilityRole="button"
                onPress={retry}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: colors.accent, fontSize: 13 }}>{t('retry')}</Text>
              </Pressable>
            </View>
          )}
          {data?.state === 'complete' && !items.length && !lookupFailed && (
            <Text style={muted}>{t(scoped ? 'scopeScheduleEmpty' : 'scheduleEmpty')}</Text>
          )}
          {data?.incomplete && (
            <Text accessibilityRole="alert" style={muted}>
              {t('scheduleIncomplete')}
            </Text>
          )}
          {groups.size > 0 && (
            <Text accessibilityRole="header" style={{ ...heading, paddingTop: 16 }}>
              {t('scheduleHeartbeat')}
            </Text>
          )}
          {[...groups].map(([key, rows]) => {
            const agent = knownAgent(rows[0]);
            const expanded = !collapsed.has(key);
            return (
              <View key={key}>
                {GroupHeading({
                  expanded,
                  testID: 'schedule-group',
                  nameID: 'schedule-group-name',
                  label: target(rows[0]),
                  count: rows.length,
                  colors,
                  onPress: () =>
                    setCollapsed(previous => {
                      const next = new Set(previous);
                      next.has(key) ? next.delete(key) : next.add(key);
                      return next;
                    }),
                  action: agent ? (
                    <OpenAgent
                      testID="schedule-open-agent"
                      identity={{ id: agent.id, host: agent.host }}
                      currentHost={host.id}
                      navigation={navigation}
                      colors={colors}
                      layer={mainHint.layer}
                    />
                  ) : null,
                })}
                {expanded && (
                  <View style={{ borderLeftWidth: 1, borderColor: colors.border, marginLeft: 6, paddingLeft: 9 }}>
                    {rows.map(row)}
                  </View>
                )}
              </View>
            );
          })}
          {active.some(item => item.target.type === 'new-agent') && (
            <Text accessibilityRole="header" style={{ ...heading, paddingTop: 16 }}>
              {t('scheduleJobs')}
            </Text>
          )}
          {active.filter(item => item.target.type === 'new-agent').map(row)}
          {ended.length > 0 && (
            <View>
              {GroupHeading({
                expanded: endedOpen,
                testID: 'schedule-ended',
                label: t('scheduleEnded', { count: ended.length }),
                colors,
                onPress: () => setEndedOpen(!endedOpen),
              })}
              {endedOpen && ended.map(row)}
            </View>
          )}
        </ScrollView>
      )}
      {mainHint.tip && <Tooltip key={mainHint.tip.text} tip={mainHint.tip} colors={colors} />}
      {detail && (
        <Modal transparent visible onRequestClose={dismiss} onShow={() => close.current?.focus()}>
          <View style={{ flex: 1, padding: 14, justifyContent: 'center', alignItems: 'flex-end' }}>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                right: 0,
                backgroundColor: colors.surface0,
                opacity: 0.6,
              }}
            />
            <View
              ref={detailHint.surface}
              collapsable={false}
              accessibilityViewIsModal
              testID="schedule-dialog"
              style={{
                height: layout.compact ? '84%' : '70%',
                width: '100%',
                maxWidth: 420,
                backgroundColor: colors.surface1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 12,
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  padding: 14,
                  borderBottomWidth: 1,
                  borderColor: colors.border,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text accessibilityRole="header" style={{ ...heading, fontSize: 18 }}>
                  {detail.name || detail.id}
                </Text>
                <Pressable
                  ref={close}
                  testID="schedule-detail-close"
                  accessibilityRole="button"
                  accessibilityLabel={t('scheduleClose')}
                  onPress={dismiss}
                  style={{
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 8,
                  }}
                >
                  <Text style={heading}>×</Text>
                </Pressable>
              </View>
              <ScrollView
                testID="schedule-detail-scroll"
                style={{ flex: 1 }}
                onScroll={() => detailHint.layer.hide()}
                scrollEventThrottle={32}
                contentContainerStyle={{ padding: 14, gap: 12 }}
              >
                {[
                  [t('scheduleTarget'), target(detail)],
                  [t('scheduleCadence'), cadence(detail)],
                  ...(detail.cadence.expression ? [[t('scheduleExpression'), detail.cadence.expression]] : []),
                  [t('scheduleZone'), data?.zone ?? ''],
                  [t('scheduleState'), state(detail)],
                  ...(detail.status === 'active'
                    ? [[t('scheduleNext'), time(detail.nextRunAt)]]
                    : detail.status === 'completed'
                      ? [[t('scheduleLast'), time(last(detail))]]
                      : []),
                ].map(([label, value]) =>
                  DetailField({
                    fieldKey: label,
                    label,
                    labelStyle: { ...muted, lineHeight: 21, width: '40%' },
                    leading:
                      label === t('scheduleTarget') && knownAgent(detail) ? (
                        <OpenAgent
                          // biome-ignore lint/style/noNonNullAssertion: checked by the condition above
                          identity={{ id: knownAgent(detail)!.id, host: knownAgent(detail)!.host }}
                          currentHost={host.id}
                          navigation={navigation}
                          colors={colors}
                          layer={detailHint.layer}
                          onOpen={dismiss}
                        />
                      ) : null,
                    value:
                      (label === t('scheduleNext') || label === t('scheduleLast')) && data?.zone ? (
                        <TimeLabel
                          testID="schedule-detail-time"
                          value={label === t('scheduleNext') ? detail.nextRunAt : last(detail)}
                          now={now}
                          layer={detailHint.layer}
                          style={{ color: colors.foreground, fontSize: 13, lineHeight: 21 }}
                          schedule={{ zone: data.zone, locale, absolute: true }}
                        />
                      ) : (
                        <HintText
                          layer={detailHint.layer}
                          tooltip={value}
                          style={{ color: colors.foreground, fontSize: 13, lineHeight: 21 }}
                          numberOfLines={1}
                        >
                          {value}
                        </HintText>
                      ),
                  }),
                )}
                {MessageCard({ label: t('schedulePrompt'), value: detail.prompt, testID: 'schedule-prompt', colors })}
                <Text style={{ ...heading, paddingTop: 8 }}>{t('scheduleRuns')}</Text>
                {!detail.runs.length && <Text style={muted}>{t('scheduleNoRuns')}</Text>}
                {detail.runs
                  .slice()
                  .sort(
                    (a, b) =>
                      // biome-ignore lint/style/noNonNullAssertion: a run with neither time compares as NaN, and the id decides
                      Date.parse(b.scheduledFor ?? b.startedAt!) - Date.parse(a.scheduledFor ?? a.startedAt!) ||
                      (a.id ?? '').localeCompare(b.id ?? ''),
                  )
                  .slice(0, 5)
                  .map((run, index) => (
                    <View
                      key={run.id ?? index}
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        gap: 8,
                        borderBottomWidth: 1,
                        borderColor: colors.border,
                        paddingBottom: 8,
                      }}
                    >
                      <TimeLabel
                        value={run.startedAt ?? run.scheduledFor}
                        now={now}
                        layer={detailHint.layer}
                        style={muted}
                        // biome-ignore lint/style/noNonNullAssertion: a detail opens only from a loaded row
                        schedule={{ zone: data!.zone, locale, absolute: true }}
                      />
                      {StateBadge({
                        children: t(
                          run.status === 'succeeded'
                            ? 'scheduleSucceeded'
                            : run.status === 'failed'
                              ? 'scheduleFailed'
                              : 'scheduleRunning',
                        ),
                        style: {
                          ...muted,
                          color: run.status === 'failed' ? colors.statusWarning : colors.statusSuccess,
                        },
                      })}
                    </View>
                  ))}
                {detail.incompleteRuns && <Text style={muted}>{t('scheduleIncomplete')}</Text>}
              </ScrollView>
              {detailHint.tip && <Tooltip key={detailHint.tip.text} tip={detailHint.tip} colors={colors} />}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
