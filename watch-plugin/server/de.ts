import { execFile, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
type Ran = { exit: number; stdout: string; stderr: string };

export function run(
  file: string,
  args: string[],
  cwd?: string,
  env?: NodeJS.ProcessEnv,
  input?: string | ((child: ChildProcess) => void),
) {
  return new Promise<Ran>((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd, env, timeout: 90_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) return resolve({ exit: 0, stdout, stderr });
        if (typeof error.code === 'number') return resolve({ exit: error.code, stdout, stderr });
        reject(error);
      },
    );
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    if (typeof input === 'function') input(child);
    else child.stdin?.end(input);
  });
}

// The daemon evaluates the bundle without its source path. Only the enabled installation owns this command.
async function locate() {
  const cli = process.env.PASEO_CLI || 'paseo';
  const list = await run(cli, ['plugin', 'ls', '--json']);
  if (list.exit) throw Error('list');
  const entries = z
    .array(z.object({ enabled: z.boolean().optional(), path: z.string().optional() }))
    .parse(JSON.parse(list.stdout));
  const matches = new Set<string>();
  let unreadable = false;
  for (const entry of entries) {
    if (entry.enabled === false || !entry.path) continue;
    try {
      const source = await readFile(join(entry.path, 'paseo-plugin.json'), 'utf8');
      if (JSON.parse(source).id === 'watch') matches.add(await realpath(entry.path));
    } catch {
      unreadable = true;
    }
  }
  if (matches.size !== 1) throw Error(!matches.size && unreadable ? 'unsure' : 'copies');
  return join([...matches][0], '..', 'bin', 'de');
}

export class DeTool {
  private path?: Promise<string>;
  async tool() {
    this.path ??= locate();
    const de = await this.path.catch((error: unknown) => {
      this.path = undefined;
      const reason = error instanceof Error ? error.message : '';
      return { why: ['copies', 'unsure'].includes(reason) ? reason : 'list' };
    });
    if (typeof de !== 'string') return de;
    try {
      await access(de, constants.X_OK);
      return { de };
    } catch (error) {
      return { why: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unusable' };
    }
  }
}
