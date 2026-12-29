import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { useCalm } from './calm.ts';
import { Words, his, useScreen } from './parts.tsx';

// The sign that questions wait for him: a frame that breathes for as long as one does, and a filled number in his colour.
// A new one slides in, light runs over it twice and the number jumps once. Nothing else moves for as long as it lasts but
// the light on what an agent works on.
const once = (animationKeyframes: object, animationDuration: string, more: object = {}) =>
  (Platform.OS === 'web'
    ? { animationKeyframes: [animationKeyframes], animationDuration, animationFillMode: 'both', ...more }
    : {}) as ViewStyle;
const moves = StyleSheet.create({
  breathes: once({ '0%': { opacity: 0.08 }, '50%': { opacity: 1 }, '100%': { opacity: 0.08 } }, '3.2s', {
    ...{ animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  }),
  arrives: once({ '0%': { opacity: 0, transform: [{ translateY: -8 }] } }, '0.42s', {
    animationTimingFunction: 'cubic-bezier(.2,.8,.2,1)',
  }),
  shines: once({ '100%': { transform: [{ translateX: '100%' }] } }, '1.1s', {
    ...{ animationDelay: '0.3s', animationIterationCount: 2, animationTimingFunction: 'ease-out' },
  }),
  jumps: once({ '40%': { transform: [{ scale: 1.28 }] } }, '0.5s', {
    ...{ animationDelay: '0.2s', animationTimingFunction: 'cubic-bezier(.3,1.6,.5,1)' },
  }),
});
const lasts = 3000;

// Which of these came since he last had them before him; each for as long as its movement takes. A row that moves for
// another reason is not new.
export function useNew(keys: string[]) {
  const known = useRef<Set<string>>(undefined);
  const [fresh, setFresh] = useState<string[]>([]);
  const all = keys.join('\n');
  useEffect(() => {
    const now = all ? all.split('\n') : [];
    const come = known.current ? now.filter(key => !known.current?.has(key)) : [];
    known.current = new Set([...(known.current ?? []), ...now]);
    if (!come.length) return;
    setFresh(come);
    const timer = setTimeout(() => setFresh([]), lasts);
    return () => clearTimeout(timer);
  }, [all]);
  return fresh;
}

const all = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, pointerEvents: 'none' } as const;
// The edge of what waits for him, on its ground.
export function CallingEdge() {
  return (
    <View aria-hidden style={{ ...all, borderRadius: 14, borderWidth: 1, borderColor: `${his.fill}38` }}>
      <View style={{ ...all, right: undefined, width: 3, backgroundColor: his.fill }} />
    </View>
  );
}
// The frame around it, one layer of which the opacity alone moves; its glow goes beyond the ground.
export function CallingFrame() {
  const calm = useCalm();
  const glow = { boxShadow: 'inset 0 0 0 2px #e8a878, 0 0 22px 3px #c98d6299', borderRadius: 14, opacity: 0.5 };
  return <View aria-hidden testID="work-calls" style={[all, glow, !calm && moves.breathes]} />;
}

// A filled number that a new question makes jump once.
export const jumps = moves.jumps;

export function CallingCount({ count, fresh }: { count: number; fresh: boolean }) {
  const calm = useCalm();
  if (!count) {
    return (
      <Words tone="muted" style={{ fontSize: 18, lineHeight: 28 }}>
        0
      </Words>
    );
  }
  const pill = { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center' } as const;
  return (
    <View style={[{ ...pill, backgroundColor: his.fill }, fresh && !calm && moves.jumps]}>
      <Words bold style={{ lineHeight: 24, color: his.on, fontVariant: ['tabular-nums'] }}>
        {count}
      </Words>
    </View>
  );
}

// The row of a question that just came.
export function Arrives({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const { wide } = useScreen();
  const calm = useCalm();
  const moving = fresh && !calm;
  const side = wide ? -16 : -12;
  const light = {
    backgroundImage: 'linear-gradient(100deg, transparent 30%, #e0a77d4d 50%, transparent 70%)',
    transform: [{ translateX: '-100%' }],
  } as unknown as ViewStyle;
  return (
    <View testID={moving ? 'work-arrives' : undefined} style={moving && moves.arrives}>
      {children}
      {moving && <View aria-hidden style={[{ ...all, left: side, right: side }, light, moves.shines]} />}
    </View>
  );
}
