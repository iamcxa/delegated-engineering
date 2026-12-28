import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Words, useScreen } from './parts.tsx';

// The name of a part of the page, with what it counts beside it. `large`: this part comes first.
export function Head({
  name,
  counts = [],
  large,
}: {
  name: string;
  counts?: [number | string, string][];
  large?: boolean;
}) {
  const title = { fontSize: large ? 18 : 14, lineHeight: large ? 28 : 21 };
  return (
    <View
      style={{
        ...({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 } as const),
        marginBottom: large ? 8 : 4,
      }}
    >
      <Words testID="work-head" bold style={title}>
        {name}
      </Words>
      {large ? (
        counts.map(([count, word]) => (
          <Words key={word} tone="soft">
            <Words bold>{count}</Words> {word}
          </Words>
        ))
      ) : (
        <Words as="small" tone="muted">
          {counts.map(part => part.join(' ')).join(' · ')}
        </Words>
      )}
    </View>
  );
}

// A part of the page. Only the first of them has a ground, so that he sees where to begin.
export function Card({ testID, first, children }: { testID: string; first?: boolean; children: ReactNode }) {
  const { colors, wide } = useScreen();
  const ground = {
    marginHorizontal: wide ? -12 : -8,
    paddingHorizontal: wide ? 16 : 12,
    paddingTop: 12,
    paddingBottom: 8,
    borderRadius: 14,
    backgroundColor: colors.surface1,
  };
  return (
    <View testID={testID} style={first && ground}>
      {children}
    </View>
  );
}
