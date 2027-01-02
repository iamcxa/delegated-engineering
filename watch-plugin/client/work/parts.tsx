import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AppState,
  Platform,
  Pressable,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { PluginTheme } from '@getpaseo/plugin';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Talk } from '../../shared/discussion.ts';
import type { Deliverable, Piece, Question, Work } from '../../shared/work.ts';
import { uiFont } from './font.ts';
import { useHint, type Hint } from './hints.tsx';
import type { PracticeBook } from './practice-book.ts';
import type { Place } from './view.ts';
import type { Stopped } from './stopped.ts';
import type { Say } from './words.ts';

// Whose answered questions a list holds, and what he searched for in it.
export type AskedOf = { of?: string; by?: string | string[]; find?: string; limit?: number };
// What stands in the one pop-up. `id` of a piece of work is its unit; of activity, its board and number.
export type Pop =
  | { kind: 'question'; question: Question; among?: AskedOf; fromWaiting?: boolean }
  // `block`: he pressed its block, not its row.
  | { kind: 'step'; board: string; id: string; block?: boolean }
  // `write`: focus the box for the piece (true) or the step he came from.
  | { kind: 'work'; id: string; write?: true | string; atStep?: { board: string; id: string; done: boolean } }
  | { kind: 'practice'; id: string }
  | { kind: 'outcome' | 'activity'; id: string }
  // `write`: he came to go on with it.
  | { kind: 'talk'; talk: Said; write?: boolean }
  // A file that cannot be opened, and why.
  | { kind: 'file'; id: string; name: string; about: FileOf; place: FilePlace }
  | { kind: 'practices' | 'later' | 'asks' | 'away' | 'map' | 'off' };
// Where a file belongs, and its number as an output.
export type FileOf = { board: string; ticket: string | null; at: string; id?: string; by?: string | null };
export type FilePlace = Pick<Deliverable, 'path' | 'url' | 'open' | 'gone' | 'too_big'>;
export function keyOf(pop: Pop): string {
  if (pop.kind === 'question') return `question ${pop.question.key}`;
  if (pop.kind === 'talk') return `talk ${pop.talk.key}`;
  if (pop.kind === 'step') return `step ${pop.board}#${pop.id}`;
  return 'id' in pop ? `${pop.kind} ${pop.id}` : pop.kind;
}
// Something said that he can go on from: his own question to an agent, or one an agent asked him.
export type Said = {
  where?: import('../../shared/work-talks.ts').Location;
  pieceTitle?: string;
  kind: 'talk' | 'question';
  // Its number, as he knows it.
  id?: string;
  key: string;
  agent: string;
  name: string;
  closed: boolean;
  said: string;
  answer: string | null;
  at: string;
  state?: Talk['state'];
};
export type Screen = {
  progress?: Map<string, import('./view.ts').Positions>;
  changes?: import('./piece-controls.tsx').Changes;
  practices?: PracticeBook;
  // Since when what stands here could not be read again.
  old?: string;
  colors: PluginTheme['colors'] & { surface4?: string };
  say: Say;
  chinese: boolean;
  wide: boolean;
  width?: number;
  waiting?: ReturnType<typeof import('./waiting-scroll.ts').useWaitScroll> & {
    targets: Map<string, import('./waiting-order.ts').WaitTarget>;
    bright: Set<string>;
    keysFor: (ids: Set<string>) => string[];
  };
  timeline?: boolean;
  latestInset?: number;
  incomplete?: boolean;
  pending?: 'work' | 'refresh';
  historyFailed?: string | null;
  // Paseo's narrow layout: nothing hovers there, and a pop-up is a sheet.
  phone: boolean;
  // The conversation already visible beside the Explorer, independent of the work filter.
  conversation?: string;
  beside?: string;
  // Inside a pop-up, where a row shows all of its title.
  popped?: boolean;
  work: Work;
  workspaceId: string;
  place: Place;
  // The agents of this project that cannot go on until he goes to their conversation.
  stopped?: Stopped[];
  // The open agent and those above it, the nearest first; `off`: he took the filter off.
  line: string[];
  off: boolean;
  // A pop-up opened from a pop-up takes its place and keeps the way back.
  open: (pop: Pop | null) => void;
  // The pop-ups make room for what comes to the front beside the pane, and wait. `row`: what he pressed for that.
  stepAside: (row?: string) => void;
};
const ScreenContext = createContext<Screen | null>(null);
export const ScreenProvider = ScreenContext.Provider;
export function useScreen() {
  const screen = useContext(ScreenContext);
  if (!screen) throw new Error('This part stands outside the work panel');
  return screen;
}

