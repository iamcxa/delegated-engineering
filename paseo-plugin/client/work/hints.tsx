import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Words } from './parts.tsx';

type Box = { x: number; y: number; width: number; height: number };
type Told = { word: string; button: Box; room: Box };
type Tell = (button: View | null, word?: string) => void;
const HintContext = createContext<Tell>(() => {});
const boxOf = (view: View | null, then: (box: Box) => void) =>
  view?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
const gap = 6;

// Where the words of its icons are drawn, over what stands in it and never beyond its edge. It lies outside of what
// scrolls, which would cut them off.
export function HintSurface({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const surface = useRef<View>(null);
  const shown = useRef<View | null>(null);
  const [told, setTold] = useState<Told>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const tell = useCallback<Tell>((button, word) => {
    if (word === undefined) {
      if (shown.current === button) setTold(undefined);
      if (shown.current === button) shown.current = null;
      return;
    }
    shown.current = button;
    boxOf(button, at =>
      boxOf(surface.current, room => {
        if (shown.current === button) setTold({ word, button: at, room });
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
              ...placeOf(told, size),
              ...{ position: 'absolute', zIndex: 9, maxWidth: Math.min(300, told.room.width - 2 * gap) },
              ...{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: '#3b3f3e' },
              ...{ boxShadow: '0 4px 14px rgba(0,0,0,0.35)', opacity: size.width ? 1 : 0 },
            }}
          >
            <Words as="note" style={{ lineHeight: 18, color: '#fafafa' }}>
              {told.word}
            </Words>
          </View>
        )}
      </View>
    </HintContext.Provider>
  );
}

function placeOf({ button, room }: Told, { width, height }: { width: number; height: number }) {
  const middle = button.x - room.x + button.width / 2 - width / 2;
  const below = button.y - room.y + button.height + gap;
  const above = button.y - room.y - height - gap;
  return {
    left: Math.max(gap, Math.min(middle, room.width - width - gap)),
    top: below + height > room.height - 2 && above >= 0 ? above : below,
  };
}

type Focused = { matches?: (selector: string) => boolean };
// The word of an icon: soon after the pointer rests on it, at once for who goes by the keyboard.
export function useHint(word?: string) {
  const tell = useContext(HintContext);
  const button = useRef<View>(null);
  const waits = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shows = useRef(false);
  const show = () => {
    shows.current = true;
    if (word) tell(button.current, word);
  };
  const hide = () => {
    clearTimeout(waits.current);
    shows.current = false;
    tell(button.current);
  };
  // A press may change what the next one does.
  useEffect(() => {
    if (shows.current) tell(button.current, word);
  }, [word, tell]);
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
    },
    onHoverOut: hide,
    onFocus: () => {
      const focused = button.current as unknown as Focused | null;
      if (focused?.matches?.(':focus-visible')) show();
    },
    onBlur: hide,
  };
}
