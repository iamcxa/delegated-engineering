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
  let slow = 0;
  let failRead = false;
  const invoke = async ({ name, input }) => {
    const { contract, run } = handlers.get(name);
    if (name === 'flow.read' && failRead) { failRead = false; throw new Error('no reading'); }
    if (name === 'flow.act') {
      calls.push(input.action.kind + (input.action.rounds ? ` ${input.action.rounds}` : ''));
      if (slow) await new Promise(resolve => setTimeout(resolve, slow));
    }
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

  for (const theme of ['light', 'dark']) {
    for (const width of [1280, 900]) {
      workspace = `${theme}-${width}`;
      project = join(folder, workspace, 'my-project');
      await mkdir(project, { recursive: true });
      const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
      git('init', '-b', 'main');
      calls.length = 0;
      const page = await browser.newPage({ viewport: { width, height: 760 } });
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
      await page.goto(`${url}/?theme=${theme}&workspace=${workspace}`);
      const node = id => page.getByTestId(id);
      let step = 0;
      const shot = async state => {
        step += 1;
        const read = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('input')].map(input => input.placeholder + ' ' + input.value).join(' '));
        assert.doesNotMatch(read, command, `${state} shows a command`);
        const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="flow-card-"], [data-testid^="flow-unreadable-"], [data-testid^="flow-new"], [data-testid^="flow-note-"], [data-testid="flow-form"], [data-testid="flow-panel-line"], [data-testid="flow-hint"], [data-testid="flow-tell"]')]
          .filter(element => { const box = element.getBoundingClientRect(); return box.left < 0 || box.right > window.innerWidth || element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight; })
          .map(element => element.dataset.testid));
        assert.deepEqual(cut, [], `${state} is cut at ${width}`);
        assert.equal(await node('flow-hint').isVisible(), true, `${state} has no hint at ${width}`);
        if (out) await page.screenshot({ path: join(out, `${theme}-${width}-${String(step).padStart(2, '0')}-${state}.png`), fullPage: true });
      };
      const focused = () => page.evaluate(() => document.activeElement?.dataset?.testid);
      const written = async () => { await node('flow-note-written').waitFor(); };
      const tool = (...args) => spawnSync(de, ['flow', ...args], { cwd: project, encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } });
      const inFile = key => String(JSON.parse(tool('show', '--json', '--keep-going').stdout).workflows.find(flow => flow.name === 'release').stages.find(stage => stage.name === 'check')[key]);
      const landed = async (key, value) => {
        for (let waited = 0; inFile(key) !== value; waited += 100) {
          assert.ok(waited < 15_000, `${key} in the file did not become ${value}`);
          await page.waitForTimeout(100);
        }
        await node('flow-busy').waitFor({ state: 'detached' });
        await written();
      };
      const enter = async (id, value) => { await node(id).fill(value); await node(id).press('Enter'); };
      const addWorkflow = async name => {
        if (await node('flow-new').count()) await node('flow-new').click();
        await enter('flow-name', name);
        await node(`flow-card-${name}`).waitFor();
      };
      const addStage = async name => {
        await node('flow-slot').click();
        await enter('flow-stage-name', name);
        await node(`flow-stage-${name}`).waitFor();
      };
      const drawLine = async (from, to) => {
        await node(`flow-stage-${from}`).click();
        await node('flow-draw-start').click();
        await node(`flow-stage-${to}`).click();
        await node(`flow-line-label-${from}`).waitFor();
      };

      await node('flow-empty').waitFor();
      assert.equal(await focused(), 'flow-name');
      await shot('empty-project');
      await node('flow-name').fill('release');
      await shot('name-field');
      await node('flow-name').press('Enter');
      await node('flow-card-release').click();
      await node('flow-slot').waitFor();
      await shot('new-workflow-open');
      await node('flow-slot').click();
      await node('flow-stage-name').waitFor();
      await shot('stage-slot-open');
      await enter('flow-stage-name', 'Bad Name');
      await node('flow-stage-error').waitFor();
      assert.equal(await focused(), 'flow-stage-name');
      await shot('stage-name-refused');
      await enter('flow-stage-name', 'check');
      await node('flow-stage-check').waitFor();
      await shot('stages-and-nothing-picked');
      await node('flow-stage-check').click();
      await node('flow-draw-start').waitFor();
      const firstDraw = await node('flow-draw-start').innerText();
      await shot('no-return-line-yet');
      await node('flow-draw-start').click();
      await node('flow-draw').waitFor();
      await shot('choosing-where-it-goes-back');
      await node('flow-stage-start').click();
      await node('flow-line-label-check').waitFor();
      await node('flow-missing').waitFor();
      await shot('return-line-not-complete');
      await node('flow-rounds-more').click();
      await node('flow-rounds-more').click();
      await landed('rounds', '2');
      assert.equal(await node('flow-rounds').inputValue(), '2');
      await node('flow-limit-ask').click();
      await landed('on-limit', 'ask');
      assert.equal(await node('flow-limit-ask').getAttribute('aria-checked'), 'true');
      assert.equal(await node('flow-missing').count(), 0);
      await shot('complete');
      slow = 2500;
      await node('flow-rounds-more').click();
      await page.waitForTimeout(800);
      assert.equal(calls.at(-1), 'rounds 3');
      assert.equal(await node('flow-busy').isVisible(), true);
      assert.equal(await node('flow-rounds-more').getAttribute('aria-disabled'), 'true');
      assert.equal(await node('flow-rounds').isEditable(), false);
      const place = await node('flow-rounds-more').boundingBox();
      await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
      const label = await node('flow-line-label-check').boundingBox();
      await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
      if (out && width === 1280) await page.screenshot({ path: join(out, `${theme}-1280-locked-during-a-write.png`), fullPage: true });
      await node('flow-busy').waitFor({ state: 'detached' });
      slow = 0;
      assert.equal(await node('flow-rounds').inputValue(), '3');
      assert.match(await readFile(join(project, 'docs', 'release', 'README.md'), 'utf8'), /rounds: 3\n/);
      assert.equal(calls.at(-1), 'rounds 3');
      await node('flow-rounds-more').click();
      await landed('rounds', '4');
      assert.equal(await node('flow-rounds').inputValue(), '4');
      await node('flow-rounds-less').click();
      await node('flow-rounds-less').click();
      await landed('rounds', '2');
      assert.equal(await node('flow-rounds').inputValue(), '2');
      await node('flow-rounds-more').click();
      failRead = true;
      await node('flow-stale').waitFor();
      assert.equal(await node('flow-rounds-more').getAttribute('aria-disabled'), 'true');
      assert.match(await readFile(join(project, 'docs', 'release', 'README.md'), 'utf8'), /rounds: 3\n/);
      if (out && theme === 'light' && width === 1280) await page.screenshot({ path: join(out, 'light-1280-not-read-again-after-a-write.png'), fullPage: true });
      await node('flow-reread').click();
      await node('flow-stale').waitFor({ state: 'detached' });
      assert.equal(await node('flow-rounds').inputValue(), '3');
      await node('flow-rounds-less').click();
      await landed('rounds', '2');
      assert.equal(await node('flow-rounds').inputValue(), '2');
      slow = 1500;
      await node('flow-rounds').fill('3');
      const other = await node('flow-limit-close-rejected').boundingBox();
      await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
      await node('flow-busy').waitFor();
      assert.equal(await node('flow-limit-close-rejected').getAttribute('aria-disabled'), 'true');
      await node('flow-busy').waitFor({ state: 'detached' });
      slow = 0;
      assert.equal(calls.at(-1), 'rounds 3');
      assert.equal(await node('flow-limit-close-rejected').getAttribute('aria-checked'), 'false');
      await node('flow-rounds-less').click();
      await landed('rounds', '2');
      assert.equal(await node('flow-rounds').inputValue(), '2');
      git('add', '.');
      git('commit', '-m', 'Record demo page');
      await node('flow-tell').fill('把沒過的檢查修好再送回來');
      await node('flow-tell').press('Enter');
      await landed('tell', '把沒過的檢查修好再送回來');
      await shot('message-written');
      const toldState = await node('flow-tell-state').innerText();
      await node('flow-tell').fill('先把 lint 跟 unit test 沒過的地方修好，再補上 release note 裡缺的 breaking change 說明，然後整包送回 check 重新檢查一次');
      assert.notEqual(await node('flow-tell-state').innerText(), toldState);
      assert.equal(await node('flow-tell-how').count(), 1);
      const tell = await node('flow-tell').evaluate(field => [field.scrollHeight <= field.clientHeight, field.scrollWidth <= field.clientWidth, field.getBoundingClientRect().right <= window.innerWidth]);
      assert.deepEqual(tell, [true, true, true], `a long message is cut in its field at ${width}`);
      if (out && theme === 'light' && width === 1280) await page.screenshot({ path: join(out, 'light-1280-long-message-in-the-field.png'), fullPage: true });
      await node('flow-tell').fill('把沒過的檢查修好再送回來');
      assert.equal(await node('flow-tell-state').innerText(), toldState);
      await node('flow-back').click();
      await node('flow-card-release').click();
      await node('flow-stage-check').click();
      await node('flow-form').waitFor();
      assert.notEqual(await node('flow-draw-start').innerText(), firstDraw);
      await shot('stage-with-a-line-picked');
      const file = join(project, 'docs', 'release', 'README.md');
      const whole = await readFile(file, 'utf8');
      assert.equal(tool('check', 'release').status, 0);
      assert.deepEqual(calls, ['add', 'stage', 'back-to', 'rounds 2', 'on-limit', 'rounds 3', 'rounds 4', 'rounds 2', 'rounds 3', 'rounds 2', 'rounds 3', 'rounds 2', 'tell']);
      const held = await node('flow-rounds-state').innerText();
      await writeFile(file, whole.replace('### `check`', '### `checked`'));
      await enter('flow-rounds', '3');
      await node('flow-note-refused').waitFor();
      assert.equal(await node('flow-rounds').inputValue(), '2');
      assert.notEqual(await node('flow-rounds-state').innerText(), held);
      const toolLine = spawnSync(de, ['flow', 'loop', 'release', 'check', '--rounds', '3'], { cwd: project, encoding: 'utf8' }).stderr.trim();
      assert.equal((await page.evaluate(() => document.body.innerText)).split(toolLine).length, 2, 'the refusal line is on the screen once');
      await shot('a-refusal');
      await writeFile(file, whole);
      await node('flow-back').click();
      for (const name of ['council', 'dev', 'learn', 'plan']) await addWorkflow(name);
      await written();
      await shot('five-workflows');
      await node('flow-new').click();
      await node('flow-name').waitFor();
      assert.equal(await focused(), 'flow-name');
      await shot('new-workflow-among-others');
      await node('flow-new-cancel').click();
      await node('flow-card-dev').click();
      for (const name of ['prepare', 'build', 'test', 'lint', 'verify', 'publish', 'announce']) await addStage(name);
      await drawLine('lint', 'prepare');
      await drawLine('verify', 'prepare');
      const covered = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="flow-line-label-"]')].filter(label => {
        const box = label.getBoundingClientRect();
        return !label.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      }).map(label => label.dataset.testid));
      assert.deepEqual(covered, [], 'a line label lies under something else');
      await shot('nine-stages');
      await writeFile(join(project, 'docs', 'learn', 'README.md'), Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0x0a]));
      await node('flow-back').click();
      await node('flow-unreadable-learn').waitFor();
      assert.equal(await node('flow-card-dev').count(), 1);
      await shot('page-cannot-be-read');
      assert.equal(step, 17);
      assert.equal(errors.length, 0, errors.join('\n'));
      await page.close();
      console.log(`PASS ${theme} ${width}: 17 states walked by clicking, a click during a slowed write met a locked screen, no command text, no card, form or message cut by the window, release passes the check`);
    }
  }
} finally {
  await browser?.close();
  await rm(folder, { recursive: true, force: true });
}
