import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { TextInput } from '@getpaseo/plugin/client/ui';
import type { Box } from './answering.tsx';
import { Press, Words, faded, his, type, useScreen } from './parts.tsx';

export function Button({
  label,
  onPress,
  main,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  main?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useScreen();
  return (
    <Press
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      hover={main ? his.fill : colors.border}
      style={{
        minHeight: 38,
        justifyContent: 'center',
        paddingHorizontal: main ? 18 : 14,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: main ? 'transparent' : faded(colors.foregroundMuted, '66'),
        backgroundColor: main ? his.fill : undefined,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Words bold style={main && { color: his.on }}>
        {label}
      </Words>
    </Press>
  );
}
export const buttons = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 } as const;

// Under a box whose words the host does not have yet.
export function NotSaved() {
  const { say } = useScreen();
  return (
    <Words testID="work-not-saved" as="note" tone="danger" style={{ marginTop: 6 }}>
      {say('notSaved')}
    </Words>
  );
}

// Where he writes in his own words.
export function OwnBox({
  box: { value, onChange, onOpen, onSave, onLeave },
  label,
  hint,
  testID,
  focus,
  height = 58,
  editable = true,
}: {
  box: Box;
  label: string;
  hint: string;
  testID: string;
  // He came here to write.
  focus?: boolean;
  height?: number;
  editable?: boolean;
}) {
  const { colors } = useScreen();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!focus) return;
    // Paseo puts the cursor on the pop-up's own button first.
    const timer = setTimeout(() => input.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [focus]);
  const [focused, setFocused] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each box
  useEffect(() => {
    onOpen?.();
    return onLeave;
  }, []);
  return (
    <TextInput
      ref={input}
      testID={testID}
      multiline
      editable={editable}
      accessibilityLabel={label}
      placeholder={hint}
      placeholderTextColor={colors.foregroundMuted}
      value={value}
      onChangeText={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        onSave?.();
      }}
      style={{
        ...type.body,
        height,
        marginTop: 6,
        paddingVertical: 8,
        opacity: editable ? 1 : 0.5,
        paddingHorizontal: 12,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: focused ? colors.foregroundMuted : faded(colors.foregroundMuted, '66'),
        backgroundColor: colors.surface0,
        color: colors.foreground,
      }}
    />
  );
}

// The whole seconds left until then, at least one.
export function useSeconds(due: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 300);
    return () => clearInterval(timer);
  }, []);
  return Math.max(1, Math.ceil((due - now) / 1000));
}
