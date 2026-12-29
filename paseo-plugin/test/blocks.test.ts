import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { isApart as Apart, stepTo as To } from '../client/work/blocks.tsx';
import type { Pop } from '../client/work/parts.tsx';
import type { leftAt as Left, opened as Opened } from '../client/work/stack.tsx';
import { compiled } from './compiled.ts';

const react = { createContext: () => ({}) };
const { isApart, stepTo } = (await compiled('blocks.tsx', { react })) as { isApart: typeof Apart; stepTo: typeof To };

test('a step is a place to press of its own while its block is at least 24 wide', () => {
  const most = (width: number) => [...Array(40).keys()].map(index => index + 1).filter(count => isApart(width, count));
  assert.deepEqual([most(527).at(-1), most(273).at(-1), most(0)], [19, 10, []]);
});

test('the arrow keys stay in the row and leave every other key alone', () => {
  const to = (key: string, at: number) => stepTo(key, at, 5);
  assert.deepEqual(
    [to('ArrowRight', 1), to('ArrowRight', 4), to('ArrowLeft', 0), to('Home', 3), to('End', 1)],
    [2, 4, 0, 0, 4],
  );
  assert.equal(to('Tab', 2), undefined);
});

test('closing a step leads back to the block or to the row he pressed for it', async () => {
  const keyOf = (pop: Pop) => `${pop.kind} ${'id' in pop ? pop.id : ''}`;
  const { leftAt, opened } = (await compiled('stack.tsx', { react, './parts.tsx': { keyOf } })) as {
    leftAt: typeof Left;
    opened: typeof Opened;
  };
  const row = { kind: 'step', board: 'b', id: 'T01' } as const;
  const block = { ...row, block: true };
  const left = (pop: Pop) => opened([{ id: 1, pop: { kind: 'work', id: 'w' }, kept: {} }], pop)[0].kept.row;
  assert.notEqual(left(row), left(block));
  assert.deepEqual([left(row), left(block)], [leftAt(row), leftAt(block)]);
});
