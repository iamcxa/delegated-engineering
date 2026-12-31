import { useEffect, useRef, useState } from 'react';
import { Platform, type View, type ScrollView } from 'react-native';
import { useCalm } from './calm.ts';

// Keep one scroll correction when a receipt above the viewport leaves.
export const waitScrollStyle = Platform.OS === 'web' ? { overflowAnchor: 'none' } : {};

export function useWaitScroll() {
  const calm = useCalm();
  const scroll = useRef<ScrollView>(null);
  const group = useRef<View>(null);
  const view = useRef({ y: 0, top: 0, bottom: 0, rows: new Map<string, View>() }).current;
  const [hidden, hide] = useState(false);
  const [light, set] = useState<{ key: string }>();
  useEffect(() => {
    if (!light) return;
    const timer = setTimeout(() => set(undefined), 1200);
    return () => clearTimeout(timer);
  }, [light]);
  function move(y: number) {
    view.y = y;
    hide(view.bottom > 0 && y >= view.bottom);
  }
  return {
    group,
    rows: view.rows,
    scroll,
    hidden,
    move,
    lit: light?.key,
    section: (top: number, height: number) => {
      // When the section disappears it takes its 12-point gap with it.
      const bottom = height ? top + height : view.top - 12;
      const lost = view.bottom - bottom;
      const above = view.bottom > 0 && view.y >= view.bottom;
      view.top = top;
      view.bottom = height ? bottom : 0;
      if (above && lost > 0) {
        move(Math.max(0, view.y - lost));
        scroll.current?.scrollTo({ y: view.y, animated: false });
      } else move(view.y);
    },
    go: (key?: string) => {
      const jump = (y: number) => scroll.current?.scrollTo({ y: Math.max(0, y), animated: !calm });
      const row = key && view.rows.get(key);
      if (!row || !group.current) return jump(0);
      // A preceding row can disappear without changing the size of this one.
      row.measureLayout(group.current, (_x, y) => {
        if (view.rows.get(key) !== row) return;
        jump(view.top + y - 52);
        set({ key });
      });
    },
  };
}