// When he leaves the app or its window; the pane itself may never hear that it closes.
export function useAway(then: () => void) {
  const last = useRef(then);
  last.current = then;
  useEffect(() => {
    const listening = AppState.addEventListener('change', state => {
      if (state !== 'active') last.current();
    });
    return () => listening.remove();
  }, []);
}

// What waits for him has this one colour. The theme has none for it, and its accent is the user's own choice.
export const his = { fill: '#bc815f', on: '#1b1410' };
// A line that stands out more than the theme's faint border does.
export const faded = (color: string, share: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color + share : color);

export const isDark = (color: string) => /^#[0-7]/.test(color);
type Colors = PluginTheme['colors'];
// Under what he can press in a line of facts, and under what counts down.
export const softGround = ({ foregroundMuted }: Colors) => faded(foregroundMuted, '2b');
// The agent's recommendation, and nothing else, is blue.
export const advice = ({ surface0 }: Colors) =>
  isDark(surface0) ? { ink: '#93c0f8', ground: '#1d2f45' } : { ink: '#1a56b0', ground: '#e3edfc' };

export const type = {
  name: { ...uiFont, fontSize: 22, lineHeight: 30 },
  part: { ...uiFont, fontSize: 18, lineHeight: 28 },
  title: { ...uiFont, fontSize: 15, lineHeight: 23, fontWeight: '500' },
  body: { ...uiFont, fontSize: 14, lineHeight: 21 },
  note: { ...uiFont, fontSize: 13, lineHeight: 20 },
  small: { ...uiFont, fontSize: 12, lineHeight: 18 },
} as const satisfies Record<string, TextStyle>;

export function PageTitle({
  level,
  children,
  lines,
  style,
  testID,
}: {
  level: 1 | 2;
  children: ReactNode;
  lines?: number;
  style?: TextStyle;
  testID?: string;
}) {
  return (
    <Words as={level === 1 ? 'name' : 'part'} bold lines={lines} style={style} testID={testID}>
      {children}
    </Words>
  );
}

// `his`: he moves it, and nothing else has that colour.
export type Tone = 'plain' | 'soft' | 'muted' | 'faint' | 'his' | 'warning' | 'danger' | 'success';
export function Words({
  as = 'body',
  tone = 'plain',
  bold,
  lines,
  style,
  children,
  testID,
}: {
  as?: keyof typeof type;
  tone?: Tone;
  bold?: boolean;
  lines?: number | 'clip';
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  testID?: string;
}) {
  const { colors } = useScreen();
  const color = {
    plain: colors.foreground,
    soft: colors.foreground,
    muted: colors.foregroundMuted,
    // Quieter than the theme's own muted text, where its dark ground leaves enough contrast for that.
    faint: isDark(colors.surface0) ? faded(colors.foregroundMuted, 'c8') : colors.foregroundMuted,
    his: isDark(colors.surface0) ? '#cf9674' : '#8f5534',
    warning: colors.statusWarning,
    danger: colors.statusDanger,
    success: colors.statusSuccess,
  }[tone];
  return (
    <Text
      testID={testID}
      numberOfLines={lines === 'clip' ? 1 : lines}
      ellipsizeMode={lines === 'clip' ? 'clip' : undefined}
      style={[type[as], { color }, tone === 'soft' && { opacity: 0.82 }, bold && { fontWeight: '600' }, style]}
    >
      {children}
    </Text>
  );
}

