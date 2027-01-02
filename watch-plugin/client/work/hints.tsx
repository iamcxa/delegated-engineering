import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { uiFont } from './font.ts';

type Box = { x: number; y: number; width: number; height: number };
// Where a word stands beside its icon, when there is room: below it unless something he may press next lies there.
// `on`: over the upper edge of what is pressed, which is large and has others at every side.
export type Side = 'below' | 'above' | 'left' | 'right' | 'on';
type Told = { word: string; side: Side; button: Box; room: Box };
type Tell = (button: View | null, word?: string, side?: Side) => void;
const HintContext = createContext<Tell>(() => {});
const boxOf = (view: View | null, then: (box: Box) => void) =>
  view?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
const gap = 6;

// Where the words of its icons are drawn, over what stands in it and never beyond its edge. It lies outside of what
// scrolls, which would cut them off. `free`: in a pop-up of the host, whose edge would do the same; there a word may
// stand anywhere in the window.
export function HintSurface({
  children,
  style,
  free,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  free?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const fixed = free && Platform.OS === 'web';
  const surface = useRef<View>(null);
  const shown = useRef<View | null>(null);
  const [told, setTold] = useState<Told>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const tell = useCallback<Tell>((button, word, side = 'below') => {
    if (word === undefined) {
      if (shown.current === button) setTold(undefined);
      if (shown.current === button) shown.current = null;
      return;
    }
    shown.current = button;
    boxOf(button, at =>
      boxOf(surface.current, room => {
        if (shown.current === button) setTold({ word, side, button: at, room });
      }),
    );
  }, []);
  return (
    <HintContext.Provider value={tell}>
      <View ref={surface} style={style}>
        {children}
        {told && (
          <View
            role="tooltip"
            testID="work-hint"
            pointerEvents="none"
            onLayout={event => setSize(event.nativeEvent.layout)}
            style={{
              ...placeOf(fixed ? { ...told, room: { x: 0, y: 0, width, height } } : told, size),
              position: (fixed ? 'fixed' : 'absolute') as 'absolute',
              ...{ zIndex: 9, maxWidth: Math.min(300, told.room.width - 2 * gap) },
              ...{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#3b3f3e' },
              ...{ boxShadow: '0 4px 14px rgba(0,0,0,0.35)', opacity: size.width ? 1 : 0 },
            }}
          >
            <Text style={{ ...uiFont, fontSize: 13, lineHeight: 18, color: '#fafafa' }}>{told.word}</Text>
          </View>
        )}
      </View>
    </HintContext.Provider>
  );
}

export function placeOf(
  { button, room, side }: Pick<Told, 'button' | 'room' | 'side'>,
  { width, height }: { width: number; height: number },
) {
  const [x, y] = [button.x - room.x, button.y - room.y];
  const beside = side === 'left' ? x - width - gap : x + button.width + gap;
  if ((side === 'left' || side === 'right') && beside >= gap && beside + width <= room.width - gap)
    return { left: beside, top: y + button.height / 2 - height / 2 };
  const [below, above] = [side === 'on' ? y + gap : y + button.height + gap, y - height - gap];
  const up = above >= 0 && (side === 'above' || below + height > room.height - 2);
  const middle = x + button.width / 2 - width / 2;
  return { left: Math.max(gap, Math.min(middle, room.width - width - gap)), top: up ? above : below };
}

// The word that waits for the pointer, of whatever icon: there is one pointer.
let resting: ReturnType<typeof setTimeout> | undefined;
type Focused = { matches?: (selector: string) => boolean };
export type Hint = { word: string; side?: Side };
// The word of an icon: soon after the pointer rests on it, at once for who goes by the keyboard.
export function useHint({ word, side }: Partial<Hint> = {}) {
  const tell = useContext(HintContext);
  const button = useRef<View>(null);
  const waits = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shows = useRef(false);
  // A press may come before its word does, and change it.
  const now = useRef<Partial<Hint>>({});
  now.current = { word, side };
  const show = () => {
    shows.current = true;
    if (now.current.word) tell(button.current, now.current.word, now.current.side);
  };
  const hide = () => {
    clearTimeout(waits.current);
    shows.current = false;
    tell(button.current);
  };
  // A press may change what the next one does.
  useEffect(() => {
    if (shows.current) tell(button.current, word, side);
  }, [word, side, tell]);
  useEffect(() => {
    const own = button.current;
    return () => {
      clearTimeout(waits.current);
      tell(own);
    };
  }, [tell]);
  return {
    ref: button,
    onHoverIn: () => {
      clearTimeout(waits.current);
      waits.current = setTimeout(show, 300);
      resting = waits.current;
    },
    onHoverOut: hide,
    onFocus: ({ target }: { target: unknown }) => {
      if (!(target as Focused | null)?.matches?.(':focus-visible')) return;
      clearTimeout(resting);
      show();
    },
    onBlur: hide,
  };
}
