import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
// Whether a process of this computer still runs, also one of another user.
const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

// One at a time, also with another Paseo on this computer. Each puts down a file of its own before it looks for those
// of others, so of two at once at least one sees the other, and leaves the new ones for the next read. The file of one
// that still runs counts however old it is: it may write at any moment.
export function alone<Result>(path: string, then: () => Result): Result | undefined {
  const folder = dirname(path);
  const lock = `${basename(path)}.lock-`;
  const own = `${lock}${process.pid}-${randomUUID()}`;
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(join(folder, own), '');
    const others = readdirSync(folder).filter(file => file.startsWith(lock) && file !== own);
    const [left, busy] = [false, true].map(runs =>
      others.filter(file => isRunning(Number.parseInt(file.slice(lock.length), 10)) === runs),
    );
    for (const file of left) rmSync(join(folder, file), { force: true });
    return busy.length ? undefined : then();
  } finally {
    rmSync(join(folder, own), { force: true });
  }
}
