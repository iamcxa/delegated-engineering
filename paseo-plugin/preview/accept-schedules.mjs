import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { StoredScheduleSchema } from '@getpaseo/protocol/schedule/types';
import { seedScheduleFixtures } from './schedule-fixtures.mjs';

const { values } = parseArgs({
  options: { 'base-url': { type: 'string' }, ac: { type: 'string' }, home: { type: 'string' } },
});
assert(!values.ac || /^[123]$/.test(values.ac), '--ac takes 1, 2 or 3');
assert(values['base-url'], 'Pass --base-url=http://127.0.0.1:<port>/');
const url = new URL(values['base-url']);
assert.equal(
  url.href,
  `http://127.0.0.1:${url.port}/`,
  'Only a loopback preview URL, http://127.0.0.1:<port>, is accepted',
);
const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const head = cwd =>
  execFileSync('git', ['-C', cwd, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
const revision = head(plugin);
const synthetic = async directory =>
  (await readFile(join(directory, '.watcher-preview'), 'utf8').catch(() => '')) === 'synthetic\n';

async function ownedPreviewHome() {
  for (const name of await readdir(join(plugin, 'dist')).catch(() => [])) {
    if (!/^preview\.[A-Za-z0-9]+$/.test(name)) continue;
    const dir = join(plugin, 'dist', name);
    try {
      const run = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8'));
      if (run.url !== url.origin || run.revision !== revision) continue;
      process.kill(run.pid, 0);
      return join(dir, 'home');
    } catch {
      /* Not this owned preview. */
    }
  }
}

const requested = values.home ?? (await ownedPreviewHome());
assert(requested, 'Pass --home=<preview daemon home>, or start the committed candidate with npm run preview');
const home = await realpath(requested);
const fixtureDir = join(dirname(home), 'fixtures');
assert(await synthetic(fixtureDir), `Refusing ${home}: no synthetic preview marker in the fixtures folder beside it`);
const chrome = process.env.PREVIEW_CHROME_BIN;
assert(chrome, 'Set PREVIEW_CHROME_BIN to Chromium');
assert((await fetch(url.href)).ok, 'The preview daemon must already be listening');

const scheduleDir = join(home, 'schedules');
const keptDir = scheduleDir + '.before-accept';
const present = path =>
  lstat(path).then(
    () => true,
    error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    },
  );
assert(!(await present(keptDir)), `An earlier run left ${keptDir}: move it back to ${scheduleDir} first`);
const catalogPath = join(fixtureDir, 'catalog.json');
const catalogBefore = await readFile(catalogPath);
const runId = randomUUID().slice(0, 8);
console.log(`Script checkout ${revision}; preview home ${home}; fixtures ${fixtureDir}; run ${runId}`);
try {
  const configured = JSON.parse(await readFile(join(home, 'config.json'), 'utf8')).plugins['watcher-activity'].path;
  console.log(
    `Preview config loads the plugin from ${configured}, checked out at ${head(configured)}; the loaded bytes are not verified`,
  );
} catch {
  console.log('Preview config names no readable plugin checkout; the loaded revision is not verified');
}
const tool = process.env.PREVIEW_BROWSER_BIN ?? 'agent-browser';
let panels = 0;
const args = () => [
  '--json',
  '--session',
  `schedules-preview-${process.pid}-${panels}`,
  '--executable-path',
  chrome,
  '--allowed-domains',
  '127.0.0.1',
];
const env = { ...process.env, TZ: 'America/Los_Angeles' };
delete env.AGENT_BROWSER_RESTORE;
delete env.AGENT_BROWSER_STATE;
delete env.AGENT_BROWSER_SESSION_NAME;
function browser(...command) {
  const response = JSON.parse(execFileSync(tool, [...args(), ...command], { encoding: 'utf8', env, timeout: 20000 }));
  assert(response.success, response.error);
  return response.data;
}
const selector = id => `[data-testid="${id}"]`;
const click = id => browser('click', selector(id));
const evaluate = code => browser('eval', code).result;
const waitFor = id => browser('wait', selector(id), '--timeout', '10000');
const tree = () => browser('snapshot', '-i').snapshot;
function clickRef(pattern) {
  const line = tree()
    .split('\n')
    .find(value => pattern.test(value));
  const ref = line?.match(/\bref=(\w+)/)?.[1];
  assert(ref, `Missing ${pattern}`);
  browser('click', '@' + ref);
}
function text(id) {
  return evaluate(`document.querySelector(${JSON.stringify(selector(id))})?.innerText ?? ''`);
}
function exists(id) {
  return evaluate(`!!document.querySelector(${JSON.stringify(selector(id))})`);
}
const panelShown = () =>
  evaluate(
    `[...document.querySelectorAll('[data-testid="watcher-panel"]')].some(e => e.getBoundingClientRect().width > 0)`,
  );
// Fleet opens from the Explorer's new-tab menu by test ID; button names are never matched.
// The Explorer may be closed, so open it first, then the menu, then the Fleet item.
async function showPanel() {
  const menu = '[data-testid="workspace-new-tab-menu-plugin:watcher-activity:activity"]';
  const newTab = '[data-testid="workspace-explorer-sidebar"] [data-testid="workspace-new-tab-button"]';
  for (let i = 0; i < 20 && !panelShown(); i++) {
    await wait(750);
    if (panelShown()) break;
    try {
      browser('click', menu);
      browser('wait', '[data-testid="watcher-panel"]', '--timeout', '10000');
    } catch {
      try {
        browser('click', newTab);
      } catch {
        try {
          browser('click', '[data-testid="workspace-explorer-toggle"]');
        } catch {
          /* The page changed between steps; look again. */
        }
      }
    }
  }
  assert(
    panelShown(),
    `The watcher panel did not open:\n${tree()
      .split('\n')
      .filter(line => /button|tab /.test(line) && !/Usage/.test(line))
      .join('\n')}`,
  );
}
async function connect() {
  browser('open', url.href);
  for (let i = 0; i < 24 && !/"(?:Direct connection|直接連接|直接连接)"|Watcher preview/i.test(tree()); i++)
    await wait(250);
  if (/"(?:Direct connection|直接連接|直接连接)"/i.test(tree())) {
    clickRef(/"(?:Direct connection|直接連接|直接连接)"/i);
    const snapshot = tree();
    const host = snapshot
      .split('\n')
      .find(s => /textbox "Host"/.test(s))
      ?.match(/\[ref=(\w+)/)?.[1];
    const port = snapshot
      .split('\n')
      .find(s => /textbox "(?:Port|連接埠|端口)"/.test(s))
      ?.match(/\[ref=(\w+)/)?.[1];
    assert(host && port);
    browser('fill', '@' + host, '127.0.0.1');
    browser('fill', '@' + port, url.port);
    clickRef(/button "(?:Connect|連線|連接|连接)"/);
  }
  browser('wait', '--text', 'Watcher preview', '--timeout', '10000');
  browser('find', 'text', 'Watcher preview', 'click', '--exact');
  await showPanel();
}
function reloadSchedules() {
  click('watcher-tab-overview');
  click('watcher-tab-schedules');
}
async function resize(width) {
  browser('set', 'viewport', width, '760');
  await wait(750);
  await showPanel();
  click('watcher-tab-schedules');
  completeLoad();
}
function completeLoad() {
  browser(
    'wait',
    '--fn',
    `!!document.querySelector(${JSON.stringify(selector('schedules-view'))}) && !document.querySelector('[data-testid="schedules-view"] [role=progressbar]')`,
    '--timeout',
    '10000',
  );
}
async function snapshot(root) {
  const items = [];
  async function walk(path, relative) {
    const st = await lstat(path);
    const metadata = [relative, st.ino, st.size, st.mtimeMs, st.ctimeMs, st.mode];
    if (st.isFile())
      metadata.push(
        createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
      );
    items.push(metadata);
    if (st.isDirectory())
      for (const name of (await readdir(path)).sort()) await walk(join(path, name), join(relative, name));
  }
  await walk(root, '.');
  return items;
}
const query = id => `document.querySelector(${JSON.stringify(selector(id))})`;
const middle = id => evaluate(`${query('schedule-row-' + id)}.children[1].innerText`);
const stamps = (iso, zone = 'Asia/Singapore') =>
  evaluate(
    `['en','en-US','zh-TW','zh-Hant',navigator.language].map(l => new Intl.DateTimeFormat(l, { timeZone: ${JSON.stringify(zone)}, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(${JSON.stringify(iso)})).replace(/\\s+/g, ' '))`,
  );
const occurrences = (value, needles) =>
  Math.max(...needles.map(needle => value.replace(/\s+/g, ' ').split(needle).length - 1));
function assertHostDate(value, iso) {
  assert(occurrences(value, stamps(iso)) > 0, `No host-zone date for ${iso} in: ${value}`);
  assert.equal(occurrences(value, stamps(iso, 'America/Los_Angeles')), 0, `Viewer-zone date for ${iso} in: ${value}`);
}
const openEnded = () =>
  browser('click', selector('schedule-row-sample-ended') + ' > [data-testid="schedule-icon-slot"]');
const closeDetail = () => clickRef(/button "(?:Close schedule details|關閉排程詳細資料)"/);
const relative = /in \d+ (?:minute|hour|day)|tomorrow|分鐘後|小時後|天後|明天/;
// A page reload restores the sidebar tab as unavailable, so a fresh panel takes a new browser session; reusing a closing one fails.
async function startPanel() {
  browser('open', url.href);
  browser('set', 'viewport', '1280', '800');
  browser('set', 'media', 'light');
  await connect();
}
async function openFresh() {
  browser('close');
  panels++;
  await startPanel();
  click('watcher-tab-schedules');
  completeLoad();
}
function activityWorks() {
  click('watcher-tab-overview');
  assert(exists('bridge-list'), 'The stopped-cards tab shows no list');
}
function namesSource(state) {
  const view = text('schedules-view');
  assert.match(
    view,
    /\S+ · (?:Source|來源) \$PASEO_HOME\/schedules/,
    `${state}: the host and $PASEO_HOME/schedules are not named`,
  );
  assert.doesNotMatch(view, /~\/\.paseo/, `${state}: the plugin is reading the default home`);
}
// Removes only a file or an empty folder.
async function clearSource() {
  if (await present(scheduleDir))
    await ((await lstat(scheduleDir)).isDirectory() ? rmdir(scheduleDir) : rm(scheduleDir));
}
// The daemon recreates a missing schedules folder at its own times, so a state it overwrote is set again.
async function showsState(prepare, headline) {
  for (let attempt = 1; ; attempt++) {
    try {
      await prepare();
      reloadSchedules();
      completeLoad();
      assert.match(text('schedules-view'), headline);
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      console.log(`Setting the schedule source again (attempt ${attempt + 1})`);
    }
  }
}
function enlargeText() {
  evaluate(
    `[...document.querySelectorAll('[data-testid="schedules-view"] *, [data-testid="schedule-dialog"] *')].filter(e => !e.dataset.enlarged && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => [e, parseFloat(getComputedStyle(e).fontSize)]).forEach(([e, size]) => { e.dataset.enlarged = '1'; e.style.fontSize = size * 1.25 + 'px'; e.style.lineHeight = 'normal'; })`,
  );
}
function insideAfterScroll(containerId, target) {
  return evaluate(
    `(() => { const box = ${query(containerId)}; const el = ${target}; el.scrollIntoView({ block: 'end' }); const a = box.getBoundingClientRect(), b = el.getBoundingClientRect(); return b.height > 0 && b.top >= a.top - 1 && b.bottom <= a.bottom + 1 && b.left >= a.left - 1 && b.right <= a.right + 1; })()`,
  );
}
function layoutHolds(label, large) {
  if (large) enlargeText();
  assert.equal(evaluate(`document.querySelectorAll('[data-testid^="schedule-row-sample-long-"]').length`), 8);
  assert.deepEqual(
    evaluate(
      `[...document.querySelectorAll('[data-testid^="schedule-row-sample-long-"]')].filter(row => { const box = row.getBoundingClientRect(); return row.scrollWidth > row.clientWidth + 1 || [...row.querySelectorAll('*')].some(el => { const r = el.getBoundingClientRect(); return r.width && (r.left < box.left - 1 || r.right > box.right + 1); }); }).map(row => row.getAttribute('data-testid'))`,
    ),
    [],
    `${label}: a long title does not fit its row`,
  );
  assert(
    insideAfterScroll('schedule-list', query('schedule-ended')),
    `${label}: the final list row cannot be scrolled to`,
  );
  click('schedule-ended');
  openEnded();
  waitFor('schedule-dialog');
  if (large) enlargeText();
  assert(
    evaluate(`${query('schedule-detail-scroll')}.scrollHeight > ${query('schedule-detail-scroll')}.clientHeight`),
    `${label}: the detail does not overflow`,
  );
  assert(
    evaluate(
      `(() => { const box = ${query('schedule-detail-scroll')}; const el = ${query('schedule-prompt')}; el.scrollIntoView({ block: 'end' }); return el.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1; })()`,
    ),
    `${label}: the end of the prompt cannot be scrolled to`,
  );
  assert(
    insideAfterScroll(
      'schedule-detail-scroll',
      `[...${query('schedule-dialog')}.querySelectorAll('*')].filter(e => /^(Running|執行中)$/.test(e.textContent)).pop()`,
    ),
    `${label}: the last run cannot be scrolled to`,
  );
  closeDetail();
  click('schedule-ended');
}

const selected = values.ac ? [Number(values.ac)] : [1, 2, 3];
console.log('Expected daemon zone Asia/Singapore; viewer America/Los_Angeles');
let moved = false;
let seeded, target, unknownTarget;
try {
  if (await present(scheduleDir)) {
    await rename(scheduleDir, keptDir);
    moved = true;
  }
  // The daemon rewrites unknown heartbeat targets at startup; seed after it is listening.
  seeded = await seedScheduleFixtures(home);
  const marked = seeded.find(item => item.id === 'sample-far');
  marked.name = `${marked.name} ${runId}`;
  await writeFile(join(scheduleDir, 'sample-far.json'), JSON.stringify(marked));
  // biome-ignore lint/suspicious/useIterableCallbackReturn: parse is called to throw on a bad schedule; its value is not used
  seeded.forEach(item => StoredScheduleSchema.parse(item));
  target = seeded.find(item => item.id === 'sample-heartbeat-a').target.agentId;
  unknownTarget = seeded.find(item => item.id === 'sample-heartbeat-c').target.agentId;
  const catalog = JSON.parse(catalogBefore.toString('utf8'));
  catalog.push({
    id: target,
    host: 'local',
    title: { en: `Preview coordinator ${runId}`, 'zh-Hant': `示範協調代理 ${runId}` },
    labels: {},
  });
  await writeFile(catalogPath, JSON.stringify(catalog));
  await startPanel();
  assert.equal(evaluate(`Intl.DateTimeFormat().resolvedOptions().timeZone`), 'America/Los_Angeles');
  assert.deepEqual(
    evaluate(`[...document.querySelectorAll('[data-testid^="watcher-tab-"]')].map(e=>e.getAttribute('data-testid'))`),
    ['watcher-tab-overview', 'watcher-tab-schedules', 'watcher-tab-council'],
  );
  assert.equal(
    evaluate(
      `document.querySelector(${JSON.stringify(selector('watcher-tab-overview'))}).getAttribute('aria-selected')`,
    ),
    'true',
  );
  click('watcher-tab-schedules');
  completeLoad();
  assert(
    exists('schedule-row-sample-far') && text('schedule-row-sample-far').includes(runId),
    `The panel does not show the records seeded into ${home}: pass the --home of the daemon behind ${url.href}`,
  );
  assert(
    evaluate(
      `[...document.querySelectorAll(${JSON.stringify(selector('schedule-group-name'))})].some(e => e.textContent.includes(${JSON.stringify(runId)}))`,
    ),
    `The panel does not read ${catalogPath}: the preview daemon must use the fixtures folder beside its home`,
  );
  click('schedule-row-sample-far');
  waitFor('schedule-dialog');
  assert.match(text('schedule-dialog'), /Asia\/Singapore/, 'This script expects the preview daemon in Asia/Singapore');
  closeDetail();
  click('watcher-tab-overview');
  console.log('Preview binding PASSED: seeded home, fixtures catalog and daemon zone');
  if (selected.includes(1)) {
    click('watcher-tab-schedules');
    completeLoad();
    for (const id of [
      'sample-heartbeat-a',
      'sample-heartbeat-b',
      'sample-heartbeat-c',
      'sample-heartbeat-d',
      'sample-once',
      'sample-capped',
      'sample-days',
      'sample-far',
      'sample-foreign-daily',
      'sample-foreign-weekly',
    ])
      waitFor('schedule-row-' + id);
    assert.equal(evaluate(`document.querySelectorAll(${JSON.stringify(selector('schedule-group'))}).length`), 2);
    const groups = evaluate(
      `[...document.querySelectorAll(${JSON.stringify(selector('schedule-group-name'))})].map(e => ({ name: e.textContent, hasOpen: !!e.parentElement.parentElement.querySelector(${JSON.stringify(selector('schedule-open-agent'))}) }))`,
    );
    assert(groups.some(group => /Preview coordinator|示範協調代理/.test(group.name) && group.hasOpen));
    assert(
      groups.some(
        group =>
          group.name.includes(unknownTarget.slice(0, 8)) && !group.name.includes(unknownTarget) && !group.hasOpen,
      ),
    );
    browser('hover', selector('schedule-time-sample-heartbeat-d'));
    waitFor('watcher-tooltip');
    assert.match(text('watcher-tooltip'), /Asia\/Singapore/);

    assert(
      evaluate(
        `(() => { const a = document.querySelector(${JSON.stringify(selector('schedule-row-sample-heartbeat-a'))}).parentElement; return a.contains(document.querySelector(${JSON.stringify(selector('schedule-row-sample-heartbeat-b'))})) && !a.contains(document.querySelector(${JSON.stringify(selector('schedule-row-sample-heartbeat-c'))})); })()`,
      ),
    );
    assert.doesNotMatch(text('schedule-row-sample-heartbeat-a'), /Asia\/Singapore|America\/Los_Angeles|UTC/);
    assert.match(text('schedule-row-sample-heartbeat-a'), /Every 30 minutes|每 30 分鐘/);
    assert.match(text('schedule-row-sample-heartbeat-b'), /Every 2 hours|每 2 小時/);
    assert.match(text('schedule-row-sample-heartbeat-d'), /Daily|每天/);
    assert.match(text('schedule-row-sample-heartbeat-d'), /09:00/);
    assert.match(text('schedule-row-sample-heartbeat-c'), /Weekly|每週/);
    assert.match(text('schedule-row-sample-heartbeat-c'), /09:00/);
    assert.match(text('schedule-row-sample-capped'), /Custom schedule|自訂排程/);
    assert.match(text('schedule-row-sample-capped'), /0 0 1 1 \*/);
    assert.match(text('schedule-next-sample-heartbeat-d'), /minute|分鐘/);
    assert.match(text('schedule-next-sample-heartbeat-a'), /hour|小時/);
    assert.match(text('schedule-next-sample-days'), /day|天/);
    assert.doesNotMatch(text('schedule-next-sample-far'), /(?:in|ago) \d+|分鐘後|小時後|天後/);
    const groupOrder = evaluate(
      `([...document.querySelector(${JSON.stringify(selector('schedule-row-sample-heartbeat-a'))}).parentElement.querySelectorAll('[data-testid^="schedule-row-"]')]).map(e => e.getAttribute('data-testid'))`,
    );
    assert.deepEqual(groupOrder, [
      'schedule-row-sample-heartbeat-d',
      'schedule-row-sample-heartbeat-b',
      'schedule-row-sample-heartbeat-a',
    ]);
    const jobIds = seeded
      .filter(item => item.target.type === 'new-agent' && item.status !== 'completed')
      .sort(
        (a, b) =>
          Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      )
      .map(item => 'schedule-row-' + item.id);
    const jobOrder = evaluate(
      `[...document.querySelectorAll('[data-testid^="schedule-row-"]')].map(e => e.getAttribute('data-testid'))`,
    ).filter(id => jobIds.includes(id));
    assert.deepEqual(jobOrder, jobIds);
    evaluate(`document.querySelector(${JSON.stringify(selector('schedule-group'))}).click()`);
    assert(!exists('schedule-row-sample-heartbeat-a'));
    evaluate(`document.querySelector(${JSON.stringify(selector('schedule-group'))}).click()`);
    assert(exists('schedule-row-sample-heartbeat-a'));
    assert.match(text('schedule-row-sample-capped'), /3/);
    assert(!exists('schedule-row-temporary-sentinel'));
    const once = seeded.find(item => item.id === 'sample-once');
    const hostDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Singapore',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(once.nextRunAt));
    const viewerDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(once.nextRunAt));
    assert.notEqual(hostDay, viewerDay);
    assert.match(text('schedule-row-sample-once'), /00:15/);
    assert.match(middle('sample-once'), /Runs once|只跑 1 次/);
    assertHostDate(middle('sample-once'), once.nextRunAt);
    assert.match(text('schedule-next-sample-once'), relative);
    assert.match(middle('sample-days'), /Every 15 minutes|每 15 分鐘/);
    assert.doesNotMatch(middle('sample-days'), /900000/);
    for (const [id, words] of [
      ['sample-foreign-daily', /Daily|每天/],
      ['sample-foreign-weekly', /Weekly|每週/],
    ]) {
      assert.match(middle(id), words);
      assert.doesNotMatch(middle(id), /\d{1,2}:\d{2}/, `${id}: a foreign clock is shown with the cadence`);
      assertHostDate(text('schedule-next-' + id), seeded.find(item => item.id === id).nextRunAt);
    }
    assert.doesNotMatch(
      text('schedule-list'),
      /時間顯示|UTC|Asia\/|America\/|Europe\//,
      'A row carries a zone label or placeholder',
    );
    const paused = seeded.find(item => item.id === 'sample-heartbeat-b');
    assert.doesNotMatch(text('schedule-row-sample-heartbeat-b'), /Next|下次/);
    assert.doesNotMatch(text('schedule-row-sample-heartbeat-b'), relative);
    assert.equal(
      occurrences(text('schedule-row-sample-heartbeat-b'), stamps(paused.nextRunAt)),
      0,
      'The paused row shows its stored next run',
    );
    assert.match(text('schedule-row-sample-heartbeat-b'), /Paused|已暫停/);
    assert.equal(
      evaluate(`document.querySelector(${JSON.stringify(selector('schedule-ended'))}).getAttribute('aria-expanded')`),
      'false',
    );
    assert.match(text('schedule-ended'), /3/);
    assert(!exists('schedule-row-sample-ended'));
    click('schedule-ended');
    waitFor('schedule-row-sample-ended');
    assert.match(text('schedule-row-sample-ended'), /08:00/);
    assert.doesNotMatch(text('schedule-row-sample-ended'), /Next|下次|2099/);
    assert(exists('schedule-row-sample-ended-fallback'));
    assert.match(text('schedule-row-sample-ended-fallback'), /08:00/);
    assert(exists('schedule-row-sample-ended-empty'));
    assert.match(text('schedule-row-sample-ended-empty'), /Time not recorded|時間未記錄/);
    for (const id of ['sample-ended', 'sample-ended-fallback', 'sample-ended-empty'])
      assert.doesNotMatch(text('schedule-row-' + id), /Next|下次|2099/);
    await openFresh();
    assert.equal(
      evaluate(`${query('schedule-ended')}.getAttribute('aria-expanded')`),
      'false',
      'A fresh panel does not start with the ended group collapsed',
    );
    assert(!exists('schedule-row-sample-ended'));
    await resize('390');
    assert.match(text('schedule-next-sample-once'), relative);
    assertHostDate(text('schedule-row-sample-once'), once.nextRunAt);
    assert.equal(occurrences(text('schedule-row-sample-once'), stamps(once.nextRunAt)), 1);
    evaluate(`document.querySelector(${JSON.stringify(selector('schedule-list'))}).scrollTop = 10000`);
    assert(evaluate(`document.querySelector(${JSON.stringify(selector('schedule-list'))}).scrollTop > 0`));
    assert(exists('schedule-row-sample-long-7'));
    console.log(
      'AC-1 PASSED: grouping, cadence words including legacy, foreign-zone and one-run, host-zone dates, paused and ended rows, fresh-panel collapse, temp sentinel',
    );
  }
  if (selected.includes(2)) {
    await openFresh();
    browser('focus', selector('schedule-row-sample-heartbeat-b'));
    browser('press', 'Enter');
    waitFor('schedule-dialog');
    assert.match(text('schedule-dialog'), /Synthetic schedule prompt/);
    assert.match(text('schedule-dialog'), /Asia\/Singapore/);
    assert.match(text('schedule-dialog'), /Not run yet|尚未執行/);
    assert.doesNotMatch(text('schedule-dialog'), /Next|下次/);
    assert.equal((text('schedule-dialog').match(/Host time zone|主機時區/g) ?? []).length, 1);
    assert(
      evaluate(
        `(() => { const r = document.querySelector(${JSON.stringify(selector('schedule-detail-close'))}).getBoundingClientRect(); return r.width >= 44 && r.height >= 44 })()`,
      ),
    );
    clickRef(/button "(?:Close schedule details|關閉排程詳細資料)"/);
    assert(evaluate(`document.activeElement?.getAttribute('data-testid') === 'schedule-row-sample-heartbeat-b'`));
    click('schedule-row-sample-heartbeat-b');
    waitFor('schedule-dialog');
    clickRef(/button "(?:Close schedule details|關閉排程詳細資料)"/);
    click('schedule-ended');
    browser('focus', selector('schedule-row-sample-ended'));
    browser('press', 'Enter');
    waitFor('schedule-dialog');
    const completed = seeded.find(item => item.id === 'sample-ended');
    assert.doesNotMatch(text('schedule-dialog'), /Next|下次/);
    assert.match(text('schedule-dialog'), /Last run|上次執行/);
    assert.equal((text('schedule-dialog').match(/Host time zone|主機時區/g) ?? []).length, 1);
    assertHostDate(text('schedule-detail-time'), completed.lastRunAt);
    for (const item of completed.runs) assertHostDate(text('schedule-dialog'), item.startedAt);
    closeDetail();
    browser(
      'wait',
      '--fn',
      `document.activeElement?.getAttribute('data-testid') === 'schedule-row-sample-ended'`,
      '--timeout',
      '10000',
    );
    openEnded();
    waitFor('schedule-detail-time');
    browser('hover', selector('schedule-detail-time'));
    const detailTip = selector('schedule-dialog') + ' ' + selector('watcher-tooltip');
    browser('wait', detailTip, '--timeout', '10000');
    assert.match(evaluate(`document.querySelector(${JSON.stringify(detailTip)}).innerText`), /Asia\/Singapore/);
    assert.match(text('schedule-dialog'), /Synthetic schedule prompt/);
    assert.match(text('schedule-dialog'), /Succeeded|已成功/);
    assert.match(text('schedule-dialog'), /Failed|已失敗/);
    assert.match(text('schedule-dialog'), /Running|執行中/);
    assert(
      evaluate(
        `(() => { const el = document.querySelector(${JSON.stringify(selector('schedule-detail-scroll'))}); return el.scrollHeight > el.clientHeight; })()`,
      ),
    );
    evaluate(`document.querySelector(${JSON.stringify(selector('schedule-detail-scroll'))}).scrollTop = 10000`);
    assert.match(text('schedule-prompt'), /End of synthetic prompt/);
    closeDetail();
    click('schedule-ended');
    for (const [theme, width] of [
      ['light', '390'],
      ['dark', '390'],
      ['light', '1200'],
      ['dark', '1200'],
    ]) {
      for (const large of [false, true]) {
        browser('set', 'media', theme);
        await resize(width);
        reloadSchedules();
        completeLoad();
        layoutHolds(`${theme} ${width}px${large ? ' large text' : ''}`, large);
      }
    }
    await openFresh();
    const delay = join(fixtureDir, '.schedule-delay');
    const status = `document.querySelector('[data-testid="schedules-view"] [role=progressbar]')`;
    const announced = () =>
      assert.match(evaluate(`${status}?.getAttribute('aria-label') ?? ''`), /Reading schedules|正在讀取排程/);
    try {
      browser('set', 'media', 'light');
      await writeFile(delay, 'synthetic delay\n');
      click('watcher-tab-schedules');
      announced();
      assert(
        exists('schedule-spinner') && !exists('schedule-spinner-static'),
        'Normal motion shows no turning spinner',
      );
      browser('set', 'media', 'light', 'reduced-motion');
      waitFor('schedule-spinner-static');
      announced();
      assert(!exists('schedule-spinner'));
      assert(
        evaluate(
          `(() => { const el = ${query('schedule-spinner-static')}; return el.getBoundingClientRect().width > 0 && el.getAnimations().length === 0; })()`,
        ),
        'The reduced-motion glyph is hidden or moving',
      );
      click('watcher-tab-overview');
      assert(exists('bridge-list'));
      click('watcher-tab-schedules');
      completeLoad();
    } finally {
      await rm(delay, { force: true });
      browser('set', 'media', 'light');
    }
    click('watcher-tab-overview');
    const saved = scheduleDir + '.saved';
    let aside = false;
    try {
      await rename(scheduleDir, saved);
      aside = true;
      await showsState(clearSource, /folder not found|找不到排程資料夾/);
      namesSource('missing');
      activityWorks();
      await showsState(async () => {
        await clearSource();
        await writeFile(scheduleDir, 'synthetic non-directory', { flag: 'wx' });
      }, /Cannot read schedules|無法讀取排程/);
      namesSource('unreadable');
      activityWorks();
      await showsState(async () => {
        await clearSource();
        await mkdir(scheduleDir, { recursive: true });
      }, /No schedules|沒有排程/);
      namesSource('empty');
      activityWorks();
      await clearSource();
      await rename(saved, scheduleDir);
      aside = false;
      await writeFile(join(scheduleDir, 'broken.json'), '{');
      reloadSchedules();
      completeLoad();
      assert.match(text('schedules-view'), /Some records|部分紀錄/);
      assert(exists('schedule-row-sample-once'));
      namesSource('partial');
      activityWorks();
    } finally {
      if (aside) {
        try {
          const st = await lstat(scheduleDir);
          if (st.isDirectory()) await rmdir(scheduleDir);
          else if (st.isFile()) await rm(scheduleDir);
          // biome-ignore lint/correctness/noUnsafeFinally: a failed clean-up must stop the walk
          else throw new Error('Unexpected preview schedule source');
        } catch (error) {
          // biome-ignore lint/correctness/noUnsafeFinally: a failed clean-up must stop the walk
          if (error.code !== 'ENOENT') throw error;
        }
        await rename(saved, scheduleDir);
      } else await rm(join(scheduleDir, 'broken.json'), { force: true });
    }
    await openFresh();
    assert(exists('schedule-row-sample-once'));
    assert.equal(
      evaluate(`document.querySelector(${JSON.stringify(selector('schedule-ended'))}).getAttribute('aria-expanded')`),
      'false',
    );
    click('schedule-ended');
    const opensDetail = async css => {
      browser('click', css);
      await wait(750);
      const opened = exists('schedule-dialog');
      if (opened) closeDetail();
      return opened;
    };
    const endedOpens = await opensDetail(selector('schedule-row-sample-ended') + ' > div:nth-child(2) > :nth-child(2)');
    console.log(
      `NOTE pressing an active row's next time ${(await opensDetail(selector('schedule-time-sample-heartbeat-d'))) ? 'opens' : 'does not open'} the detail`,
    );
    if (endedOpens)
      console.log(
        'AC-2 PASSED: details by pointer and keyboard, run dates, spinner with and without motion, named source states, layout in both themes and widths, Activity round trip',
      );
    else {
      process.exitCode = 1;
      console.log(
        "AC-2 FAILED: pressing an ended row's second line does not open its detail; the other AC-2 checks passed",
      );
    }
    console.log('AC-2 NOT COVERED here: host or workspace switch (this preview has one host and one workspace)');
  }
  if (selected.includes(3)) {
    await openFresh();
    const before = [await snapshot(scheduleDir), await snapshot(fixtureDir)];
    reloadSchedules();
    completeLoad();
    const group = query('schedule-group');
    evaluate(`${group}.click()`);
    assert(!exists('schedule-row-sample-heartbeat-a'));
    evaluate(`${group}.click()`);
    assert(exists('schedule-row-sample-heartbeat-a'));
    click('schedule-ended');
    openEnded();
    clickRef(/button "(?:Close schedule details|關閉排程詳細資料)"/);
    click('schedule-ended');
    reloadSchedules();
    completeLoad();
    assert.deepEqual([await snapshot(scheduleDir), await snapshot(fixtureDir)], before);
    console.log(
      'AC-3 PASSED: heartbeat and ended group folding, a detail and a fresh read left schedule and watcher fixture names, bytes and metadata unchanged',
    );
  }
} finally {
  try {
    browser('close');
  } finally {
    await writeFile(catalogPath, catalogBefore);
    await rm(join(fixtureDir, '.schedule-delay'), { force: true });
    if (moved) {
      await rm(scheduleDir, { recursive: true, force: true });
      await rename(keptDir, scheduleDir);
    }
    console.log(`Restored ${catalogPath} and ${scheduleDir}`);
  }
}
