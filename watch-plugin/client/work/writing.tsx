import { useDraft } from './draft.ts';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  useWindowDimensions,
  View,
  type NativeSyntheticEvent,
  type TextInputKeyPressEventData,
  type TextStyle,
} from 'react-native';
import { TextInput } from '@getpaseo/plugin/client/ui';
import { useField } from './keyboard.ts';
import type { Box } from './answering.tsx';
import { Words, faded, type, useScreen } from './parts.tsx';

// Under a box whose words the host does not have yet.
export function NotSaved() {
  const { say } = useScreen();
  return (
    <Words testID="work-not-saved" as="note" tone="danger" style={{ marginTop: 6 }}>
      {say('notSaved')}
    </Words>
  );
}

type Key = { key: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number; repeat?: boolean };
// Whether this key sends. While an input method composes, Enter takes the word it shows; browsers tell that in two ways.
export const isSending = ({ key, shiftKey, isComposing, keyCode, repeat }: Key) =>
  key === 'Enter' && !shiftKey && !isComposing && keyCode !== 229 && !repeat;

// A browser lets a field grow with its words by a style React Native has no name for; elsewhere it does so by itself.
const growing = { minHeight: 40, maxHeight: 8 * 21 + 18, fieldSizing: 'content' } as TextStyle;
// Where he writes in his own words: one line high at first, eight at most, and then it scrolls.
export function OwnBox({
  box,
  label,
  named,
  compact,
  beside,
  hint,
  testID,
  focus,
  send,
  editable = true,
}: {
  box: Box;
  label: string;
  // Its label stands above it.
  named?: boolean;
  compact?: boolean;
  beside?: ReactNode;
  hint: string;
  testID: string;
  // He came here to write, or just now chose to: then it counts how often.
  focus?: boolean | number;
  // Enter does this, with Shift it begins a new line; nothing when there is nothing to send. Under a finger there is no
  // Shift, so Enter stays a new line on a phone.
  send?: () => void;
  editable?: boolean;
}) {
  const { height } = useWindowDimensions();
  const { colors, phone, say } = useScreen();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const value = useDraft(box);
  const { name, onChange, onOpen, onSave, onLeave } = box;
  const fieldEvents = useField(input);
  useEffect(() => {
    if (!focus) return;
    // Paseo puts the cursor on the pop-up's own button first.
    const timer = setTimeout(() => input.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [focus]);
  const [focused, setFocused] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the focused box keeps a private copy
  useEffect(() => {
    if (!focused) return;
    onOpen?.();
    return onLeave;
  }, [focused, name]);
  const field = (
    <TextInput
      ref={input}
      testID={testID}
      multiline
      numberOfLines={1}
      editable={editable}
      accessibilityLabel={label}
      placeholder={hint}
      placeholderTextColor={colors.foregroundMuted}
      value={value}
      onChangeText={onChange}
      onKeyPress={(event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
        if (!send || phone || !isSending(event.nativeEvent)) return;
        event.preventDefault();
        send?.();
      }}
      onLayout={fieldEvents?.onLayout}
      onFocus={() => {
        fieldEvents?.onFocus();
        setFocused(true);
      }}
      onBlur={() => {
        fieldEvents?.onBlur();
        setFocused(false);
        onSave?.();
      }}
      style={{
        ...type.body,
        ...growing,
        ...(compact && { maxHeight: phone && height < 760 ? 40 : 3 * 21 + 18 }),
        marginTop: 4,
        paddingVertical: 8,
        opacity: editable ? 1 : 0.5,
        paddingHorizontal: 12,
        borderRadius: 9,
        borderWidth: 1,
        outlineWidth: 0,
        borderColor: focused ? colors.foreground : faded(colors.foregroundMuted, '66'),
        backgroundColor: colors.surface0,
        color: colors.foreground,
      }}
    />
  );
  if (!named) return field;
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 8,
          marginTop: compact ? 8 : 10,
        }}
      >
        <Words testID={`${testID}-label`} as="small" tone="muted">
          {label}
        </Words>
        {beside && <View style={{ position: 'absolute', right: 0, top: 0, height: 18 }}>{beside}</View>}
        {focused && !phone && !beside && !!send && (
          <Words as="small" tone="muted" style={{ marginLeft: 'auto' }}>
            {say('enterSends')}
          </Words>
        )}
      </View>
      {field}
    </View>
  );
}
