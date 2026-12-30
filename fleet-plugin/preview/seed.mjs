import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

const [root, record] = process.argv.slice(2);
const ws = JSON.parse(await readFile(record, 'utf8')).workspaceId;
if (!ws || !root) throw new Error('Pass the fixture workspace path and its creation record');
const path = await realpath(root);
const suffix = createHash('sha1').update(path).digest('hex').slice(0, 8);
const store = join(process.env.HOME, '.local', 'state', 'paseo-progress', basename(path) + '-' + suffix);
const ts = new Date().toISOString();
const events = [
  { type: 'run.start', title: '試做樣品' },
  { type: 'question.ask', id: 'Q1', title: '樣品要用哪種表面？', question: '請選一種表面。',
    options: [{ letter: 'A', label: '霧面' }, { letter: 'B', label: '亮面' }] },
];
await mkdir(store, { recursive: true });
await writeFile(join(store, 'progress.jsonl'), events.map(event => JSON.stringify({ v: 1, ts, ws, ...event })).join('\n') + '\n');
