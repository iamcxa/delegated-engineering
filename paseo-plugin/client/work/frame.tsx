import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { View, type ScrollView as Scroll } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { IconButton } from './acts.tsx';
import { Words, useScreen, type Pop } from './parts.tsx';
import { Small, type Bit } from './rows.tsx';
import { Strips, useWays } from './strips.tsx';
import type { Word } from './words.ts';

// `at`: what stands in the pop-up; nothing outside of one. `stood`: a pop-up stood open before this one came.
// `brief`: a number or a few words for what another pop-up holds.
type Frame = {
  turnTo: (pop: Pop) => void;
  at?: Pop['kind'];
  stood?: RefObject<boolean>;
  brief: (pop: Pop) => string;
};
const FrameContext = createContext<Frame>({ turnTo: () => {}, brief: () => '' });
export const FrameProvider = FrameContext.Provider;
export const useTurnTo = () => useContext(FrameContext).turnTo;
// Opens a question from wherever he is: in the place of another question, else over what he looks at.
export function useShow() {
  const { open } = useScreen();
  const { at, turnTo } = useContext(FrameContext);
  return at === 'question' || at === 'asks' ? turnTo : open;
}

// Every pop-up in one order: its title and a small line, what it holds, which alone moves, and at the foot what he can
// do, if anything. `above`: over the actions of the foot. `end`: it opens on its newest part, at the end.
export function PopView({
  title,
  bits,
  meta,
  above,
  foot,
  end,
  start,
  spaced,
  children,
}: {
  title: string;
  bits?: Bit[];
  // In the place of `bits`, when it holds something he can press.
  meta?: ReactNode;
  above?: ReactNode;
  foot?: Foot;
  end?: boolean;
  // How far down it opens, once that is known.
  start?: number;
  // Its parts stand apart by the same distance.
  spaced?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useScreen();
  const scroll = useRef<Scroll>(null);
  const top = useRef<View>(null);
  const { stood } = useContext(FrameContext);
  const strips = useWays().length > 0;
  const { act, beside, list } = foot ?? {};
  const acts = !!(act || beside || list);
  // What he pressed went with the pop-up before this one, so the keyboard goes on from the title.
  useEffect(() => {
    // Without a scroll: a phone's sheet is still on its way up, and would be pushed too high.
    const title = top.current as { focus: (how: { preventScroll: boolean }) => void } | null;
    if (stood?.current) title?.focus({ preventScroll: true });
  }, [stood]);
  const begun = useRef(false);
  useEffect(() => {
    if (start === undefined || begun.current) return;
    begun.current = true;
    // The one before it stays in sight.
    scroll.current?.scrollTo({ y: Math.max(0, start - 64), animated: false });
  }, [start]);
  return (
    <>
      <View style={{ flexShrink: 0, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 8, gap: 4 }}>
        <View ref={top} tabIndex={-1}>
          <Words testID="work-pop-title" style={{ fontSize: 18, lineHeight: 26, fontWeight: '600' }}>
            {title}
          </Words>
        </View>
        {meta ?? <Small as="note" bits={bits ?? []} />}
      </View>
      <ScrollView
        ref={scroll}
        testID="work-pop"
        onContentSizeChange={() => end && scroll.current?.scrollToEnd({ animated: false })}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 1, flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 4, paddingBottom: 12, gap: spaced ? 12 : 0 }}
      >
        {children}
      </ScrollView>
      {(strips || above || acts) && (
        <View
          testID="work-pop-foot"
          style={{
            flexShrink: 0,
            paddingHorizontal: 24,
            paddingTop: 10,
            paddingBottom: 12,
            borderTopWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Strips />
          {above}
          {foot && acts && <FootBar {...foot} />}
        </View>
      )}
    </>
  );
}

function Turn({ to, unit, pop, testID }: { to: 'previous' | 'next'; unit: Word; pop?: Pop; testID: string }) {
  const { say } = useScreen();
  const { brief, turnTo } = useContext(FrameContext);
  const args = { unit: say(unit), name: pop ? brief(pop) : '' };
  const [named, none, short] = turns[to];
  return (
    <IconButton
      act={to}
      testID={testID}
      word={say(pop ? named : none, args)}
      short={say(short, args)}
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
export type Beside = { before?: Pop; after?: Pop };
// The way to the one before and after it, and at the right the one thing to do here. `list`: the way to all of them, and
// how many those are.
type Foot = { unit?: Word; beside?: Beside; list?: { pop: Pop; count: number }; act?: ReactNode };
function FootBar({ unit, beside, list, act }: Foot) {
  const { phone, say } = useScreen();
  const turnTo = useTurnTo();
  return (
    <View style={{ ...line, justifyContent: 'space-between', gap: phone ? 0 : 6 }}>
      <View style={{ ...line, flexGrow: 1, gap: phone ? 0 : 4, marginLeft: phone ? -5 : -9 }}>
        {unit && beside && (
          <>
            <Turn testID="work-turn-before" to="previous" unit={unit} pop={beside.before} />
            <Turn testID="work-turn-after" to="next" unit={unit} pop={beside.after} />
          </>
        )}
        {list && (
          <IconButton
            act="list"
            testID="work-turn-list"
            word={list.count > 1 ? say('asksAll', { count: list.count }) : say('turnList')}
            short={say('turnListShort')}
            onPress={() => turnTo(list.pop)}
          />
        )}
      </View>
      {act && <View style={{ ...line, marginLeft: 'auto', maxWidth: '100%' }}>{act}</View>}
    </View>
  );
}

// The rows beside one, as pop-ups to turn to.
export function besideOf<Row>(rows: Row[], at: number, pop: (row: Row) => Pop): Beside | undefined {
  if (at < 0 || rows.length < 2) return undefined;
  const [before, after] = [rows[at - 1], rows[at + 1]];
  return { before: before && pop(before), after: after && pop(after) };
}
