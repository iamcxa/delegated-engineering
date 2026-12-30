import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import * as words from '../client/work/words.ts';
import { readAnswers } from '../shared/answer.ts';
import { readWorkTalks } from '../shared/work-talks.ts';
import { endpoint } from './fleet-harness.ts';
import { at, projectWithBoard } from './work-harness.ts';

test('Watch contributes only the pane and its controls in either language', async () => {
  const manifest = JSON.parse(await readFile(new URL('../paseo-plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual([manifest.id, manifest.name, manifest.requirements.paseo], ['watch', 'Watch', '>=0.19.1']);
  const source = await readFile(new URL('../index.client.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  for (const language of ['zh-TW', 'en-US']) {
    const added: string[] = [];
    const removed: string[] = [];
    const register = (name: string) => {
      added.push(name);
      return () => removed.push(name);
    };
    const modules: Record<string, object> = {
      './client/work/panel.tsx': { WorkPanel: () => null },
      './client/work/words.ts': words,
      './client/work/pill.tsx': { addPill: () => register('pill') },
      './client/work/stopped.ts': { watch: { start: () => register('watching') } },
    };
    const entry = {} as { default: (client: object) => () => void };
    compileFunction(outputText, ['exports', 'require', 'navigator'])(entry, (key: string) => modules[key], {
      language,
    });
    const cleanup = entry.default({
      addWorkspacePanel: ({ id }: { id: string }) => register(id),
      addHeaderButton: ({ id }: { id: string }) => ({ remove: register(`header-${id}`) }),
      paseo: {
        workspaces: {
          list: async () => ({ entries: [{ id: 'shop' }], pageInfo: { hasMore: false } }),
          subscribe: () => register('subscribe'),
        },
      },
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(words.sayIn(language.startsWith('zh'))('panelName'), 'Watch');
    assert.deepEqual(added.sort(), ['header-work', 'pill', 'subscribe', 'watching', 'work']);
    cleanup();
    assert.deepEqual(removed.sort(), added);
  }
});

test('Watch reads the existing answers, talks and numbers from the same pane folder without rewriting them', async t => {
  const { home, root } = await projectWithBoard(t, []);
  const pane = join(home, '.local/state/delegated-engineering/pane');
  await mkdir(pane, { recursive: true });
  const asked = at(1);
  const common = { key: 'oven', asked, choice: null, to: null, at: at(2), due: 0, state: 'sent' };
  const answer = {
    ...common,
    said: 'Darker',
    target: { key: 'oven', asked, id: 'bread', title: 'Which shade?', folder: root, workspace: 'ws0' },
  };
  const press = 'a'.repeat(32);
  const where = { board: 'shop', piece: 'shop#T7', step: null, run: asked };
  const target = {
    key: 'oven',
    asked,
    project: root,
    where,
    agent: 'baker',
    talk: 'bread',
    along: 'Oven',
    drop: '',
    tiedBy: 'captain',
  };
  const talk = { ...common, press, target, said: 'Warm?' };
  const records = [
    ['answers.json', JSON.stringify({ version: 1, given: [answer], drafts: {} })],
    ['work-talks.json', JSON.stringify({ version: 1, given: [talk], drafts: {} })],
    ['talk-numbers.json', JSON.stringify({ version: 1, numbers: { bread: 37 } })],
  ];
  for (const [name, data] of records) await writeFile(join(pane, name), data);
  const call = endpoint([root]);
  assert.equal((await call(readAnswers, {})).given[0].said, 'Darker');
  const [entry] = (await call(readWorkTalks)).rows;
  assert.deepEqual([entry.said, entry.number], ['Warm?', 37]);
  for (const [name, data] of records) assert.equal(await readFile(join(pane, name), 'utf8'), data);
});
