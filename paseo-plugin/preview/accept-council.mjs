import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { previousDay, seedCouncilDemo, seedTimelineLoad } from './council-fixture.ts';

process.env.TZ = 'Asia/Singapore';
const dependencies = process.env.WATCHER_PREVIEW_DEPS;
assert.ok(dependencies, 'Set WATCHER_PREVIEW_DEPS to a folder containing esbuild, react-native-web, react-dom and playwright-core');
const previewRequire = createRequire(join(resolve(dependencies), 'package.json'));
const { build } = previewRequire('esbuild');
const { chromium } = previewRequire('playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url));
const localRequire = createRequire(import.meta.url);
const folder = await mkdtemp(join(process.env.WATCHER_PREVIEW_TMP || tmpdir(), 'council-'));
const start = Date.now();
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(start);
const format = (args) => args[0].replace(/{{(\w+)}}/g, (_, key) => String(args[1]?.[key] ?? ''));
const shim = `
const interpolate = ${format.toString()};
export const defineTranslations = (def) => def;
export const useTranslation = (def) => ({ locale: 'zh-Hant', t: (...args) => interpolate([def.resources['zh-Hant'][args[0]] ?? args[0], args[1]]) });
const hosts = [{ serverId: 'demo', label: 'Demo', status: 'online' }];
export const useHosts = () => hosts;
export const useAgents = () => ({ data: [] });
export const getPaseoClient = () => ({ workspaces: { list: () => rpc('demo.workspaces', {}) } });
function rpc(name, input) { return fetch('/rpc', { method: 'POST', body: JSON.stringify({ name, input }) }).then(async r => {
  if (!r.ok) throw Error(await r.text());
  return r.json();
}); }
export const useRpc = (contract) => (input) => rpc(contract.name, input);
`;
const palette = {
  foreground: '#e8e8e8', foregroundMuted: '#9a9a9a', border: '#3a3a3a', accent: '#7aa2f7',
  surface0: '#1c1c1c', surface1: '#272727', statusSuccess: '#4caf7a', statusWarning: '#d9a441',
};
let browser;
try {
  const { local, other, retry, cache, logs } = await seedCouncilDemo(folder, day);
  const entries = [
    { id: 'one', projectId: 'project-a', projectRootPath: local, name: 'Demo one' },
    { id: 'two', projectId: 'project-b', projectRootPath: other, name: 'Demo two' },
    { id: 'copy', projectId: 'project-a', projectRootPath: local, name: 'Demo copy' },
  ];
  const context = { paseo: {
    workspaces: { list: async () => ({ entries, pageInfo: { hasMore: false } }) },
    agents: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }) },
  } };
  await writeFile(join(folder, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(folder, 'alerts.log'), `${day}T02:35:00Z ACK synthetic journal row\n`);
  process.env.WATCHER_PREVIEW_FIXTURES = folder;
  const server = await build({ absWorkingDir: root, entryPoints: ['index.server.ts'], platform: 'node',
    target: 'node20', format: 'cjs', external: ['@getpaseo/plugin', 'zod'], bundle: true, write: false });
  const handlers = new Map();
  const factory = (0, eval)(`(function(require) { const module = { exports: {} }; const exports = module.exports;
    ${server.outputFiles[0].text}\nreturn module.exports; })`);
  factory(localRequire).default({ handle: (contract, run) => handlers.set(contract.name, { contract, run }) });
  const invoke = async ({ name, input }) => {
    if (name === 'demo.workspaces') return context.paseo.workspaces.list();
    const { contract, run } = handlers.get(name);
    return contract.output.parse(await run(contract.input.parse(input), context));
  };
  const at = performance.now();
  const query = (scope) => invoke({ name: 'watcher.activity-page', input: { kind: 'newest', day,
    scope: { choice: scope, archived: true, workspaceId: 'one', self: ['local'] } } });
  assert.equal((await query('all')).total, 16);
  console.log(`PASS bundled server: two unique roots, 15 card events + 1 journal row, cold ${Math.round(performance.now() - at)} ms`);

  const load = join(folder, 'load');
  await seedTimelineLoad(load, day);
  entries.push({ id: 'load', projectId: 'project-load', projectRootPath: load, name: 'Demo load' });
  const loadStart = performance.now();
  const loadPage = await invoke({ name: 'watcher.activity-page', input: { kind: 'newest', day,
    scope: { choice: 'workspace', archived: true, workspaceId: 'load', self: ['local'] } } });
  assert.equal(loadPage.total, 83);
  console.log(`PASS synthetic load: 83 events across five workflow pages, cold ${Math.round(performance.now() - loadStart)} ms`);
  entries.pop();

  const client = await build({ absWorkingDir: root, stdin: { resolveDir: root, loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { WatcherPanel } from './client/panel';
    createRoot(document.getElementById('app')).render(<QueryClientProvider client={new QueryClient()}>
      <WatcherPanel theme={{ colors: ${JSON.stringify(palette)} }} workspaceId="one" layout={{ compact: false }}
        host={{ id: 'demo', label: 'Demo' }} navigation={{ openAgent() {} }} />
    </QueryClientProvider>);
  ` }, bundle: true, jsx: 'automatic', platform: 'browser', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  alias: { 'react-native': previewRequire.resolve('react-native-web'), react: join(root, 'node_modules/react'),
    'react-dom': join(resolve(dependencies), 'node_modules/react-dom') },
  plugins: [{ name: 'preview-host', setup(plugin) {
    plugin.onResolve({ filter: /^@getpaseo\/plugin\/client$/ }, () => ({ path: 'host', namespace: 'preview' }));
    plugin.onLoad({ filter: /.*/, namespace: 'preview' }, () => ({ contents: shim }));
  } }] });
  browser = await chromium.launch({ headless: true, executablePath: process.env.WATCHER_CHROME_BIN });
  const page = await browser.newPage({ timezoneId: 'Asia/Singapore', viewport: { width: 560, height: 780 } });
  const url = 'http://watcher-preview.test';
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.setDefaultTimeout(8_000);
  page.on('pageerror', error => console.error('Preview page:', error.message));
  await page.route(url + '/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/client.js') return route.fulfill({ contentType: 'text/javascript', body: client.outputFiles[0].text });
    if (path === '/rpc') {
      const call = route.request().postDataJSON();
      try { return await route.fulfill({ json: await invoke(call) }); }
      catch (error) {
        console.error('Preview RPC', call.name, error.message);
        return route.fulfill({ status: 500, body: error.message });
      }
    }
    return route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><style>body{margin:0;background:#1c1c1c}#app{display:flex;height:100dvh}</style><div id="app"></div><script defer src="/client.js"></script></html>' });
  });
  await page.goto(url);
  const node = id => page.getByTestId(id);
  const cards = node('council-list').locator('[data-testid^="council-row-"]');
  const activity = node('watcher-list').locator('[data-testid^="watcher-row-council/"]');
  await activity.first().waitFor().catch(async error => {
    console.error('Visible preview:', await page.locator('body').innerText());
    throw error;
  });
  assert.equal(await activity.count(), 11);
  assert.ok(!(await activity.allTextContents()).some(text => text.includes('召不齊')));
  await activity.filter({ hasText: '裁決 → 自己裁了 B' }).filter({ hasText: retry }).click();
  await node('council-detail').waitFor();
  const detail = () => node('council-detail').innerText();
  assert.match(await detail(), /13 分（以紀錄時間算）/);
  assert.doesNotMatch(await detail(), /審議中/);
  assert.match(await detail(), /唯讀/);
  await node('council-back').click();
  await node('watcher-tab-council').click();
  await cards.first().waitFor();
  assert.deepEqual(await cards.evaluateAll(rows => rows.map(row => row.getAttribute('data-testid'))),
    ['council-row-logs', 'council-row-cache', 'council-row-retry']);
  assert.match(await node('council-row-logs').innerText(), /審議中/);
  assert.match(await node('council-row-cache').innerText(), /交給你/);
  await node('council-row-cache').click();
  await node('council-detail').waitFor();
  assert.match(await detail(), new RegExp(cache + '[\\s\\S]*審議中[\\s\\S]*裁決'));
  assert.equal((await detail()).match(/裁決/g)?.length, 2);
  assert.match(await detail(), /14 分（以紀錄時間算）/);
  await node('council-back').click();
  console.log('PASS this project: activity/detail link, newest-first cards, running card, two rulings on rerun, record-time labels');
  await node('watcher-council-scope').click();
  await page.getByRole('option', { name: '全部專案' }).click();
  await node('council-row-split').waitFor();
  assert.equal(await cards.count(), 4);
  assert.match(await node('council-row-split').innerText(), /召不齊，交給你[\s\S]*寫回：未記錄/);
  await node('council-row-split').click();
  await node('council-detail').waitFor();
  assert.match(await detail(), /4 分（以紀錄時間算）/);
  assert.doesNotMatch(await detail(), /審議中/);
  await node('council-back').click();
  await node('watcher-tab-activity').click();
  await activity.filter({ hasText: '召不齊' }).waitFor();
  assert.equal(await activity.count(), 15);
  assert.equal(new Set(await activity.evaluateAll(rows => rows.map(row => row.getAttribute('data-testid')))).size, 15);
  console.log('PASS all projects: scope survives tab change, archived unavailable card opens, mixed activity has no duplicate ids');
  await node('watcher-date').click();
  await node('watcher-date-entry').fill(previousDay(day));
  await node('watcher-date-go').click();
  await node('watcher-list').getByText('較早的示範紀錄').waitFor();
  assert.equal(await activity.count(), 0);
  console.log('PASS date switch: card-only day is reachable and excludes the other day');
  await node('watcher-tab-council').click();
  await node('council-row-split').waitFor();

  if (process.env.WATCHER_DESIGN_HTML) {
    const design = await browser.newPage({ viewport: { width: 560, height: 780 } });
    await design.setContent(await readFile(process.env.WATCHER_DESIGN_HTML, 'utf8'));
    const style = (locator, properties) =>
      locator.evaluate((element, names) => names.map(name => getComputedStyle(element).getPropertyValue(name)), properties);
    await node('watcher-tab-activity').click();
    await node('watcher-date').click();
    await page.getByRole('option', { name: '全部日期' }).click();
    await activity.first().waitFor();
    const activityStyle = ['padding-top', 'padding-left', 'column-gap', 'border-top-left-radius'];
    assert.deepEqual(await style(activity.first(), activityStyle), await style(design.locator('.ev').first(), activityStyle));
    await node('watcher-tab-council').click();
    await node('council-row-retry').waitFor();
    await design.locator('[data-v="cou"]').click();
    const box = ['padding-top', 'padding-left', 'margin-bottom', 'border-top-left-radius', 'border-top-color'];
    const text = ['font-family', 'font-size', 'line-height', 'font-weight', 'color'];
    const retryRow = node('council-row-retry');
    assert.deepEqual(await style(retryRow, box), await style(design.locator('.card[data-c="c1"]'), box));
    assert.deepEqual(await style(retryRow.getByText(retry), text), await style(design.locator('.card[data-c="c1"] > div').nth(1), text));
    await design.locator('.card[data-c="c1"]').click();
    await retryRow.click();
    await node('council-detail').waitFor();
    assert.deepEqual(await style(node('council-detail'), box), await style(design.locator('.det'), box));
    assert.deepEqual(await style(node('council-detail').getByText(retry), text), await style(design.locator('.det > div').nth(1), text));
    if (process.env.WATCHER_PREVIEW_PNG) await page.screenshot({ path: process.env.WATCHER_PREVIEW_PNG });
    console.log('PASS approved design: council card and detail type, theme colours, borders and spacing match');
    await design.close();
  }
  assert.equal(browserErrors.length, 0, browserErrors.join('\n'));
} finally {
  await browser?.close();
  await rm(folder, { recursive: true, force: true });
}
