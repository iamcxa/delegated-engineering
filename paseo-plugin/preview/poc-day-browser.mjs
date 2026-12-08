import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import contribute from '../index.server.ts';
import { seedBounded } from './bounded-fixture.mjs';
import { seedDays } from './day-fixture.mjs';
import { seedScheduleFixtures } from './schedule-fixtures.mjs';

const root = resolve(process.argv[2]);
assert.equal(basename(root), 'browser-preview');
assert(root.startsWith(resolve(process.env.HOME, '..') + '/'), 'Use the sibling directory of the synthetic HOME');
const modules = createRequire(join(root, 'package.json'));
const { build } = modules('esbuild');
const nodeModules = name => join(root, 'node_modules', name);
const source = join(root, 'fixtures');
const home = join(root, 'paseo-home');
await mkdir(home, { recursive: true });
await seedBounded(source);
await seedDays(source);
const to = new Date(Date.now() - 60 * 60_000);
await writeFile(join(source, 'gap.json'), JSON.stringify({
  from: new Date(to.getTime() - 19 * 60_000).toISOString(), to: to.toISOString(), minutes: 19,
}));
await seedScheduleFixtures(home);
process.env.WATCHER_PREVIEW_FIXTURES = source;
process.env.PASEO_HOME = home;
const handlers = new Map();
contribute({ handle(contract, handler) { handlers.set(contract.name, { contract, handler }); } });

const shim = join(root, 'preview-plugin-context.mjs');
await writeFile(shim, `
import { useCallback } from 'react';
const hosts = [{ serverId: 'synthetic', label: 'Synthetic host', status: 'online' }];
export const defineTranslations = definition => definition;
export const useTranslation = definition => ({ locale: 'zh-Hant', t: (key, values = {}) =>
  (definition.resources['zh-Hant']?.[key] ?? definition.resources.en?.[key] ?? key)
    .replace(/{{(\\w+)}}/g, (_, name) => String(values[name] ?? '')) });
export const useHosts = () => hosts;
export const useAgents = () => ({ data: [] });
export const getPaseoClient = () => undefined;
export const useRpc = contract => useCallback(async input => {
  const response = await fetch('/rpc/' + contract.name, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error('Synthetic watcher request failed');
  return contract.output.parse(await response.json());
}, [contract]);
`);

const bundled = await build({
  absWorkingDir: process.cwd(), bundle: true, write: false, platform: 'browser',
  format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
  alias: {
    react: nodeModules('react'), 'react-dom': nodeModules('react-dom'),
    'react-native': nodeModules('react-native-web'), '@getpaseo/plugin/client': shim,
  },
  stdin: {
    sourcefile: 'isolated-panel.tsx', resolveDir: process.cwd(), loader: 'tsx',
    contents: `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WatcherPanel } from './client/panel';
const light = {
  surface0: '#ffffff', surface1: '#f5f7fa', border: '#dce1e8', accent: '#2563ab',
  foreground: '#202733', foregroundMuted: '#5a6575', statusSuccess: '#227348', statusWarning: '#966500',
};
const dark = {
  surface0: '#20232a', surface1: '#2b3038', border: '#515761', accent: '#82b8ff',
  foreground: '#f0f2f6', foregroundMuted: '#bdc4cf', statusSuccess: '#83d5a8', statusWarning: '#ffc67d',
};
const NewPanel = () => {
  const [useDark, setDark] = React.useState(matchMedia('(prefers-color-scheme: dark)').matches);
  React.useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return <WatcherPanel layout={{ compact: window.innerWidth < 600 }} theme={{ colors: useDark ? dark : light }}
      host={{ id: 'synthetic', label: 'Synthetic host' }} workspaceId="synthetic" navigation={{ openAgent() {} }} />;
};
createRoot(document.getElementById('app')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <NewPanel />
  </QueryClientProvider>
);
`,
  },
});
const html = '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>Synthetic Watcher panel preview</title><style>html,body{margin:0;height:100%;font-family:system-ui,sans-serif;background:#eef1f5}#app{display:flex;flex-direction:column;width:min(450px, calc(100% - 16px));height:calc(100vh - 32px);margin:16px auto;border:1px solid #dce1e8;overflow:hidden}</style><main id="app"></main><script src="/panel.js"></script></html>';

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); return; }
    if (req.method === 'GET' && req.url === '/panel.js') { res.setHeader('content-type', 'application/javascript'); res.end(bundled.outputFiles[0].contents); return; }
    const target = req.url?.startsWith('/rpc/') && handlers.get(req.url.slice(5));
    if (req.method !== 'POST' || !target) { res.writeHead(404).end(); return; }
    if (req.headers.origin !== 'http://' + req.headers.host) { res.writeHead(403).end(); return; }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) { res.writeHead(413).end(); return; }
    }
    const input = target.contract.input.parse(JSON.parse(body));
    if (target.contract.name === 'watcher.activity-page') {
      if (input.kind === 'older'
          && await readFile(join(source, '.test-older'), 'utf8').catch(() => '') === 'fail\n') {
        await pause(900);
        res.writeHead(503).end();
        return;
      }
    }
    if (target.contract.name === 'watcher.activity-page' && input.kind === 'newest') {
      const delay = JSON.parse(await readFile(join(source, '.test-delay'), 'utf8').catch(() => 'null'));
      if (delay && delay.day === input.day) await pause(delay.ms);
    }
    const output = target.contract.output.parse(await target.handler(input));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(output));
  } catch (err) {
    console.error(err?.message ?? 'Synthetic read failed');
    res.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/';
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
await writeFile(join(root, 'run.json'), JSON.stringify({ url, revision, pid: process.pid, standIn: true }));
console.log(JSON.stringify({ url, revision, pid: process.pid, standIn: true }));
try {
  const args = ['preview/accept-day-filter.mjs', '--base-url=' + url, '--stand-in=' + root, ...process.argv.slice(3)];
  if (process.argv.includes('--serve')) {
    await once(process, 'SIGTERM');
  } else {
    const [exit] = await once(spawn(process.execPath, args, { stdio: 'inherit' }), 'exit');
    process.exitCode = exit ?? 1;
  }
} finally {
  await new Promise(resolveClosed => server.close(resolveClosed));
}
