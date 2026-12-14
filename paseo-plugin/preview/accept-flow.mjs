import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
const de = join(root, '..', 'bin', 'de');
const localRequire = createRequire(import.meta.url);
const folder = await mkdtemp(join(process.env.WATCHER_PREVIEW_TMP || tmpdir(), 'flow-'));
const out = process.env.FLOW_ACCEPT_OUT && resolve(process.env.FLOW_ACCEPT_OUT);
const palettes = {
  light: { surface0: '#ffffff', surface1: '#fafafa', surface2: '#f0f0f0', border: '#bbbbbb', foreground: '#222222', foregroundMuted: '#5f5f5f',
    accent: '#3b6fd6', accentForeground: '#ffffff', statusSuccess: '#2e7d4f', statusWarning: '#b25e00', statusDanger: '#c0392b' },
  dark: { surface0: '#1c1c1c', surface1: '#232323', surface2: '#2c2c2c', border: '#3a3a3a', foreground: '#e8e8e8', foregroundMuted: '#9a9a9a',
    accent: '#7aa2f7', accentForeground: '#1c1c1c', statusSuccess: '#4caf7a', statusWarning: '#d9a441', statusDanger: '#e06c75' },
};
const shim = `
function rpc(name, input) { return fetch('/rpc', { method: 'POST', body: JSON.stringify({ name, input }) }).then(async r => {
  if (!r.ok) throw Error(await r.text());
  return r.json();
}); }
export const useRpc = (contract) => (input) => rpc(contract.name, input);
`;
const command = /\bde\s+flow\b|--[a-z]/;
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
    plugin.onResolve({ filter: /^@getpaseo\/plugin\/client$/ }, () => ({ path: 'host', namespace: 'preview' }));
    plugin.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({ contents: shim }));
  } }] });
  browser = await chromium.launch({ headless: true, executablePath: process.env.WATCHER_CHROME_BIN });
  const url = 'http://flow-preview.test';
  if (out) await mkdir(out, { recursive: true });
  const width = Number(process.env.FLOW_ACCEPT_WIDTH || 1120);
  const tool = (cwd, ...args) => spawnSync(de, args, { cwd, encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } });

  for (const theme of ['light', 'dark']) {
    const open = async name => {
      workspace = `${theme}-${name}`;
      project = join(folder, workspace, 'my-project');
      await mkdir(project, { recursive: true });
      calls.length = 0;
      const page = await browser.newPage({ viewport: { width, height: 864 } });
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
      let step = 0;
      const shot = async state => {
        step += 1;
        const read = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('input')].map(input => input.placeholder + ' ' + input.value).join(' '));
        assert.doesNotMatch(read, command, `${state} shows a command`);
        if (out) await page.screenshot({ path: join(out, `${theme}-${name}-${String(step).padStart(2, '0')}-${state}.png`) });
      };
      const start = () => page.goto(`${url}/?theme=${theme}&workspace=${workspace}`);
      return { page, node, shot, errors, start, steps: () => step };
    };

    {
      const { page, node, shot, errors, start, steps } = await open('empty');
      await start();
      await node('flow-empty').waitFor();
      assert.equal(await node('flow-add').count(), 0);
      await shot('empty-project');
      await node('flow-add-first').click();
      await node('flow-dialog-name').waitFor();
      await shot('name-the-first-workflow');
      await node('flow-dialog-name').fill('Bad Name');
      await node('flow-dialog-name').press('Enter');
      assert.notEqual(await node('flow-dialog-error').innerText(), '');
      await node('flow-dialog-name').fill('release');
      await node('flow-dialog-name').press('Enter');
      await node('flow-lane-release').waitFor();
      assert.equal(await node('flow-bar-count').innerText(), '1');
      await node('flow-slot-release').click();
      await node('flow-dialog-name').fill('check');
      await node('flow-dialog-ok').click();
      await node('flow-stage-release-check').waitFor();
      await node('flow-ret-open').click();
      await node('flow-ret-opt-start').click();
      await node('flow-arc-release-check').waitFor();
      await shot('return-line-not-answered');
      await node('flow-rounds').fill('2');
      await node('flow-rounds').press('Enter');
      await node('flow-limit-open').click();
      await node('flow-limit-opt-ask').click();
      await node('flow-tell').fill('把沒過的檢查修好再送回來');
      await node('flow-tell').press('Enter');
      assert.equal(await node('flow-bar-count').innerText(), '6');
      await node('flow-bar-undo').click();
      assert.equal(await node('flow-bar-count').innerText(), '5');
      assert.equal(await node('flow-tell').inputValue(), '');
      await node('flow-panel-close').click();
      await node('flow-bar-list').click();
      await node('flow-sheet').waitFor();
      await shot('list-of-unsaved-changes');
      assert.deepEqual(calls, [], 'a draft change reached the server before the save');
      await node('flow-bar-save').click();
      await shot('before-saving');
      await node('flow-sheet-save').click();
      await node('flow-toast').waitFor();
      await node('flow-bar-count').waitFor({ state: 'detached' });
      await shot('saved');
      assert.deepEqual(calls, ['save 5']);
      const other = join(folder, `${theme}-by-hand`);
      await mkdir(other, { recursive: true });
      for (const args of [['add', 'release'], ['stage', 'add', 'release', 'check'], ['loop', 'release', 'check', '--back-to', 'start'], ['loop', 'release', 'check', '--rounds', '2'], ['loop', 'release', 'check', '--on-limit', 'ask']]) {
        assert.equal(tool(other, 'flow', ...args).status, 0);
      }
      assert.deepEqual(await readFile(join(project, 'docs/release/README.md')), await readFile(join(other, 'docs/release/README.md')));
      assert.equal(errors.length, 0, errors.join('\n'));
      await page.close();
      console.log(`PASS ${theme} empty project: ${steps()} states, five unsaved changes after one undo, one save call, the page equals the same commands run by hand`);
    }

    {
      const { page, node, shot, errors, start, steps } = await open('five');
      await writeFile(join(project, '.delegated-engineering.yaml'), 'state: .spacedock-state\n');
      assert.equal(tool(project, 'pages', 'write', project).status, 0);
      await start();
      await node('flow-lane-dev').waitFor();
      assert.equal(await page.locator('[data-testid^="flow-lane-head-"]').count(), 5);
      await shot('five-workflows');
      const mini = await node('flow-mini').evaluate(element => getComputedStyle(element).backgroundColor);
      assert.equal(mini, await node('flow-screen').evaluate(element => getComputedStyle(element).backgroundColor), 'the minimap is not opaque');
      const chip = await node('flow-in-council').boundingBox(), toggle = await node('flow-toggle-council').boundingBox();
      assert.ok(chip.y + chip.height <= toggle.y, 'the collapse control covers the input line');
      await node('flow-zoom-fit').click();
      await shot('fit-to-size');
      await node('flow-zoom-in').click();
      await node('flow-zoom-in').click();
      await node('flow-stage-dev-verify').click();
      await node('flow-panel').waitFor();
      await shot('stage-settings');
      await node('flow-panel-expand').click();
      await node('flow-full').waitFor();
      await shot('stage-full-view');
      await node('flow-full-close').click();
      await node('flow-problem-dev-verify').click();
      await node('flow-arc-label-dev-verify').waitFor();
      assert.equal(await node('flow-exit-fail').getAttribute('aria-current'), 'true');
      await shot('return-line-settings');
      await node('flow-port-dev-review').click();
      await node('flow-exit-chip-dev-review').waitFor();
      await shot('hand-off-picked');
      await node('flow-panel-close').click();
      await node('flow-zoom-fit').click();
      await node('flow-toggle-council').click();
      await node('flow-toggle-plan').click();
      await shot('two-workflows-closed');
      await node('flow-legend-open').click();
      await node('flow-legend').waitFor();
      await shot('line-styles');
      await node('flow-legend-open').click();
      const before = await node('flow-stage-dev-build').boundingBox();
      await page.mouse.move(900, 600);
      await page.mouse.down();
      await page.mouse.move(820, 545, { steps: 4 });
      await page.mouse.up();
      const after = await node('flow-stage-dev-build').boundingBox();
      assert.deepEqual([Math.round(after.x - before.x), Math.round(after.y - before.y)], [-80, -55], 'a drag of the canvas did not move it by the same amount');
      for (let i = 0; i < 4; i += 1) await node('flow-zoom-out').click();
      await shot('zoomed-out');
      assert.deepEqual(calls, []);
      assert.equal(errors.length, 0, errors.join('\n'));
      await page.close();
      console.log(`PASS ${theme} five shipped pages: ${steps()} states, five lanes, canvas dragged by 80 and 55, an opaque minimap, no command text, nothing written`);
    }
  }
} finally {
  await browser?.close();
  await rm(folder, { recursive: true, force: true });
}
