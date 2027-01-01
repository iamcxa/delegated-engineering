import assert from 'node:assert/strict';
import { truncateSync } from 'node:fs';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { largest, pictureOf, sizeIn, withPictures } from '../server/pictures.ts';
import { question } from './work-harness.ts';

const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map(part => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const png = bytes('\x89PNG\r\n\x1a\n', [0, 0, 0, 13], 'IHDR', [0, 0, 1, 44, 0, 0, 0, 200]);

test('the size of a picture is read from its head, in each of the kinds, and from nothing else', () => {
  const heads = {
    png,
    gif: bytes('GIF89a', [44, 1, 200, 0]),
    // The part before the frame holds bytes that look like a frame of their own.
    jpeg: bytes([0xff, 0xd8, 0xff, 0xe0, 0, 8, 0xff, 0xc0, 0, 9, 9, 9], [0xff, 0xc2, 0, 17, 8, 0, 200, 1, 44, 3, 1]),
    lossy: bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', [0, 0, 0, 0, 0, 0, 0, 157, 1, 42, 44, 1, 200, 0]),
    lossless: bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [0, 0, 0, 0, 47, 43, 193, 49, 0]),
    extended: bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0, 43, 1, 0, 199, 0, 0]),
  };
  for (const [kind, head] of Object.entries(heads)) assert.deepEqual(sizeIn(head), { width: 300, height: 200 }, kind);
  const almost = [bytes('\x89PNG\n\n\n\n', [...png.subarray(8)]), bytes('GIF88a', [44, 1, 200, 0])];
  for (const head of [
    ...almost,
    png.subarray(0, 18),
    bytes('GIF89a', [0, 0, 0, 0]),
    bytes('no picture'),
    bytes([0xff, 0xd8]),
  ])
    assert.equal(sizeIn(head), undefined);
});

test('the pane gets the pictures of a question and no other file of it', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'demo-pictures-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const fileAt = async (name: string, content: Buffer) => {
    await writeFile(join(folder, name), content);
    return { label: name, path: name, url: null, open: join(folder, name), gone: false, too_big: false };
  };
  const [plan, look, broken, huge] = await Promise.all([
    fileAt('plan.md', bytes('a plan')),
    fileAt('look.PNG', png),
    fileAt('broken.png', bytes('no picture')),
    fileAt('huge.png', png),
  ]);
  await truncate(join(folder, 'huge.png'), largest + 1);
  const lost = { ...look, path: 'lost.png', open: join(folder, 'lost.png') };
  const [{ files }] = await withPictures([question({ files: [plan, look, broken, huge, lost] })]);
  assert.deepEqual(
    files.map(({ picture, too_big }) => [picture?.width, too_big]),
    [
      [undefined, false],
      [300, false],
      [undefined, false],
      [300, true],
      [undefined, false],
    ],
  );
  const asked = question({ files: [plan, look, broken, huge, lost] });
  assert.deepEqual(Buffer.from(await pictureOf(asked, 1)), png);
  for (const index of [0, 2, 3, 4, 5]) await assert.rejects(pictureOf(asked, index), /question/);
  const vanished = { ...files[1], open: lost.open };
  await assert.rejects(
    pictureOf(question({ files: [vanished] }), 0),
    error => error instanceof Error && !error.message.includes(folder),
  );
  await assert.rejects(pictureOf(undefined, 1), /question/);
});

test('a picture that grows while it is read never goes out larger than the most the pane shows', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'demo-pictures-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, 'look.png');
  const asked = question({ files: [{ label: 'look', path, url: null, open: path, gone: false, too_big: false }] });
  for (let turns = 0; turns <= 20; turns++) {
    await writeFile(path, png);
    const read = pictureOf(asked, 0).then(
      sent => sent.length,
      () => 0,
    );
    for (let turn = 0; turn < turns; turn++) await new Promise(resolve => setImmediate(resolve));
    truncateSync(path, 10 * 1024 * 1024 + 1);
    assert.ok((await read) <= 10 * 1024 * 1024, `after ${turns} turns`);
  }
});
