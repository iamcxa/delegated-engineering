import { walkPanel } from './accept-panel.mjs';
import { openPart, editInstructions } from './step-controls.mjs';
// Drive the actual panel and RPC handlers on a disposable copy of the project's pages.
import {
  walkMount,
  walkFrame,
  walkPageEdits,
  walkDrafts,
  walkTracing,
  walkResultHelp,
  walkFirstResult,
} from './accept-trial.mjs';
import { walkAll, walkLocked } from './accept-all.mjs';
import { walkRestored } from './accept-restored.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { batch } from '../../workflow-core/dist/writer.mjs';

const deps = createRequire(
  join(resolve(process.env.WATCHER_BROWSER_DEPS ?? process.env.WATCHER_PREVIEW_DEPS), 'package.json'),
);
const { chromium, webkit } = deps('playwright-core');
const preview = spawn(process.execPath, [fileURLToPath(new URL('editor.mjs', import.meta.url))], {
  env: { ...process.env, FLOW_SYNTHETIC_SKILLS: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser,
  scratch,
  checks = 0;
const check = (ok, label) => {
  assert.ok(ok, label);
  checks++;
  console.log('PASS ' + label);
};
try {
  const { url, scratch: folder } = JSON.parse((await once(preview.stdout, 'data'))[0]);
  scratch = folder;
  const de = fileURLToPath(new URL('../../bin/de', import.meta.url));
  const path = 'docs/dev/README.md',
    file = join(folder, path),
    before = await readFile(file, 'utf8');
  browser =
    process.env.WATCHER_BROWSER === 'webkit'
      ? await webkit.launch()
      : await chromium.launch({ headless: true, executablePath: process.env.WATCHER_CHROME_BIN });
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const f = page.frameLocator('iframe'),
    act = id => f.locator('[data-act="' + id + '"]').first();
  const openStep = async id =>
    f
      .locator('[data-act=step][data-arg="' + id + '"]')
      .first()
      .click();
  const saved = async () => {
    await act('save').click();
    await f.locator('.state').filter({ hasText: 'Saved:' }).waitFor();
  };
  await walkMount({ browser, url, check });
  await walkFrame({ browser, check });
  await walkPageEdits({ browser, check });
  await walkDrafts({ browser, check });
  await walkPanel({ browser, check, out: process.env.FLOW_PANEL_OUT });
  await walkTracing({ browser, check, out: process.env.FLOW_TRIAL_OUT });
  await walkResultHelp({ browser, check, out: process.env.FLOW_TRIAL_OUT });
  await walkFirstResult({ browser, check });
  await walkLocked({ browser, check });
  await walkAll({ browser, url, check, out: process.env.FLOW_ALL_OUT });
  await page.goto(url);
  await openStep('build');
  check(!(await f.locator('.cv').innerText()).includes('no result leads here yet'), 'verify passes forward to review');
  await openPart(f, 'describe');
  await f.locator('[data-field=describe]').fill('Build on the reviewed plan.');
  await act('changes').click();
  await act('undo').click();
  await act('drop').click();
  check(
    (await f.locator('[data-field=describe]').inputValue()) ===
      'A worker builds the whole outcome in its own worktree; he tries it when there is something to try.',
    'Undo restores the saved description',
  );
  await f.locator('[data-field=describe]').fill('Build on the reviewed plan.');
  await saved();
  const action = { kind: 'describe', workflow: 'dev', stage: 'build', text: 'Build on the reviewed plan.' };
  const after = await readFile(file, 'utf8');
  check(
    after === batch({ pages: { [path]: before }, actions: [action] }).pages[path],
    'panel save equals browser writer bytes',
  );
  const reference = join(folder, 'reference');
  await mkdir(join(reference, 'docs/dev'), { recursive: true });
  await writeFile(join(reference, path), before);
  const cli = spawnSync(de, ['flow', 'apply', reference], {
    input: JSON.stringify({ base: { [path]: createHash('sha256').update(before).digest('hex') }, actions: [action] }),
  });
  check(
    cli.status === 0 && (await readFile(join(reference, path), 'utf8')) === after,
    'de flow apply produces identical bytes',
  );
  await f.locator('[data-field=describe]').fill('My pending edit.');
  await page.reload();
  await act('restore').click();
  check(
    (await f.locator('[data-field=describe]').inputValue()) === 'My pending edit.',
    'unfinished draft returns on this device',
  );
  const other = after.replace('Build on the reviewed plan.', 'Changed on disk.');
  await writeFile(file, other);
  await act('save').click();
  await act('continue').click();
  check(
    await f
      .locator('.drawer')
      .innerText()
      .then(t => t.includes('Changed on disk.') && t.includes('My pending edit.')),
    'both sides of a changed field remain visible',
  );
  check((await readFile(file, 'utf8')) === other, 'stale save writes nothing');
  await act('mine').click();
  await saved();
  await f.locator('[data-act=plus][data-arg=build]').click();
  await f.locator('#name').fill('Peer check');
  await act('insert').click();
  await (await editInstructions(f)).fill('Compare the reviewed result.');
  await saved();
  await act('back-text').click();
  check((await readFile(file, 'utf8')).includes('Compare the reviewed result.'), 'added step and instructions saved');
  await openPart(f, 'result');
  await f.locator('#result').fill('Accepted');
  await f.locator('#dest').selectOption('verify');
  await act('route').click();
  await saved();
  check((await readFile(file, 'utf8')).includes('label: "Accepted"'), 'result and destination saved');
  await openPart(f, 'menu');
  await act('del').click();
  await act('delete').click();
  await saved();
  check(!(await readFile(file, 'utf8')).includes('name: peer-check'), 'delete saves the surviving steps');
  await f.locator('[data-act=plus][data-arg=verify]').click();
  await f.locator('#name').fill('Second look');
  await act('insert').click();
  await saved();
  check((await readFile(file, 'utf8')).includes('name: second-look'), 'a step inserted on a named result is saved');
  const out = process.env.FLOW_ACCEPT_OUT;
  for (const [width, stage] of [
    [1280, 'build'],
    [390, 'verify'],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    if (width < 760 && (await act('close').isVisible())) await act('close').click();
    await openStep(stage);
    const picker = f.getByRole('combobox', { name: 'Find or add a skill' });
    await openPart(f, 'skill');
    await picker.click();
    await f.getByRole('option', { name: /sample-project/ }).waitFor();
    if (out) {
      await mkdir(out, { recursive: true });
      await page.screenshot({ path: join(out, `paseo-skill-picker-${width}.png`) });
    }
    await picker.fill('specimen');
    await picker.press('ArrowDown');
    await picker.press('Enter');
    check(
      (await f.locator('.step-line b').filter({ hasText: 'sample-project' }).count()) === 1,
      'pick by description at ' + width,
    );
    await openPart(f, 'skill');
    await picker.fill('sample-project');
    await picker.press('Enter');
    check(
      (await f.locator('.skill-picker .bad').innerText()).includes('already uses') &&
        (await picker.inputValue()) === 'sample-project',
      'duplicate keeps the typed search at ' + width,
    );
    await picker.fill('sample-new-' + width);
    await picker.press('Escape');
    check((await picker.getAttribute('aria-expanded')) === 'false', 'Escape closes the list at ' + width);
    await picker.click();
    await f.getByRole('option', { name: 'Add sample-new-' + width }).click();
    await saved();
    const actual = await readFile(file, 'utf8');
    check(
      actual.includes('sample-new-' + width) &&
        actual.includes('sample-project') &&
        !actual.includes('Inspect a synthetic specimen.'),
      'picked and typed skills saved by name at ' + width,
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  if (out) {
    await mkdir(out, { recursive: true });
    for (const width of [1280, 390])
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({
          locale: width === 390 ? 'zh-TW' : 'en-US',
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        const shot = await context.newPage();
        await shot.goto(url);
        const inner = shot.frameLocator('iframe');
        await inner.locator('.node').first().waitFor();
        if (width === 1280) await inner.locator('[data-act=step][data-arg=verify]').click();
        await shot.screenshot({ path: join(out, `paseo-steps-${theme}-${width}.png`) });
        if (width === 390) {
          await inner.locator('[data-act=step][data-arg=verify]').click();
          await shot.screenshot({ path: join(out, `paseo-step-panel-${theme}-390.png`) });
          await inner.locator('[data-act=close]').click();
        }
        if (width < 760) await inner.locator('[data-act=more]').click();
        await inner.locator('[data-act=all]').click();
        await inner.locator('.fcard').first().waitFor();
        await shot.screenshot({ path: join(out, `paseo-project-workflows-${theme}-${width}.png`) });
        if (process.env.FLOW_DESIGN) {
          await shot.goto('file://' + join(process.env.FLOW_DESIGN, 'de.html'));
          if (theme === 'dark' && !(await shot.locator('html').getAttribute('class')).includes('dark'))
            await shot.locator('[data-act=s-dark]').click();
          await shot.screenshot({ path: join(out, `paseo-mock-${theme}-${width}.png`) });
        }
        await context.close();
      }
  }
  await page.setViewportSize({ width: 1180, height: 900 });
  await act('all').click();
  check(
    await f.locator('.flows').evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth),
    'project workflows fit the canvas at 1180',
  );
  const offline = join(folder, 'offline.html');
  const view = spawnSync(de, ['flow', 'view', 'dev', folder, '--out', offline, '--no-open'], { encoding: 'utf8' });
  assert.equal(view.status, 0, view.stderr);
  const reader = await ctx.newPage();
  await reader.goto(pathToFileURL(offline).href);
  const readonly = reader.frameLocator('iframe');
  await readonly.locator('[data-act=step][data-arg=verify]').click();
  check(
    (await readonly.locator('.side h2').innerText()) === 'verify' &&
      (await readonly.locator('[data-act=save]').count()) === 0,
    'de flow view opens read-only from a local file',
  );
  await readonly.locator('[data-act=all]').click();
  check(
    (await readonly.locator('.fcard').count()) === 6 && !(await readonly.locator('[data-act=new]').count()),
    'read-only list has no New workflow',
  );
  await reader.close();
  await page.setViewportSize({ width: 1280, height: 900 });
  await walkRestored({ browser, url, folder, out, check });
  // Start with an actually empty project. All writes below use the same plugin RPC.
  await rm(join(folder, 'docs'), { recursive: true, force: true });
  await page.reload();
  await f.locator('.empty').waitFor();
  if (out) {
    for (const width of [1280, 390])
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({
          locale: width === 390 ? 'zh-TW' : 'en-US',
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        const shot = await context.newPage();
        await shot.goto(url);
        await shot.frameLocator('iframe').locator('.empty').waitFor();
        await shot.screenshot({ path: join(out, `paseo-empty-${theme}-${width}.png`) });
        if (process.env.FLOW_DESIGN) {
          await shot.goto(pathToFileURL(join(process.env.FLOW_DESIGN, 'de-empty.html')).href);
          if (theme === 'dark' && !(await shot.locator('html').getAttribute('class')).includes('dark'))
            await shot.locator('[data-act=s-dark]').click();
          await shot.screenshot({ path: join(out, `paseo-empty-mock-${theme}-${width}.png`) });
        }
        await context.close();
      }
  }
  const make = async (title, first) => {
    await act('new').click();
    await f.locator('[data-new=title]').fill(title);
    await f.locator('[data-new=first]').fill(first);
    await act('create').click();
    await f.locator('.phead').filter({ hasText: first }).waitFor();
  };
  await make('Plan work', 'Read request');
  await act('all').click();
  await make('Ship work', 'Build it');
  await saved();
  const plan = 'plan-work',
    ship = 'ship-work',
    first = 'read-request';
  const fileOf = name => join(folder, 'docs', name, 'README.md');
  const pair = async () =>
    Object.fromEntries(
      await Promise.all(
        [plan, ship].map(async name => ['docs/' + name + '/README.md', await readFile(fileOf(name), 'utf8')]),
      ),
    );
  const created = await pair();
  const blank = await (await editInstructions(f)).inputValue();
  await act('back-text').click();
  check(
    blank === '' &&
      (await f.locator('[data-act=step]>.dim').first().innerText()) === '' &&
      created['docs/ship-work/README.md'].includes('Write here what a worker does') &&
      (await act('save').isDisabled()),
    'untouched instructions have an empty field, blank card and original bytes',
  );
  check(
    Object.values(created).every(t => t.includes('terminal: true')),
    'empty project saves two new workflow pages',
  );
  const compareSave = async (actions, label) => {
    const before = await pair(),
      want = batch({ pages: before, actions }).pages;
    await saved();
    const after = await pair();
    check(equalPages(after, { ...before, ...want }), label);
  };
  const equalPages = (a, b) => Object.keys(a).every(k => a[k] === b[k]);
  await act('start').click();
  await f.locator('#source').selectOption(plan + '/' + first);
  await compareSave(
    [{ kind: 'link', workflow: plan, stage: first, to: ship, wait: false }],
    'Start joins both pages in one save with writer-identical bytes',
  );
  await act('all').click();
  await f.locator('.hand').first().waitFor();
  if (out) await page.screenshot({ path: join(out, 'paseo-workflows-light-1280.png') });
  await f.locator('.fcard[data-arg="' + plan + '"]').click();
  await openStep(first);
  await openPart(f, 'link');
  await f.locator('#step-link').selectOption('');
  await compareSave(
    [{ kind: 'unlink', workflow: plan, stage: first }],
    'removing a hand-off saves both pages together',
  );
  await openPart(f, 'link');
  await f.locator('#step-link').selectOption(ship);
  await openPart(f, 'route:done');
  await f.locator('[data-result=done]').selectOption('end');
  await compareSave(
    [
      { kind: 'link', workflow: plan, stage: first, to: ship, wait: true },
      { kind: 'result', workflow: plan, stage: first, label: 'done', to: 'done' },
    ],
    'a joining step waits for and routes the result',
  );
  await openPart(f, 'link');
  await f.locator('#step-link').selectOption('');
  await saved();
  await act('end').click();
  await f.locator('#end-link').selectOption(ship);
  await saved();
  const joined = await pair();
  check(
    joined['docs/' + plan + '/README.md'].includes('Do not wait for it.') &&
      joined['docs/' + ship + '/README.md'].includes(plan + '/hand-to-ship-work'),
    'End creates a final working hand-off and admits it on the other page',
  );
  for (const name of [plan, ship]) {
    const valid = spawnSync('spacedock', ['status', '--validate', '--workflow-dir', 'docs/' + name], {
      cwd: folder,
      encoding: 'utf8',
    });
    check(valid.status === 0 && valid.stdout.trim() === 'VALID', 'spacedock validation for ' + name);
    const checked = spawnSync(de, ['flow', 'check', name, folder], { encoding: 'utf8' });
    check(checked.status === 0, 'de flow check for ' + name + ': ' + checked.stdout.trim());
  }
  if (out) {
    for (const [width, theme] of [
      [390, 'light'],
      [390, 'dark'],
      [1280, 'dark'],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme });
      if (width < 760) await act('more').click();
      await act('all').click();
      await page.screenshot({ path: join(out, `paseo-workflows-${theme}-${width}.png`) });
      await f.locator('.fcard').first().click();
    }
  }
  check(errors.length === 0, errors.length ? errors.join(' | ') : 'no browser page errors');
  console.log(checks + ' browser checks passed');
} finally {
  await browser?.close();
  preview.kill();
  if (scratch) await rm(scratch, { recursive: true, force: true });
}
