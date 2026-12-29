import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';

type Box = { top: number; bottom: number };
// Whether he sees at least half of a row in the room that scrolls it.
export const isSeen = (row: Box, room: Box) =>
  row.bottom > row.top && Math.min(row.bottom, room.bottom) - Math.max(row.top, room.top) >= (row.bottom - row.top) / 2;

const boxOf = (view: View | null) =>
  new Promise<Box>(resolve => {
    if (!view) return resolve({ top: 0, bottom: 0 });
    view.measureInWindow((_x, y, _width, height) => resolve({ top: y, bottom: y + height }));
  });

type Rows = Map<string, Set<View>>;
const SightContext = createContext<Rows>(new Map());
// For the row of something that counts down: where it stands on this page, by its name.
export function useStand(name?: string) {
  const rows = useContext(SightContext);
  const last = useRef<View | null>(null);
  return (view: View | null) => {
    if (!name) return;
    const known = rows.get(name) ?? new Set();
    if (last.current) known.delete(last.current);
    if (view) known.add(view);
    last.current = view;
    rows.set(name, known);
  };
}

// A page that scrolls, and under it what counts down there while its own row is out of sight: one of the two, never
// both. The rows move while he scrolls and with every read, so they are looked at again for as long as anything counts.
export function Sight({
  names,
  style,
  children,
  foot,
}: {
  names: string[];
  style: ViewStyle;
  children: ReactNode;
  foot: (out: string[]) => ReactNode;
}) {
  const rows = useRef<Rows>(new Map()).current;
  const room = useRef<View>(null);
  const [out, setOut] = useState('');
  const all = names.join('\n');
  useEffect(() => {
    if (!all) return setOut('');
    let over = false;
    const look = async () => {
      const at = await boxOf(room.current);
      const seen = await Promise.all(
        all.split('\n').map(async name => {
          const boxes = await Promise.all([...(rows.get(name) ?? [])].map(boxOf));
          return boxes.some(box => isSeen(box, at)) ? [] : [name];
        }),
      );
      if (!over) setOut(seen.flat().join('\n'));
    };
    void look();
    const timer = setInterval(look, 150);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [all, rows]);
  return (
    <>
      <SightContext.Provider value={rows}>
        <View ref={room} style={style}>
          {children}
        </View>
      </SightContext.Provider>
      {foot(out ? out.split('\n') : [])}
    </>
  );
}
