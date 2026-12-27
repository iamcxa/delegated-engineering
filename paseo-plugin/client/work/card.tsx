import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Words, faded, useScreen } from './parts.tsx';

// The name of a part with its large numbers; `none` stands in their place when there is nothing to count.
export function Head({ name, numbers, none }: { name: string; numbers: [number | string, string][]; none?: string }) {
  const { wide } = useScreen();
  const tight = !wide && numbers.length > 2;
  const gap = wide ? 9 : tight ? 5 : 7;
  const large = {
    fontSize: wide ? 38 : tight ? 24 : 32,
    lineHeight: 44,
    letterSpacing: -0.76,
    fontWeight: '600',
  } as const;
  const unit = { fontSize: wide ? 14 : tight ? 12 : 13 };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: gap }}>
      <Words style={{ fontSize: wide ? 18 : 17, lineHeight: 44, fontWeight: '600' }}>{name}</Words>
      {none ? (
        <Words tone="soft" style={unit}>
          {none}
        </Words>
      ) : (
        numbers.map(([count, word], index) => (
          <View key={word} style={{ flexDirection: 'row', alignItems: 'baseline', gap, marginLeft: index ? 5 : 0 }}>
            <Words testID="work-count" style={{ ...large, fontVariant: ['tabular-nums'] }}>
              {count}
            </Words>
            <Words tone="soft" style={unit}>
              {word}
            </Words>
          </View>
        ))
      )}
    </View>
  );
}

// A part of the page: filled for what waits and how far it is, with a line around it for what he may look up.
export function Card({ testID, lined, children }: { testID: string; lined?: boolean; children: ReactNode }) {
  const { colors, wide } = useScreen();
  const look = lined ? { borderWidth: 1, borderColor: faded(colors.foregroundMuted, '66') } : undefined;
  return (
    <View
      testID={testID}
      style={{
        marginHorizontal: -8,
        paddingHorizontal: wide ? 16 : 12,
        paddingTop: lined ? 0 : 6,
        paddingBottom: lined ? 2 : 4,
        borderRadius: 14,
        backgroundColor: lined ? undefined : colors.surface1,
        ...look,
      }}
    >
      {children}
    </View>
  );
}
