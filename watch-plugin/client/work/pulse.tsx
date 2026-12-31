import { useCalm } from './calm.ts';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { clock, whenOf } from './model.ts';
import { Words, faded, his, useScreen } from './parts.tsx';

// What a step or a piece of work does now, as one mark: it turns only while the record says that an agent is at it, and
// not over records that are old. Its colour is nobody's: the one of what waits for him stands on that alone.
export function Pulse({ state, size = 12 }: { state: Step['state']; size?: number }) {
  const { colors, old, say } = useScreen();
  const calm = useCalm();
  const turning = faded(colors.foreground, 'd0');
  const box = { width: size, height: size, alignItems: 'center', justifyContent: 'center' } as const;
  if (state === 'stuck')
    return (
      <View testID="work-stuck" accessibilityLabel={say('stuck')} style={box}>
        <Icon name="TriangleAlert" size={size} color={colors.statusDanger} />
      </View>
    );
  if (state === 'working' && !old && !calm)
    return (
      <View testID="work-running" accessibilityLabel={say('working')} style={box}>
        {/* iOS draws it at 20 points only. */}
        {Platform.OS === 'ios' ? (
          <ActivityIndicator size="small" color={turning} style={{ transform: [{ scale: size / 20 }] }} />
        ) : (
          <ActivityIndicator size={size} color={turning} />
        )}
      </View>
    );
  const fill =
    { waiting: his.fill, done: colors.statusSuccess }[state as 'done'] ?? faded(colors.foregroundMuted, '66');
  return (
    <View aria-hidden style={box}>
      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: fill }} />
    </View>
  );
}

// How long ago something was; the exact time after a press.
export function Moment({ at, latest }: { at: string; latest?: boolean }) {
  const { say, work } = useScreen();
  const [exact, setExact] = useState(false);
  return (
    <Pressable
      testID="work-moment"
      style={{ flexDirection: 'row' }}
      accessibilityLabel={clock(at)}
      onBlur={() => setExact(false)}
      onPress={() => setExact(!exact)}
    >
      {latest && (
        <Words as="small" bold style={{ lineHeight: 21 }}>
          {say('latest')}
        </Words>
      )}
      <Words as="small" tone="muted" style={{ lineHeight: 21, fontVariant: ['tabular-nums'] }}>
        {latest && ' · '}
        {exact ? clock(at) : whenOf(at, work.at, say)}
      </Words>
    </Pressable>
  );
}
