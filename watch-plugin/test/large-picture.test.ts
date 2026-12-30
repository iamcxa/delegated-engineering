import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginning, canNear, drawnAt, scaleOf, turned } from '../client/work/zoom.ts';
import { compiled } from './compiled.ts';

const room = { width: 1408, height: 826 };
const hand = { width: 390, height: 732 };
const size = (width: number, height: number) => ({ width, height });
const start = { near: 0, x: 0, y: 0 };

test('all of a picture stands in the room, and never larger than it is', () => {
  for (const picture of [size(1440, 900), size(2880, 1800), size(1440, 7000), size(9000, 400), size(235, 96)]) {
    const { width, height, x, y } = drawnAt(picture, room, start, false);
    assert.ok(width <= room.width && height <= room.height && width <= picture.width, String(picture.width));
    assert.deepEqual([-x * 2 + width, -y * 2 + height].map(Math.round), [room.width, room.height]);
  }
});

test('nearer always is nearer: a long page fills the width, a very small picture has no such step', () => {
  assert.equal(1440 * scaleOf(size(1440, 7000), room, 1, false), room.width);
  for (const [where, phone] of [
    [room, false],
    [hand, true],
  ] as const) {
    assert.equal(canNear(size(235, 96), where, 0, phone), false);
    for (const picture of [size(1440, 900), size(390, 844), size(2880, 1800), size(1440, 7000)])
      for (let near = 0; canNear(picture, where, near, phone); near++)
        assert.ok(scaleOf(picture, where, near + 1, phone) > scaleOf(picture, where, near, phone));
  }
  assert.deepEqual([beginning(size(1440, 900), hand, true).near, beginning(size(1440, 900), room, false).near], [1, 0]);
});

test('the spot he pressed stands in the middle, and no drag goes beyond the edge', () => {
  const picture = size(1440, 900);
  const whole = drawnAt(picture, room, start, false);
  const near = turned(picture, room, start, 1, false, { x: 700, y: 500 });
  const drawn = drawnAt(picture, room, near, false);
  assert.equal(
    Math.round(((drawn.x + room.width / 2) / drawn.width) * 1000),
    Math.round(((700 + whole.x) / whole.width) * 1000),
  );
  const far = drawnAt(picture, room, { near: 1, x: -500, y: 9000 }, false);
  assert.deepEqual([far.x, far.y], [0, far.height - room.height]);
});

test('what closes a pop-up takes away the picture over it first', async () => {
  const done: unknown[] = [];
  const nothing = () => {};
  const { PopUp } = (await compiled('popups.tsx', {
    react: { useRef: () => ({}), useEffect: nothing },
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './stack.tsx': { large: 'picture', KeptProvider: 'kept' },
    './model.ts': { everyUnit: () => [], placed: () => [] },
    './parts.tsx': { keyOf: () => '', useScreen: () => ({ open: () => done.push('closed'), say: String, work: {} }) },
    './answering.tsx': { useReach: nothing, useAnswering: nothing },
    './following.tsx': { useFollowing: () => ({}) },
    './needing.tsx': { useNeeding: nothing },
    './taking.tsx': { useTaking: nothing },
    './files.tsx': { useFiles: nothing },
    './waiting-list.tsx': { useAsked: () => ({}), useRound: nothing },
    '@getpaseo/plugin/client/ui': { Modal: { Content: 'content' } },
  })) as { PopUp: (props: object) => { props: { onOpenChange: (open: boolean) => void } } };
  const close = (kept: object) => {
    const entry = { id: 1, pop: { kind: 'map' }, kept };
    PopUp({ stack: [entry], keep: (...all: unknown[]) => done.push(all) }).props.onOpenChange(false);
  };
  close({ picture: 0 });
  close({ picture: null });
  assert.deepEqual(done, [['picture', null], 'closed']);
});
