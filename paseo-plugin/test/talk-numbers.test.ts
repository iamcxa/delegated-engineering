import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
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
  const { open } = await storeAt(t);
  const [one, other] = [open(), open()];
  one.of([talk('a', 1)]);
  const both = [one.of([talk('a', 1), talk('b', 2)]), other.of([talk('a', 1), talk('c', 3)])];
  assert.deepEqual([both[0].b, both[1].c], [2, 3]);
});

// Another Paseo that stops right before it writes the highest number, until it is told to go on.
const stopping = `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const { url, path, talks } = JSON.parse(process.argv[1]);
const write = fs.writeFileSync;
fs.writeFileSync = (file, ...rest) => {
  if (String(file).endsWith('.last.new')) {
    process.stdout.write('stopped');
    while (!fs.existsSync(path + '.go')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  return write(file, ...rest);
};
syncBuiltinESMExports();
const { TalkNumbers } = await import(url);
new TalkNumbers(path).of(talks);
`;
test('a Paseo that stops while it gives a number and goes on much later never gives one that another gave', async t => {
  for (const ends of [false, true]) {
    await t.test(ends ? 'it never goes on' : 'it goes on', { timeout: 20_000 }, async t => {
      const { folder, open, path } = await storeAt(t);
      open().of([talk('a', 1)]);
      const url = pathToFileURL(join(import.meta.dirname, '../server/talk-numbers.ts')).href;
      const told = JSON.stringify({ url, path, talks: [talk('b', 2)] });
      const other = spawn(process.execPath, ['--input-type=module', '-e', stopping, told]);
      t.after(() => other.kill('SIGKILL'));
      await once(other.stdout, 'data');
      const long = new Date(at(0));
      for (const file of await readdir(folder))
        if (file.includes('.lock')) await utimes(join(folder, file), long, long);
      const both = [talk('a', 1), talk('c', 3)];
      open().of(both);
      assert.deepEqual({ ...open().of(both) }, { a: 1 });
      const over = once(other, 'exit');
      if (ends) other.kill('SIGKILL');
      else await writeFile(`${path}.go`, '');
      await over;
      const numbers = { ...open().of([...both, talk('b', 2)]) };
      assert.deepEqual(numbers, { a: 1, b: 2, c: 3 });
      assert.deepEqual(
        (await readdir(folder)).filter(file => file.includes('.lock')),
        [],
      );
    });
  }
});

test('a list that is lost or damaged hides nothing and never begins at 1 again', async t => {
  for (const [name, harm] of [
    ['lost', (path: string) => rm(path)],
    ['damaged', (path: string) => writeFile(path, '{"version":1,"num')],
    ['of a newer version', (path: string) => writeFile(path, '{"version":2,"numbers":{}}')],
    ['with one number twice', (path: string) => writeFile(path, '{"version":1,"numbers":{"a":1,"b":1}}')],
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
  for (const last of [undefined, ' ', '', '0', '-2', '1.5', '2 3', '0x2'])
    for (const list of ['damaged', '{"version":1,"numbers":{"a":1,"b":1}}', '{"version":1,"numbers":{}}']) {
      const { open, path, said } = await storeAt(t);
      open().of([talk('a', 1), talk('b', 2)]);
      if (last === undefined) await rm(`${path}.last`);
      else await writeFile(`${path}.last`, last);
      await writeFile(path, list);
      assert.deepEqual({ ...open().of([talk('a', 1), talk('b', 2), talk('c', 200)]) }, {}, `${last} ${list}`);
      assert.equal(await readFile(path, 'utf8'), list);
      assert.ok(said() > 0);
    }
});

test('where no number is left above the highest one nothing is written and new talks stand without one', async t => {
  const { open, path, said } = await storeAt(t);
  open().of([talk('a', 1)]);
  const files = { [path]: '{"version":1,"numbers":{"a":1}}', [`${path}.last`]: `${Number.MAX_SAFE_INTEGER - 1}` };
  for (const [file, text] of Object.entries(files)) await writeFile(file, text);
  assert.deepEqual({ ...open().of([talk('a', 1), talk('b', 2), talk('c', 3)]) }, { a: 1 });
  assert.ok(said() > 0);
  for (const [file, text] of Object.entries(files)) assert.equal(await readFile(file, 'utf8'), text);
  assert.equal(open().of([talk('a', 1), talk('b', 2)]).b, Number.MAX_SAFE_INTEGER, 'the last one is given');
});

test('a list that is whole tells the highest number itself when the file for that is damaged', async t => {
  const { open, path } = await storeAt(t);
  open().of([talk('a', 1), talk('b', 2)]);
  await writeFile(`${path}.last`, ' ');
  assert.deepEqual({ ...open().of([talk('c', 3)]) }, { a: 1, b: 2, c: 3 });
});
