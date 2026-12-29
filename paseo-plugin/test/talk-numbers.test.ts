import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { TalkNumbers } from '../server/talk-numbers.ts';
import { at } from './work-harness.ts';

const talk = (id: string, minute: number) => ({ id, asked: at(minute) });
async function storeAt(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-numbers-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const said = t.mock.method(console, 'error', () => {});
  const path = join(folder, 'pane', 'talk-numbers.json');
  let now = Date.parse(at(100));
  const open = () => new TalkNumbers(path, () => now);
  const later = (minutes: number) => (now += minutes * 60_000);
  return { folder: join(folder, 'pane'), path, open, later, said: () => said.mock.callCount() };
}

test('a talk keeps its number, and no other one gets it, also when the record dropped it and Paseo began anew', async t => {
  const { open, path } = await storeAt(t);
  assert.deepEqual({ ...open().of([talk('b', 2), talk('a', 1)]) }, { a: 1, b: 2 });
  assert.equal(open().of([talk('c', 3)]).c, 3);
  assert.equal(open().of([talk('b', 2), talk('d', 0)]).d, 4);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path, 'utf8'))).sort(), ['numbers', 'version']);
});

test('two panes at once never give one number twice', async t => {
  const { open, path } = await storeAt(t);
  const [one, other] = [open(), open()];
  one.of([talk('a', 1)]);
  const both = [one.of([talk('a', 1), talk('b', 2)]), other.of([talk('a', 1), talk('c', 3)])];
  assert.deepEqual([both[0].b, both[1].c], [2, 3]);
  // Another Paseo on this computer is at it: the talk stands without one until the next read.
  await writeFile(`${path}.lock`, '');
  assert.deepEqual([one.of([talk('d', 4)]).d, one.of([talk('d', 4)]).a], [undefined, 1]);
  await rm(`${path}.lock`);
  assert.equal(other.of([talk('d', 4)]).d, 4);
});

test('a list that is lost or damaged hides nothing and never begins at 1 again', async t => {
  for (const [name, harm] of [
    ['lost', (path: string) => rm(path)],
    ['damaged', (path: string) => writeFile(path, '{"version":1,"num')],
    ['of a newer version', (path: string) => writeFile(path, '{"version":2,"numbers":{}}')],
  ] as const) {
    await t.test(name, async t => {
      const { folder, open, path, later, said } = await storeAt(t);
      open().of([talk('a', 1), talk('b', 2)]);
      await harm(path);
      const old = [talk('a', 1), talk('b', 2)];
      assert.deepEqual({ ...open().of(old) }, {});
      assert.ok(said() > 0);
      later(10);
      assert.equal(open().of([...old, talk('c', 105)]).c, 3);
      assert.deepEqual({ ...open().of(old) }, { c: 3 });
      const aside = (await readdir(folder)).filter(file => file.includes('unreadable'));
      assert.equal(aside.length, name === 'lost' ? 0 : 1);
    });
  }
});

test('with a damaged list and no highest number nothing new gets one, and nothing is thrown away', async t => {
  const { open, path, said } = await storeAt(t);
  open().of([talk('a', 1)]);
  await rm(`${path}.last`);
  await writeFile(path, 'damaged');
  assert.deepEqual({ ...open().of([talk('a', 1), talk('b', 200)]) }, {});
  assert.equal(await readFile(path, 'utf8'), 'damaged');
  assert.ok(said() > 0);
});
