import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import contribute from '../index.server.ts';

export const de = join(import.meta.dirname, '../../bin/de');

export function setEnv(t: TestContext, env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
}

export async function fleetTools(t: TestContext, agents: unknown[] = []) {
  const dir = await mkdtemp(join(tmpdir(), 'pane-tools-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cli = join(dir, 'paseo');
  const listing = JSON.stringify([{ path: join(import.meta.dirname, '..'), enabled: true }]);
  await writeFile(
    cli,
    `#!/bin/sh
case "$1" in
plugin) cat "$(dirname "$0")/plugins.json" ;;
*) cat "$(dirname "$0")/agents.json" ;;
esac
`,
    { mode: 0o700 },
  );
  await writeFile(join(dir, 'plugins.json'), listing);
  await writeFile(join(dir, 'agents.json'), JSON.stringify(agents));
  await writeFile(join(dir, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  setEnv(t, { PATH: dir + ':' + process.env.PATH, PASEO_CLI: cli });
}

export function endpoint(roots: string[], see?: (value: unknown) => void) {
  const calls = new Map<unknown, (body: object, ctx: object) => Promise<unknown>>();
  contribute({ handle: (rpc: unknown, fn: never) => calls.set(rpc, fn) } as never);
  return async <T>(
    rpc: { output: { parse(value: unknown): T } },
    body: object = { workspaceId: 'ws0' },
    sessionId?: string,
    visible = roots,
  ) => {
    const list = async () => ({ entries: visible.map((projectRootPath, i) => ({ id: `ws${i}`, projectRootPath })) });
    const result = await calls.get(rpc)!(body, { origin: { sessionId }, paseo: { workspaces: { list } } });
    see?.(result);
    return rpc.output.parse(result);
  };
}
