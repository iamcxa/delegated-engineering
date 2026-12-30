import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { useCalm } from './calm.ts';
import { faded, his, isDark, useScreen } from './parts.tsx';

// Movement that only a browser can do without work of the page; elsewhere everything stands still.
const moves = StyleSheet.create(
  (Platform.OS === 'web'
    ? {
        through: {
          animationKeyframes: [
            {
              '0%': { transform: [{ translateX: '-100%' }] },
              ...{ '60%': { transform: [{ translateX: '100%' }] }, '100%': { transform: [{ translateX: '100%' }] } },
            },
          ],
          ...{ animationDuration: '3.6s', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
        },
      }
    : { through: {} }) as Record<'through', ViewStyle>,
);
const all = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } as const;
const height = 8;

// How a piece of work or a step stands. `rest`: nobody is at it. `none`: not begun, or a group that holds nothing.
export type Look = 'done' | 'moving' | 'idle' | 'his' | 'rest' | 'stuck' | 'none';
// One block of either bar. Each look has a form of its own, so that they are told apart without colour and standing
// still: full, fading with a light, full with a point, hollow, striped, a thin line. Light runs only where an agent works.
// `nth`: how manieth in its row, so that the light goes from one to the next. `lit`: the pointer or the keyboard is on it.
export function Stretch({ look, nth = 0, lit }: { look: Look; nth?: number; lit?: boolean }) {
  const { colors } = useScreen();
  const calm = useCalm();
  const { foreground, foregroundMuted: muted, statusDanger: red, statusSuccess: green, surface0 } = colors;
  const stripes = `repeating-linear-gradient(120deg, ${red} 0 4px, ${faded(red, '73')} 4px 6.5px)`;
  const style = {
    done: { backgroundColor: faded(green, '85') },
    idle: {
      borderWidth: 1,
      borderColor: faded(green, '99'),
      backgroundImage: `linear-gradient(90deg, ${faded(green, '85')} 49%, transparent 50%)`,
    },
    moving: {
      borderWidth: 1.5,
      borderColor: green,
      backgroundImage: `linear-gradient(90deg, ${green} 40%, transparent 92%)`,
    },
    his: { backgroundColor: his.fill, alignItems: 'center', justifyContent: 'center' },
    rest: { borderWidth: 1.5, borderColor: muted, opacity: 0.75 },
    stuck: Platform.OS === 'web' ? { backgroundImage: stripes } : { backgroundColor: red },
    none: { height: 2, borderRadius: 1, backgroundColor: faded(muted, '66') },
  }[look] as ViewStyle;
  const light = isDark(surface0) ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.75)';
  const wave = { backgroundImage: `linear-gradient(90deg, transparent 20%, ${light}, transparent 80%)` } as ViewStyle;
  const late = { animationDelay: `${(nth * 0.22 - 0.7).toFixed(2)}s` } as ViewStyle;
  const around = { outlineWidth: 1.5, outlineStyle: 'solid', outlineOffset: 2, outlineColor: foreground } as const;
  return (
    <View aria-hidden style={[{ height, borderRadius: 2, overflow: 'hidden' }, style, lit && around]}>
      {look === 'his' && <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: surface0 }} />}
      {look === 'moving' && !calm && Platform.OS === 'web' && (
        <View style={[all, { right: '8%', overflow: 'hidden' }]}>
          <View style={[all, wave, moves.through, late]} />
        </View>
      )}
    </View>
  );
}
