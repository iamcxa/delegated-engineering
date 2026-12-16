// The viewer on its own in a plain browser: the data is in the page, an edit is kept as a draft and listed as the `de flow` commands that make it.
import { useEffect, useReducer, useRef } from 'react';
import { View } from 'react-native';
import { createRoot } from 'react-dom/client';
import { Icon } from './icons.tsx';
import { readShown } from './schema.js';
import { FlowSession } from '../../paseo-plugin/shared/workflow-view/session.ts';
import { tokensOf, viewerOf } from '../../paseo-plugin/client/workflow-view.tsx';

const palettes = {
  light: { surface0: '#f6f6f4', surface1: '#ffffff', surface2: '#f1f1ef', border: '#dcdcd8', foreground: '#18181b', foregroundMuted: '#5c5c63',
    accent: '#1d62d0', accentForeground: '#ffffff', statusSuccess: '#147a3a' },
  dark: { surface0: '#18181b', surface1: '#232327', surface2: '#2a2a2f', border: '#3a3a41', foreground: '#f4f4f5', foregroundMuted: '#a1a1aa',
    accent: '#5b9dff', accentForeground: '#0b0b0d', statusSuccess: '#3ecf8e' },
};

const holder = document.getElementById('flow-data') as HTMLElement;
const shown = readShown(holder.textContent ?? '');
const query = new URLSearchParams(location.search);
const dark = query.get('theme') ? query.get('theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
const colors = palettes[dark ? 'dark' : 'light'];
const open = holder.dataset.workflow || shown.workflows[0]?.name;
document.body.style.cssText = `margin:0;background:${colors.surface0}`;

function Screen() {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const made = useRef<FlowSession | null>(null);
  made.current ??= new FlowSession({
    read: async () => ({ state: 'shown', project: '', workflows: shown.workflows, unreadable: [], committed: [] }),
    save: async () => { throw new Error('this page writes nothing'); },
  }, redraw);
  const session = made.current;
  useEffect(() => {
    void session.load().then(() => session.openFlow(open));
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') session.escape(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const view = viewerOf({ t: tokensOf(colors), session, Icon, commands: true });
  const { t, ui, flow, graph, sheet, sheetOpen, narrow, press, abs } = view;
  return (
    <View testID="flow-screen" onLayout={event => session.setWidth(event.nativeEvent.layout.width)} style={{ flex: 1, minHeight: 0, backgroundColor: t.bg }}>
      <View testID="flow-main" style={{ flex: 1, minWidth: 0, minHeight: 0, flexDirection: 'row' }}>
        {flow && graph ? view.canvas() : null}{!narrow && sheet}
      </View>
      {narrow && sheetOpen && <>{press('sheet-scrim', () => session.select(null), null, { ...abs, left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.scrim, zIndex: 25 })}{sheet}</>}
    </View>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<Screen />);
