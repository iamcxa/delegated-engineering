import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Platform, View, type ScrollView as Scroll } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { IconButton } from './acts.tsx';
import { PageTitle, useScreen, type Pop } from './parts.tsx';
import { Small, type Bit } from './rows.tsx';
import { FootRows, useCounts } from './counts.tsx';
import { Fields, KeyboardRoom } from './keyboard.ts';
import { Sight } from './sight.tsx';
import { withAddresses } from './addresses.tsx';
import { useKept } from './stack.tsx';
import type { Word } from './words.ts';

// `at`: what stands in the pop-up; nothing outside of one. `stood`: a pop-up stood open before this one came.
// `brief`: a number or a few words for what another pop-up holds.
type Frame = {
  turnTo: (pop: Pop) => void;
  at?: Pop['kind'];
  stood?: RefObject<boolean>;
  brief: (pop: Pop) => string;
  // Another one in the place of this, or with none back to what this one stood on. `left`: others wait in the list of
  // them. `on`: what it stood on.
  goOn: (pop: Pop | null, left: boolean) => void;
  on?: Pop['kind'];
  previous?: Pop;
  // How far down this one is.
  scrolled?: RefObject<number>;
};
const FrameContext = createContext<Frame>({ turnTo: () => {}, brief: () => '', goOn: () => {} });
export const ToolRoom = createContext(Infinity);
const OverlayContext = createContext<(overlay: ReactNode) => void>(() => {});
export function FrameProvider({ value, children }: { value: Frame; children: ReactNode }) {
  const [overlay, show] = useState<ReactNode>(null);
  return (
    <FrameContext.Provider value={value}>
      <OverlayContext.Provider value={show}>{children}</OverlayContext.Provider>
      {overlay}
    </FrameContext.Provider>
  );
}

// A scrolling title can clip both the menu and its outside press target on native.
export function OverFrame({ children }: { children: ReactNode }) {
  const show = useContext(OverlayContext);
  useLayoutEffect(() => {
    show(children);
    return () => show(null);
  }, [children, show]);
  return null;
}
export const useGoOnTo = () => useContext(FrameContext).goOn;
export const usePrevious = () => useContext(FrameContext).previous;
export const useStoodOn = () => useContext(FrameContext).on;
// Opens a question from wherever he is: in the place of another question, else over what he looks at.
export function useShow() {
  const { open } = useScreen();
  const { at, turnTo } = useContext(FrameContext);
  return at === 'question' ? turnTo : open;
}

// Keep the buttons fixed even when the draft and the receipts above them outgrow the sheet.
function FootContent({ children }: { children: ReactNode }) {
  const { room, footLimit } = useContext(KeyboardRoom);
  const scroll = useRef<Scroll>(null);
  if (!room) return children;
  const follow = () => {
    if (footLimit !== undefined) scroll.current?.scrollToEnd({ animated: false });
  };
  return (
    <ScrollView
      ref={scroll}
      testID="work-foot-content"
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, flexShrink: 1 }}
      onLayout={follow}
      onContentSizeChange={follow}
    >
      {children}
    </ScrollView>
  );
}
// Every pop-up in one order: its title and a small line, what it holds, which alone moves, and at the foot what he can
// do, if anything. `above`: over the actions of the foot. `end`: it opens on its newest part, at the end.
export function PopView({
  title,
  bits,
  under,
  quiet,
  tools,
  above,
  foot,
  end,
  start,
  children,
}: {
  title: string;
  bits?: Bit[];
  // The quiet row, in the place of `bits`: then the title scrolls away with the page. `under`: between the two.
  quiet?: ReactNode;
  under?: ReactNode;
  // What stands at the right of the bar with its name.
  tools?: ReactNode;
  above?: ReactNode;
  foot?: Foot;
  end?: boolean;
  // How far down it opens, once that is known.
  start?: number;
  children?: ReactNode;
}) {
  const { colors, phone, width } = useScreen();
  const inline = width !== undefined;
  const side = 24;
  const scroll = useRef<Scroll>(null);
  const { footLimit, room } = useContext(KeyboardRoom);
  const top = useRef<View>(null);
  const { scrolled, stood, at } = useContext(FrameContext);
  const [y] = useKept('y', 0);
  const counts = useCounts();
  const { act, beside } = foot ?? {};
  const acts = !!(act || beside);
  // What he pressed went with the pop-up before this one, so the keyboard goes on from the title.
  useEffect(() => {
    // Without a scroll: a phone's sheet is still on its way up, and would be pushed too high.
    const title = top.current as { focus: (how: { preventScroll: boolean }) => void } | null;
    if (Platform.OS === 'web' && stood?.current) title?.focus({ preventScroll: true });
  }, [stood]);
  // Back on this one, it stands where he left it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it comes
  useEffect(() => {
    if (scrolled) scrolled.current = y;
    if (y) requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: false }));
  }, []);
  const begun = useRef(false);
  useEffect(() => {
    if (start === undefined || begun.current) return;
    begun.current = true;
    // The one before it stays in sight.
    scroll.current?.scrollTo({ y: Math.max(0, start - 64), animated: false });
  }, [start]);
  const toolsInHead = !inline && phone;
  const head = (
    <View
      style={
        quiet
          ? { paddingTop: 14, zIndex: 1 }
          : { flexShrink: 0, paddingHorizontal: side, paddingTop: 12, paddingBottom: 8, gap: 4, zIndex: 1 }
      }
    >
      {/* On a phone a menu opens from here over what follows. */}
      <View style={{ flexDirection: 'row', gap: 8, zIndex: 1 }}>
        <View ref={top} tabIndex={-1} style={{ flex: 1, outlineWidth: 0 }}>
          <PageTitle testID="work-pop-title" level={Array.from(title).length > 60 ? 2 : 1}>
            {at === 'question' ? withAddresses(title) : title}
          </PageTitle>
        </View>
        {toolsInHead && tools && <View style={{ marginVertical: -8, marginRight: -6 }}>{tools}</View>}
      </View>
      {under}
      {quiet ?? <Small as="note" bits={bits ?? []} />}
    </View>
  );
  return (
    <>
      {!quiet && head}
      <Sight
        names={counts.map(({ name }) => name)}
        style={{ flexGrow: 1, flexShrink: 1, minHeight: 0 }}
        foot={out =>
          (out.length > 0 || above || acts) && (
            <View
              testID="work-pop-foot"
              style={{
                flexShrink: 0,
                maxHeight: footLimit,
                paddingHorizontal: side,
                paddingTop: 10,
                paddingBottom: 12,
                borderTopWidth: 1,
                borderColor: colors.border,
              }}
            >
              <FootContent>
                <FootRows counts={counts} out={out} />
                {above}
              </FootContent>
              {foot && acts && <FootBar {...foot} />}
            </View>
          )
        }
      >
        <ScrollView
          ref={scroll}
          testID="work-pop"
          onLayout={room?.reveal}
          scrollEventThrottle={50}
          onScroll={({ nativeEvent }) => {
            room?.moved(scroll, nativeEvent.contentOffset.y);
            if (scrolled) scrolled.current = nativeEvent.contentOffset.y;
          }}
          onContentSizeChange={() => end && !y && scroll.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 1, flexShrink: 1 }}
          contentContainerStyle={{ paddingHorizontal: side, paddingTop: quiet ? 0 : 4, paddingBottom: 12 }}
        >
          <Fields.Provider value={{ room, scroll }}>
            {quiet && head}
            {children}
          </Fields.Provider>
        </ScrollView>
      </Sight>
      {!toolsInHead && tools && <View style={toolsStyle(inline, phone)}>{tools}</View>}
    </>
  );
}

