// A running copy of the plugin panel with the same server handlers as Paseo.
// The only project registered with this preview is a new scratch directory.
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { register } from '../index.server.ts';
import { skillCatalog } from '../server/skill-catalog.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const deps = createRequire(join(resolve(process.env.WATCHER_PREVIEW_DEPS), 'package.json'));
const scratch = await mkdtemp(join(tmpdir(), 'paseo-editor-'));
const source = join(root, '..', 'docs');
for (const name of process.env.PREVIEW_EMPTY === '1' ? [] : await readdir(source)) {
  const text = await readFile(join(source, name, 'README.md'), 'utf8').catch(() => null);
  if (!text || !/^stages:/m.test(text)) continue;
  await mkdir(join(scratch, 'docs', name), { recursive: true });
  await writeFile(join(scratch, 'docs', name, 'README.md'), text);
}
const cli = join(scratch, 'paseo');
await writeFile(cli, `#!/bin/sh\ncat <<'CATALOG'\n${JSON.stringify([{ path: root }])}\nCATALOG\n`, { mode: 0o700 });
process.env.PASEO_CLI = cli;
const handlers = new Map();
const synthetic = process.env.FLOW_SYNTHETIC_SKILLS === '1';
const fixtures = { home: join(scratch, 'test-home'), config: join(scratch, 'test-config') };
if (synthetic) {
  await mkdir(join(fixtures.config, 'plugins'), { recursive: true });
  await writeFile(join(fixtures.config, 'plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: {} }));
  for (const [dir, name, description] of [
    [join(scratch, '.agents/skills'), 'sample-project', 'Inspect a synthetic specimen.'],
    [join(fixtures.home, '.agents/skills'), 'sample-personal', 'Inspect an example locally.'],
  ]) {
    await mkdir(join(dir, name), { recursive: true });
    await writeFile(
      join(dir, name, 'SKILL.md'),
      ['---', 'name: ' + name, 'description: ' + description, '---', 'Demo instructions.'].join('\n'),
    );
  }
}
register({ handle: (contract, run) => handlers.set(contract.name, { contract, run }) }, project =>
  skillCatalog(project, synthetic ? fixtures : undefined),
);
const context = {
  paseo: { workspaces: { list: async () => ({ entries: [{ id: 'preview', projectRootPath: scratch }] }) } },
};
const key = randomUUID();
const client = await deps('esbuild').build({
  absWorkingDir: root,
  stdin: {
    resolveDir: root,
    loader: 'tsx',
    contents: `
import {createRoot} from 'react-dom/client';import {FlowPanel} from './client/flow.tsx';
createRoot(document.querySelector('main')).render(<FlowPanel workspaceId="preview"/>);`,
  },
  bundle: true,
  platform: 'browser',
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: {
    react: deps.resolve('react/package.json').replace('/package.json', ''),
    'react-dom': deps.resolve('react-dom/package.json').replace('/package.json', ''),
  },
  plugins: [
    {
      name: 'preview-rpc',
      setup(build) {
        build.onResolve({ filter: /^@getpaseo\/plugin\/client$/ }, () => ({ path: 'rpc', namespace: 'preview' }));
        build.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({
          contents: `export const useRpc=contract=>async input=>{const response=await fetch('/rpc',{method:'POST',headers:{'x-preview':${JSON.stringify(key)}},body:JSON.stringify({name:contract.name,input})});if(!response.ok)throw Error(await response.text());return response.json()}`,
        }));
      },
    },
  ],
});
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:' + server.address().port) {
      res.writeHead(403).end();
      return;
    }
    if (req.url === '/client.js') {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.end(client.outputFiles[0].text);
      return;
    }
    if (req.url === '/rpc' && req.method === 'POST' && req.headers['x-preview'] === key) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { name, input } = JSON.parse(Buffer.concat(chunks)),
        { contract, run } = handlers.get(name);
      if (!['bridge.cards', 'flow.editor.read', 'flow.editor.apply', 'flow.editor.skills'].includes(name))
        throw Error('Unknown preview operation');
      const output = contract.output.parse(await run(contract.input.parse(input), context));
      res.end(JSON.stringify(output));
      return;
    }
    if (req.url !== '/') {
      res.writeHead(404).end();
      return;
    }
    res.end(
      '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}main{height:100dvh;display:flex}</style><main></main><script src="/client.js"></script>',
    );
  } catch (error) {
    res.writeHead(400).end(error.message);
  }
});
server.listen(Number(process.env.PREVIEW_PORT ?? 0), '127.0.0.1', () =>
  console.log(JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port, scratch })),
);
