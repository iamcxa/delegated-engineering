// See docs/adr/0035-bridge-asks-about-a-piece-of-work.md
import { randomBytes } from 'node:crypto';
import { linkSync, lstatSync, mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { z } from 'zod';

export const pressId = () => randomBytes(16).toString('hex');
export const dropFor = (press: string) => join(tmpdir(), `de-reply-${press}`);
export const makeDrop = (drop: string) => mkdirSync(drop, { mode: 0o700 });

const reply = z.object({ answer: z.string().regex(/\S/), at: z.iso.datetime({ offset: true }) });
const receipt = reply.extend({ press: z.string(), agent: z.string(), project: z.string() });
type Reply = z.infer<typeof reply>;
type Sent = { press: string; state: string; target: { agent: string; project: string; drop: string } };

function read(path: string) {
  try {
    const info = lstatSync(path);
    if (info.size > 64 * 1024 || !info.isFile() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o600)
      return;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

// The temporary folder and the pane can be on different filesystems.
function publish(folder: string, file: string, answer: Reply) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const draft = `${file}.${pressId()}`;
  writeFileSync(draft, JSON.stringify(answer), { mode: 0o600, flag: 'wx', flush: true });
  try {
    linkSync(draft, file);
  } finally {
    unlinkSync(draft);
  }
}

function removeDrop(drop: string) {
  // A concurrent CLI writer may still have a draft open. Only its own command removes that file.
  try {
    unlinkSync(join(drop, 'answer.json'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  try {
    rmdirSync(drop);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') throw error;
  }
}

function collect(folder: string, { press, state, target: { drop, agent, project } }: Sent) {
  if (!/^[a-f0-9]{32}$/.test(press) || !isAbsolute(drop) || basename(drop) !== `de-reply-${press}`) return;
  const file = join(folder, `${press}.json`);
  const sent = state === 'sent' || state === 'sending';
  let kept = sent ? reply.safeParse(read(file)).data : undefined;
  const info = lstatSync(drop, { throwIfNoEntry: false });
  if (!info?.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700) return kept;
  if (sent && !kept) {
    const found = receipt.safeParse(read(join(drop, 'answer.json'))).data;
    if (!found || found.press !== press || found.agent !== agent || found.project !== project) return;
    kept = reply.parse(found);
    publish(folder, file, kept);
  }
  if (kept || (!sent && state !== 'held')) removeDrop(drop);
  return kept;
}

export function collectReply(pane: string, row: Sent) {
  try {
    return collect(join(pane, 'replies'), row);
  } catch (error) {
    console.error('Could not collect a Watch reply', error);
    return undefined;
  }
}

export function workPrompt(said: string, context: string, de: string, press: string, brief = false) {
  if (!isAbsolute(de) || /[\r\n]/.test(de) || !/^[a-f0-9]{32}$/.test(press)) throw new Error('Invalid reply command');
  const command = `'${de.replaceAll("'", "'\\''")}' fleet reply ${press}`;
  if (brief) return [said, '', context + ' Reply via stdin:', command, 'If unavailable, reply here.'].join('\n');
  return [
    said,
    '',
    context,
    '',
    'Send your answer to Watch on stdin with this command:',
    command,
    'If the command cannot run, answer in this chat as usual.',
  ].join('\n');
}
