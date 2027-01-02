import { useEffect, useState } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { Icon, copyText } from '@getpaseo/plugin/client/ui';
import { Drain } from './drain.tsx';
import { useHint, type Side } from './hints.tsx';
import { Words, his, softGround, useScreen, type Tone } from './parts.tsx';
import type { Word } from './words.ts';

// Every action has one icon, wherever it stands.
export const icons = {
  all: 'FunnelX',
  ask: 'CornerDownRight',
  askMe: 'MessageCircleQuestionMark',
  away: 'Archive',
  back: 'ChevronLeft',
  beside: 'Columns2',
  clear: 'Eraser',
  allow: 'Check',
  close: 'X',
  copy: 'Copy',
  drop: 'Ban',
  fold: 'ChevronUp',
  give: 'Forward',
  keep: 'Bookmark',
  inspect: 'Eye',
  large: 'Maximize2',
  list: 'List',
  later: 'AlarmClock',
  hand: 'Send',
  wake: 'ArrowUpToLine',
  map: 'Map',
  more: 'Ellipsis',
  near: 'ZoomIn',
  next: 'CircleChevronRight',
  only: 'Funnel',
  open: 'ChevronRight',
  previous: 'CircleChevronLeft',
  putBack: 'ArchiveRestore',
  reply: 'Reply',
  retry: 'RotateCw',
  rewrite: 'Pencil',
  send: 'Send',
  step: 'Footprints',
  talk: 'MessageSquare',
  undo: 'Undo2',
  unfold: 'ChevronDown',
  whole: 'ZoomOut',
} as const;
type Act = keyof typeof icons;

type Button = {
  setAttribute?: (name: string, value: string) => void;
  focus?: (how: { preventScroll: boolean }) => void;
};
const asButton = (view: object | null) => view as Button | null;
// Paseo gives the keyboard to its own pop-up first, or back to where it was; this comes after that.
export const takeFocus = (view: object | null) => {
  if (Platform.OS !== 'web') return;
  requestAnimationFrame(() => requestAnimationFrame(() => asButton(view)?.focus?.({ preventScroll: true })));
};

const middle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' } as const;
// `main` sends what he answers or asks and `lead` goes to the question to begin with: they alone have his colour. `end`
// stands at the end of any other row, `row` on the row of what he sent, `small` in a line of words.
type Look = 'plain' | 'small' | 'main' | 'lead' | 'end' | 'row';
const wide = {
  plain: { height: 36, paddingHorizontal: 8, gap: 6, borderRadius: 9 },
  small: { height: 32, paddingHorizontal: 8, gap: 6, borderRadius: 9 },
  main: { height: 38, paddingHorizontal: 16, gap: 8, borderRadius: 9 },
  lead: { height: 32, paddingHorizontal: 10, gap: 6, borderRadius: 9 },
  end: { height: 32, paddingHorizontal: 10, gap: 6, borderRadius: 9 },
  row: { height: 32, paddingHorizontal: 8, gap: 6, borderRadius: 8 },
} as const satisfies Record<Look, ViewStyle>;
const onPhone = {
  plain: { minWidth: 44, height: 44, paddingHorizontal: 5, gap: 4, borderRadius: 9 },
  small: { minWidth: 44, height: 44, paddingHorizontal: 6, gap: 4, borderRadius: 9 },
  main: { height: 44, paddingHorizontal: 12, gap: 6, borderRadius: 9 },
  lead: { height: 44, paddingHorizontal: 12, gap: 6, borderRadius: 9 },
  end: { height: 44, paddingHorizontal: 12, gap: 6, borderRadius: 9 },
  row: { minWidth: 44, height: 44, paddingHorizontal: 8, gap: 6, borderRadius: 8 },
} as const satisfies Record<Look, ViewStyle>;
const isHis = (look: Look) => look === 'main' || look === 'lead';

function useGround(look: Look, off?: boolean): ViewStyle {
  const { colors, phone } = useScreen();
  return {
    ...middle,
    ...(phone ? onPhone : wide)[look],
    ...(isHis(look) && { backgroundColor: off ? softGround(colors) : his.fill }),
    ...(look === 'row' && { backgroundColor: colors.surface0 }),
    ...(look === 'end' && { backgroundColor: softGround(colors) }),
  };
}

