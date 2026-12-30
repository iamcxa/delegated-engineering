import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, Pressable, View, type ViewStyle } from 'react-native';
import { CallingFrame, CallingCount } from './calling.tsx';
import { useCalm } from './calm.ts';
import { ScreenProvider, Press, Words, his, isDark, useScreen } from './parts.tsx';

export type Rest = 'shut' | 'open' | 'full';
export function restAfter(rest: Rest, more: boolean, direction: number): Rest {
  if (direction < 0) return rest === 'full' ? 'open' : 'shut';
  if (rest === 'shut') return 'open';
  if (rest === 'open' && more) return 'full';
  return direction ? rest : 'shut';
}
type Pull = { clientY: number; pointerId: number; currentTarget: { setPointerCapture?: (id: number) => void } };
function Handle({ count, rest, turn }: { count: number; rest: Rest; turn: (direction: number) => void }) {
  const { colors, phone, say } = useScreen();
  const lift = rest === 'shut' ? (phone ? 24 : 14) : 0;
  const start = useRef<number | undefined>(undefined);
  const pulled = useRef(false);
  const events = {
    onPointerDown: (e: Pull) => {
      start.current = e.clientY;
      pulled.current = false;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerUp: (e: Pull) => {
      const dy = (start.current ?? e.clientY) - e.clientY;
      start.current = undefined;
      if (Math.abs(dy) > 10) {
        pulled.current = true;
        turn(Math.sign(dy));
      }
    },
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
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
      onPress={() => {
        if (!pulled.current) turn(0);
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
function drawerStyle(
  { phone, width = 0, colors, wide }: ReturnType<typeof useScreen>,
  choice: Rest | undefined,
  set: (r: Rest) => void,
  content: number,
  height: number,
) {
  const header = phone ? 65 : 53;
  const rest = choice ?? (width < 400 ? 'shut' : 'open');
  const third = Math.max(header + 55, Math.floor(height / 3));
  const limit = rest === 'full' ? height - 4 : third;
  const more = content + header > third;
  const edge = content + header > limit ? (phone ? 44 : 32) : 0;
  const turn = (d: number) => set(restAfter(rest, more, d));
  return {
    edge,
    limit,
    header: header + edge,
    rest,
    turn,
    side: wide ? 28 : 20,
    surface: isDark(colors.surface0) ? '#292f2d' : '#ffffff',
  };
}
function rowKey(child: ReactNode, i: number) {
  return typeof child === 'object' && child && 'key' in child ? child.key : String(i);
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
            backgroundColor: colors.surface2,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {remaining > 0 && <Words as="note">{say('moreQuestions', { count: remaining })}</Words>}
          {fresh > 0 && (
            <Words as="note" tone="his">
              {say('freshWait', { count: fresh })}
            </Words>
          )}
        </Press>
      )}
    </View>
  );
}
function useDrawerRows(length: number, arrival: number, limit: number, header: number) {
  const scroll = useRef<ScrollView>(null);
  const [offset, move] = useState(0);
  const [ends, measureRow] = useState<number[]>([]);
  const [visible, resize] = useState(0);
  const locate = (i: number, end: number) =>
    measureRow(old => {
      if (old[i] === end) return old;
      const next = old.slice(0, length);
      next[i] = end;
      return next;
    });
  const rows = ends.slice(0, length);
  const { hidden, remaining, top } = nextRows(rows, offset, visible, arrival);
  const reveal = () => scroll.current?.scrollTo({ y: top, animated: false });
  const openHeight = header + wholeRows(rows, limit - header);
  return { scroll, move, locate, remaining, hidden, reveal, resize, openHeight };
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
}: {
  count: number;
  fresh: number;
  arrival: number;
  first: number;
  children: ReactNode[];
  later: (shut: boolean) => ReactNode;
  empty: string;
  height: number;
}) {
  const screen = useScreen();
  const { colors, phone, say } = screen;
  const [choice, set] = useState<Rest>();
  const [content, measure] = useState(0);
  const { edge, limit, header, rest, turn, side, surface } = drawerStyle(screen, choice, set, content, height);
  const any = children.length > 0;
  const { scroll, move, locate, remaining, hidden, reveal, resize, openHeight } = useDrawerRows(
    children.length,
    arrival,
    limit,
    header,
  );
  const shut = any && rest === 'shut';
  const open = any && !shut;
  return (
    <View
      testID="work-waits"
      role="region"
      accessibilityLabel={say('waiting')}
      style={{ maxHeight: shut ? limit : openHeight }}
    >
      <Depth count={shut ? count : 0} />
      <View
        style={{
          ...corners,
          borderColor: count ? his.fill : colors.border,
          borderWidth: 1,
          borderBottomWidth: 0,
          backgroundColor: surface,
          boxShadow: '0 -5px 18px #0002',
          paddingHorizontal: side,
          flexShrink: 1,
          paddingBottom: 6,
          paddingTop: open ? 14 : 6,
        }}
      >
        {any && <Handle count={count} rest={rest} turn={turn} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: phone ? 44 : 32 }}>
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
              <View
                key={rowKey(child, i)}
                onLayout={e => {
                  const { y, height } = e.nativeEvent.layout;
                  locate(i, y + height);
                }}
              >
                {child}
              </View>
            ))}
          </ScrollView>
        )}
        {open && <Edge remaining={remaining} fresh={hidden ? fresh : 0} reveal={reveal} height={edge} />}
        {count > 0 && <CallingFrame />}
      </View>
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
