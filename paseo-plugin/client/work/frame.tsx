import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { View, type ScrollView as Scroll } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { Press, Words, useScreen, type Pop } from './parts.tsx';
import { Small, type Bit } from './rows.tsx';
import { Strips } from './strips.tsx';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';

// `at`: what stands in the pop-up; nothing outside of one. `stood`: a pop-up stood open before this one came.
type Frame = { turnTo: (pop: Pop) => void; at?: Pop['kind']; stood?: RefObject<boolean> };
const FrameContext = createContext<Frame>({ turnTo: () => {} });
export const FrameProvider = FrameContext.Provider;
export const useTurnTo = () => useContext(FrameContext).turnTo;
// Opens a question from wherever he is: in the place of another question, else over what he looks at.
export function useShow() {
  const { open } = useScreen();
  const { at, turnTo } = useContext(FrameContext);
  return at === 'question' || at === 'asks' ? turnTo : open;
}

// Every pop-up in one order: its title and a small line, what it holds, which alone moves, and at the foot what he can
// do. `end`: it opens on its newest part, at the end.
export function PopView({
  title,
  bits,
  meta,
  foot,
  end,
  spaced,
  children,
}: {
  title: string;
  bits?: Bit[];
  // In the place of `bits`, when it holds something he can press.
  meta?: ReactNode;
  foot: ReactNode;
  end?: boolean;
  // Its parts stand apart by the same distance.
  spaced?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useScreen();
  const scroll = useRef<Scroll>(null);
  const top = useRef<View>(null);
  const { stood } = useContext(FrameContext);
  // What he pressed went with the pop-up before this one, so the keyboard goes on from the title.
  useEffect(() => {
    // Without a scroll: a phone's sheet is still on its way up, and would be pushed too high.
    const title = top.current as { focus: (how: { preventScroll: boolean }) => void } | null;
    if (stood?.current) title?.focus({ preventScroll: true });
  }, [stood]);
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
        {foot}
      </View>
    </>
  );
}

function Turn({ word, args, to, testID }: { word: Word; args?: Record<string, string>; to?: Pop; testID: string }) {
  const { colors, say } = useScreen();
  const turnTo = useTurnTo();
  return (
    <Press
      testID={testID}
      disabled={!to}
      onPress={() => to && turnTo(to)}
      hover={colors.surface2}
      style={{ height: 38, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, opacity: to ? 1 : 0.35 }}
    >
      <Words as="note" tone="soft">
        {say(word, args)}
      </Words>
    </Press>
  );
}

// Longer words, or a narrow phone, take a second line.
const line = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' } as const;
export type Beside = { before?: Pop; after?: Pop };
// The way to the one before and after it, and at the right the one thing to do here. `list`: the way to all of them.
export function FootBar({
  unit,
  beside,
  list,
  children,
}: {
  unit?: Word;
  beside?: Beside;
  list?: Pop;
  children?: ReactNode;
}) {
  const { say } = useScreen();
  const args = unit && { unit: say(unit) };
  return (
    <View style={{ ...line, justifyContent: 'space-between', gap: 6 }}>
      <View style={{ ...line, flexGrow: 1, gap: 6, marginLeft: -10 }}>
        {args && beside && (
          <>
            <Turn testID="work-turn-before" word="turnBefore" args={args} to={beside.before} />
            <Turn testID="work-turn-after" word="turnAfter" args={args} to={beside.after} />
          </>
        )}
        {list && <Turn testID="work-turn-list" word="turnList" to={list} />}
      </View>
      <View style={{ marginLeft: 'auto' }}>{children}</View>
    </View>
  );
}

export function Close() {
  const { open, say } = useScreen();
  return <Button testID="work-close" label={say('close')} onPress={() => open(null)} />;
}

// The rows beside one, as pop-ups to turn to.
export function besideOf<Row>(rows: Row[], at: number, pop: (row: Row) => Pop): Beside | undefined {
  if (at < 0 || rows.length < 2) return undefined;
  const [before, after] = [rows[at - 1], rows[at + 1]];
  return { before: before && pop(before), after: after && pop(after) };
}
