// With a v5 checkout, record one fingerprint per group from its real commands.
// Normal CI replays the same sequences in memory against those fingerprints.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { operationArgs } from '../src/operations.ts';
import { batch } from '../writer/actions.mjs';
import { legacyCases } from './legacy-cases.mjs';

export async function replay(run) {
  const result = {};
  for (const [group, cases] of legacyCases()) {
    const hash = createHash('sha256');
    let count = 0,
      refused = 0;
    for (const { page, actions } of cases) {
      let text = page;
      for (const [index, edit] of actions.entries()) {
        const path = 'docs/' + edit.workflow + '/README.md';
        const [code, after] = await run(path, text, edit, index === 0);
        hash.update(JSON.stringify([code, after]) + '\n');
        text = after;
        count++;
        if (code === 2) refused++;
      }
    }
    result[group] = { count, refused, bytes: hash.digest('hex') };
  }
  return result;
}

export function core(path, text, edit) {
  try {
    const changed = batch({ pages: { [path]: text }, actions: [edit] }).pages;
    return [0, changed[path] ?? text];
  } catch {
    return [2, text];
  }
}

if (process.argv[2] === '--record') {
  const script = fileURLToPath(new URL('./record-v5.py', import.meta.url));
  const child = spawn('python3', ['-B', script, process.argv[3]], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  try {
    const result = await replay(async (path, text, edit, first) => {
      child.stdin.write(
        JSON.stringify({ path, ...(first ? { initial: text } : {}), args: operationArgs(edit) }) + '\n',
      );
      return JSON.parse((await lines.next()).value);
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    child.stdin.end();
  }
}
