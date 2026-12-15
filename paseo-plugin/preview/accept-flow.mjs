import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dependencies = process.env.WATCHER_PREVIEW_DEPS;
assert.ok(dependencies, 'Set WATCHER_PREVIEW_DEPS to a folder containing esbuild, react-native-web, react-dom and playwright-core');
const previewRequire = createRequire(join(resolve(dependencies), 'package.json'));
const { build } = previewRequire('esbuild');
const { chromium } = previewRequire('playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url));
const repository = join(root, '..');
const de = join(repository, 'bin', 'de');
const localRequire = createRequire(import.meta.url);
const folder = await mkdtemp(join(process.env.WATCHER_PREVIEW_TMP || tmpdir(), 'flow-'));
const out = process.env.FLOW_ACCEPT_OUT && resolve(process.env.FLOW_ACCEPT_OUT);
const only = process.env.FLOW_ACCEPT_ONLY?.split(',');
const palettes = {
  light: { surface0: '#f6f6f4', surface1: '#ffffff', surface2: '#f1f1ef', border: '#dcdcd8', foreground: '#18181b', foregroundMuted: '#5c5c63',
    accent: '#1d62d0', accentForeground: '#ffffff', statusSuccess: '#147a3a', statusWarning: '#a8530a', statusDanger: '#c22a2a' },
  dark: { surface0: '#18181b', surface1: '#232327', surface2: '#2a2a2f', border: '#3a3a41', foreground: '#f4f4f5', foregroundMuted: '#a1a1aa',
    accent: '#5b9dff', accentForeground: '#0b0b0d', statusSuccess: '#3ecf8e', statusWarning: '#f5a524', statusDanger: '#ff7b72' },
};
const boards = [['main', 'dark', 1280], ['light', 'light', 1280], ['narrow', 'dark', 600]].filter(([name]) => !only || only.includes(name));
const hostShim = `
function rpc(name, input) { return fetch('/rpc', { method: 'POST', body: JSON.stringify({ name, input }) }).then(async r => {
  if (!r.ok) throw Error(await r.text());
  return r.json();
}); }
export const useRpc = (contract) => (input) => rpc(contract.name, input);
`;
// The host draws Lucide icons by name; this stand-in draws the ones the screen uses.
const glyphs = {
  CircleDot: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  OctagonPause: '<path d="M8.3 2.5h7.4l5.8 5.8v7.4l-5.8 5.8H8.3l-5.8-5.8V8.3z"/><path d="M10 9v6M14 9v6"/>',
  ExternalLink: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  Hourglass: '<path d="M6 2h12M6 22h12"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  RotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.7 9.7 0 0 0-6.7 2.7L3 8"/><path d="M3 3v5h5"/>',
  Diamond: '<path d="M7 5h10l5 7-5 7H7l-5-7z"/>',
  Info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  TriangleAlert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>', X: '<path d="M18 6 6 18M6 6l12 12"/>', ChevronDown: '<path d="m6 9 6 6 6-6"/>', Check: '<path d="M20 6 9 17l-5-5"/>',
  CirclePlay: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
  Flag: '<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
  Eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  Layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  BookOpen: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  ArrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  File: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  RefreshCw: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  Puzzle: '<path d="M4 9h4.5a2.5 2.5 0 1 1 5 0H20v11H4z"/>',
};
const uiShim = `
import { createElement } from 'react';
const glyphs = ${JSON.stringify(glyphs)};
export function Icon({ name, size = 16, color = 'currentColor' }) {
  return createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true, 'data-icon': name, style: { flex: 'none', color }, dangerouslySetInnerHTML: { __html: glyphs[name] || '' } });
}
`;
const command = /\bde\s+flow\b|--[a-z]/;
const tool = (cwd, ...args) => spawnSync(de, args, { cwd, encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } });
const flowTool = (cwd, ...args) => { const done = tool(cwd, 'flow', ...args); assert.equal(done.status, 0, `${args.join(' ')}: ${done.stderr}`); };

