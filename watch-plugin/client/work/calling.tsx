import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { useCalm } from './calm.ts';
import { useScreen } from './parts.tsx';

const once = (animationKeyframes: object, animationDuration: string, more: object = {}) =>
  (Platform.OS === 'web'
    ? { animationKeyframes: [animationKeyframes], animationDuration, animationFillMode: 'both', ...more }
    : {}) as ViewStyle;
const moves = StyleSheet.create({
  arrives: once({ '0%': { opacity: 0, transform: [{ translateY: -8 }] } }, '0.32s', {
    animationTimingFunction: 'cubic-bezier(.2,.8,.2,1)',
  }),
  shines: once({ '100%': { transform: [{ translateX: '100%' }] } }, '0.9s', {
    ...{ animationDelay: '0.35s', animationIterationCount: 2, animationTimingFunction: 'ease-out' },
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
    setFresh(come);
    if (!come.length) return;
    const timer = setTimeout(() => setFresh([]), lasts);
    return () => clearTimeout(timer);
  }, [all]);
  return fresh;
}

const all = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, pointerEvents: 'none' } as const;
// Only the pill over the conversation signals a new count.
export const jumps = moves.jumps;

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
