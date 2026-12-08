import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, lstat, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { createPaseoClient } from '@getpaseo/client';
import { FIXED_STATE, resolveSource } from '../server/state-root.ts';

const { values } = parseArgs({ options: {
  'base-url': { type: 'string' }, ac: { type: 'string' },
  screenshots: { type: 'string' }, 'installer-ref': { type: 'string', default: 'HEAD' },
} });
const ac = values.ac ?? 'all';
assert(/^(all|1|3|5|7)$/.test(ac), '--ac takes all, 1, 3, 5 or 7');
assert(values['base-url'], 'Pass --base-url=http://127.0.0.1:<port>/');
const url = new URL(values['base-url']);
assert.equal(url.href, `http://127.0.0.1:${url.port}/`, 'Only a loopback preview URL, http://127.0.0.1:<port>, is accepted');
const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const revision = git(plugin, 'rev-parse', 'HEAD');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const present = path => lstat(path).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });

async function ownedPreview() {
  for (const name of await readdir(join(plugin, 'dist')).catch(() => [])) {
    if (!/^preview\.[A-Za-z0-9]+$/.test(name)) continue;
    try {
      const run = JSON.parse(await readFile(join(plugin, 'dist', name, 'run.json'), 'utf8'));
      if (run.url !== url.origin || run.revision !== revision) continue;
      process.kill(run.pid, 0);
      return run;
    } catch { /* Not this owned preview. */ }
  }
}
const run = await ownedPreview();
assert(run?.userHome, 'Start the committed candidate with PREVIEW_REAL_READ=1 PREVIEW_USER_HOME=<home> npm run preview');
const userHome = await realpath(run.userHome);
const fixed = join(userHome, FIXED_STATE);
const syntheticHome = await readFile(join(userHome, '.watcher-preview-home'), 'utf8').catch(() => '') === 'synthetic\n';
assert(syntheticHome, `Refusing ${userHome}: acceptance runs only against a synthetic home (.watcher-preview-home)`);
const chrome = process.env.PREVIEW_CHROME_BIN;
assert(chrome, 'Set PREVIEW_CHROME_BIN to Chromium');
assert((await fetch(url.href)).ok, 'The preview daemon must already be listening');
console.log(`Script checkout ${revision}; preview user home ${userHome} (${syntheticHome ? 'synthetic marker present' : 'NO synthetic marker'})`);

