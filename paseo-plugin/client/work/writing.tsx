import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View, type TextStyle } from 'react-native';
import { TextInput } from '@getpaseo/plugin/client/ui';
import type { Box } from './answering.tsx';
import { Words, faded, his, type, useScreen } from './parts.tsx';

// Under a box whose words the host does not have yet.
export function NotSaved() {
  const { say } = useScreen();
  return (
    <Words testID="work-not-saved" as="note" tone="danger" style={{ marginTop: 6 }}>
      {say('notSaved')}
    </Words>
  );
}

// A browser lets a field grow with its words by a style React Native has no name for; elsewhere it does so by itself.
const growing = { minHeight: 40, maxHeight: 8 * 21 + 18, fieldSizing: 'content' } as TextStyle;
// Where he writes in his own words: one line high at first, eight at most, and then it scrolls.
export function OwnBox({
  box: { value, onChange, onOpen, onSave, onLeave },
  label,
  named,
  hint,
  testID,
  focus,
  goes,
  editable = true,
}: {
  box: Box;
  label: string;
  // Its label stands above it.
  named?: boolean;
  hint: string;
  testID: string;
  // He came here to write, or just now chose to: then it counts how often.
  focus?: boolean | number;
  // What stands in it goes out with the option he chose, and has its colour.
  goes?: boolean;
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
  const field = (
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
        ...growing,
        marginTop: 4,
        paddingVertical: 8,
        opacity: editable ? 1 : 0.5,
        paddingHorizontal: 12,
        borderRadius: 9,
        borderWidth: 1,
        outlineWidth: 0,
        borderColor: goes ? his.fill : focused ? colors.foreground : faded(colors.foregroundMuted, '66'),
        backgroundColor: colors.surface0,
        color: colors.foreground,
      }}
    />
  );
  if (!named) return field;
  return (
    <View>
      <Words testID={`${testID}-label`} as="note" bold>
        {label}
      </Words>
      {field}
    </View>
  );
}
