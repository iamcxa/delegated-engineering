import { useEffect, useRef, useState } from 'react';
import type { ScrollView } from 'react-native';
import { useCalm } from './calm.ts';

export function useWaitScroll() {
  const calm = useCalm();
  const scroll = useRef<ScrollView>(null);
  const view = useRef({ y: 0, top: 0, bottom: 0, rows: new Map<string, number>() }).current;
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
    locate: (key: string, y: number) => {
      view.rows.set(key, y);
    },
    go: (key?: string) => {
      const y = key ? view.top + (view.rows.get(key) ?? 0) - 52 : 0;
      scroll.current?.scrollTo({ y: Math.max(0, y), animated: !calm });
      if (key) set({ key });
    },
  };
}
