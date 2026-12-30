import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CallingEdge, CallingFrame } from './calling.tsx';
import { useScreen } from './parts.tsx';

// A part of the page on a ground of its own: what waits for an answer, and nothing else has one. `calls`: something in
// it waits for him.
export function Card({ testID, calls, children }: { testID: string; calls?: boolean; children: ReactNode }) {
  const { colors, wide } = useScreen();
  return (
    <View style={{ marginHorizontal: wide ? -12 : -8 }}>
      <View
        testID={testID}
        style={{
          ...{ paddingHorizontal: wide ? 16 : 12, paddingTop: 12, paddingBottom: 8 },
          ...{ borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface1 },
        }}
      >
        {calls && <CallingEdge />}
        {children}
      </View>
      {calls && <CallingFrame />}
    </View>
  );
}
