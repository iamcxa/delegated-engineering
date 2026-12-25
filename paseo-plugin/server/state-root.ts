import { readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export const FIXED_STATE = join('.local', 'state', 'delegated-engineering', 'watcher');
export const EXPECTED_PATH = join('~', FIXED_STATE);

export type Source =
  | { kind: 'fixture'; directory: string }
  | { kind: 'fixed'; directory: string }
  | { kind: 'not-found'; expectedPath: string };

export async function resolveSource(fixtureDirectory: string | undefined, home = homedir()): Promise<Source> {
  if (fixtureDirectory) {
    if (
      !isAbsolute(fixtureDirectory) ||
      (await readFile(join(fixtureDirectory, '.watcher-preview'), 'utf8')) !== 'synthetic\n'
    ) {
      throw new Error('Watcher preview requires a synthetic fixture directory');
    }
    return { kind: 'fixture', directory: fixtureDirectory };
  }
  let directory: string;
  try {
    directory = await realpath(join(home, FIXED_STATE));
    if (!(await stat(directory)).isDirectory()) throw new Error('Watcher state path is not a directory');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { kind: 'not-found', expectedPath: EXPECTED_PATH };
  }
  return { kind: 'fixed', directory };
}
