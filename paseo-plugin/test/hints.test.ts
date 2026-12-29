import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { placeOf as Place, Side } from '../client/work/hints.tsx';
import { compiled } from './compiled.ts';

const { placeOf } = (await compiled('hints.tsx', { react: { createContext: () => ({}) } })) as {
  placeOf: typeof Place;
};
const room = { x: 1000, y: 50, width: 319, height: 600 };
const word = { width: 180, height: 28 };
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
