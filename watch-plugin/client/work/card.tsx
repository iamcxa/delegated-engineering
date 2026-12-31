import { Icon } from '@getpaseo/plugin/client/ui';
import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, Pressable, View, type ViewStyle } from 'react-native';
import { CallingFrame, CallingCount } from './calling.tsx';
import { useCalm } from './calm.ts';
import { ScreenProvider, Press, Words, his, isDark, useScreen } from './parts.tsx';

type Rest = 'shut' | 'open' | 'full';
export function restAfter(rest: Rest, more: boolean, direction: number): Rest {
  if (direction < 0) return rest === 'full' ? 'open' : 'shut';
  if (rest === 'shut') return 'open';
  if (rest === 'open' && more) return 'full';
  return direction ? rest : 'shut';
}
type Pull = { clientY: number; pointerId: number; currentTarget: { setPointerCapture?: (id: number) => void } };
function Handle({ count, rest, turn }: { count: number; rest: Rest; turn: (direction: number) => void }) {
  const { colors, phone, say } = useScreen();
  const lift = phone ? 30 : 18;
  const start = useRef<number | undefined>(undefined);
  const pulled = useRef(false);
  const events = {
    onPointerDown: (e: Pull) => {
      start.current = e.clientY;
      pulled.current = false;
      if (typeof e.pointerId === 'number') e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerUp: (e: Pull) => {
      const dy = (start.current ?? e.clientY) - e.clientY;
      start.current = undefined;
      if (Math.abs(dy) > 10) {
        pulled.current = true;
        turn(Math.sign(dy));
      }
    },
    onPointerCancel: () => {
      start.current = undefined;
      pulled.current = false;
    },
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      pulled.current = false;
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        turn(e.key === 'ArrowUp' ? 1 : -1);
      }
    },
  };
  return (
    <Pressable
      {...(events as object)}
      testID="work-handle"
      accessibilityRole="button"
      accessibilityState={{ expanded: rest !== 'shut' }}
      accessibilityLabel={say(rest === 'shut' ? 'openDrawer' : 'closeDrawer', { count })}
      onPress={e => {
        if (!pulled.current || ('detail' in e.nativeEvent && e.nativeEvent.detail === 0)) turn(0);
        pulled.current = false;
      }}
      style={
        {
          position: 'absolute',
          alignSelf: 'center',
          top: -lift,
          width: 90,
          height: phone ? 44 : 32,
          zIndex: 2,
          alignItems: 'center',
          touchAction: 'none',
          cursor: 'pointer',
        } as ViewStyle
      }
    >
      <View
        style={{ width: 40, height: 4, borderRadius: 2, marginTop: 7 + lift, backgroundColor: colors.foregroundMuted }}
      />
    </Pressable>
  );
}
const corners = { borderTopLeftRadius: 16, borderTopRightRadius: 16 };
function Depth({ count }: { count: number }) {
  const { colors } = useScreen();
  const fade = { backgroundImage: `linear-gradient(transparent, ${colors.surface0})` } as ViewStyle;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: '100%', height: 32, left: 0, right: 0, ...fade }}>
      {[2, 1].map(
        i =>
          count > i && (
            <View
              key={i}
              style={{
                ...corners,
                backgroundColor: colors.surface2,
                borderColor: his.fill,
                borderWidth: 1,
                opacity: 0.55,
                position: 'absolute',
                height: 16,
                bottom: i * 6 - 16,
                left: i * 14,
                right: i * 14,
              }}
            />
          ),
      )}
    </View>
  );
}
export function wholeRows(ends: number[], limit: number) {
  return ends.filter(end => end > 0 && end <= limit).at(-1) ?? limit;
}
export function drawerStyle(
  { phone, width = 0, colors, wide }: ReturnType<typeof useScreen>,
  choice: Rest | undefined,
  set: (r: Rest) => void,
  content: number,
  height: number,
  room = height,
) {
  const header = phone ? 65 : 53;
  const rest = choice ?? (width < 400 ? 'shut' : 'open');
  const third = Math.max(header + 55, Math.floor(height / 3));
  const available = Math.max(0, room - 4);
  const limit = rest === 'full' ? available : Math.min(available, third);
  const more = content + header > third;
  const edge = content + header > limit ? (phone ? 44 : 28) : 0;
  const turn = (d: number) => set(restAfter(rest, more, d));
  return {
    edge,
    limit,
    header: header + edge,
    rest,
    turn,
    side: wide ? 28 : 20,
    surface: isDark(colors.surface0) ? '#292f2d' : '#f1f1f4',
  };
}
function rowKey(child: ReactNode, i: number) {
  return String(typeof child === 'object' && child && 'key' in child ? child.key : i);
}
export function rowEnds(keys: string[], heights: ReadonlyMap<string, number>) {
  let end = 0;
  return keys.map(key => {
    end += heights.get(key) ?? 0;
    return end;
  });
}
export function nextRows(ends: number[], offset: number, visible: number, arrival: number) {
  const below = ends.findIndex(end => end > offset + visible + 1);
  const hidden = arrival >= 0 && ((ends[arrival - 1] ?? 0) < offset - 1 || ends[arrival] > offset + visible + 1);
  const index = hidden ? arrival : below;
  return { hidden, remaining: below < 0 ? 0 : ends.length - below, top: ends[index - 1] ?? 0 };
}
function Edge({
  remaining,
  fresh,
  reveal,
  height,
}: {
  remaining: number;
  fresh: number;
  reveal: () => void;
  height: number;
}) {
  const { say, colors } = useScreen();
  if (!height) return null;
  return (
    <View style={{ height, justifyContent: 'center', alignItems: 'center' }}>
      {(remaining > 0 || fresh > 0) && (
        <Press
          testID={fresh ? 'work-fresh' : 'work-drawer-more'}
          onPress={reveal}
          hover={colors.surface2}
          style={{
            height,
            paddingHorizontal: 12,
            borderRadius: height / 2,
            borderWidth: 1,
            borderColor: isDark(colors.surface0) ? '#5a605e' : '#c2c2c8',
            backgroundColor: colors.surface2,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Icon name="ChevronDown" size={14} color={colors.foreground} />
          {remaining > 0 && (
            <Words as="note">
              {say('moreQuestions', { count: remaining })}
              {fresh > 0 && say('comma')}
            </Words>
          )}
          {fresh > 0 && (
            <Words as="note" bold>
              {say('freshWait', { count: fresh })}
            </Words>
          )}
        </Press>
      )}
    </View>
  );
}
function useDrawerRows(keys: string[], arrival: number, limit: number, header: number) {
  const scroll = useRef<ScrollView>(null);
  const [offset, move] = useState(0);
  const [heights, measureRow] = useState(new Map<string, number>());
  const [visible, resize] = useState(0);
  const locate = (key: string, height: number) =>
    measureRow(old => {
      if (old.get(key) === height) return old;
      const next = new Map(old);
      if (next.size > keys.length) for (const seen of next.keys()) if (!keys.includes(seen)) next.delete(seen);
      return next.set(key, height);
    });
  const rows = rowEnds(keys, heights);
  const { hidden, remaining, top } = nextRows(rows, offset, visible, arrival);
  const reveal = () => scroll.current?.scrollTo({ y: top, animated: false });
  const openHeight = header + wholeRows(rows, limit - header);
  return { scroll, move, locate, remaining, hidden, reveal, resize, openHeight };
}
function frame(screen: ReturnType<typeof useScreen>, count: number, open: boolean, shut: boolean) {
  const { colors, phone, covered } = screen;
  let borderColor = isDark(colors.surface0) ? colors.border : '#c2c2c8';
  if (count) borderColor = covered ? colors.border : his.fill;
  if (open) return { borderColor, paddingTop: 14, paddingBottom: 6 };
  if (shut) return { borderColor, paddingTop: phone ? 16 : 12, paddingBottom: phone ? 10 : 1 };
  return { borderColor, paddingVertical: 12 };
}
export function Card({
  count,
  fresh,
  arrival,
  first,
  children,
  later,
  empty,
  height,
  room,
}: {
  count: number;
  fresh: number;
  arrival: number;
  first: number;
  children: ReactNode[];
  later: (shut: boolean) => ReactNode;
  empty: string;
  room?: number;
  height: number;
}) {
  const screen = useScreen();
  const { phone, say } = screen;
  const [choice, set] = useState<Rest>();
  const [content, measure] = useState(0);
  const { edge, limit, header, rest, turn, side, surface } = drawerStyle(screen, choice, set, content, height, room);
  const any = children.length > 0;
  const keys = children.map(rowKey);
  const { scroll, move, locate, remaining, hidden, reveal, resize, openHeight } = useDrawerRows(
    keys,
    arrival,
    limit,
    header,
  );
  const shut = any && rest === 'shut';
  const open = any && !shut;
  const gap = screen.wide || phone ? 10 : 6;
  return (
    <View
      testID="work-waits"
      role="region"
      accessibilityLabel={say('waiting')}
      style={{ maxHeight: shut ? limit : Math.min(limit, openHeight) }}
    >
      <ScreenProvider value={{ ...screen, drawer: true }}>
        <Depth count={shut ? count : 0} />
        <View
          style={{
            ...corners,
            ...frame(screen, count, open, shut),
            borderWidth: 1,
            borderBottomWidth: 0,
            backgroundColor: surface,
            boxShadow: '0 -8px 24px rgba(20,20,30,.14)',
            paddingHorizontal: side,
            flexShrink: 1,
          }}
        >
          {any && <Handle count={count} rest={rest} turn={turn} />}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap,
              minHeight: phone ? 44 : 32,
            }}
          >
            <Title count={count} fresh={fresh > 0} shut={!any || shut} />
            <View style={{ flex: 1 }}>
              {shut ? (
                <ScreenProvider value={{ ...screen, shut: true }}>{children[first]}</ScreenProvider>
              ) : (
                !any && (
                  <Words as="note" tone="muted">
                    {empty}
                  </Words>
                )
              )}
            </View>
            {later(shut)}
          </View>
          {open && (
            <ScrollView
              testID="work-drawer-scroll"
              ref={scroll}
              scrollEventThrottle={80}
              onScroll={e => move(e.nativeEvent.contentOffset.y)}
              onLayout={e => resize(e.nativeEvent.layout.height)}
              tabIndex={0}
              style={{ flexGrow: 0, flexShrink: 1, marginHorizontal: -8 }}
              contentContainerStyle={{ paddingHorizontal: 8 }}
              onContentSizeChange={(_, h) => measure(h)}
            >
              {children.map((child, i) => (
                <View key={keys[i]} onLayout={e => locate(keys[i], e.nativeEvent.layout.height)}>
                  {child}
                </View>
              ))}
            </ScrollView>
          )}
          {open && <Edge remaining={remaining} fresh={hidden ? fresh : 0} reveal={reveal} height={edge} />}
          {count > 0 && !screen.covered && <CallingFrame />}
        </View>
      </ScreenProvider>
    </View>
  );
}

function Title({ count, fresh, shut }: { count: number; fresh: boolean; shut: boolean }) {
  const { say } = useScreen();
  const motion = useCalm() ? {} : { transitionProperty: 'font-size', transitionDuration: '220ms' };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Words bold style={{ fontSize: shut ? 14 : 18, lineHeight: 26, ...motion }}>
        {say('waiting')}
      </Words>
      <CallingCount count={count} fresh={fresh} />
    </View>
  );
}
