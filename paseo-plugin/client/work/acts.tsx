import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { Icon, copyText } from '@getpaseo/plugin/client/ui';
import { useHint, type Side } from './hints.tsx';
import { Words, faded, his, useScreen, type Tone } from './parts.tsx';
import type { Word } from './words.ts';

// Every action has one icon, wherever it stands.
export const icons = {
  all: 'FunnelX',
  ask: 'MessageSquarePlus',
  back: 'ArrowLeft',
  beside: 'Columns2',
  clear: 'Eraser',
  close: 'X',
  copy: 'Copy',
  fold: 'ChevronUp',
  give: 'Forward',
  large: 'Maximize2',
  list: 'List',
  map: 'Map',
  near: 'ZoomIn',
  next: 'CircleChevronRight',
  only: 'Funnel',
  open: 'ChevronRight',
  previous: 'CircleChevronLeft',
  send: 'Send',
  talk: 'MessageSquare',
  undo: 'Undo2',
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

const middle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' } as const;
// `main` sends his answer and `lead` goes to the question to begin with: they alone have his colour. `strip` stands on
// a strip, `small` in a line of words.
type Look = 'plain' | 'small' | 'main' | 'lead' | 'strip';
const wide = {
  plain: { width: 36, height: 36, borderRadius: 9 },
  small: { width: 32, height: 32, borderRadius: 9 },
  main: { minWidth: 52, height: 38, paddingHorizontal: 14, gap: 8, borderRadius: 9 },
  lead: { width: 36, height: 32, borderRadius: 9 },
  strip: { width: 36, height: 34, borderRadius: 8 },
} as const satisfies Record<Look, ViewStyle>;
const onPhone = {
  plain: { minWidth: 44, height: 44, paddingHorizontal: 5, gap: 4, borderRadius: 9 },
  small: { minWidth: 44, height: 44, paddingHorizontal: 6, gap: 4, borderRadius: 9 },
  main: { minWidth: 52, height: 44, paddingHorizontal: 12, gap: 6, borderRadius: 9 },
  lead: { height: 36, paddingHorizontal: 10, gap: 4, borderRadius: 9 },
  strip: { minWidth: 44, height: 44, paddingHorizontal: 10, gap: 6, borderRadius: 8 },
} as const satisfies Record<Look, ViewStyle>;
const isHis = (look: Look) => look === 'main' || look === 'lead';

function useGround(look: Look, shown?: boolean): ViewStyle {
  const { colors, phone } = useScreen();
  const size = phone ? onPhone[look] : wide[look];
  return {
    ...middle,
    ...size,
    ...(shown && !phone && ({ width: 'auto', paddingHorizontal: 8, gap: 6 } as const)),
    ...(isHis(look) && { backgroundColor: his.fill }),
    ...(look === 'strip' && {
      backgroundColor: colors.surface0,
      boxShadow: `inset 0 0 0 1px ${faded(colors.foregroundMuted, '66')}`,
    }),
  };
}

// The icon, and its word where nothing hovers or where the icon alone is not understood.
function Face({ act, look, short, tone }: { act: Act; look: Look; short?: string; tone?: Tone }) {
  const { colors } = useScreen();
  const own = isHis(look);
  const color = own ? his.on : tone === 'his' ? his.fill : colors.foreground;
  return (
    <>
      <Icon name={icons[act]} size={look === 'small' ? 16 : 18} color={color} />
      {short !== undefined && (
        <Words
          as={own ? 'body' : 'note'}
          tone={tone ?? 'soft'}
          bold={own}
          lines={1}
          style={{ flexShrink: 1, ...(own && { color, opacity: 1 }) }}
        >
          {short}
        </Words>
      )}
    </>
  );
}

// An action as its icon. `word` says what it does, on hover and to a screen reader; `short` stands beside it where
// nothing hovers, and everywhere when the icon alone is not understood (`shown`). One that cannot be pressed now
// (`off`) still says why, so the browser must not take it for disabled. `first`: the keyboard begins here.
export function IconButton({
  act,
  word,
  short,
  shown,
  off,
  onPress,
  testID,
  look = 'plain',
  tone,
  side,
  style,
  first,
  children,
}: {
  act: Act;
  word: string;
  short: string;
  shown?: boolean;
  off?: boolean;
  onPress: () => void;
  testID: string;
  look?: Look;
  tone?: Tone;
  side?: Side;
  style?: ViewStyle;
  first?: boolean;
  // Stands before the icon, where there is no word.
  children?: ReactNode;
}) {
  const { colors, phone } = useScreen();
  const [over, setOver] = useState(false);
  const told = phone || (shown && word === short) ? undefined : word;
  const { ref: button, onHoverIn, onHoverOut, ...focus } = useHint({ word: told, side });
  const ground = useGround(look, shown);
  useEffect(() => {
    asButton(button.current)?.setAttribute?.('aria-disabled', String(!!off));
  }, [button, off]);
  useEffect(() => {
    if (first) takeFocus(button.current);
  }, [button, first]);
  const faint = isHis(look) ? 0.4 : 0.35;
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
        ...{ flexShrink: shown ? 1 : 0, opacity: off ? faint : 1 },
        ...ground,
        ...(over && !off && !isHis(look) && { backgroundColor: colors.surface2 }),
        ...style,
      }}
    >
      {!phone && children}
      <Face act={act} look={look} short={phone || shown ? short : undefined} tone={tone} />
    </Pressable>
  );
}

// Looks like a button and is a part of one: the whole row takes the press.
export function IconSign({ act, word, short, look }: { act: Act; word: string; short: string; look: Look }) {
  const { phone } = useScreen();
  const { ref, onHoverIn, onHoverOut } = useHint({ word: phone ? undefined : word, side: 'left' });
  return (
    <View
      ref={ref}
      testID="work-sign"
      accessibilityRole="image"
      accessibilityLabel={word}
      onPointerEnter={onHoverIn}
      onPointerLeave={onHoverOut}
      style={{ flexShrink: 0, alignSelf: 'center', ...useGround(look) }}
    >
      <Face act={act} look={look} short={phone ? short : undefined} />
    </View>
  );
}

// `does`: what it copies, in words.
export function CopyButton({ text, does, side, testID }: { text: string; does: Word; side?: Side; testID: string }) {
  const { say } = useScreen();
  const [copied, setCopied] = useState<'copied' | 'notCopied'>();
  const copy = () =>
    void copyText(text).then(
      () => setCopied('copied'),
      () => setCopied('notCopied'),
    );
  // That it failed is said without a pointer over it.
  const failed = copied === 'notCopied';
  const [word, short] = [say(copied ?? does), say(copied ?? 'copy')];
  return <IconButton act="copy" word={word} short={short} shown={failed} side={side} testID={testID} onPress={copy} />;
}