// Paseo gives a plugin the left end of a pop-up's bar and no other place in it. The bar is 65 high and lies right over
// this part, with its cross at the right end.
const inBar = { position: 'absolute', top: -49, right: 52, height: 32, justifyContent: 'center' } as const;

function toolsStyle(inline: boolean, phone: boolean) {
  if (!inline) return inBar;
  return { ...inBar, top: phone ? -52 : -42, height: phone ? 44 : 32, right: phone ? 56 : 52 };
}
function Turn({ to, unit, pop, compact }: { to: 'previous' | 'next'; unit: Word; pop?: Pop; compact?: boolean }) {
  const { say } = useScreen();
  const { brief, turnTo } = useContext(FrameContext);
  const args = { unit: say(unit), name: pop ? brief(pop) : '' };
  const [named, none, short] = turns[to];
  return (
    <IconButton
      act={to}
      testID={to === 'previous' ? 'work-turn-before' : 'work-turn-after'}
      word={say(pop ? named : none, args)}
      short={say(short, compact ? { unit: '' } : args).trim()}
      style={compact === false ? { flexShrink: 0 } : undefined}
      off={!pop}
      onPress={() => pop && turnTo(pop)}
    />
  );
}
const turns = {
  previous: ['turnBefore', 'turnFirst', 'turnBeforeShort'],
  next: ['turnAfter', 'turnLast', 'turnAfterShort'],
} as const satisfies Record<string, Word[]>;

// Longer words, or a narrow phone, take a second line.
const line = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' } as const;
type Beside = { before?: Pop; after?: Pop };
// The way to the one before and after it, and at the right the one thing to do here.
type Foot = { unit?: Word; beside?: Beside; act?: ReactNode; spread?: boolean };
function FootBar({ unit, beside, act, spread }: Foot) {
  const { phone, chinese, wide } = useScreen();
  const [room, setRoom] = useState(Infinity);
  const [pair, setPair] = useState(0);
  const measure = !chinese && unit === 'unitWork' && !!beside;
  const compact = measure ? pair > room : undefined;
  const separate = spread && !wide && !chinese && unit === 'unitQuestion' && beside;
  return (
    <View
      onLayout={measure ? e => setRoom(e.nativeEvent.layout.width) : undefined}
      style={{ ...line, justifyContent: 'space-between', gap: phone ? 0 : 6 }}
    >
      <View
        onLayout={
          measure
            ? e => {
                if (!compact) setPair(e.nativeEvent.layout.width + e.nativeEvent.layout.x);
              }
            : undefined
        }
        style={{
          ...line,
          flexWrap: measure && !compact ? 'nowrap' : 'wrap',
          flexGrow: spread ? 0 : 1,
          gap: phone ? 0 : 4,
          marginLeft: phone ? -5 : -8,
        }}
      >
        {unit && beside && (
          <>
            <Turn compact={compact} to="previous" unit={unit} pop={beside.before} />
            <Turn compact={compact} to="next" unit={unit} pop={beside.after} />
          </>
        )}
      </View>
      {act && (
        <View
          style={{
            ...line,
            marginLeft: 'auto',
            maxWidth: '100%',
            ...(separate ? { width: '100%', justifyContent: 'flex-end' } : spread && { flex: 1 }),
          }}
        >
          {act}
        </View>
      )}
    </View>
  );
}

// The rows beside one, as pop-ups to turn to.
export function besideOf<Row>(rows: Row[], at: number, pop: (row: Row) => Pop): Beside | undefined {
  if (at < 0 || rows.length < 2) return undefined;
  const [before, after] = [rows[at - 1], rows[at + 1]];
  return { before: before && pop(before), after: after && pop(after) };
}
