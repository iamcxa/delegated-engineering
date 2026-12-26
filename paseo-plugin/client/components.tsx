import { useEffect, useMemo, useRef, useState, type ComponentProps, type ElementRef, type ReactNode } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { getPaseoClient, useHosts, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import type { Identity } from '../shared/recent';
import { connectedServer } from './catalog';
import { messages } from './messages';
import { scheduleTime, watchTime } from './time';

type Control = ElementRef<typeof Pressable>;
type Colors = PluginWorkspacePanelProps['theme']['colors'];

export function FilterIcon({ color }: { color: string }) {
  const outline = { borderWidth: 1, borderColor: color };
  return (
    <View
      aria-hidden
      pointerEvents="none"
      testID="watcher-scope-leading-icon"
      style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ ...outline, position: 'absolute', top: 1, left: 1, width: 10, height: 10, borderRadius: 2 }} />
      <View style={{ ...outline, position: 'absolute', top: 5, left: 5, width: 10, height: 10, borderRadius: 2 }} />
    </View>
  );
}

type TooltipAnchor = ElementRef<typeof View>;
export type TooltipLayer = {
  show: (anchor: TooltipAnchor, text: string) => void;
  hide: (anchor?: TooltipAnchor | null) => void;
};

type TooltipPosition = { text: string; left: number; width: number; above: number; below: number; height: number };

export function useTooltipLayer() {
  const surface = useRef<TooltipAnchor>(null);
  const active = useRef<TooltipAnchor | null>(null);
  const generation = useRef(0);
  const [tip, setTip] = useState<TooltipPosition | null>(null);
  const layer = useMemo<TooltipLayer>(
    () => ({
      show(anchor, text) {
        const revision = ++generation.current;
        active.current = anchor;
        anchor.measureInWindow((x, y, width, height) => {
          surface.current?.measureInWindow((left, top, surfaceWidth, surfaceHeight) => {
            if (revision !== generation.current || surfaceWidth < 12 || surfaceHeight < 12) return;
            const tipWidth = Math.min(300, surfaceWidth - 12);
            const above = y - top;
            const below = above + height;
            setTip({
              text,
              width: tipWidth,
              height: surfaceHeight,
              above,
              below,
              left: Math.max(6, Math.min(x - left + width / 2 - tipWidth / 2, surfaceWidth - tipWidth - 6)),
            });
          });
        });
      },
      hide(anchor) {
        if (anchor && anchor !== active.current) return;
        generation.current++;
        active.current = null;
        setTip(null);
      },
    }),
    [],
  );
  return { surface, tip, layer };
}

export function useTooltip(layer: TooltipLayer, text?: string) {
  const anchor = useRef<Control>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text must also hide the old tooltip
  useEffect(() => {
    const node = anchor.current;
    return () => {
      clearTimeout(timeout.current);
      if (node) layer.hide(node);
    };
  }, [layer, text]);
  const hide = () => {
    clearTimeout(timeout.current);
    if (anchor.current) layer.hide(anchor.current);
  };
  const show = () => {
    clearTimeout(timeout.current);
    if (text && anchor.current) layer.show(anchor.current, text);
  };
  return {
    ref: anchor,
    ...(text
      ? {
          onHoverIn: show,
          onHoverOut: hide,
          onFocus: show,
          onBlur: hide,
          onLongPress: () => {
            show();
            timeout.current = setTimeout(hide, 2400);
          },
        }
      : {}),
  };
}

export function Tooltip({ tip, colors }: { tip: TooltipPosition; colors: Colors }) {
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const above = tip.above > tip.height - tip.below;
  const preferredTop = above ? tip.above - measuredHeight - 6 : tip.below + 6;
  const top = Math.max(6, Math.min(preferredTop, tip.height - measuredHeight - 6));
  return (
    <View
      role="tooltip"
      pointerEvents="none"
      testID="watcher-tooltip"
      onLayout={event => setMeasuredHeight(event.nativeEvent.layout.height)}
      style={{
        position: 'absolute',
        top,
        left: tip.left,
        width: tip.width,
        zIndex: 10,
        opacity: measuredHeight ? 1 : 0,
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 6,
        paddingHorizontal: 8,
        paddingVertical: 7,
      }}
    >
      <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 17 }}>{tip.text}</Text>
    </View>
  );
}

