import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, readFile, readdir, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { addedLine, seedBounded } from './bounded-fixture.mjs';

const { values } = parseArgs({ options: {
  'base-url': { type: 'string' }, 'stand-in': { type: 'string' }, ac: { type: 'string' }, screenshot: { type: 'string' },
} });
assert(!values.ac || /^[1-4]$/.test(values.ac));
const url = new URL(values['base-url']);
assert.equal(url.href, `http://127.0.0.1:${url.port}/`);
assert(process.env.PREVIEW_CHROME_BIN, 'Use PREVIEW_CHROME_BIN for Chromium');
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const standIn = values['stand-in'] && resolve(values['stand-in']);
const runDirs = standIn
  ? [standIn]
  : (await readdir('dist')).filter(name => /^preview\.[A-Za-z0-9]+$/.test(name)).map(name => resolve('dist', name));
let owned;
for (const root of runDirs) {
  try {
    const run = JSON.parse(await readFile(join(root, 'run.json'), 'utf8'));
    if (Boolean(run.standIn) !== Boolean(standIn) || run.revision !== revision || new URL(run.url).origin !== url.origin) continue;
    if (standIn && basename(root) !== 'browser-preview') continue;
    process.kill(run.pid, 0);
    const fixtures = join(root, 'fixtures');
    if (await readFile(join(fixtures, '.watcher-preview'), 'utf8') === 'synthetic\n') owned = fixtures;
  } catch { /* Not this preview. */ }
}
assert(owned, 'Launch this committed checkout as an isolated synthetic preview');
await seedBounded(owned);
const log = join(owned, 'alerts.log');

const browserArgs = ['--json', '--session', 'bounded-page-' + process.pid, '--executable-path', process.env.PREVIEW_CHROME_BIN,
  '--allowed-domains', '127.0.0.1'];
