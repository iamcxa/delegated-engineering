import { useCallback, type ReactNode } from 'react';
import { View } from 'react-native';
import { faded, his, isDark, useScreen, Words } from './parts.tsx';

export function useGroupStyle() {
  const { colors, wide } = useScreen();
  return {
    backgroundColor: isDark(colors.surface0) ? colors.surface1 : colors.surface0,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginHorizontal: wide ? -16 : -8,
    marginBottom: 12,
  };
}

export function WaitingGroup({ count, children }: { count: number; children: ReactNode }) {
  const { say, waiting } = useScreen();
  return (
    <View
      testID="work-waiting"
      ref={waiting?.group}
      collapsable={false}
      onLayout={({ nativeEvent: { layout } }) => waiting?.section(layout.y, layout.height)}
      style={{
        ...useGroupStyle(),
        borderColor: faded(his.fill, '73'),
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
  const { waiting } = useScreen();
  const lit = waiting?.lit === id || waiting?.lights?.includes(id);
  const positions = waiting?.rows;
  const locate = useCallback(
    (node: View | null) => {
      if (node) positions?.set(id, node);
      else positions?.delete(id);
    },
    [positions, id],
  );
  return (
    <View
      ref={locate}
      tabIndex={-1}
      collapsable={false}
      style={{
        ...useCardStyle(lit),
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  );
}

export function useCardStyle(lit?: boolean) {
  const { colors } = useScreen();
  return {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: lit ? his.fill : colors.border,
    backgroundColor: lit ? faded(his.fill, '38') : isDark(colors.surface0) ? colors.surface2 : colors.surface1,
  };
}