// Anything pressable: it lights up under the pointer and says to a screen reader whether it is open.
export function Press({
  onPress,
  open,
  label,
  style,
  hover,
  children,
  testID,
  disabled,
  checked,
  pressed,
  reach,
  hold,
  hint,
  onOver,
}: {
  onPress: () => void;
  open?: boolean;
  label?: string;
  style?: StyleProp<ViewStyle>;
  hover?: string;
  children: ReactNode;
  testID?: string;
  disabled?: boolean;
  // One of several of which he chooses one.
  checked?: boolean;
  // One that stays pressed until he presses it again.
  pressed?: boolean;
  // How far beyond its edge a finger still meets it.
  reach?: number;
  hold?: (button: View | null) => void;
  // What a press does, where that is not written on it.
  hint?: Hint;
  // The pointer came over it, or left it.
  onOver?: (over: boolean) => void;
}) {
  const { colors, phone } = useScreen();
  const { ref, onHoverIn, onHoverOut, ...focus } = useHint(phone ? undefined : hint);
  const [over, setOver] = useState(false);
  const role = checked !== undefined ? 'radio' : 'button';
  return (
    <Pressable
      ref={button => {
        ref.current = button;
        hold?.(button);
      }}
      accessibilityRole={role}
      aria-checked={checked}
      {...(pressed !== undefined && { 'aria-pressed': pressed })}
      accessibilityLabel={label}
      aria-expanded={open}
      disabled={disabled}
      testID={testID}
      hitSlop={reach}
      onPress={onPress}
      onHoverIn={() => {
        setOver(true);
        onOver?.(true);
        onHoverIn();
      }}
      onHoverOut={() => {
        setOver(false);
        onOver?.(false);
        onHoverOut();
      }}
      {...focus}
      style={[style, over && !disabled && { backgroundColor: hover ?? colors.surface1 }]}
    >
      {children}
    </Pressable>
  );
}

const arrows = {
  right: 'ChevronRight',
  down: 'ChevronDown',
  up: 'ChevronUp',
  // A press opens it in a tab beside the conversation, or outside of Paseo.
  beside: 'Columns2',
  outside: 'ExternalLink',
  // To all of it, in a list of its own.
  list: 'List',
} as const;
export function Arrow({ to, style }: { to: keyof typeof arrows; style?: StyleProp<ViewStyle> }) {
  const { colors } = useScreen();
  return (
    <View aria-hidden style={[{ height: 21, justifyContent: 'center' }, style]}>
      <Icon name={arrows[to]} size={16} color={colors.foregroundMuted} />
    </View>
  );
}

type Shown = { scrollIntoView?: (options: object) => void; firstElementChild?: { focus?: (options: object) => void } };
// Brings a row into sight once and gives it the keyboard, in a browser window; other platforms leave the list where it
// is.
export function useSight(wanted: boolean) {
  const seen = useRef(false);
  if (!wanted) seen.current = false;
  return (node: View | null) => {
    if (Platform.OS !== 'web' || !node || !wanted || seen.current) return;
    seen.current = true;
    const place = node as unknown as Shown;
    setTimeout(() => {
      place.scrollIntoView?.({ block: 'nearest' });
      place.firstElementChild?.focus?.({ preventScroll: true });
    }, 50);
  };
}

// The row of what stands open beside the panel.
export function useLit() {
  const { colors } = useScreen();
  const color = colors.statusSuccess;
  return { backgroundColor: faded(color, '1f'), boxShadow: `inset 3px 0 0 ${color}` } as const;
}

// One look for one state: on the square and on its row.
function useLooks() {
  const { colors } = useScreen();
  // Green is for what is done and nothing else.
  const [done, now, rest] = [colors.statusSuccess, faded(colors.foreground, 'd0'), colors.foregroundMuted];
  return {
    done: { box: { backgroundColor: done, borderColor: done }, text: colors.surface0 },
    untried: { box: { borderColor: done }, text: done },
    moving: { box: { borderColor: now }, text: colors.foreground },
    stopped: { box: { backgroundColor: faded(rest, '80'), borderColor: 'transparent' }, text: colors.foreground },
    todo: { box: { borderColor: rest, borderStyle: 'dashed' }, text: rest },
  } as const satisfies Record<Piece['state'], { box: ViewStyle; text: string }>;
}

export function Mark({ state, number, style }: { state: Piece['state']; number?: number; style?: ViewStyle }) {
  const { box, text } = useLooks()[state];
  const size = number ? { width: 26, height: 20, borderRadius: 4 } : { width: 12, height: 12, borderRadius: 3 };
  return (
    <View
      aria-hidden
      style={[{ ...size, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 }, box, style]}
    >
      {number && (
        <Text style={{ ...type.small, lineHeight: 16, fontWeight: '600', fontVariant: ['tabular-nums'], color: text }}>
          {number}
        </Text>
      )}
    </View>
  );
}
