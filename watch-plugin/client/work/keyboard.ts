import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react';
import {
  Keyboard,
  Platform,
  StatusBar,
  type KeyboardEvent,
  type ScrollView,
  type TextInput,
  type View,
} from 'react-native';

type Space = { overlap: number; left: number };
type Scroll = RefObject<(ScrollView & Partial<Pick<View, 'measureInWindow'>>) | null>;
type Field = RefObject<TextInput | null>;

// Measure the stationary container, never the sheet we lifted.
function controller(container: RefObject<View | null>, resize: (space?: Space) => void, sheet: boolean) {
  let top: number | undefined;
  let field: Field | undefined;
  let scroll: Scroll | undefined;
  let y = 0;
  let before: number | undefined;
  let reading = 0;
  let looking = 0;
  let subscriptions: { remove: () => void }[] = [];

  function reveal() {
    const turn = ++looking;
    const input = field?.current;
    const view = scroll?.current;
    if (top === undefined || !input || !view) return;
    const viewport = view.getNativeScrollRef?.() ?? view;
    viewport.measureInWindow?.((_x, start, _width, height) => {
      if (turn !== looking || !height) return;
      input.measureInWindow((_left, at, _w, size) => {
        if (turn !== looking || !size || input !== field?.current) return;
        const below = at + size - (start + height);
        const move = below > 0 || size >= height ? below : Math.min(0, at - start);
        if (Math.abs(move) < 1) return;
        before ??= y;
        view.scrollTo({ y: Math.max(0, y + move), animated: false });
      });
    });
  }

  function measure() {
    const edge = top;
    if (edge === undefined) return;
    const turn = ++reading;
    container.current?.measureInWindow((_x, start, _width, height) => {
      if (reading !== turn || !height) return;
      // Android measureInWindow subtracts the visible frame's top. Keyboard screenY does not.
      const inset = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
      const overlap = Math.max(0, inset + start + height - edge);
      resize({ overlap, left: Math.max(0, height - overlap) });
      reveal();
    });
  }
  function show(event: KeyboardEvent) {
    top = event.endCoordinates.screenY;
    measure();
  }
  function hide() {
    top = undefined;
    reading++;
    looking++;
    resize();
    if (before !== undefined) scroll?.current?.scrollTo({ y: before, animated: false });
    before = undefined;
  }
  function listen() {
    if (subscriptions.length || !Keyboard) return;
    subscriptions = [
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardDidChangeFrame', event => {
        if (top !== undefined) show(event);
      }),
      Keyboard.addListener('keyboardDidHide', hide),
    ];
    top = Keyboard.metrics?.()?.screenY;
    measure();
  }
  function remove() {
    reading++;
    looking++;
    for (const sub of subscriptions) sub.remove();
    subscriptions = [];
  }
  return {
    listen,
    remove,
    measure,
    reveal,
    moved: (offset: number) => {
      y = offset;
    },
    focus(input: Field, area: Scroll) {
      field = input;
      scroll = area;
      if (sheet) reveal();
      else listen();
    },
    blur(input: Field) {
      if (field !== input) return;
      field = undefined;
      if (!sheet) {
        remove();
        hide();
      }
    },
  };
}

type Room = ReturnType<typeof controller>;
export const KeyboardRoom = createContext<{ room: Room | null; footLimit?: number }>({ room: null });
export const Fields = createContext<{ room: Room | null; scroll: Scroll } | null>(null);

export function useKeyboardRoom(sheet: boolean) {
  const ref = useRef<View>(null);
  const [space, resize] = useState<Space>();
  const saved = useRef<Room | null>(null);
  if (Platform.OS !== 'web' && !saved.current) saved.current = controller(ref, resize, sheet);
  const room = saved.current;
  useEffect(() => {
    if (sheet) room?.listen();
    return room?.remove;
  }, [room, sheet]);
  return { room, space, container: room && { ref, collapsable: false, onLayout: room.measure } };
}

export function useField(input: Field) {
  const area = useContext(Fields);
  const room = area?.room;
  useEffect(() => () => room?.blur(input), [room, input]);
  if (!room) return;
  return { onFocus: () => room.focus(input, area.scroll), onBlur: () => room.blur(input), onLayout: room.reveal };
}
