import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute, { register } from '../index.server.ts';
import { applyEditor, readEditor, readSkills } from '../shared/editor.ts';
import { scratch, toolAt } from './flow-harness.ts';

test('the editor server contribution returns a cleanup function', () => {
  const cleanup = contribute({ handle() {} } as never);
  assert.equal(typeof cleanup, 'function');
  assert.doesNotThrow(() => cleanup());
});

function editor(loadSkills: Parameters<typeof register>[1]) {
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  register(
    { handle: (rpc: unknown, run: never) => handlers.set(rpc, run) } as unknown as PluginServerContext,
    loadSkills,
  );
  return async <T>(rpc: { output: { parse(value: unknown): T } }, list: (cursor?: string) => object, input = {}) => {
    let active = true;
    const workspaces = {
      list: async ({ page }: { page: { cursor?: string } }) => {
        if (!active) throw new Error('workspace lookup after the handler returned');
        return list(page.cursor);
      },
    };
    try {
      return rpc.output.parse(await handlers.get(rpc)!({ workspaceId: 'demo', ...input }, { paseo: { workspaces } }));
    } finally {
      active = false;
    }
  };
}

const emptySkills = async () => ({ complete: true, skills: [], uncertainNames: [] });

for (const action of ['read', 'save']) {
  test(`after cache expiry an editor ${action} looks up the project as its own caller`, async t => {
    const folder = await scratch(t);
    const path = 'docs/demo/README.md';
    await mkdir(join(folder, 'docs/demo'), { recursive: true });
    await writeFile(join(folder, path), 'stages: []\n');
    await toolAt(t, folder, `#!/bin/sh\ncat >/dev/null\necho 'stages: [saved]' > ${path}\n`);
    const call = editor(emptySkills);
    t.mock.timers.enable({ apis: ['Date'] });
    const initial = await call(readEditor, () => ({ entries: [] }));
    assert.equal(initial.availability, 'no-project');
    t.mock.timers.tick(29_999);
    const cached = await call(readEditor, () => assert.fail('cache expired early'));
    assert.deepEqual(cached, initial);
    t.mock.timers.tick(2);
    const list = () => ({ entries: [{ id: 'demo', projectRootPath: folder }] });
    if (action === 'read') {
      assert.equal((await call(readEditor, list)).pages[path], 'stages: []\n');
    } else {
      const result = await call(applyEditor, list, { base: {}, actions: [] });
      assert.equal(result.status, 'saved');
      assert.equal(result.current.pages[path], 'stages: [saved]\n');
    }
  });
}

test('two callers share a complete paginated lookup and the second can finish after the first', async () => {
  let release!: () => void;
  const hold = new Promise<void>(resolve => {
    release = resolve;
  });
  const roots: string[] = [];
  const call = editor(async root => {
    roots.push(root);
    if (roots.length === 2) await hold;
    return emptySkills();
  });
  const pages: (string | undefined)[] = [];
  const first = call(readSkills, cursor => {
    pages.push(cursor);
    return cursor
      ? { entries: [{ id: 'demo', projectRootPath: '/garden' }] }
      : { entries: [], pageInfo: { hasMore: true, nextCursor: 'more' } };
  });
  const second = call(readSkills, () => assert.fail('duplicate lookup'));
  await first;
  release();
  await second;
  assert.deepEqual(pages, [undefined, 'more']);
  assert.deepEqual(roots, ['/garden', '/garden']);
});