// A scratch copy of this repository's own workflow pages and settings file; with no settings file, one that turns on the extensions each page names.
async function realPages(project) {
  await mkdir(join(project, 'docs'), { recursive: true });
  const on = [];
  for (const name of await readdir(join(repository, 'docs'))) {
    const page = await readFile(join(repository, 'docs', name, 'README.md'), 'utf8').catch(() => undefined);
    if (!page || !/^stages:/m.test(page)) continue;
    await mkdir(join(project, 'docs', name));
    await writeFile(join(project, 'docs', name, 'README.md'), page);
    const listed = /^extensions: (\[.*\])$/m.exec(page);
    if (listed) on.push(`  ${name}: ${listed[1]}`);
  }
  const settings = await readFile(join(repository, '.delegated-engineering.yaml'), 'utf8').catch(() => `state: .spacedock-state\nextensions:\n${on.join('\n')}\n`);
  await writeFile(join(project, '.delegated-engineering.yaml'), settings);
}

let browser;
try {
  const cli = join(folder, 'paseo-stand-in');
  await writeFile(cli, `#!/bin/sh\ncat <<'LIST'\n${JSON.stringify([{ id: 'demo', path: root }])}\nLIST\n`);
  await chmod(cli, 0o755);
  process.env.PASEO_CLI = cli;
  let project = '';
  let workspace = '';
  const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: workspace, projectRootPath: project }], pageInfo: { hasMore: false } }) } } };
  const server = await build({ absWorkingDir: root, entryPoints: ['index.server.ts'], platform: 'node',
    target: 'node20', format: 'cjs', external: ['@getpaseo/plugin', 'zod'], bundle: true, write: false });
  const handlers = new Map();
  const factory = (0, eval)(`(function(require) { const module = { exports: {} }; const exports = module.exports;
    ${server.outputFiles[0].text}\nreturn module.exports; })`);
  factory(localRequire).default({ handle: (contract, run) => handlers.set(contract.name, { contract, run }) });
  const calls = [];
  const invoke = async ({ name, input }) => {
    const { contract, run } = handlers.get(name);
    // The walk is about the pages: the runs are answered here, so no watcher folder or agent list is read.
    if (name === 'flow.runs') return contract.output.parse({ state: 'shown', watched: true, limit: 30, runs: [], unread: 0 });
    if (name !== 'flow.read') calls.push(name === 'flow.save' ? `save ${input.changes.length}` : name);
    return contract.output.parse(await run(contract.input.parse(input), context));
  };
  const client = await build({ absWorkingDir: root, stdin: { resolveDir: root, loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { FlowPanel } from './client/flow';
    const palettes = ${JSON.stringify(palettes)};
    createRoot(document.getElementById('app')).render(
      <FlowPanel theme={{ colors: palettes[new URLSearchParams(location.search).get('theme')] }}
        workspaceId={new URLSearchParams(location.search).get('workspace')} layout={{ compact: false }} />);
  ` }, bundle: true, jsx: 'automatic', platform: 'browser', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  alias: { 'react-native': previewRequire.resolve('react-native-web'), react: join(root, 'node_modules/react'),
    'react-dom': join(resolve(dependencies), 'node_modules/react-dom') },
  plugins: [{ name: 'preview-host', setup(plugin) {
    plugin.onResolve({ filter: /^@getpaseo\/plugin\/client(\/ui)?$/ }, found => ({ path: found.path.endsWith('/ui') ? 'ui' : 'host', namespace: 'preview' }));
    plugin.onLoad({ filter: /.*/, namespace: 'preview' }, found => ({ contents: found.path === 'ui' ? uiShim : hostShim, loader: 'js', resolveDir: root }));
  } }] });
  browser = await chromium.launch({ headless: true, executablePath: process.env.WATCHER_CHROME_BIN });
  const url = 'http://flow-preview.test';

  for (const [board, theme, width] of boards) {
    const narrow = width < 760;
    const shots = out && join(out, board);
    if (shots) await mkdir(shots, { recursive: true });
    const open = async (name, prepare) => {
      workspace = `${board}-${name}`;
      project = join(folder, workspace, 'delegated-engineering');
      await mkdir(project, { recursive: true });
      await prepare?.(project);
      calls.length = 0;
      const page = await browser.newPage({ viewport: { width, height: 820 }, deviceScaleFactor: 2 });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(15_000);
      await page.route(url + '/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/client.js') return route.fulfill({ contentType: 'text/javascript', body: client.outputFiles[0].text });
        if (path === '/rpc') {
          const call = route.request().postDataJSON();
          try { return await route.fulfill({ json: await invoke(call) }); }
          catch (error) { return route.fulfill({ status: 500, body: error.message }); }
        }
        return route.fulfill({ contentType: 'text/html', body:
          `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><style>body{margin:0;background:${palettes[theme].surface0}}#app{display:flex;height:100dvh}</style><div id="app"></div><script defer src="/client.js"></script></html>` });
      });
      const node = id => page.getByTestId(id);
      const shot = async state => {
        await page.mouse.move(0, 0);
        const read = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('input')].map(input => input.placeholder + ' ' + input.value).join(' '));
        assert.doesNotMatch(read, command, `${state} shows a command`);
        if (shots) await page.screenshot({ path: join(shots, `${state}.build.png`) });
      };
      const start = async () => { await page.goto(`${url}/?theme=${theme}&workspace=${workspace}`); await node('flow-top').waitFor(); };
      const flow = async name => {
        if (narrow) { await node('flow-menu-button').click(); await node('flow-menu').waitFor(); }
        await node(`rail-${name}`).click();
        await node(name === 'overview' ? 'overview' : 'flow-title').waitFor();
      };
      const fill = async (id, value) => { await node(id).fill(value); await node(id).press('Enter'); };
      const pick = async (menu, value) => { await node(`${menu}-open`).click(); await node(`${menu}-opt-${value}`).click(); };
      const closeSheet = async () => { await node('sheet-close').click(); await node('sheet').waitFor({ state: 'detached' }); };
      const done = async () => { assert.equal(errors.length, 0, errors.join('\n')); await page.close(); };
      return { page, node, shot, start, flow, fill, pick, closeSheet, done };
    };

    {
      const { node, shot, start, closeSheet, done } = await open('dev-arc', realPages);
      await start();
      await node('node-decide').waitFor();
      await node('node-land').waitFor();
      await node('method-build-wave').waitFor();
      assert.equal(await node('node-decide').innerText().then(text => text.includes('你決定')), true);
      await shot('dev-arc-01-dev-at-rest');
      await node('node-decide').click();
      await node('sheet').waitFor();
      await shot('dev-arc-02-decide-sheet');
      await closeSheet();
      await done();
    }

    {
      const { node, shot, start, flow, fill, pick, closeSheet, done } = await open('real', realPages);
      await start();
      await node('node-verify').waitFor();
      assert.equal(await node('flow-title').innerText(), '開發');
      await shot('01-dev-at-rest');
      await node('node-verify').click();
      await node('sheet').waitFor();
      await shot('02-step-sheet');
      await closeSheet();
      await node('node-build').click();
      await node('ext-build-roborev').waitFor();
      await shot('03-step-sheet-build-skills-and-extension');
      await closeSheet();
      await node('start-pill').click();
      await node('sec-on').waitFor();
      await shot('04-flow-sheet');
      await closeSheet();
      await node('trouble-toggle').click();
      await node('trouble-verify').waitFor();
      await shot('05-trouble');
      await node('trouble-toggle').click();
      await flow('overview');
      await shot('06-overview');
      for (const [name, state] of [['plan', '07-plan'], ['review', '08-review'], ['learn', '09-learn'], ['council', '10-council'], ['docs', '11-docs-warning']]) {
        await flow(name);
        await shot(state);
      }
      if (narrow) { await node('flow-menu-button').click(); await node('flow-menu').waitFor(); await shot('12-flow-menu'); }
      await node('fix-docs').click();
      await node('uncapped').waitFor();
      await shot('13-docs-fix-sheet');
      await closeSheet();

      await flow('dev');
      await node('node-build').click();
      await node('skill-add-open').click();
      await node('skill-list').waitFor();
      await shot('14-skill-list-open');
      await node('skill-opt-delegated-engineering:read-adr').click();
      await closeSheet();
      await node('ins-build').click();
      await node('insert-menu').waitFor();
      await node('pop-name').fill('you-try');
      await shot('15-insert-menu');
      await node('pop-gate').click();
      await node('sheet-title').waitFor();
      await fill('in-description', '你親手用一遍');
      await pick('fail-to', 'build');
      await shot('16-new-gate-step-no-cap');
      await closeSheet();
      await node('ins-you-try').click();
      await node('pop-name').fill('split-prs');
      await node('pop-step').click();
      await fill('in-description', '把整條改動切成合規的 PR');
      await closeSheet();
      await node('node-verify').click();
      await pick('rounds', '3');
      await shot('17-sheet-with-draft');
      await closeSheet();
      await shot('18-draft-bar');
      await node('draft-expand').click();
      await node('draft-lines').waitFor();
      await shot('19-draft-expanded');
      assert.deepEqual(calls, [], 'a draft change reached the server before the save');
      await node('draft-save').click();
      await node('saved-lines').waitFor();
      await shot('20-saved');
      assert.deepEqual(calls, ['save 8']);
      const other = join(folder, `${board}-by-hand`);
      await realPages(other);
      for (const args of [['set', 'dev', 'build', '--skill', 'wave', '--skill', 'delegated-engineering:build', '--skill', 'delegated-engineering:number-guards=the task adds a migration or an ADR', '--skill', 'delegated-engineering:read-adr'],
        ['stage', 'add', 'dev', 'you-try', '--after', 'build'], ['set', 'dev', 'you-try', '--gate'], ['set', 'dev', 'you-try', '--description', '你親手用一遍'],
        ['loop', 'dev', 'you-try', '--back-to', 'build'], ['stage', 'add', 'dev', 'split-prs', '--after', 'you-try'], ['set', 'dev', 'split-prs', '--description', '把整條改動切成合規的 PR'],
        ['loop', 'dev', 'verify', '--rounds', '3']]) flowTool(other, ...args);
      assert.deepEqual(await readFile(join(project, 'docs/dev/README.md')), await readFile(join(other, 'docs/dev/README.md')), 'the saved page differs from the same commands run by hand');
      await node('saved-ok').click();
      await node('node-you-try').click();
      await shot('21-raw-named-step');
      await closeSheet();

      await node('node-learn').click();
      await node('ask-yes').click();
      await closeSheet();
      await writeFile(join(project, 'docs/dev/README.md'), (await readFile(join(project, 'docs/dev/README.md'), 'utf8')) + '\nA line someone else added.\n');
      await node('draft-save').click();
      await node('draft-reload').waitFor();
      await shot('22-stale-draft');
      await node('draft-reload').click();
      await node('draft-save').waitFor();
      await chmod(join(project, 'docs/dev/README.md'), 0o444);
      await node('draft-save').click();
      await node('save-problem').waitFor();
      await shot('23-save-failed');
      await chmod(join(project, 'docs/dev/README.md'), 0o644);
      await node('draft-save').click();
      await node('saved-lines').waitFor();
      assert.match(await readFile(join(project, 'docs/dev/README.md'), 'utf8'), /- name: learn\n(?: {6}.*\n)* {6}gate: true\n/);

      await writeFile(join(project, 'docs/review/README.md'), (await readFile(join(project, 'docs/review/README.md'), 'utf8')).replace('  states:\n', '  states:\n   broken\n'));
      await start();
      if (narrow) await node('flow-menu-button').click();
      await node('rail-review').click();
      await node('unreadable-banner').waitFor();
      await shot('24-unreadable-page');
      await done();
      console.log(`PASS ${board}: this repository's pages drawn, one save of eight changes equals the same commands by hand, stale, refused and unreadable shown`);
    }

    {
      const { node, shot, start, done } = await open('empty');
      await start();
      await node('empty-state').waitFor();
      await shot('25-empty-project');
      await node('empty-new').click();
      await node('add-flow-name').fill('Bad Name');
      await node('add-flow-name').press('Enter');
      assert.notEqual(await node('add-flow-error').innerText(), '');
      await node('add-flow-name').fill('release');
      await shot('26-new-flow-form');
      await node('add-flow-make').click();
      await node('flow-new').waitFor();
      await node('ins-start').click();
      await node('pop-name').fill('check');
      await node('pop-step').click();
      await node('sheet-close').click();
      await shot('27-new-flow-first-minutes');
      await node('draft-save').click();
      await node('saved-lines').waitFor();
      const other = join(folder, `${board}-empty-by-hand`);
      await mkdir(other, { recursive: true });
      flowTool(other, 'add', 'release');
      flowTool(other, 'stage', 'add', 'release', 'check', '--after', 'start');
      assert.deepEqual(await readFile(join(project, 'docs/release/README.md')), await readFile(join(other, 'docs/release/README.md')));
      await shot('28-new-flow-saved');
      await done();
      console.log(`PASS ${board}: an empty project gets its first flow and one step, and the page equals the same commands by hand`);
    }
  }
} finally {
  await browser?.close();
  await rm(folder, { force: true, recursive: true });
}