// Inside a pressable row, pass the row's onPress: the hover target is itself pressable and otherwise swallows the press.
export function HintText({
  layer,
  tooltip,
  style,
  children,
  numberOfLines,
  testID,
  onPress,
}: {
  layer: TooltipLayer;
  tooltip?: string;
  style: ComponentProps<typeof Text>['style'];
  children: string | number;
  numberOfLines?: number;
  testID?: string;
  onPress?: () => void;
}) {
  const trigger = useTooltip(layer, tooltip);
  // On web, Enter or Space here already clicks the surrounding button; acting on the key too would toggle a group twice.
  const press =
    onPress &&
    ((event?: object) => {
      if (!(event && 'key' in event)) onPress();
    });
  return tooltip ? (
    <Pressable
      {...trigger}
      onPress={press}
      testID={testID}
      accessibilityLabel={tooltip}
      style={{ minWidth: 0, flexShrink: 1 }}
    >
      <Text selectable numberOfLines={numberOfLines} style={style}>
        {children}
      </Text>
    </Pressable>
  ) : (
    <Text selectable numberOfLines={numberOfLines} style={style} testID={testID}>
      {children}
    </Text>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function TimeLabel({
  value,
  now,
  layer,
  style,
  prefix,
  testID,
  healthAge,
  schedule,
  onPress,
  plain,
}: {
  value?: string | number | null;
  now: number;
  layer: TooltipLayer;
  style: ComponentProps<typeof Text>['style'];
  prefix?: 'refreshed';
  testID?: string;
  healthAge?: boolean;
  plain?: boolean;
  schedule?: { zone: string; locale?: string; absolute?: boolean };
  onPress?: () => void;
}) {
  const { t } = useTranslation(messages);
  if (schedule) {
    const formatted = value == null ? undefined : scheduleTime(value, now, schedule.zone, schedule.locale);
    const label = formatted
      ? schedule.absolute
        ? formatted.absolute
        : (formatted.relative ?? formatted.absolute)
      : t('scheduleMissingTime');
    return (
      <HintText
        layer={layer}
        tooltip={formatted?.exact}
        style={style}
        testID={testID}
        numberOfLines={1}
        onPress={onPress}
      >
        {label}
      </HintText>
    );
  }
  const time = value == null ? undefined : watchTime(value, now);
  const relative = time?.relative;
  const label =
    relative
      ?.map(({ key, count }) =>
        t(
          healthAge
            ? (
                {
                  compactNow: 'compactNow',
                  compactMinutes: 'healthMinutes',
                  compactHours: 'healthHours',
                  compactDays: 'healthDays',
                } as const
              )[key]
            : key,
          { count },
        ),
      )
      .join(' ') ??
    time?.absolute ??
    t('unknownTime');
  let speech = healthAge ? `(${label})` : label;
  if (prefix === 'refreshed') {
    speech =
      relative?.[0]?.key === 'compactNow'
        ? t('refreshedNow')
        : t(relative ? 'refreshedAgo' : 'refreshedAt', { time: label });
  }
  if (plain)
    return (
      <Text testID={testID} numberOfLines={1} style={style}>
        {speech}
      </Text>
    );
  return (
    <HintText layer={layer} tooltip={time?.exact} style={style} testID={testID} numberOfLines={1} onPress={onPress}>
      {speech}
    </HintText>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function OpenAgent({
  identity,
  currentHost,
  navigation,
  colors,
  layer,
  onOpen,
  testID,
}: {
  identity: Identity | null;
  currentHost: string;
  navigation: PluginWorkspacePanelProps['navigation'];
  colors: Colors;
  layer: TooltipLayer;
  onOpen?: () => void;
  testID?: string;
}) {
  const { t } = useTranslation(messages);
  const hosts = useHosts();
  const serverId = identity?.id.trim() ? connectedServer(identity.host, currentHost, hosts) : undefined;
  const lookup = useQuery({
    queryKey: ['watcher-open-agent', serverId, identity?.id],
    // biome-ignore lint/style/noNonNullAssertion: `enabled` runs this only when serverId is set, and that needs an identity
    queryFn: () => getPaseoClient(serverId!).agents.ref(identity!.id).refresh(),
    enabled: Boolean(navigation && serverId),
    retry: false,
    refetchInterval: 10_000,
  });
  const agent = lookup.data?.agent;
  const reason = !identity?.id.trim()
    ? t('unknownAgent')
    : !serverId
      ? t('unreachableHost', { host: identity.host })
      : !navigation
        ? t('noNavigation')
        : lookup.isError
          ? t('agentLookupError', { host: identity.host })
          : lookup.isPending
            ? t('checkingAgent')
            : !agent || agent.id !== identity.id
              ? t('unknownAgent')
              : undefined;
  const archived = !reason && Boolean(agent?.archivedAt);
  const restart = !reason && !archived && agent?.status === 'closed';
  const hint = reason ?? (restart ? t('closedAgent') : undefined);
  const trigger = useTooltip(layer, hint);
  const open =
    !reason && serverId && identity && navigation
      ? () => {
          layer.hide();
          navigation.openAgent({ agentId: identity.id, serverId });
          onOpen?.();
        }
      : undefined;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Pressable
        testID={testID ?? 'watcher-open-agent'}
        accessibilityRole="button"
        accessibilityLabel={identity ? t('openAgent') + ' · ' + identity.id + '@' + identity.host : t('openAgent')}
        accessibilityHint={hint}
        accessibilityState={{ disabled: !!reason }}
        onPress={open}
        {...trigger}
        style={({ pressed }) => ({
          minHeight: 24,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 6,
          paddingHorizontal: 7,
          backgroundColor: open && pressed ? colors.surface1 : colors.surface0,
          opacity: reason ? 0.58 : 1,
        })}
      >
        <Text style={{ fontSize: 12, color: reason ? colors.foregroundMuted : colors.foreground }}>
          {t('openAction')}
        </Text>
        <Text aria-hidden style={{ fontSize: 12, color: colors.foregroundMuted }}>
          ↗
        </Text>
        {restart && (
          <Text aria-hidden testID="watcher-agent-restart" style={{ color: colors.statusWarning, fontSize: 13 }}>
            ↻
          </Text>
        )}
      </Pressable>
      {archived &&
        StateBadge({
          testID: 'watcher-agent-archived',
          style: { color: colors.foregroundMuted, fontSize: 10 },
          children: t('archivedMark'),
        })}
    </View>
  );
}

export function StateBadge({
  children,
  testID,
  style,
}: {
  children: ReactNode;
  testID?: string;
  style: ComponentProps<typeof Text>['style'];
}) {
  return (
    <Text testID={testID} style={style}>
      {children}
    </Text>
  );
}

export function PulseIcon({ color }: { color: string }) {
  const points = [
    [0, 8],
    [4, 8],
    [6, 5],
    [9, 13],
    [12, 3],
    [14, 8],
    [18, 8],
  ];
  return (
    <View testID="schedule-pulse-icon" aria-hidden pointerEvents="none" style={{ width: 18, height: 16 }}>
      {points.slice(1).map(([x, y], index) => {
        const [startX, startY] = points[index];
        const length = Math.hypot(x - startX, y - startY);
        return (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: the points are fixed and never move
            key={index}
            style={{
              position: 'absolute',
              left: (startX + x - length) / 2,
              top: (startY + y - 1.5) / 2,
              width: length,
              height: 1.5,
              borderRadius: 0.75,
              backgroundColor: color,
              transform: [{ rotate: `${Math.atan2(y - startY, x - startX)}rad` }],
            }}
          />
        );
      })}
    </View>
  );
}

export function PanelRow({
  rowKey,
  testID,
  iconTestID,
  railTestID,
  icon,
  title,
  badge,
  subtitle,
  subtitleLines = 1,
  rail,
  colors,
  selected,
  label,
  rowRef,
  onPress,
}: {
  rowKey: string;
  testID: string;
  iconTestID: string;
  railTestID: string;
  icon: ReactNode;
  title: string;
  badge?: ReactNode;
  subtitle: ReactNode;
  subtitleLines?: number;
  rail: [ReactNode, ReactNode];
  colors: Colors;
  selected?: boolean;
  label?: string;
  rowRef?: ComponentProps<typeof Pressable>['ref'];
  onPress: () => void;
}) {
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  return (
    <Pressable
      key={rowKey}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-selected={selected}
      ref={rowRef}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 50,
        paddingVertical: 7,
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed || selected ? colors.surface1 : colors.surface0,
      })}
    >
      <View testID={iconTestID} style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}>
        {typeof icon === 'string' ? (
          <Text
            aria-hidden
            style={{
              color: colors.accent,
              fontSize: 17,
              lineHeight: 20,
              includeFontPadding: false,
              textAlign: 'center',
            }}
          >
            {icon}
          </Text>
        ) : (
          icon
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {badge ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ color: colors.foreground, fontWeight: '600', fontSize: 13, flexShrink: 1 }}>{title}</Text>
            {badge}
          </View>
        ) : (
          <Text style={{ color: colors.foreground, fontWeight: '600', fontSize: 13 }}>{title}</Text>
        )}
        {typeof subtitle === 'string' ? (
          <Text numberOfLines={subtitleLines} style={muted}>
            {subtitle}
          </Text>
        ) : (
          subtitle
        )}
      </View>
      <View testID={railTestID} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {rail[0]}
        {rail[1]}
        <Text aria-hidden style={muted}>
          ›
        </Text>
      </View>
    </Pressable>
  );
}

