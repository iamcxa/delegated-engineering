import { Press, Words, faded, useScreen } from './parts.tsx';

export function Button({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const { colors } = useScreen();
  return (
    <Press
      testID={testID}
      onPress={onPress}
      hover={colors.border}
      style={{
        minHeight: 38,
        justifyContent: 'center',
        paddingHorizontal: 14,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: faded(colors.foregroundMuted, '66'),
      }}
    >
      <Words bold>{label}</Words>
    </Press>
  );
}
