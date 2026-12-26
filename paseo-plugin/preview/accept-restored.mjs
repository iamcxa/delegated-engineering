import { openPart, editInstructions } from './step-controls.mjs';
// Exercise the shared editor through the same Paseo panel and server as the trial.
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export async function walkRestored({ browser, url, folder, out, check }) {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
  const tab = await context.newPage();
  tab.setDefaultTimeout(6000);
  const frame = tab.frameLocator('iframe'),
    at = id => frame.locator('[data-act="' + id + '"]').first();
  const stage = id =>
    frame
      .locator('[data-act=step][data-arg="' + id + '"]')
      .first()
      .click();
  const state = frame.locator('.state'),
    side = frame.locator('.side'),
    field = id => frame.locator('[data-field="' + id + '"]');
  const save = async () => {
    await at('save').click();
    await state.filter({ hasText: 'Saved:' }).waitFor();
  };
  const select = async (workflow, id) => {
    await frame.locator('#flow').selectOption(workflow);
    if (id) await stage(id);
  };
  const pagePath = w => join(folder, 'docs', w, 'README.md');
  const original = await readFile(pagePath('dev'), 'utf8');
  const screenshots = async name => {
    if (!out) return;
    for (const width of [1280, 390]) {
      await tab.setViewportSize({ width, height: 900 });
      await tab.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      if (name === 'return') await frame.locator('[data-back]').evaluate(el => el.scrollIntoView({ block: 'center' }));
      if (name === 'condition') await field('if').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await tab.screenshot({ path: join(out, 'paseo-' + name + '-' + width + '.png') });
    }
    await tab.setViewportSize({ width: 1280, height: 900 });
  };
  const rpcMock = async (handler, fn) => {
    const route = async r => {
      const name = r.request().postDataJSON().name;
      if (!(await handler(name, r))) await r.continue();
    };
    await tab.route('**/rpc', route);
    try {
      await fn();
    } finally {
      await tab.unroute('**/rpc', route);
    }
  };
  try {
    await writeFile(
      pagePath('dev'),
      original.replace('    - name: build', '    - name: build\n      if: "Existing condition"'),
    );
    await tab.goto(url);
    await stage('build');
    await openPart(frame, 'if');
    await field('if').fill('The work needs a second pass.');
    await save();
    check(
      (await readFile(pagePath('dev'), 'utf8')).includes('if: "The work needs a second pass."') &&
        (await frame
          .locator('.node[data-arg=build]')
          .innerText()
          .then(s => s.includes('Only under a condition'))),
      'a condition is drawn and saved',
    );
    await screenshots('condition');
    await field('if').fill('');
    await save();
    assert(!(await readFile(pagePath('dev'), 'utf8')).includes('The work needs a second pass.'));
    await openPart(frame, 'result');
    await frame.locator('[value=back]').check();
    await frame.locator('[data-back]').selectOption('scope');
    await frame.locator('[data-rounds]').fill('3');
    await frame.locator('[data-rounds]').press('Tab');
    await save();
    await screenshots('return');
    check((await readFile(pagePath('dev'), 'utf8')).includes('feedback-to: scope'), 'set a return and limit');
    await frame.locator('[data-back]').selectOption('');
    assert.equal(await frame.locator('[data-rounds]').count(), 0);
    await save();
    await stage('verify');
    check(
      (await side.innerText()).includes('A new worker') &&
        (await side.getByText(/works in a separate copy/).count()) === 1,
      'dev verify names a fresh worker with its own working copy',
    );
    await select('docs', 'verify');
    await at('problems').click();
    await frame
      .locator('.drawer')
      .filter({ hasText: 'This return has no limit.' })
      .getByRole('button', { name: 'verify' })
      .click();
    check(
      await frame.locator('[data-rounds]').evaluate(el => el === el.ownerDocument.activeElement),
      'docs verify note opens the limit field',
    );
    check(
      (await frame.locator('[data-limit] option:checked').innerText()) === 'Not chosen yet',
      'an omitted limit action is shown as undecided',
    );
    await frame.locator('[data-limit]').selectOption('ask');
    await save();
    await select('plan');
    await at('end').click();
    check(
      (await side.getByRole('button', { name: /filed.*Development workflow/ }).count()) === 1,
      'plan terminal hand-off is on End',
    );
    assert.equal(await side.getByText('How a plan finishes', { exact: true }).count(), 1);
    assert.equal(await side.getByText('The last stage hands to', { exact: true }).count(), 1);
    await screenshots('last-hand');
    await side.getByRole('button', { name: /filed.*Development workflow/ }).click();
    await openPart(frame, 'describe');
    await field('describe').fill('Send the agreed plan.');
    await save();
    assert((await readFile(pagePath('plan'), 'utf8')).includes('Send the agreed plan.'));
    await select('dev');
    await at('start').click();
    assert((await side.innerText()).includes('Planning workflow · filed'));
    await at('all').click();
    assert.equal(await frame.locator('.hand[data-source="learn/closed"]').getAttribute('data-arg'), 'dev/scope');
    await frame.locator('.fcard[data-arg=dev]').click();
    await stage('review');
    await openPart(frame, 'route:REJECTED');
    const answers = await frame.locator('[data-result=REJECTED] option').evaluateAll(els => els.map(o => o.value));
    await openPart(frame, 'result');
    await frame.locator('[value=back]').check();
    const backs = await frame.locator('[data-back] option').evaluateAll(els => els.map(o => o.value));
    check(
      answers.includes('learn') &&
        answers.includes('build') &&
        !answers.includes('end') &&
        !backs.includes('review') &&
        backs.includes('build'),
      'waited answers and returns offer only destinations the writer accepts',
    );
    await stage('build');
    await openPart(frame, 'describe');
    const before = await field('describe').inputValue();
    await field('describe').fill('Inspect the draft value.');
    await at('changes').click();
    check(
      await frame
        .locator('.drawer')
        .innerText()
        .then(s => s.includes('Development workflow') && s.includes('build') && s.includes('Inspect the draft value.')),
      'drawer identifies workflow, step and proposed value',
    );
    await field('describe').fill(before);
    check(
      (await at('save').isDisabled()) && !(await at('changes').count()),
      'restoring a field to its saved value removes the draft',
    );
    await (await editInstructions(frame)).fill('~~~');
    check(
      (await frame
        .locator('.reader .field-error')
        .innerText()
        .then(s => s.includes('code fences'))) && (await at('save').isDisabled()),
      'refused instructions retain input and explain the field',
    );
    await at('back-text').click();
    if (!(await at('discard-all').isVisible())) await at('changes').click();
    await at('discard-all').click();
    await at('confirm-discard').click();
    await openPart(frame, 'describe');
    await field('describe').fill('A refused save should stay here.');
    await rpcMock(
      async (name, r) => {
        if (name !== 'flow.editor.apply') return false;
        await r.fulfill({
          json: {
            status: 'refused',
            kind: 'locked',
            reason: 'low-level details',
            actionIndex: 0,
            path: 'docs/dev/README.md',
          },
        });
        return true;
      },
      async () => {
        await at('save').click();
        await side.locator('.field-error').filter({ hasText: 'permissions' }).waitFor();
      },
    );
    assert(!(await state.innerText()).includes('low-level details'));
    await at('discard-all').click();
    await at('cancel-discard').click();
    assert.equal(await field('describe').inputValue(), 'A refused save should stay here.');
    await at('discard-all').click();
    await at('confirm-discard').click();
    check(
      (await field('describe').inputValue()) === before && (await at('save').isDisabled()),
      'discard after a refusal asks once and restores the saved page',
    );
    await field('describe').fill('A save with no receipt.');
    await rpcMock(
      async (name, r) => {
        if (name !== 'flow.editor.apply') return false;
        await r.abort();
        return true;
      },
      async () => {
        await at('save').click();
        await state.filter({ hasText: 'unknown whether' }).waitFor();
        check(
          (await state.innerText()).includes('docs/dev/README.md'),
          'a missing save receipt names the uncertain pages',
        );
      },
    );
    await at('reload').click();
    await field('describe').waitFor();
    assert.equal(await field('describe').inputValue(), 'A save with no receipt.');
    await rpcMock(
      async (name, r) => {
        if (name !== 'flow.editor.apply') return false;
        await r.fulfill({ json: { status: 'saved', current: { pages: {} } } });
        return true;
      },
      async () => {
        await at('save').click();
        await state.filter({ hasText: 'unknown whether' }).waitFor();
      },
    );
    await at('reload').click();
    await field('describe').waitFor();
    assert.equal(await field('describe').inputValue(), 'A save with no receipt.');
    const bytes = await readFile(pagePath('dev'), 'utf8');
    await writeFile(pagePath('dev'), bytes + '\n');
    await at('save').click();
    await at('continue').waitFor();
    check((await state.innerText()).includes('docs/dev/README.md'), 'a stale save identifies the changed page');
    await at('discard-all').click();
    await at('confirm-discard').click();
    await frame.locator('[data-act=plus][data-arg=build]').click();
    await frame.locator('#name').fill('Enter the step');
    await frame.locator('#name').press('Escape');
    await frame.locator('[data-act=plus][data-arg=build]').click();
    assert.equal(await frame.locator('#name').inputValue(), 'Enter the step');
    await frame.locator('#name').press('Enter');
    check(
      (await side.locator('h2').innerText()).includes('Enter the step'),
      'Escape keeps unfinished input and Enter submits the one-line form',
    );
    await at('changes').click();
    await at('discard-all').click();
    await at('confirm-discard').click();
    const broken = pagePath('broken-sample');
    await mkdir(join(folder, 'docs/broken-sample'), { recursive: true });
    await writeFile(broken, Buffer.from([0xff, 0xfe]));
    await tab.reload();
    await frame.locator('.unreadable').filter({ hasText: 'UTF-8' }).waitFor();
    check(
      (await frame.locator('[data-act=step][data-arg=build]').count()) === 1,
      'a damaged page is named while the sound workflow still opens',
    );
    await screenshots('damaged');
    await rm(join(folder, 'docs/broken-sample'), { recursive: true });
    await at('reread').click();
    await frame.locator('.unreadable').waitFor({ state: 'detached' });
    // The build step lists its own hooks; a second steps key would make the page unreadable.
    const hooked = bytes.replace(
      /(\n {4}- name: build\n(?: {6}.*\n)*? {6}steps:\n)(?: {8}.*\n)+/,
      '$1        - uses: example-hook\n          at: before\n          if: "approved"\n',
    );
    assert.notEqual(hooked, bytes, 'the build step has no steps block');
    const demo = hooked.replace('calls: "review"', 'calls: "missing-example"');
    await writeFile(pagePath('dev'), demo);
    await writeFile(join(folder, '.delegated-engineering.yaml'), 'extensions:\n  dev: [example-hook]\n');
    await tab.reload();
    await stage('build');
    check(
      (await side.innerText()).includes('example-hook · On · Before the stage · Runs only if approved'),
      'Paseo shows extension timing, condition and project setting',
    );
    await stage('review');
    await at('problems').click();
    await frame.locator('.drawer>div').filter({ hasText: 'missing-example' }).getByRole('button').first().click();
    check(
      (await frame.locator('#step-link option:checked').innerText()) === 'missing-example (missing)' &&
        (await frame.locator('#step-link').evaluate(el => el === el.ownerDocument.activeElement)),
      'missing hand-off links to its named target in the menu',
    );
    for (const availability of ['no-writer', 'no-project']) {
      await rpcMock(
        async (name, r) => {
          if (name !== 'flow.editor.read') return false;
          const reply = await (await r.fetch()).json();
          await r.fulfill({ json: { ...reply, availability } });
          return true;
        },
        async () => {
          await tab.reload();
          if (availability === 'no-project') await tab.getByText('This workspace has no project folder.').waitFor();
          else {
            await state.filter({ hasText: 'writer is unavailable' }).waitFor();
            assert.equal(await at('save').count(), 0);
          }
        },
      );
    }
    check(true, 'unavailable writer is read-only and a missing project has its own state');
  } finally {
    await context.close();
    await writeFile(pagePath('dev'), original);
  }
}