export function GroupHeading({
  expanded,
  onPress,
  testID,
  nameID,
  label,
  count,
  right,
  action,
  colors,
}: {
  expanded: boolean;
  onPress: () => void;
  testID: string;
  nameID?: string;
  label: string;
  count?: number;
  right?: ReactNode;
  action?: ReactNode;
  colors: Colors;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        aria-expanded={expanded}
        testID={testID}
        onPress={onPress}
        style={{ flex: 1, minWidth: 0, minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Text aria-hidden style={{ width: 14, color: colors.accent }}>
          {expanded ? '⌄' : '›'}
        </Text>
        <Text testID={nameID} numberOfLines={1} style={{ color: colors.foreground, fontWeight: '600', flex: 1 }}>
          {count == null ? label : `${label} (${count})`}
        </Text>
        {right}
      </Pressable>
      {action}
    </View>
  );
}

export function DetailField({
  fieldKey,
  label,
  labelStyle,
  leading,
  value,
}: {
  fieldKey: string;
  label: string;
  labelStyle: ComponentProps<typeof Text>['style'];
  leading?: ReactNode;
  value: ReactNode;
}) {
  return (
    <View key={fieldKey} style={{ flexDirection: 'row', gap: 8 }}>
      <Text style={labelStyle}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {leading}
        {value}
      </View>
    </View>
  );
}

export function MessageCard({
  label,
  value,
  testID,
  colors,
}: {
  label: string;
  value: string;
  testID: string;
  colors: Colors;
}) {
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        padding: 10,
        gap: 6,
        backgroundColor: colors.surface0,
      }}
    >
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
      <Text
        testID={testID}
        selectable
        style={{
          color: colors.foreground,
          fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
          fontSize: 13,
          lineHeight: 20,
        }}
      >
        {value}
      </Text>
    </View>
  );
}
