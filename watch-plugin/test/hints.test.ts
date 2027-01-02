import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import type { placeOf as Place, Side, useHint as Hint } from '../client/work/hints.tsx';
import { compiled, onPlatform, paneHooks } from './compiled.ts';

const { placeOf } = (await compiled('hints.tsx', { react: { createContext: () => ({}) } })) as {
  placeOf: typeof Place;
};
const room = { x: 1000, y: 50, width: 319, height: 600 };
const word = { width: 180, height: 28 };

for (const OS of ['android', 'ios', 'web']) {
  const family = OS === 'android' ? {} : { fontFamily: 'system-ui' };
  const modules = {
    'react/jsx-runtime': jsx,
    'react-native': { Text: 'Text', View: 'View', useWindowDimensions: () => room },
    react: {
      ...paneHooks().react,
      useContext: () => ({ colors: { foreground: 'ink' } }),
      useCallback: (fn: unknown) => fn,
      useState: (value: unknown) => [value ?? { word: 'Water', button: room, room, side: 'below' }],
    },
  };
  test(`text keeps its sizes and numeric weights on ${OS}`, () => {
    const { type, Words } = onPlatform('parts.tsx', OS, modules) as typeof import('../client/work/parts.tsx');
    assert.deepEqual(type, {
      name: { ...family, fontSize: 22, lineHeight: 30 },
      part: { ...family, fontSize: 18, lineHeight: 28 },
      title: { ...family, fontSize: 15, lineHeight: 23, fontWeight: '500' },
      body: { ...family, fontSize: 14, lineHeight: 21 },
      note: { ...family, fontSize: 13, lineHeight: 20 },
      small: { ...family, fontSize: 12, lineHeight: 18 },
    });
    const bold = Words({ as: 'title', bold: true, children: 'Seeds' });
    assert.deepEqual(Object.assign({}, ...bold.props.style), { ...type.title, fontWeight: '600', color: 'ink' });
  });
  test(`the icon hint uses the interface font on ${OS}`, () => {
    const { HintSurface } = onPlatform('hints.tsx', OS, modules) as typeof import('../client/work/hints.tsx');
    const hint = HintSurface({ children: null }).props.children.props.children[1].props.children;
    assert.deepEqual(hint.props.style, { ...family, fontSize: 13, lineHeight: 18, color: '#fafafa' });
  });
}

const at = (x: number, y: number, side: Side) =>
  placeOf({ button: { x: room.x + x, y: room.y + y, width: 36, height: 36 }, room, side }, word);

test('the word of an icon lies in its room and never over the icon', () => {
  const sides: Side[] = ['below', 'above', 'left', 'right'];
  for (const side of sides)
    for (const x of [0, 140, 283])
      for (const y of [0, 280, 564]) {
        const { left, top } = at(x, y, side);
        const where = `${side} ${x} ${y}`;
        assert.ok(left >= 0 && left + word.width <= room.width && top >= 0 && top + word.height <= room.height, where);
        assert.ok(left >= x + 36 || left + word.width <= x || top >= y + 36 || top + word.height <= y, where);
      }
});

test('the word of what the keyboard reaches stays, though the pointer was about to say another', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const told: (string | undefined)[] = [];
  const { useHint } = (await compiled('hints.tsx', {
    react: {
      ...{ createContext: () => ({}), useRef: (current: unknown) => ({ current }), useEffect: () => {} },
      useContext: () => (_button: unknown, word?: string) => told.push(word),
    },
  })) as { useHint: typeof Hint };
  const [pointed, reached] = [useHint({ word: 'pointed' }), useHint({ word: 'reached' })];
  pointed.onHoverIn();
  t.mock.timers.tick(200);
  reached.onFocus({ target: { matches: () => true } });
  t.mock.timers.tick(1000);
  assert.deepEqual(told, ['reached']);
});
