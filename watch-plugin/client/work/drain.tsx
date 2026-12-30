import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, View } from 'react-native';
import { holdFor } from '../../shared/answer.ts';
import { useCalm } from './calm.ts';
import { faded, useScreen } from './parts.tsx';

const steps = holdFor / 1000;
// How much of the time has gone, a whole second at a time, for a run that begins at `share` of it.
export const inSteps = (share: number) => (gone: number) => 1 - Math.ceil(steps * share * (1 - gone)) / (steps * share);

// The ground of a button that empties to the left while what he sent can be taken back. It never turns: turning means
// that an agent works.
export function Drain({ until }: { until: number }) {
  const { colors } = useScreen();
  const calm = useCalm();
  const share = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const left = until - Date.now();
    if (left <= 0) return share.setValue(0);
    const from = Math.min(1, left / holdFor);
    share.setValue(from);
    const easing = calm ? inSteps(from) : Easing.linear;
    const run = Animated.timing(share, { toValue: 0, duration: left, easing, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [calm, share, until]);
  const width = share.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <Animated.View
      aria-hidden
      testID="work-drain"
      style={{
        ...{ position: 'absolute', left: 0, top: 0, bottom: 0, width },
        backgroundColor: faded(colors.foregroundMuted, '4a'),
      }}
    />
  );
}

export const foldTime = 350;
// A row that leaves its list: it folds away, so that those under it do not jump.
export function Folds({ away, children }: { away: boolean; children: ReactNode }) {
  const calm = useCalm();
  const height = useRef(0);
  const share = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!away) return share.setValue(1);
    const run = Animated.timing(share, { toValue: 0, duration: calm ? 0 : foldTime, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [away, calm, share]);
  const maxHeight = share.interpolate({ inputRange: [0, 1], outputRange: [0, height.current] });
  return (
    <Animated.View style={away && { maxHeight, opacity: share, overflow: 'hidden' }}>
      <View
        onLayout={({ nativeEvent }) => {
          height.current = nativeEvent.layout.height;
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}
