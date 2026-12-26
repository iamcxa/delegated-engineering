import assert from 'node:assert/strict';
import { batch } from '../../workflow-core/dist/writer.mjs';
import { part, openPart } from './step-controls.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const real = {};
for (const name of ['plan', 'learn', 'dev', 'council', 'review', 'docs']) {
  const path = 'docs/' + name + '/README.md';
  real[path] = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
}

async function mount(browser, { locale, theme, editor, pages = real, canEdit = true }) {
  const page = await browser.newPage({
    locale,
    colorScheme: theme,
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(5000);
  const bundle = await readFile(editor ?? new URL('../shared/editor.mjs', import.meta.url), 'utf8');
  await page.evaluate(
    async ({ bundle, pages, canEdit }) => {
      const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
      const { mountWorkflowEditor } = await import(url);
      URL.revokeObjectURL(url);
      document.body.style.cssText = 'height:100vh;margin:0';
      mountWorkflowEditor(document.body, {
        kind: 'paseo',
        language: navigator.language,
        canEdit,
        snapshot: { pages, version: '1' },
        save: async request => {
          window.request = request;
          return { status: 'saved', current: { pages: { ...pages, ...request.pages }, version: '2' } };
        },
      });
    },
    { bundle, pages, canEdit },
  );
  return page;
}

async function capture(page, out, name) {
  if (!out) return;
  await mkdir(out, { recursive: true });
  await page.screenshot({ path: join(out, 'trial4-' + name + '.png') });
}

function densePages() {
  const pages = {};
  const targets = ['east', 'north', 'south'];
  for (const name of ['alpha', 'beta', 'gamma', ...targets]) {
    const calls = targets.includes(name) ? [null] : [...targets].reverse();
    const steps = calls
      .map(
        (to, i) =>
          '    - name: step-' +
          i +
          (i ? '' : '\n      initial: true') +
          (to ? '\n      calls: "' + to + '"\n      wait: false' : ''),
      )
      .join('\n');
    pages['docs/' + name + '/README.md'] =
      '---\nentity-type: task\nstages:\n  states:\n' +
      steps +
      '\n    - name: done\n      terminal: true\n---\n# ' +
      name +
      '\n';
  }
  return pages;
}

async function pointOn(page, path, distance, offset = 0) {
  const point = await path.evaluate((el, d) => {
    const p = el.getPointAtLength(d < 0 ? el.getTotalLength() + d : d).matrixTransform(el.getScreenCTM());
    return [p.x, p.y];
  }, distance);
  await page.mouse.move(point[0] + offset, point[1]);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}

export async function walkTracing({ browser, check, editor, out }) {
  for (const [locale, theme] of [
    ['zh-TW', 'dark'],
    ['en-US', 'light'],
  ]) {
    const page = await mount(browser, { locale, theme, editor });
    const f = page.frameLocator('iframe'),
      map = f.locator('.flows');
    const active = () =>
      map.locator('.hand.hot').evaluateAll(els =>
        els
          .map(el => el.dataset.source)
          .sort()
          .join(','),
      );
    try {
      await f.locator('[data-act=all]').click();
      const paths = map.locator('.routes path');
      await pointOn(page, paths.first(), -40);
      check((await active()) === 'learn/closed,plan/filed', locale + ' the shared trunk lights both incoming routes');
      await pointOn(page, paths.nth(1), 50, 4);
      check(
        (await active()) === 'learn/closed' &&
          (await map.locator('.fstep.hot').count()) === 2 &&
          (await map.locator('.routes .hot').evaluate(el => parseFloat(getComputedStyle(el).strokeWidth) >= 3)) &&
          (await paths.last().evaluate(el => Number(getComputedStyle(el).opacity) < 0.5)),
        locale + ' a branch lights only its own route and both endpoints',
      );
      if (theme === 'dark') await capture(page, out, 'map-dark');
      await page.mouse.move(3, 3);
      check(!(await map.locator('.hot').count()), locale + ' leaving the map restores every route');
      await map.locator('.fstep[data-arg="dev/scope"]').hover();
      check(
        (await active()) === 'learn/closed,plan/filed,review/repair',
        locale + ' destination hover includes both sides',
      );
      await map.locator('.hand[data-source="dev/review"]').focus();
      check((await active()) === 'dev/review', locale + ' focus follows the label');
      await map.locator('.hits path').first().focus();
      check((await active()) === 'plan/filed', locale + ' keyboard focus follows a line');
      await page.setViewportSize({ width: 700, height: 900 });
      await f.locator('.flows:not(.mapped)').waitFor();
      await map.locator('.fstep[data-arg="plan/filed"]').hover();
      check(!(await map.locator('.hot').count()), locale + ' inline links do not dim');
    } finally {
      await page.close();
    }

    const dense = await mount(browser, { locale, theme, editor, pages: densePages() });
    try {
      const frame = dense.frameLocator('iframe');
      await frame.locator('[data-act=all]').click();
      const paths = frame.locator('.routes path');
      check((await paths.count()) === 9, locale + ' nine crossing hand-offs');
      await pointOn(dense, paths.first(), 65);
      check(
        (await frame.locator('.hand.hot').count()) === 1 && (await frame.locator('.fstep.hot').count()) === 2,
        locale + ' pointer isolates a branch on the dense map',
      );
      await pointOn(dense, paths.first(), -35);
      check((await frame.locator('.hand.hot').count()) === 3, locale + ' dense trunk shows all three sources');
    } finally {
      await dense.close();
    }
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkResultHelp({ browser, check, editor, out }) {
  for (const locale of ['en-US', 'zh-TW'])
    for (const canEdit of [true, false]) {
      const zh = locale === 'zh-TW';
      const page = await mount(browser, { locale, theme: zh ? 'light' : 'dark', canEdit, editor });
      const f = page.frameLocator('iframe');
      const results = f.locator('.phase').last();
      const open = id => f.locator('[data-act=step][data-arg="' + id + '"]').click();
      const name = locale + (canEdit ? ' editable' : ' read-only');
      const shot = async state => {
        if (!canEdit || !out) return;
        await results.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await page.mouse.move(1, 1);
        await capture(page, out, 'results-' + state + '-' + locale);
      };
      try {
        await open('cut');
        await openPart(f, 'done');
        const text = await f.locator('.part-card').innerText();
        check(
          !text.includes(zh ? '執行的人就回報這個結果' : 'Whoever does this stage reports the result') &&
            text.includes(
              zh ? '沒有另外列結果：做完就去「try」' : 'No results listed: when it is done the plan goes to “try”',
            ),
          name + ' explains the default destination',
        );
        if (canEdit) await openPart(f, 'result');
        if (canEdit)
          check(
            (await f.locator('#result').getAttribute('placeholder')) ===
              (zh ? '例如：資料不夠' : 'For example: not enough data') &&
              (await f.locator('#result').getAttribute('aria-label')) === (zh ? '結果名稱' : 'Result name'),
            name + ' example retains the accessible name',
          );
        await shot('empty');
        await open('try');
        check(
          (await results.innerText()).includes(zh ? '沒通過' : 'Rejected') &&
            (await results.locator('.returning .stop').innerText()) === 'cut',
          name + ' explains the feedback return',
        );
        await shot('named');
        await f.locator('#flow').selectOption('dev');
        await open('review');
        const waiting = await results.innerText();
        const expected = zh
          ? '「Review workflow」做完時會回報其中一個結果，卡片就照它走。這些名稱來自它的結尾。'
          : 'When “Review workflow” ends, it reports one of these results and the task follows it. The names come from its end.';
        check(
          (await results.locator('p').count()) === 1 &&
            (await results.locator('p').innerText()) === expected &&
            waiting.includes(zh ? '沒通過' : 'Rejected') &&
            !waiting.includes(zh ? '退回 build' : 'Back to build'),
          name + ' distinguishes a called workflow answer',
        );
        await shot('waiting');
      } finally {
        await page.close();
      }

      await checkStepDetails({ browser, locale, canEdit, editor, check, name });
      const path = 'docs/plan/README.md';
      const plan = real[path]
        .replace('name: cut', 'name: cut\n      calls: docs\n      wait: true')
        .replace('name: try', 'name: try\n      calls: docs\n      wait: true')
        .replace('name: intent', 'name: intent\n      calls: absent\n      wait: true');
      const calls = await mount(browser, { locale, theme: 'light', canEdit, editor, pages: { ...real, [path]: plan } });
      try {
        const frame = calls.frameLocator('iframe');
        const help = async id => {
          await frame.locator('[data-act=step][data-arg="' + id + '"]').click();
          return frame.locator('.phase').last().locator('p').allTextContents();
        };
        const empty = await help('cut');
        const expected = zh
          ? '「Documentation workflow」沒有寫它會有哪些結果。'
          : '“Documentation workflow” does not say how it can end.';
        const done = frame.locator('.phase').last().locator('[data-arg=done]');
        check(
          empty.length === 1 &&
            empty[0] === expected &&
            (await frame.locator('.call-help').count()) === 1 &&
            (await done.innerText()).includes(zh ? '做完' : 'Done') &&
            (await done.locator('..').innerText()).includes('try'),
          name + ' explains a waiting call below the single default destination',
        );
        const named = await help('try');
        check(
          named.length === 1 && named[0].includes(zh ? '這些名稱來自它的結尾' : 'The names come from its end'),
          name + ' keeps waiting help for local results',
        );
        const missing = await help('intent');
        check(
          missing.length === 2 && missing[0].includes('absent') && missing[1].includes('cut'),
          name + ' keeps the fallback for missing workflows',
        );
      } finally {
        await calls.close();
      }
    }
}

export async function walkFirstResult({ browser, check, editor }) {
  for (const locale of ['en-US', 'zh-TW']) {
    const page = await mount(browser, { locale, theme: 'light', editor });
    const f = page.frameLocator('iframe');
    const act = name => f.locator('[data-act="' + name + '"]').first();
    try {
      await f.locator('[data-act=step][data-arg=cut]').click();
      await openPart(f, 'result');
      await f.locator('#result').fill('X');
      await f.locator('#dest').selectOption('intent');
      await act('route').click();
      await act('changes').click();
      const text = await f.locator('.drawer').innerText();
      await openPart(f, 'route:PASSED');
      check(
        text.includes('X → intent') &&
          text.includes('PASSED → try') &&
          (await f.locator('[data-result=PASSED]').inputValue()) === 'try',
        locale + ' shows both destinations in the change list',
      );
      await act('undo').click();
      await act('drop').click();
      check(
        (await f.locator('[data-result]').count()) === 0 &&
          (await f.locator('.phase:last-of-type [data-arg=done]').count()) === 1 &&
          (await f.locator('[data-arg^="route:"]').count()) === 0 &&
          (await act('save').isDisabled()),
        locale + ' undo removes both routes together',
      );
    } finally {
      await page.close();
    }
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
async function checkStepDetails({ browser, locale, canEdit, editor, check, name }) {
  const zh = locale === 'zh-TW',
    pages = { ...real };
  const passed = zh ? '通過' : 'Passed',
    rejected = zh ? '沒通過' : 'Rejected';
  // The page's own block goes first: a second one would make the page unreadable.
  const change = (flow, key, text) => {
    const path = 'docs/' + flow + '/README.md';
    const rest = real[path].replace(new RegExp('^' + key + ':\\n(?: .*\\n)+', 'm'), '');
    assert.notEqual(rest, real[path], path + ' has no ' + key + ' block');
    pages[path] = rest.replace('stages:', text);
  };
  change(
    'plan',
    'on',
    `on:
  workflow_dispatch: {}
  workflow_call:
    from:
      - flow: dev
        step: build
      - review/repair
  schedule:
    - name: nightly
      cron: "5 0 * * *"
stages:
  transitions:
    - from: intent
      to: cut
      label: PASSED
    - from: intent
      to: try
      label: "${passed}"
    - from: cut
      to: intent
      label: REJECTED
    - from: cut
      to: try
      label: "${rejected}"`,
  );
  pages['docs/plan/README.md'] = pages['docs/plan/README.md'].replace(/^input-from:.*\n/m, '');
  for (const target of ['review', 'council']) change(target, 'inputs', 'inputs:\n  topic: {}\nstages:');
  const page = await mount(browser, { locale, theme: zh ? 'dark' : 'light', canEdit, editor, pages });
  const f = page.frameLocator('iframe'),
    side = f.locator('.side');
  const step = id => f.locator('.node[data-arg="' + id + '"]').click();
  const flow = id => f.locator('#flow').selectOption(id);
  try {
    if (!(await side.locator('.predecessor').count())) await step('intent');
    const source = await side.locator('.predecessor small').innerText();
    const openers = [
      zh ? '人' : 'person',
      'Development workflow',
      'Review workflow',
      zh ? '排程' : 'Schedule',
      'nightly',
      '5 0 * * *',
    ];
    check(
      source === (await f.locator('[data-act=start] .dim').textContent()) &&
        openers.every(word => source.includes(word)),
      name + ' manual, workflow and scheduled openers without input-from',
    );
    await f.locator('.draw [data-act=start]').click();
    const start = await side.innerText();
    check(
      openers.every(word => start.includes(word)) && start.includes('build') && start.includes('repair'),
      name + ' Start lists opener steps and schedule',
    );
    for (const [id, key, label] of [
      ['intent', 'PASSED', passed],
      ['cut', 'REJECTED', rejected],
    ]) {
      await step(id);
      const labels = await f.locator('.draw .lbl').allTextContents();
      check(
        (await part(f, 'route:' + key).innerText()).startsWith(key) &&
          (await part(f, 'route:' + label).innerText()).startsWith(label) &&
          [key, label].every(word => labels.includes(word)),
        name + ' preserves distinct ' + key + ' and ' + label + ' on the step and diagram',
      );
    }
    await step('try');
    const detail = key =>
      key === 'link'
        ? part(f, key).locator('small').allTextContents()
        : part(f, key).locator('..').getAttribute('title');
    check(
      (await detail('route:REJECTED')).includes(zh ? '最多 2 次，再不行就要你同意' : 'Up to 2 times, then ask me'),
      name + ' plan/try shows the last return action',
    );
    await flow('docs');
    await step('verify');
    check(
      (await detail('route:REJECTED')).includes(zh ? '這一步的退回次數沒有上限。' : 'This return has no limit.'),
      name + ' docs/verify has unlimited returns',
    );
    await flow('dev');
    await step('review');
    check((await detail('link')).includes(zh ? '會等結果' : 'waits for the result'), name + ' closed hand-off waits');
    if (canEdit) {
      await openPart(f, 'link');
      const given = f.locator('[data-give=topic]');
      await given.fill('OLDDRAFT');
      await f.locator('#step-link').selectOption('council');
      check(
        (await given.inputValue()) === '' && (await f.locator('#step-link').inputValue()) === 'council',
        name + ' shared input is cleared on a target change',
      );
      await given.fill('NEW');
      await openPart(f, 'result');
      await openPart(f, 'link');
      check(
        (await given.inputValue()) === 'NEW' &&
          (await f.locator('#step-link').inputValue()) === 'council' &&
          !(await side.locator('.field-error').count()),
        name + ' edits now belong to the new target',
      );
      await f.locator('#wait').uncheck();
      await openPart(f, 'link');
      check(
        (await detail('link')).includes(zh ? '不等結果' : 'does not wait'),
        name + ' closed hand-off does not wait',
      );
      await f.locator('[data-act=save]').click();
      const saved = await page.evaluate(() => window.request.pages['docs/dev/README.md']);
      check(
        saved.includes('topic: "NEW"') && !saved.includes('OLDDRAFT'),
        name + ' the page sent to save holds only the new input',
      );
    }
  } finally {
    await page.close();
  }
}

export async function walkDrafts({ browser, check }) {
  const context = await browser.newContext({
    locale: 'zh-TW',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  const bundle = await readFile(new URL('../shared/editor.mjs', import.meta.url), 'utf8');
  await context.route('http://editor.test/**', r =>
    r.fulfill({ contentType: 'text/html', body: '<body style="margin:0;height:100vh"></body>' }),
  );
  async function open(key, version = '1') {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto('http://editor.test/');
    await page.evaluate(
      async ({ bundle, key, version, pages }) => {
        const { mountWorkflowEditor } = await import(
          URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }))
        );
        const review = key === 'feedback';
        window.editor = mountWorkflowEditor(document.body, {
          kind: review ? 'review' : 'paseo',
          language: navigator.language,
          canEdit: true,
          draftKey: key,
          initialWorkflow: 'dev',
          snapshot: { pages, version, skipped: ['reference'] },
          onFeedback: review
            ? async entry => {
                window.sent = entry;
              }
            : undefined,
          save: async request => {
            window.request = request;
            return { status: 'saved', current: { pages: { ...pages, ...request.pages }, version: '2' } };
          },
        });
      },
      { bundle, key, version, pages: real },
    );
    const f = page.frameLocator('iframe');
    return {
      page,
      f,
      click: id =>
        f
          .locator('[data-act="' + id + '"]')
          .first()
          .click(),
    };
  }
  try {
    const a = await open('shared'),
      b = await open('shared');
    await a.click('workflow');
    await a.f.locator('[data-field=purpose]').fill('Keep this draft.');
    await b.f.locator('[data-act=step][data-arg=build]').click();
    await b.page.evaluate(() => window.editor.destroy());
    const resumed = await open('shared');
    check(
      (await resumed.f.locator('[data-act=restore]').count()) === 1,
      'an idle editor leaves another editor’s draft available',
    );
    await a.f.locator('[data-field=purpose]').fill('~~~\nexample');
    check(
      (await a.f.locator('[data-act=save]').isDisabled()) &&
        (await a.f.locator('[data-field=purpose][aria-invalid]').count()) === 1,
      'a purpose with an open fence blocks Save at the field',
    );

    const one = await open('feedback'),
      text = '  Keep this.\nSecond line.  ';
    await one.f.locator('.compose textarea').fill(text);
    await one.page.close();
    const two = await open('feedback', '2');
    await two.click('restore');
    await two.click('continue');
    check(
      (await two.f.locator('.state').innerText()) === 'Your feedback will go to the new version.',
      'Review keeps the feedback notice in English in a Chinese browser',
    );
    await two.f.locator('.compose button').click();
    const sent = await two.page.evaluate(() => window.sent);
    check(
      sent?.version === '2' && sent.text === text && sent.workflow === 'dev',
      'Continue sends the exact restored comment on the current version',
    );

    const draft = await open('return'),
      { f, click } = draft;
    await f.locator('[data-act=plus][data-arg=build]').click();
    await f.locator('#name').fill('Extra check');
    await click('insert');
    await f.locator('[data-act=step][data-arg=verify]').click();
    await openPart(f, 'route:REJECTED');
    await f.locator('[data-back]').selectOption('extra-check');
    await click('changes');
    await f.locator('.drawer [data-act=undo]').first().click();
    await click('drop');
    check(
      !(await draft.page.evaluate(() => window.editor.pending())),
      'undoing an added step removes its incoming return',
    );

    const make = await open('make');
    await make.click('all');
    await make.click('new');
    await make.f.locator('[data-new=title]').fill('Reference');
    await make.f.locator('[data-new=first]').fill('Read');
    const path = 'docs/reference-2/README.md',
      preview = await make.f.locator('#new-path').innerText();
    await make.click('create');
    await make.click('save');
    check(
      preview.includes(path) && (await make.page.evaluate(p => !!window.request?.pages[p], path)),
      'new workflow preview and save avoid skipped folders',
    );
  } finally {
    await context.close();
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkPageEdits({ browser, check }) {
  const bundle = await readFile(new URL('../shared/editor.mjs', import.meta.url), 'utf8');
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(4000);
  await page.route('http://editor.test/**', r =>
    r.fulfill({ contentType: 'text/html', body: '<body style="height:100vh;margin:0"></body>' }),
  );
  const path = 'docs/dev/README.md',
    file = real[path],
    f = page.frameLocator('iframe');
  const act = (key, arg) => f.locator('[data-act="' + key + '"]' + (arg ? '[data-arg="' + arg + '"]' : '')).first();
  async function open(mode, pages = real, version = '1', concurrent) {
    await page.goto('http://editor.test/');
    await page.evaluate(
      async ({ mode, pages, version, path, bundle, concurrent }) => {
        const { mountWorkflowEditor } = await import(
          URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }))
        );
        const review = mode.startsWith('place') || mode === 'room' || mode === 'column';
        mountWorkflowEditor(document.body, {
          kind: review ? 'review' : 'paseo',
          language: navigator.language,
          canEdit: true,
          feedbackInRoom: mode === 'room',
          onFeedback: review ? async () => {} : undefined,
          feedback:
            mode === 'column'
              ? Array.from({ length: 40 }, (_, i) => ({ workflow: 'dev', version, text: 'Comment ' + i }))
              : [],
          draftKey: mode.startsWith('place') ? mode : undefined,
          initialWorkflow: 'dev',
          snapshot: { pages, version },
          reload: async () => window.current,
          // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
          save: async request => {
            window.current = { version: '2', pages: { ...pages, ...request.pages } };
            if (mode === 'lost' && !window.continued) {
              window.continued = true;
              window.current.pages[path] += '\nAnother edit.\n';
              throw Error();
            }
            if (mode.startsWith('merge') && !window.continued) {
              window.continued = true;
              const text =
                concurrent ??
                (mode === 'merge-add'
                  ? pages[path].replace('Start here.', 'Start here.\n\n- **Good:** Other good.')
                  : pages[path].replace(/- \*\*Good:\*\* .*/, '- **Good:** Other good.'));
              return { status: 'stale', current: { version: '2', pages: { ...pages, [path]: text } } };
            }
            return { status: 'saved', current: window.current };
          },
        });
      },
      { mode, pages, version, path, bundle, concurrent },
    );
  }
  try {
    for (const key of ['Bad', 'Good']) {
      await open('merge' + key);
      await act('step', 'build').click();
      await act('read', key).click();
      await act('edit-text', key).click();
      await f.locator('textarea[data-text="' + key + '"]').fill('Mine.');
      await act('save').click();
      await act('continue').click();
      const conflict = await act('mine').count();
      if (key === 'Good') {
        const drawer = await f.locator('.drawer').innerText();
        check(
          conflict === 1 && drawer.includes('Other good.') && drawer.includes('Mine.') && !drawer.includes('**Bad:'),
          'same-part conflict shows only the two versions of Good',
        );
        await f.locator('textarea[data-text="Good"]').fill('Mine updated.');
        check(
          (await f.locator('.drawer').innerText()).includes('Mine updated.'),
          'Mine follows typing while the conflict is open',
        );
        await act('mine').click();
        await act('save').click();
        check(
          await page.evaluate(p => window.current.pages[p].includes('**Good:** Mine updated.'), path),
          'Keep mine uses the chosen version of Good',
        );
      } else {
        if (!conflict) await act('save').click();
        const saved = await page.evaluate(p => window.current.pages[p], path);
        check(
          !conflict && saved.includes('Other good.') && saved.includes('Mine.'),
          'different parts of one step merge without a question',
        );
      }
    }
    await open('merge-both');
    await act('step', 'build').click();
    for (const key of ['Bad', 'Good']) {
      await act('read', key).click();
      await act('edit-text', key).click();
      await f.locator('textarea[data-text="' + key + '"]').fill('Local ' + key + '.');
    }
    await act('save').click();
    await act('continue').click();
    await act('theirs').click();
    await act('save').click();
    const combined = await page.evaluate(p => window.current.pages[p], path);
    check(
      combined.includes('Other good.') && combined.includes('Local Bad.') && !combined.includes('Local Good.'),
      'Use theirs keeps the local change in Bad',
    );

    const blank = batch({
      pages: { [path]: null, 'docs/ship-work/README.md': null, 'docs/other/README.md': null },
      actions: [
        { kind: 'add', workflow: 'dev' },
        { kind: 'stage', workflow: 'dev', stage: 'build' },
        { kind: 'how', workflow: 'dev', stage: 'build', text: 'Start here.' },
        { kind: 'add', workflow: 'ship-work' },
        { kind: 'add', workflow: 'other' },
      ],
    }).pages;
    await open('merge-add', blank);
    await act('step', 'build').click();
    await act('read', 'Bad').click();
    await act('edit-text', 'Bad').click();
    await f.locator('textarea[data-text="Bad"]').fill('Too late.');
    await act('save').click();
    await act('continue').click();
    const asked = await act('mine').count();
    if (!asked && (await act('save').isEnabled())) await act('save').click();
    const added = await page.evaluate(p => window.current.pages[p], path);
    check(
      !asked && added.includes('Other good.') && added.includes('Too late.'),
      'independent Good and Bad additions save without a question',
    );

    for (const [width, height, nextWidth, nextHeight] of [
      [1000, 900, 990, 900],
      [390, 844, 390, 540],
    ]) {
      await page.setViewportSize({ width, height });
      await open('resize', blank);
      await act('step', 'build').click();
      await act('read', 'how').click();
      await act('edit-text', 'body0').click();
      const field = f.locator('textarea[data-text=body0]');
      await field.fill('AB');
      await page.keyboard.press('ArrowLeft');
      await page.evaluate(() => {
        const frame = document.querySelector('iframe').contentWindow;
        window.resized = new Promise(resolve => frame.addEventListener('resize', () => resolve(true), { once: true }));
      });
      await page.setViewportSize({ width: nextWidth, height: nextHeight });
      await page.evaluate(() => window.resized);
      const focused = await field.evaluate(
        el => el.ownerDocument.activeElement === el && el.selectionStart === 1 && el.selectionEnd === 1,
      );
      await page.keyboard.type('x');
      check(
        focused && (await field.inputValue()) === 'AxB',
        'resizing keeps the caret and later typing in How at ' + nextWidth + ' by ' + nextHeight,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await open('room', blank);
    await act('step', 'build').click();
    await act('read', 'how').click();
    await act('more').click();
    await f.locator('.sheet [data-act=feedback]').click();
    check(await f.locator('.fbcol .compose textarea').isVisible(), 'Room opens Feedback over How on a phone');

    await page.setViewportSize({ width: 1280, height: 900 });
    await open('column', blank);
    const column = f.locator('.fbcol');
    await column.evaluate(el => {
      el.scrollTop = 400;
    });
    await act('step', 'build').click();
    check(await column.evaluate(el => el.scrollTop === 400), 'clicking a step keeps the feedback list scrolled');

    const sample = text => ({ ...blank, [path]: blank[path].replace('Start here.', text) });
    async function concurrent(source, other, key, value) {
      await open('merge-note', sample(source), '1', sample(other)[path]);
      await act('step', 'build').click();
      await act('read', key.startsWith('body') ? 'how' : key).click();
      await act('edit-text', key).click();
      await f.locator('textarea[data-text="' + key + '"]').fill(value);
      await act('save').click();
      await act('continue').click();
    }
    const good = '- **Good:** ready',
      bad = '- **Bad:** late';
    await concurrent(good + '\n\nParagraph.\n\n' + bad, good + '\n' + bad + '\n\nParagraph.', 'body1', '');
    check((await act('mine').count()) === 1, 'deleting versus moving a paragraph asks before saving');
    if (await act('mine').count()) {
      await act('mine').click();
      await act('save').click();
      check(
        !(await page.evaluate(p => window.current.pages[p].includes('Paragraph.'), path)),
        'Keep mine preserves the deletion',
      );
    }
    const inputs = '- **Inputs:** first';
    await concurrent(inputs + '\n' + good, inputs + '\n\nSeparate.\n\n' + good, 'Inputs', 'second');
    await act('save').click();
    check(
      await page.evaluate(p => window.current.pages[p].includes('second\n\nSeparate.'), path),
      'the paragraph following Inputs stays outside the list',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    const long = 'Shared line. '.repeat(280).trim();
    const wrap = value => '- **Inputs:** ' + long + '\n\n' + value + '\n\n- **Outputs:** ' + long;
    await concurrent(wrap('Old.'), wrap('Remote.\n'.repeat(40).trim()), 'body1', 'Local.');
    const comparison = await f.locator('.drawer').innerText();
    check(
      comparison.includes('Remote.') && comparison.includes('Local.') && !comparison.includes('Shared line.'),
      'whole-step comparison omits the matching prefix and suffix',
    );
    const choicesFirst = () =>
      f.locator('.drawer').evaluate(drawer => {
        const box = drawer.getBoundingClientRect(),
          text = drawer.querySelector('.comparison').getBoundingClientRect();
        return ['mine', 'theirs'].every(key => {
          const button = drawer.querySelector('[data-act=' + key + ']').getBoundingClientRect();
          return button.top >= box.top && button.bottom <= Math.min(box.bottom, text.top);
        });
      });
    check(await choicesFirst(), 'phone choices are visible above a long comparison');
    await act('all').click();
    await f.locator('.flows').waitFor();
    await page.setViewportSize({ width: 1280, height: 900 });
    await f.locator('.flows.mapped').waitFor();
    check(await choicesFirst(), 'All workflows keeps choices above the comparison after resizing to desktop');
    await act('mine').click();
    await act('save').click();
    check(
      await page.evaluate(({ path, full }) => window.current.pages[path].includes(full), {
        path,
        full: wrap('Local.'),
      }),
      'a shortened comparison keeps the complete instructions',
    );

    const linked = {
      ...blank,
      ...batch({
        pages: blank,
        actions: [{ kind: 'link', workflow: 'dev', stage: 'build', to: 'ship-work', wait: false }],
      }).pages,
    };
    const annotated = linked[path].replace('Do not wait for it.', 'Do not wait for it. Keep the note.');
    await open('wait-note', { ...linked, [path]: annotated });
    await act('step', 'build').click();
    await openPart(f, 'link');
    await f.locator('#wait').check();
    await act('save').click();
    check(
      await page.evaluate(p => window.current.pages[p].includes('Wait for its result. Keep the note.'), path),
      'changing wait updates the opening and keeps the note',
    );
    const opening = 'Open a card in Delivery Team (`ship-work`).',
      note = 'Give it the scope. Do not wait for it.';
    for (const [name, text, issue] of [
      ['free', 'Use ship-work. Mention other and attach `notes`.', false],
      ['Chinese', '交給ship-work處理。', false],
      ['substring', 'Use old-ship-work or ship-work-next.', true],
      ['ASCII', '交給Xship-work、ship-work2 或 ship-work_extra 處理。', true],
      ['both', 'Use ship-work and `other`.', true],
      ['wrong', 'Use `other`.', true],
      ['absent', 'Use ship-work.', true],
      ['switch', 'Send this to ship-work.', false],
      ['titled', opening + ' ' + note, false],
      ['with-wait', opening + ' Do not wait for it. Give it the scope.', false],
    ]) {
      const pages = name === 'absent' ? blank : linked;
      const source =
        name === 'absent'
          ? pages[path].replace('Start here.', 'Start here.\n\n- **hands to:** ' + text)
          : pages[path].replace(/Open a card in ship-work.*/, text);
      await open(name, { ...pages, [path]: source });
      check(Boolean(await act('problems').count()) === issue, 'hand-off note checks the current folder: ' + name);
      if (name !== 'switch' && name !== 'titled' && name !== 'with-wait') continue;
      await act('step', 'build').click();
      await openPart(f, 'link');
      await f.locator('#step-link').selectOption('other');
      if (name === 'switch') {
        check(
          (await act('problems').count()) === 1 && (await f.locator('.side').innerText()).includes(text),
          'switching targets flags the retained note naming the old workflow',
        );
      } else {
        await act('save').click();
        const switched = await page.evaluate(p => window.current.pages[p], path);
        const kept =
          switched.includes('Give it the scope.') &&
          !switched.includes('Do not wait for it.') &&
          switched.includes('Wait for its result.');
        check(
          !switched.includes(opening) &&
            kept &&
            switched.includes('Open a card in other') &&
            !(await act('problems').count()),
          'switching a titled hand-off preserves the note and replaces the opening: ' + name,
        );
      }
    }

    await open('end');
    await act('plus', 'build').click();
    await f.locator('#name').fill('End');
    await act('insert').click();
    await act('step', 'scope').click();
    await openPart(f, 'result');
    const options = await f.locator('#dest option').evaluateAll(nodes => nodes.map(n => [n.value, n.textContent]));
    const step = options[1],
      finish = options.at(-1);
    await f.locator('#result').fill('GO');
    await f.locator('#dest').selectOption({ index: 1 });
    await act('route').click();
    await act('save').click();
    const saved = await page.evaluate(p => window.current.pages[p], path);
    check(
      step[0] !== finish[0] && step[1] !== finish[1] && saved.includes('to: end\n'),
      'a step named End and the workflow end have different labels and destinations',
    );

    const damaged = file.replace('### `learn`', '### `learnt`').replace('rounds: 2', 'rounds: 0');
    await open('problems', { ...real, [path]: damaged });
    const issueCount = async () => Number((await act('problems').innerText()).match(/\d+/)[0]);
    const dev = await issueCount();
    await f.locator('#flow').selectOption('docs');
    const docs = await issueCount();
    await act('all').click();
    const listed = (await act('problems').count()) && (await issueCount()) === dev + docs;
    if (listed) {
      await act('problems').click();
      await act('issue').click();
    }
    check(
      listed && (await f.locator('#flow').inputValue()) === 'dev' && (await f.locator('.side h2').count()),
      'All workflows counts problems and opens the affected step',
    );

    const sentence = 'Send the original measurements with the card.';
    await open('sentence', {
      ...real,
      [path]: file.replace('### `review`', '### `review`\n\n- **hands to:** ' + sentence),
    });
    await act('step', 'review').click();
    check(
      (await f.locator('.side').innerText()).includes(sentence),
      'the stage panel shows an authored hand-off sentence',
    );
    await open('lost');
    await act('workflow').click();
    await f.locator('[data-field=purpose]').fill('Recovered.');
    await act('save').click();
    await act('reload').click();
    await act('continue').click();
    if (await act('save').isEnabled()) await act('save').click();
    check((await f.locator('.state').innerText()).includes(path), 'a recovered save names the page');
    for (const panel of ['workflow', 'all']) {
      const mode = 'place-' + panel;
      await open(mode);
      await f.locator('#flow').selectOption('plan');
      await act('workflow').click();
      await f.locator('[data-field=purpose]').fill('New purpose.');
      if (panel === 'all') await act('all').click();
      await act('save').click();
      await open(mode, await page.evaluate(() => window.current.pages), '2');
      check(
        panel === 'all'
          ? (await f.locator('.fcard').count()) > 0
          : (await f.locator('#flow').inputValue()) === 'plan' &&
              (await f.locator('[data-field=purpose]').count()) === 1,
        'Review restores the saved place after reload: ' + panel,
      );
    }
  } finally {
    await page.close();
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkMount({ browser, url, check }) {
  const bundle = await readFile(new URL('../shared/editor.mjs', import.meta.url), 'utf8');
  for (const host of ['Paseo', 'plain'])
    for (const width of [1280, 1720, 390]) {
      const page = await browser.newPage({ locale: 'en-US', viewport: { width, height: 900 } });
      page.setDefaultTimeout(5000);
      try {
        await page.addInitScript(() => {
          if (window !== top) return;
          const observer = new MutationObserver(() => {
            const frame = document.querySelector('iframe');
            if (!frame) return;
            observer.disconnect();
            const doc = frame.contentDocument;
            window.initial = {
              inner: frame.contentWindow.innerWidth,
              width: frame.clientWidth,
              title: doc.querySelector('.side h2')?.textContent,
              phone: !!doc.querySelector('[data-act=more]'),
            };
          });
          observer.observe(document, { subtree: true, childList: true });
        });
        if (host === 'Paseo') await page.goto(url);
        else {
          await page.route('http://editor.test/', r =>
            r.fulfill({
              contentType: 'text/html',
              body: '<!doctype html><style>body{margin:0;height:100vh}@media(min-width:1100px){body{margin-right:320px}}</style><body></body>',
            }),
          );
          await page.goto('http://editor.test/');
          await page.evaluate(
            async ({ bundle, pages }) => {
              const { mountWorkflowEditor } = await import(
                URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }))
              );
              const slot = document.createElement('div');
              slot.style.cssText = 'height:100%;content-visibility:auto';
              document.body.append(slot);
              mountWorkflowEditor(slot, {
                kind: 'review',
                language: 'en',
                initialWorkflow: 'dev',
                snapshot: { version: '1', pages },
              });
            },
            { bundle, pages: real },
          );
        }
        const f = page.frameLocator('iframe');
        await f.locator('#flow').waitFor();
        const first = await page.evaluate(() => window.initial);
        const slot = host === 'plain' && width >= 1100 ? width - 320 : width;
        check(
          first.width === slot && first.phone === slot < 760 && first.title === (slot < 760 ? undefined : 'scope'),
          host + ' initial panel at ' + width + 'px ' + JSON.stringify(first),
        );
        for (const size of width < 760 ? [760, 759] : [759, 760]) {
          await page.setViewportSize({ width: size, height: 900 });
          await f.locator(size < 760 ? '[data-act=more]' : '#flow.big').waitFor();
          check(
            (await f.locator('[data-act=more]').count()) === Number(size < 760),
            host + ' switches layout at ' + size + 'px',
          );
        }
      } finally {
        await page.close();
      }
    }
}

export async function walkFrame({ browser, check, editor }) {
  const path = 'docs/dev/README.md';
  const text =
    '<script>document.body.dataset.script=1</script><img src="data:," onerror="document.body.dataset.image=1"><svg onload="document.body.dataset.svg=1"></svg><a href="javascript:document.body.dataset.link=1;void 0">Example</a>';
  const pages = {
    [path]: real[path].replace('# Development workflow', '# Development workflow\n\n' + text),
    'docs/plan/README.md': real['docs/plan/README.md'],
  };
  const page = await mount(browser, { locale: 'en-US', theme: 'light', pages, editor });
  const f = page.frameLocator('iframe');
  try {
    await f.locator('.node[data-arg=build]').click();
    check((await f.locator('.side h2').innerText()) === 'build', 'click selects the build step');
    await f.locator('#flow').selectOption('plan');
    await f.locator('[data-act=workflow]').click();
    const purpose = f.locator('[data-field=purpose]');
    await purpose.fill('Plan');
    await purpose.press('End');
    await purpose.press('s');
    check(
      await purpose.evaluate(n => n === n.ownerDocument.activeElement && n.value === 'Plans'),
      'typing and keyboard input keep focus',
    );
    await f.locator('[data-act=save]').click();
    check(
      await page.evaluate(() => window.request.pages['docs/plan/README.md'].includes('\nPlans\n')),
      'keyboard edit saves to the selected workflow',
    );
    await f.locator('#flow').selectOption('dev');
    await f.locator('[data-act=workflow]').click();
    check(
      (await purpose.inputValue()).includes(text) && !(await f.locator('script,img,[onload],a').count()),
      'page markup stays literal and creates no active elements',
    );
    const marks = await page.evaluate(async text => {
      const doc = document.querySelector('iframe').contentDocument;
      const box = doc.createElement('div');
      box.innerHTML = text;
      doc.body.append(box);
      const script = doc.createElement('script');
      script.textContent = box.querySelector('script').textContent;
      doc.body.append(script);
      box.querySelector('svg').dispatchEvent(new Event('load'));
      box.querySelector('a').click();
      await new Promise(resolve => setTimeout(resolve, 300));
      return Object.keys(doc.body.dataset);
    }, text);
    check(
      !marks.length,
      'frame blocks scripts, image and SVG handlers and javascript links' +
        (marks.length ? ' — ran ' + marks.join(', ') : ''),
    );
    check(
      await f
        .locator('head > :first-child')
        .evaluate(
          el =>
            el.httpEquiv === 'Content-Security-Policy' &&
            ['script-src', 'object-src', 'base-uri', 'form-action'].every(key => el.content.includes(key + " 'none'")),
        ),
      'frame policy comes first',
    );
    await page.setViewportSize({ width: 12, height: 800 });
    await f.locator('[data-act=more]').waitFor();
    check(
      await f
        .locator('.tracks svg')
        .first()
        .evaluate(svg => Number(svg.getAttribute('width')) > 0 && Number(svg.getAttribute('height')) > 0),
      'narrow frame has positive SVG dimensions',
    );
  } finally {
    await page.close();
  }
}
