import { createContext, useContext, useRef, type ReactNode } from 'react';
import { View, type ScrollView as Scroll } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { Press, Words, useScreen, type Pop } from './parts.tsx';
import { Small, type Bit } from './rows.tsx';
import { Strips } from './strips.tsx';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';

// `at`: what stands in the pop-up; nothing outside of one.
type Frame = { back?: { name: string; go: () => void }; turnTo: (pop: Pop) => void; at?: Pop['kind'] };
const FrameContext = createContext<Frame>({ turnTo: () => {} });
export const FrameProvider = FrameContext.Provider;
export const useTurnTo = () => useContext(FrameContext).turnTo;
// Opens a question from wherever he is: in the place of another question, else over what he looks at.
export function useShow() {
  const { open } = useScreen();
  const { at, turnTo } = useContext(FrameContext);
  return at === 'question' || at === 'asks' ? turnTo : open;
}

function Back() {
  const { colors, say } = useScreen();
  const { back } = useContext(FrameContext);
  if (!back) return null;
  return (
    <Press
      testID="work-back"
      onPress={back.go}
      hover={colors.surface2}
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        paddingHorizontal: 8,
        paddingVertical: 4,
        marginTop: -6,
        marginLeft: -8,
        marginBottom: 4,
        borderRadius: 7,
      }}
    >
      <Words as="note" tone="soft" lines={1}>
        {say('backTo', { name: back.name })}
      </Words>
    </Press>
  );
}

// Every pop-up in one order: its title and a small line, what it holds, which alone moves, and at the foot what he can
// do. `end`: it opens on its newest part, at the end.
export function PopView({
  title,
  bits,
  foot,
  end,
  children,
}: {
  title: string;
  bits: Bit[];
  foot: ReactNode;
  end?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useScreen();
  const scroll = useRef<Scroll>(null);
  return (
    <>
      <View style={{ flexShrink: 0, paddingHorizontal: 24, paddingTop: 14, paddingBottom: 10 }}>
        <Back />
        <Words testID="work-pop-title" style={{ fontSize: 17, lineHeight: 25, fontWeight: '600' }}>
          {title}
        </Words>
        <Small bits={bits} />
      </View>
      <ScrollView
        ref={scroll}
        testID="work-pop"
        onContentSizeChange={() => end && scroll.current?.scrollToEnd({ animated: false })}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 1, flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 2, paddingBottom: 14 }}
      >
        {children}
      </ScrollView>
      <View
        testID="work-pop-foot"
        style={{
          flexShrink: 0,
          paddingHorizontal: 24,
          paddingTop: 12,
          paddingBottom: 14,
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: -10 }}>
      {args && beside && (
        <>
          <Turn testID="work-turn-before" word="turnBefore" args={args} to={beside.before} />
          <Turn testID="work-turn-after" word="turnAfter" args={args} to={beside.after} />
        </>
      )}
      {list && <Turn testID="work-turn-list" word="turnList" to={list} />}
      <View style={{ flex: 1 }} />
      {children}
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