const tool = process.env.PREVIEW_BROWSER_BIN ?? 'agent-browser';
const env = { ...process.env };
delete env.AGENT_BROWSER_RESTORE; delete env.AGENT_BROWSER_STATE; delete env.AGENT_BROWSER_SESSION_NAME;
const args = () => ['--json', '--session', `real-read-${process.pid}`, '--executable-path', chrome, '--allowed-domains', '127.0.0.1'];
function browser(...command) {
  const response = JSON.parse(execFileSync(tool, [...args(), ...command], { encoding: 'utf8', env, timeout: 20000 }));
  assert(response.success, response.error);
  return response.data;
}
const selector = id => `[data-testid="${id}"]`;
const click = id => browser('click', selector(id));
const evaluate = code => browser('eval', code).result;
const tree = () => browser('snapshot', '-i').snapshot;
const text = id => evaluate(`document.querySelector(${JSON.stringify(selector(id))})?.innerText ?? ''`);
const panelText = () => evaluate(`[...document.querySelectorAll('[data-testid="watcher-panel"]')].map(e => e.innerText).join('\\n')`);
const rowsText = () => evaluate(`[...document.querySelectorAll('[data-testid^="watcher-row-"]')].map(e => e.innerText).join('\\n')`);
const rowCount = () => evaluate(`document.querySelectorAll('[data-testid^="watcher-row-"]').length`);
function clickRef(pattern) {
  const ref = tree().split('\n').find(line => pattern.test(line))?.match(/\[ref=(\w+)/)?.[1];
  assert(ref, `Missing control ${pattern}`);
  browser('click', '@' + ref);
}
const panelShown = () => evaluate(`[...document.querySelectorAll('[data-testid="watcher-panel"]')].some(e => e.getBoundingClientRect().width > 0)`);
async function showPanel() {
  const steps = [/button "(?:Open watcher activity on the right|在右側開啟看守活動)"/, /button "(?:Open Explorer sidebar|打开[^"]*资源管理器[^"]*)"/, /button "(?:Watcher|值班|Watcher activity|看守活動)"/];
  for (let i = 0; i < 20 && !panelShown(); i++) {
    await wait(750);
    const step = steps.find(pattern => pattern.test(tree()));
    if (step) try { clickRef(step); } catch { /* The page changed between snapshots. */ }
  }
  assert(panelShown(), 'The watcher panel did not open');
}
const pressButton = name => browser('find', 'role', 'button', 'click', '--name', name);
async function closePanel() {
  pressButton('Close Explorer sidebar');
  await until('panel closed', () => !panelShown(), 10);
}
async function connect() {
  browser('open', url.href); browser('set', 'viewport', '1440', '900');
  for (let i = 0; i < 24 && !/"(?:Direct connection|直接連接|直接连接)"|Watcher preview/i.test(tree()); i++) await wait(250);
  if (/"(?:Direct connection|直接連接|直接连接)"/i.test(tree())) {
    clickRef(/"(?:Direct connection|直接連接|直接连接)"/i);
    const shot = tree().split('\n');
    const ref = pattern => shot.find(line => pattern.test(line))?.match(/\[ref=(\w+)/)?.[1];
    browser('fill', '@' + ref(/textbox "Host"/), '127.0.0.1'); browser('fill', '@' + ref(/textbox "(?:Port|連接埠|端口)"/), url.port);
    clickRef(/button "(?:Connect|連線|連接|连接)"/);
  }
  browser('wait', '--text', 'Watcher preview', '--timeout', '10000'); browser('find', 'text', 'Watcher preview', 'click', '--exact');
  await showPanel();
}
function shoot(name) {
  if (!values.screenshots) return;
  browser('screenshot', selector('watcher-panel'), join(resolve(values.screenshots), name + '.png'));
}
const until = async (what, check, seconds = 25) => {
  for (let i = 0; i < seconds * 2; i++) { if (check()) return; await wait(500); }
  assert.fail(`Timed out waiting for ${what}:\n${panelText().slice(0, 600)}`);
};

const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const agents = { parent: 'synthetic-parent', active: 'synthetic-active', archived: 'synthetic-archived', untitled: 'synthetic-untitled', missing: 'synthetic-missing', toArchive: 'synthetic-to-archive' };
const watches = [
  ['w-a00001', agents.active, agents.parent], ['w-a00002', agents.untitled, agents.active],
  ['w-a00003', agents.archived, agents.active], ['w-a00004', agents.missing, 'synthetic-missing-owner'],
  ['w-a00005', agents.toArchive, agents.parent],
];
const decoys = {
  'channel.json': JSON.stringify({ id: 'w-a00001', target: 'must-not-render', host: 'local', created_at: stamp, status: 'active' }),
  'tick.log': 'unused', 'watches/w-a00001.lock': 'unused', 'continuity/note.md': 'unused',
};
async function seed() {
  assert(syntheticHome, 'Refusing to write state into a home without the synthetic marker');
  assert(!await present(fixed), `${fixed} already exists; remove the synthetic state first`);
  const staging = fixed + '-staged';
  await mkdir(join(staging, 'watches'), { recursive: true }); await mkdir(join(staging, 'continuity'));
  const files = {
    'alerts.log': watches.map(([id, target]) => `${stamp} ACK watch=${id} fixed-location-${target}`).join('\n') + '\n',
    'heartbeat.json': JSON.stringify({ finished: stamp, result: 'ok' }), ...decoys,
  };
  for (const [id, target, owner] of watches) files[`watches/${id}.json`] = JSON.stringify({ id, target, host: 'local', created_at: stamp, status: 'active', alert_to: owner, alert_to_host: 'local' });
  for (const [name, body] of Object.entries(files)) await writeFile(join(staging, name), body, { mode: 0o444 });
  for (const dir of ['watches', 'continuity', '.']) await chmod(join(staging, dir), 0o555);
  await mkdir(dirname(fixed), { recursive: true }); await rename(staging, fixed);
}
async function fingerprint(root) {
  return Promise.all((await readdir(root, { recursive: true })).sort().map(async name => {
    const info = await lstat(join(root, name));
    return [name, info.mode, info.mtimeMs, info.isFile() ? sha(await readFile(join(root, name))) : null];
  }));
}
const unlock = async () => { for (const dir of [fixed, join(fixed, 'watches'), join(fixed, 'continuity')]) await chmod(dir, 0o755).catch(() => {}); };

async function installerParity() {
  const source = git(plugin, 'show', `${values['installer-ref']}:watcher/install.py`);
  const constant = source.match(/^FIXED_STATE = Path\("([^"]+)"\)$/m)?.[1];
  assert(constant, `FIXED_STATE not found in watcher/install.py at ${values['installer-ref']}`);
  assert.equal(FIXED_STATE, constant);
  const scratch = await realpath(join(userHome, '..'));
  const home = join(scratch, `parity-home-${process.pid}`);
  const real = join(scratch, `parity-real-${process.pid}`);
  await mkdir(real, { recursive: true }); await mkdir(join(home, dirname(FIXED_STATE)), { recursive: true });
  await symlink(real, join(home, FIXED_STATE));
  const saved = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = join(scratch, 'unrelated-xdg-state');
  try {
    const installer = execFileSync('python3', ['-c', 'from pathlib import Path; import sys; print((Path.home() / Path(sys.argv[1])).resolve())', constant],
      { encoding: 'utf8', env: { ...process.env, HOME: home } }).trim();
    const panel = await resolveSource(undefined, home);
    assert.deepEqual(panel, { kind: 'fixed', directory: installer });
    assert.equal(installer, real);
    console.log(`AC-1 resolver parity with installer ${values['installer-ref']}: ${constant}; HOME-relative, XDG ignored, trusted alias resolved to the same folder`);
  } finally {
    if (saved === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = saved;
    await rm(home, { recursive: true }); await rm(real, { recursive: true });
  }
}

function assertMissing(label) {
  const content = text('watcher-not-found');
  for (const part of ['Watcher data not found', '~/.local/state/delegated-engineering/watcher', 'watcher/README.md', 'Delegated Engineering', '看守活動']) assert(content.includes(part), `${label}: missing "${part}" in ${content}`);
  assert.equal(rowCount(), 0, `${label}: rows shown beside the missing-state guide`);
}

try {
  {
    const want = n => ac === 'all' || ac === String(n);
    if (want(1)) await installerParity();
    assert(!await present(fixed), `${fixed} already exists; this run starts from an absent state`);
    await connect();
    assert(want(1) || want(3) || want(5) || want(7));
    if (want(7)) {
      await until('missing-state guide', () => text('watcher-not-found'));
      assertMissing('Activity'); shoot('not-found-activity');
      browser('set', 'media', 'light'); await wait(800); assertMissing('Activity light'); shoot('not-found-light');
      browser('set', 'media', 'dark'); await wait(800); assertMissing('Activity dark again');
      console.log('AC-7 390px phone width: SKIPPED, known limit (Captain amendment 4): the Captain checks phone wrapping on his phone after install');
      console.log('AC-7 light theme: guide legible in light and dark. Installed Traditional Chinese is unavailable in Paseo 0.18.1 (known limit, PR #115); zh-Hant text is covered by the component test only');
      click('watcher-tab-schedules'); await until('guide on Schedules', () => text('watcher-not-found'));
      assertMissing('Schedules'); click('watcher-tab-activity');
      console.log('AC-7 missing state: guide, expected path, package and label on both tabs; no rows');
    }
    await seed();
    await until('four fixed-location rows', () => rowCount() === watches.length, 30);
    await until('health strip', () => text('watcher-health-state'));
    console.log('AC-1 fixed location: Activity rows and health read with no fixture and no setting');
    click('watcher-tab-schedules');
    await until('host schedules', () => text('schedules-view').includes('Preview heartbeat A'), 15);
    console.log('AC-1 Schedules: the same host\'s heartbeat schedule loaded'); click('watcher-tab-activity');
    if (want(3)) {
      const before = await fingerprint(fixed);
      await wait(12000);
      assert.deepEqual(await fingerprint(fixed), before);
      assert(!panelText().includes('must-not-render'), 'A forbidden file was rendered');
      await unlock();
      const leaf = join(fixed, 'watches', 'w-a00001.json');
      const original = await readFile(leaf, 'utf8');
      await rm(leaf); await symlink(join(fixed, 'channel.json'), leaf);
      await wait(13000);
      assert(!panelText().includes('must-not-render'), 'A linked watch input was followed');
      await rm(leaf); await writeFile(leaf, original, { mode: 0o444 });
      console.log('AC-3 read-only tree unchanged across polls (names, modes, mtimes, bytes); forbidden decoy never rendered; linked watch input not followed');
    }
    if (want(5)) {
      await until('titled rows', () => rowsText().includes('Preview active agent'), 25);
      const rows = rowsText();
      for (const id of [agents.archived, agents.untitled, agents.missing]) assert(rows.includes(id), `Expected the full ID ${id} as the label in:\n${rows}`);
      const host = createPaseoClient({ url: `ws://${url.host}/ws`, connectTimeoutMs: 5000 });
      try {
        await host.connect();
        const direct = (await host.agents.ref(agents.archived).refresh())?.agent;
        assert(direct?.archivedAt, 'The archived seed must resolve by direct ID');
        console.log(`AC-5 archived agent: direct lookup kept title "${direct.title}"; plugin label rendered ${rows.includes('Preview archived agent') ? 'its title (in the client list)' : 'its full ID (not in the client list)'}`);
      } finally { await host.close(); }
      await until('titled agent before archive', () => rowsText().includes('Archive me from the client'), 25);
      const archiver = createPaseoClient({ url: `ws://${url.host}/ws`, connectTimeoutMs: 5000 });
      try {
        await archiver.connect();
        const listed = async () => { const result = await archiver.agents.list(); return result.entries.map(entry => entry.agent.id); };
        assert((await listed()).includes(agents.toArchive), 'The agent must be in the client list before the archive action');
        const { archivedAt } = await archiver.agents.ref(agents.toArchive).archive();
        const after = await listed();
        const direct = (await archiver.agents.ref(agents.toArchive).refresh())?.agent;
        assert(archivedAt && direct?.archivedAt, 'Archive must keep the record readable by direct ID');
        console.log(`AC-5 archive action: client list membership before=true after=${after.includes(agents.toArchive)}; direct lookup keeps archivedAt`);
      } finally { await archiver.close(); }
      await until('label after archive', () => !rowsText().includes('Archive me from the client'), 25);
      console.log(`AC-5 after archive the plugin renders ${rowsText().includes(agents.toArchive) ? 'the full ID' : 'the title'}`);
      click('watcher-by-agent');
      await until('grouped registrars', () => panelText().includes('Preview parent agent') && panelText().includes('synthetic-missing-owner'), 15);
      shoot('by-agent');
      console.log('AC-5 titles on matched IDs; full ID on untitled, archived and absent snapshots; parent group shown; unknown registrar keeps its full ID');
      console.log('AC-5 offline host and ambiguous host label fallback to the full ID: SKIPPED, known limit (Captain amendment 5): proved by the resolver unit test only, not exercised in the built UI');
    }
    if (want(7)) {
      await unlock(); await chmod(fixed, 0o000);
      await until('read failure', () => !text('watcher-not-found') && /Could not load activity|Refresh failed|無法載入|重新整理失敗/.test(panelText()), 25);
      assert(!text('watcher-not-found'), 'A present but unreadable source must not show the missing-state guide');
      console.log('AC-7 unreadable present directory stays on the read-failure branch, not "not found"');
      await chmod(fixed, 0o755); await rm(fixed, { recursive: true, force: true });
      await until('missing guide after removal', () => text('watcher-not-found'), 25);
      console.log('AC-7 absent again shows the guide');
      await closePanel(); await seed(); await showPanel();
      await until('rows after reopening the panel with state added', () => rowCount() === watches.length, 40);
      console.log('AC-7 reopen: panel closed, state added, panel reopened with no page reload; Activity rows load');
    }
  }
} finally {
  await unlock().catch(() => {});
  await rm(fixed, { recursive: true, force: true }).catch(() => {});
  try { browser('close'); } catch { /* No browser was launched. */ }
}
