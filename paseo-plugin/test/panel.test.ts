import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';

test('only the workflow editor and its command register and both clean up', async () => {
  const filename = fileURLToPath(new URL('../index.client.tsx', import.meta.url));
  const manifest = JSON.parse(await readFile(new URL('../paseo-plugin.json', import.meta.url), 'utf8'));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  for (const [language, tab, command] of [
    ['zh-TW', '流程編輯器', '開啟流程編輯器'],
    ['en-US', 'Workflow editor', 'Open workflow editor'],
  ]) {
    if (language === 'zh-TW') assert.equal(manifest.name, tab);
    let removed = 0;
    const modules: Record<string, object> = {
      './client/flow.tsx': { FlowPanel: () => null },
    };
    const module = {} as { default: (client: object) => () => void };
    compileFunction(outputText, ['exports', 'require', 'navigator'], { filename })(
      module,
      (name: string) => {
        if (name in modules) return modules[name];
        throw new Error(`Unexpected import ${name}`);
      },
      { language },
    );
    const titles = new Map<string, Parameters<PluginTranslationRuntime['resolve']>[0]>();
    const stop = module.default({
      addWorkspacePanel: (registration: { id: string; title: Parameters<PluginTranslationRuntime['resolve']>[0] }) => {
        titles.set(registration.id, registration.title);
        return () => {
          removed++;
        };
      },
      addCommandCenterItem: ({ id, title }: { id: string; title: string }) => {
        assert.equal(id, 'open-flow');
        assert.equal(title, command);
        return () => {
          removed++;
        };
      },
    });
    assert.deepEqual([...titles.keys()], ['flow']);
    for (const locale of ['en', 'zh-Hant'] as const) {
      const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
      assert.equal(runtime.resolve(titles.get('flow')!), tab);
      runtime.dispose();
    }
    stop();
    assert.equal(removed, 2);
  }
});

test('server code imports no Paseo package a GitHub install leaves out', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = [
    'index.server.ts',
    ...(await readdir(join(root, 'server'))).map(name => join('server', name)),
    ...(await readdir(join(root, 'shared'))).map(name => join('shared', name)),
  ];
  for (const file of files.filter(name => /\.tsx?$/u.test(name))) {
    assert.doesNotMatch(await readFile(join(root, file), 'utf8'), /from ['"]@getpaseo\/client['"]/u, file);
  }
});