if (!standIn && process.env.PREVIEW_BROWSER_PROFILE) {
  const profile = await realpath(process.env.PREVIEW_BROWSER_PROFILE);
  const home = await realpath(process.env.HOME);
  assert(profile.startsWith(home + '/'), 'The operator-approved browser profile must be inside the synthetic HOME');
  browserArgs.push('--profile', profile);
}
const browserEnv = { ...process.env };
delete browserEnv.AGENT_BROWSER_RESTORE;
delete browserEnv.AGENT_BROWSER_STATE;
delete browserEnv.AGENT_BROWSER_SESSION_NAME;
function browser(...args) {
  const command = process.env.PREVIEW_BROWSER_BIN ?? 'agent-browser';
  const response = JSON.parse(execFileSync(command, [...browserArgs, ...args], {
    env: browserEnv, encoding: 'utf8', timeout: 24000,
  }));
  assert(response.success, response.error);
  return response.data;
}
const id = name => `[data-testid="${name}"]`;
const dom = name => `document.querySelector(${JSON.stringify(id(name))})`;
const evaluate = code => browser('eval', code).result;
const eventual = (code, ms = 12000) => browser('wait', '--fn', code, '--timeout', String(ms));
const click = name => browser('click', id(name));
const tree = () => browser('snapshot', '-i').snapshot;
const ref = (pattern, view = tree()) => view.split('\n').find(line => pattern.test(line))?.match(/\[ref=(\w+)/)?.[1];
function choose(pattern, view) {
  const match = ref(pattern, view);
  assert(match, `Missing control ${pattern}`);
  browser('click', '@' + match);
}
async function connect() {
  browser('open', url.href);
  browser('set', 'viewport', '1280', '900');
  browser('set', 'media', 'light');
  if (standIn) return;
  let view = '';
  for (let attempt = 0; attempt < 24; attempt++) {
    view = tree();
    if (/Direct connection|直接連接|直接连接|Watcher preview/i.test(view)) break;
    await pause(250);
  }
  const direct = /"(?:Direct connection|直接連接|直接连接)"/i;
  if (ref(direct, view)) {
    choose(direct, view);
    view = tree();
    const host = ref(/textbox "Host"/i, view);
    const port = ref(/textbox "(?:Port|連接埠|端口)"/i, view);
    assert(host && port);
    browser('fill', '@' + host, '127.0.0.1');
    browser('fill', '@' + port, url.port);
    choose(/button "(?:Connect|連線|連接|连接)"/i);
  }
  browser('wait', '--text', 'Watcher preview', '--timeout', '12000');
  const trust = evaluate("document.querySelector('#overlay-root')?.innerText ?? ''");
  if (/watcher-activity/u.test(trust) && /allow.*plugin|允許.*外掛|允许.*插件/iu.test(trust)) {
    throw new Error('The native plugin authorization prompt requires the operator of the isolated preview. This script will not grant it.');
  }
  const workspace = /button "Watcher preview"/u;
  if (ref(workspace)) choose(workspace);
  else browser('find', 'text', 'Watcher preview', 'click', '--exact');
}
async function showPanel() {
  const visible = `!!${dom('watcher-list')}?.clientWidth`;
  for (let attempt = 0; attempt < 16 && !evaluate(visible); attempt++) {
    const view = tree();
    const candidates = [
      /button "(?:Open watcher activity on the right|在右側開啟看守活動|在右侧打开看守活动)"/i,
      /button "(?:Open Explorer sidebar|打开[^"]*资源管理器[^"]*)"/i,
      /button "(?:Watcher|值班|Watcher activity|看守活動)"/i,
    ];
    const step = candidates.find(pattern => ref(pattern, view));
    if (step) choose(step, view);
    await pause(350);
  }
  assert(evaluate(visible), `Watcher panel not visible: ${tree().split('\n').filter(line => /Watcher|值班|Explorer/.test(line)).join('\n')}`);
}
function selectTraditionalChinese() {
  browser('open', new URL('/settings/general', url).href);
  const patterns = 'System|系统|系統|English|简体中文|繁體中文';
  eventual(`[...document.querySelectorAll('[aria-expanded=false]')].some(e => e.clientWidth && /^(${patterns})$/.test(e.textContent.trim()))`);
  choose(new RegExp(`button "(${patterns})" \\[expanded=false`));
  choose(/menuitem ".*(?:繁體中文|Traditional Chinese)/);
}
const rowKeys = () => evaluate(`[...document.querySelectorAll('[data-testid^="watcher-row-"]')].map(e=>e.getAttribute('data-testid').slice(12))`);
function count(loaded, total) {
  eventual(`(() => { const el = ${dom('watcher-loaded-count')}; return !!el && JSON.stringify((el.textContent.match(/[0-9]+/g) || []).map(Number)) === '${JSON.stringify([loaded, total])}'; })()`);
}
function scrollEnd() {
  browser('scroll', 'down', '100000', '--selector', id('watcher-list'));
}
function clearSearch() {
  click('watcher-search');
  evaluate(`${dom('watcher-search')}.select()`);
  browser('press', 'Backspace');
}
function changeFilter(name, pattern) {
  click(name);
  choose(pattern);
}

try {
  await connect();
  if (values.screenshot && !standIn) { selectTraditionalChinese(); await connect(); }
  await showPanel();
  count(50, 5500);
  assert.deepEqual(rowKeys(), Array.from({ length: 50 }, (_, i) => String(3999 - i)));
  console.log('AC-1: exact ordered initial 50 of 5500');
  assert.equal(evaluate(`!!${dom('watcher-history-end')}`), false);
  if ((!values.ac || values.ac === '4')) {
    browser('fill', id('watcher-search'), 'synthetic-page-two-only');
    eventual(`!!${dom('watcher-search')} && !${dom('watcher-row-3999')}`);
    assert.deepEqual(rowKeys(), []);
    assert.match(evaluate(`${dom('watcher-empty')}.innerText`), /已載入|loaded activity/iu);
    count(50, 5500);
    assert.equal(evaluate(`!!${dom('watcher-history-end')}`), false);
    clearSearch();
    eventual(`!!${dom('watcher-row-3999')}`);
  }
  if (!values.ac || values.ac !== '1') {
    const pageRequests = async () => standIn && Number(await (await fetch(new URL('/test-paging-count', url))).text());
    if (standIn && (!values.ac || values.ac === '2')) {
      const fault = join(owned, '.test-older');
      await writeFile(fault, 'fail\n');
      const baseline = await pageRequests();
      scrollEnd();
      eventual(`!!${dom('watcher-older-loading')}`);
      eventual(`!!${dom('watcher-older-error')}`);
      assert.equal(await pageRequests(), baseline + 1);
      assert.equal(evaluate(`!!${dom('watcher-history-end')}`), false);
      count(50, 5500);
      await unlink(fault);
      browser('scroll', 'up', '500', '--selector', id('watcher-list'));
      await pause(250);
    }
    const before = await pageRequests();
    scrollEnd();
    count(100, 5500);
    await pause(450);
    assert.equal(rowKeys().length, 100, 'One scrolling gesture must not chain pages');
    if (standIn) assert.equal(await pageRequests(), before + 1);
    assert.equal(rowKeys().at(-1), '3900');
    console.log('AC-2: one scroll appended exactly the next 50');
  }
  if (!values.ac || values.ac === '3') {
    const anchor = () => evaluate(`(() => {
      const list = ${dom('watcher-list')}; const box = list.getBoundingClientRect();
      return [...list.querySelectorAll('[data-testid^="watcher-row-"]')]
        .find(row => row.getBoundingClientRect().bottom > box.top + 1)?.getAttribute('data-testid');
    })()`);
    const before = anchor();
    await appendFile(log, addedLine());
    count(101, 5501);
    if (standIn) assert.equal(anchor(), before, 'Visible row is anchored during prepend when scrolled');
    assert.equal(rowKeys()[0], '4000');
    assert.equal(rowKeys().at(-1), '3900');
    scrollEnd();
    count(151, 5501);
    assert.equal(rowKeys().at(-1), '3850');
    console.log('AC-3: real interval prepended one row; next scroll kept the oldest cursor');
  }
  if (!values.ac || values.ac === '4') {
    browser('fill', id('watcher-search'), 'synthetic-page-two-only');
    eventual(`!!${dom('watcher-row-3949')}`);
    assert.deepEqual(rowKeys(), ['3949']);
    changeFilter('watcher-type', /option ".*(?:Channel event|頻道事件)/i);
    assert.equal(rowKeys().length, 0);
    changeFilter('watcher-type', /option ".*(?:All|全部)"/i);
    changeFilter('watcher-agent', /option ".*(?:Synthetic subject|合成對象)/i);
    assert.deepEqual(rowKeys(), ['3949']);
    click('watcher-by-agent');
    assert(evaluate(`!!${dom('watcher-agent-group')}`));
    click('watcher-tab-schedules');
    eventual(`!!${dom('schedules-view')} && !!document.querySelector('[data-testid^="schedule-row-"]')`);
    click('watcher-tab-activity');
    click('watcher-by-time');
    changeFilter('watcher-agent', /option ".*(?:All|全部)"/i);
    clearSearch();
    console.log('AC-4: search, both filters, grouping and seeded Schedules');
  }
  if (!values.ac || values.ac === '2' || values.screenshot) {
    const previous = await stat(log);
    await seedBounded(owned, 103);
    assert((await stat(log)).size < previous.size);
    count(50, 103);
    scrollEnd(); count(100, 103);
    await pause(250);
    scrollEnd(); count(103, 103);
    eventual(`!!${dom('watcher-history-end')}`);
    const requestsAtEnd = standIn && Number(await (await fetch(new URL('/test-paging-count', url))).text());
    scrollEnd();
    await pause(450);
    if (standIn) assert.equal(Number(await (await fetch(new URL('/test-paging-count', url))).text()), requestsAtEnd);
    assert.equal(rowKeys().at(-1), '0');
    assert.equal(rowKeys().length, 103);
    const inside = evaluate(`(() => { const x = ${dom('watcher-history-end')}; const y = ${dom('watcher-list')};
      const a = x.getBoundingClientRect(); const b = y.getBoundingClientRect();
      return a.top >= b.top && a.bottom <= b.bottom + 1; })()`);
    assert(inside, 'Oldest marker must be visible at the bottom');
    if (values.screenshot) browser('screenshot', id('watcher-panel'), resolve(values.screenshot));
    console.log('AC-2: rotated 103-row fixture reached the oldest row and showed the marker');
    if (standIn) {
      await seedBounded(owned, 0);
      count(0, 0);
      assert.match(evaluate(`${dom('watcher-empty')}.innerText`), /沒有活動紀錄/u);
      assert.equal(evaluate(`!!${dom('watcher-history-end')}`), false);
      console.log('AC-2: empty history has no oldest-event marker');
    }
  }
} finally {
  try { browser('close'); } catch { /* No session to close. */ }
}
