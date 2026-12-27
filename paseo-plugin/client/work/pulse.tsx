import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { clock, whenOf } from './model.ts';
import { Words, his, useScreen } from './parts.tsx';

// What a step or a piece of work does now, as one mark: it turns only while the record says that somebody is at it, and
// not over records that are old.
export function Pulse({ state, size = 12 }: { state: Step['state']; size?: number }) {
  const { colors, old, say } = useScreen();
  const box = { width: size, height: size, alignItems: 'center', justifyContent: 'center' } as const;
  if (state === 'stuck')
    return (
      <View testID="work-stuck" accessibilityLabel={say('stuck')} style={box}>
        <Icon name="TriangleAlert" size={size} color={colors.statusDanger} />
      </View>
    );
  if (state === 'working' && !old)
    return (
      <View testID="work-running" accessibilityLabel={say('working')} style={box}>
        {/* iOS draws it at 20 points only. */}
        {Platform.OS === 'ios' ? (
          <ActivityIndicator size="small" color={his.fill} style={{ transform: [{ scale: size / 20 }] }} />
        ) : (
          <ActivityIndicator size={size} color={his.fill} />
        )}
      </View>
    );
  const fill = { waiting: his.fill, done: colors.statusSuccess }[state as 'done'] ?? colors.foregroundMuted;
  return (
    <View aria-hidden style={box}>
      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: fill }} />
    </View>
  );
}

// How long ago something was; the exact time under the pointer or after a press.
export function Moment({ at }: { at: string }) {
  const { say, work } = useScreen();
  const [exact, setExact] = useState(false);
  return (
    <Pressable
      testID="work-moment"
      accessibilityLabel={clock(at)}
      onHoverIn={() => setExact(true)}
      onHoverOut={() => setExact(false)}
      onPress={() => setExact(true)}
    >
      <Words as="small" tone="muted" style={{ lineHeight: 21, fontVariant: ['tabular-nums'] }}>
        {exact ? clock(at) : whenOf(at, work.at, say)}
      </Words>
    </Pressable>
  );
}
