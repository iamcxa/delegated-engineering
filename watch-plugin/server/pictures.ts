import { open, stat } from 'node:fs/promises';
import type { Question } from '../shared/work.ts';

type Size = { width: number; height: number };
type File = Question['files'][number];
const shown = /\.(png|jpe?g|gif|webp)$/i;
// Larger ones stand as a file: the pane gets a picture in one message.
export const largest = 10 * 1024 * 1024;

const png = (head: Buffer): Size => ({ width: head.readUInt32BE(16), height: head.readUInt32BE(20) });
const gif = (head: Buffer): Size => ({ width: head.readUInt16LE(6), height: head.readUInt16LE(8) });
function webp(head: Buffer): Size | undefined {
  const kind = head.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: head.readUIntLE(24, 3) + 1, height: head.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8 ') return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
  if (kind !== 'VP8L') return undefined;
  const bits = head.readUInt32LE(21);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}
// The size stands in the frame header, after as many other parts as the camera or the editor put before it.
function jpeg(head: Buffer): Size | undefined {
  for (let at = 2; at + 9 <= head.length && head[at] === 0xff; at += 2 + head.readUInt16BE(at + 2)) {
    const part = head[at + 1];
    if (part >= 0xc0 && part <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(part))
      return { width: head.readUInt16BE(at + 7), height: head.readUInt16BE(at + 5) };
  }
  return undefined;
}
// The kind of picture it begins as, by what reads its size; nothing for any other file, whatever its name says.
function kindOf(head: Buffer) {
  const starts = (text: string, at = 0) => head.toString('latin1', at, at + text.length) === text;
  if (starts('\x89PNG\r\n\x1a\n')) return png;
  if (starts('GIF87a') || starts('GIF89a')) return gif;
  if (starts('RIFF') && starts('WEBP', 8)) return webp;
  return starts('\xff\xd8') ? jpeg : undefined;
}
export function sizeIn(head: Buffer): Size | undefined {
  try {
    const size = kindOf(head)?.(head);
    return size?.width && size.height ? size : undefined;
  } catch {
    return undefined;
  }
}

// Its first bytes, and never more than that, also while it grows.
async function firstOf(path: string, most: number) {
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.allocUnsafe(most);
    let length = 0;
    for (let more = 1; more; length += more) more = (await file.read(buffer, length, most - length, length)).bytesRead;
    return buffer.subarray(0, length);
  } finally {
    await file.close();
  }
}

const known = new Map<string, { mark: string; size?: Size }>();
async function measured(file: File): Promise<File> {
  const path = file.open;
  if (!path || !shown.test(path)) return file;
  try {
    const { mtimeMs, size: bytes } = await stat(path);
    const mark = `${mtimeMs} ${bytes}`;
    let found = known.get(path);
    if (found?.mark !== mark) {
      const head = await firstOf(path, 256 * 1024);
      // One whose size cannot be read cannot be shown either; the pane finds that out and says so.
      found = { mark, size: kindOf(head) && (sizeIn(head) ?? { width: 4, height: 3 }) };
      known.set(path, found);
    }
    return found.size ? { ...file, picture: found.size, too_big: bytes > largest } : file;
  } catch {
    return file;
  }
}

// The questions with the size of every picture they attach, so that its place is there before the picture is.
export const withPictures = (rows: Question[]) =>
  Promise.all(rows.map(async row => ({ ...row, files: await Promise.all(row.files.map(measured)) })));

// Only a picture that a question attaches, and only one the pane shows. The bytes that go out are judged themselves: the
// file may have changed since it was measured.
export async function pictureOf(question: Question | undefined, index: number) {
  const file = question?.files[index];
  const { open: path, picture, too_big } = file ? await measured(file) : ({} as Partial<File>);
  const bytes = path && picture && !too_big ? await firstOf(path, largest + 1).catch(() => undefined) : undefined;
  if (!bytes || bytes.length > largest || !kindOf(bytes)) throw new Error('No such picture on this question');
  return new Uint8Array(bytes);
}
