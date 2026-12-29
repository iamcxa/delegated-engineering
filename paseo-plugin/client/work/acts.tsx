import { useEffect, useState } from 'react';
import { Pressable, type ViewStyle } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { useHint } from './hints.tsx';
import { Words, useScreen } from './parts.tsx';

// Every action has one icon, wherever it stands.
export const icons = {
  beside: 'Columns2',
  close: 'X',
  large: 'Maximize2',
  near: 'ZoomIn',
  next: 'CircleChevronRight',
  previous: 'CircleChevronLeft',
  whole: 'ZoomOut',
} as const;
export type Act = keyof typeof icons;

type Button = {
  setAttribute?: (name: string, value: string) => void;
  focus?: (how: { preventScroll: boolean }) => void;
};
const asButton = (view: object | null) => view as Button | null;
// Paseo gives the keyboard to its own pop-up first, or back to where it was; this comes after that.
export const takeFocus = (view: object | null) => {
  requestAnimationFrame(() => requestAnimationFrame(() => asButton(view)?.focus?.({ preventScroll: true })));
};
// An action as its icon. `word` says what it does, on hover and to a screen reader; `short` stands beside it where
// nothing hovers. One that cannot be pressed now (`off`) still says why, so the browser must not take it for disabled.
// `first`: the keyboard begins here.
export function IconButton({
  act,
  word,
  short,
  off,
  onPress,
  testID,
  style,
  first,
}: {
  act: Act;
  word: string;
  short: string;
  off?: boolean;
  onPress: () => void;
  testID: string;
  style?: ViewStyle;
  first?: boolean;
}) {
  const { colors, phone } = useScreen();
  const [over, setOver] = useState(false);
  const { ref: button, onHoverIn, onHoverOut, ...focus } = useHint(phone ? undefined : word);
  useEffect(() => {
    asButton(button.current)?.setAttribute?.('aria-disabled', String(!!off));
  }, [button, off]);
  useEffect(() => {
    if (first) takeFocus(button.current);
  }, [button, first]);
  const size = phone
    ? ({ minWidth: 44, height: 44, paddingHorizontal: 6, gap: 4 } as const)
    : ({ width: 36, height: 36 } as const);
  return (
    <Pressable
      ref={button}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={word}
      accessibilityState={{ disabled: !!off }}
      onPress={() => off || onPress()}
      onHoverIn={() => {
        setOver(true);
        onHoverIn();
      }}
      onHoverOut={() => {
        setOver(false);
        onHoverOut();
      }}
      {...focus}
      style={{
        ...({ flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' } as const),
        ...size,
        ...{ borderRadius: 9, opacity: off ? 0.35 : 1 },
        ...(over && !off && { backgroundColor: colors.surface2 }),
        ...style,
      }}
    >
      <Icon name={icons[act]} size={18} color={colors.foreground} />
      {phone && (
        <Words as="note" tone="soft">
          {short}
        </Words>
      )}
    </Pressable>
  );
}