// The icon with its word beside it. `alone`: without it, where everybody knows the icon. No `act`: the word is all there
// is room for.
export const waitAction = { paddingHorizontal: 12, gap: 4, borderRadius: 8 };
function buttonText(look: Look, act?: Act) {
  if (act === 'inspect' || (act === 'reply' && (look === 'end' || look === 'lead'))) return 'body';
  return look === 'main' ? 'body' : 'note';
}
function Face(props: { act?: Act; look: Look; short: string; tone?: Tone; alone?: boolean; off?: boolean }) {
  const { act, look, short, tone, alone, off } = props;
  const { colors } = useScreen();
  const own = isHis(look);
  const color = own && !off ? his.on : tone === 'his' ? his.fill : colors.foreground;
  return (
    <>
      {act && (
        <View style={own && off && { opacity: 0.6 }}>
          <Icon
            name={icons[act]}
            size={look === 'small' || look === 'lead' || look === 'end' ? 16 : 18}
            color={color}
          />
        </View>
      )}
      {!alone && (
        <Words
          as={buttonText(look, act)}
          tone={tone ?? (look === 'end' ? 'plain' : 'soft')}
          bold={own || look === 'row' || look === 'end'}
          lines={1}
          style={{ flexShrink: 1, ...(own && (off ? { opacity: 0.5 } : { color, opacity: 1 })) }}
        >
          {short}
        </Words>
      )}
    </>
  );
}

// An action as its icon with its word (`short`); `word` says the whole of it on hover and to a screen reader. `alone`:
// the icon stands without its word where a pointer hovers. One that cannot be pressed now (`off`) still says why, so the
// browser must not take it for disabled. `first`: the keyboard begins here. `until`: it can be pressed only so long, and
// its ground runs down to that.
export function IconButton({
  act,
  word,
  short,
  alone,
  off,
  onPress,
  testID,
  look = 'plain',
  tone,
  side,
  style,
  first,
  until,
}: {
  act: Act;
  word: string;
  short: string;
  alone?: boolean;
  off?: boolean;
  onPress: () => void;
  testID: string;
  look?: Look;
  tone?: Tone;
  side?: Side;
  style?: ViewStyle;
  first?: boolean;
  until?: number;
}) {
  const { colors, phone } = useScreen();
  const [over, setOver] = useState(false);
  const bare = alone;
  const told = phone || (!bare && word === short) ? undefined : word;
  const { ref: button, onHoverIn, onHoverOut, ...focus } = useHint({ word: told, side });
  const ground = useGround(look, off);
  useEffect(() => {
    asButton(button.current)?.setAttribute?.('aria-disabled', String(!!off));
  }, [button, off]);
  useEffect(() => {
    if (first) takeFocus(button.current);
  }, [button, first]);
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
        ...{ flexShrink: bare ? 0 : 1, opacity: off && !isHis(look) ? 0.5 : 1 },
        ...ground,
        ...(bare && ({ width: ground.height, paddingHorizontal: 0 } as ViewStyle)),
        ...(until && { backgroundColor: colors.surface2, overflow: 'hidden' as const }),
        ...(over && !off && !isHis(look) && { backgroundColor: colors.surface2 }),
        ...style,
      }}
    >
      {until && <Drain until={until} />}
      <Face act={act} look={look} short={short} tone={tone} alone={bare} off={off} />
    </Pressable>
  );
}

// Looks like a button and is a part of one: the whole row takes the press.
export function IconSign({
  act,
  word,
  short,
  look,
  style,
}: {
  act: Act;
  word: string;
  short: string;
  look: Look;
  style?: ViewStyle;
}) {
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
      style={{ flexShrink: 0, ...useGround(look), ...style }}
    >
      <Face act={act} look={look} short={short} />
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
  const [word, short] = [say(copied ?? does), say(copied ?? 'copy')];
  return <IconButton act="copy" word={word} short={short} side={side} testID={testID} onPress={copy} />;
}
