import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { faded, his, isDark, useScreen, Words } from './parts.tsx';

export function WaitingGroup({ count, children }: { count: number; children: ReactNode }) {
  const { colors, say, waiting, wide } = useScreen();
  return (
    <View
      testID="work-waiting"
      onLayout={({ nativeEvent: { layout } }) => waiting?.section(layout.y, layout.height)}
      style={{
        backgroundColor: isDark(colors.surface0) ? colors.surface1 : colors.surface0,
        borderColor: faded(his.fill, '73'),
        borderWidth: 1,
        borderRadius: 12,
        padding: 12,
        marginHorizontal: wide ? -16 : -12,
        marginBottom: 12,
        gap: 8,
      }}
    >
      {count > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Words bold style={{ fontSize: 18, lineHeight: 28 }}>
            {say('waiting')}
          </Words>
          <View style={{ backgroundColor: his.fill, minWidth: 24, paddingHorizontal: 8, borderRadius: 12 }}>
            <Words bold style={{ lineHeight: 24, color: his.on, textAlign: 'center' }}>
              {count}
            </Words>
          </View>
        </View>
      )}
      {children}
    </View>
  );
}

export function WaitingItem({ id, children }: { id: string; children: ReactNode }) {
  const { colors, waiting } = useScreen();
  const lit = waiting?.lit === id;
  const positions = waiting?.rows;
  useEffect(() => () => void positions?.delete(id), [positions, id]);
  return (
    <View
      onLayout={event => waiting?.locate(id, event.nativeEvent.layout.y)}
      style={{
        borderRadius: 8,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: lit ? his.fill : colors.border,
        backgroundColor: lit ? faded(his.fill, '38') : isDark(colors.surface0) ? colors.surface2 : colors.surface1,
      }}
    >
      {children}
    </View>
  );
}
