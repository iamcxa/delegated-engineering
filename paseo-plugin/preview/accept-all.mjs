import { openPart } from './step-controls.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

function clearRoutes(map) {
  const paths = [...map.querySelectorAll('.routes path')];
  const rects = [...map.querySelectorAll('.fbox,.hand')].map(el => el.getBoundingClientRect());
  const origin = map.getBoundingClientRect();
  return (
    paths.length === 5 &&
    paths.every(path => {
      const length = path.getTotalLength();
      // The last seven pixels meet the first step inside its card's padding.
      for (let i = 1; i < length - 7; i++) {
        const point = path.getPointAtLength(i);
        const x = origin.left + point.x,
          y = origin.top + point.y;
        if (rects.some(r => x > r.left && x < r.right && y > r.top && y < r.bottom)) return false;
      }
      return true;
    })
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkAll({ browser, url, check, out }) {
  for (const locale of ['zh-TW', 'en-US']) {
    const zh = locale === 'zh-TW';
    const context = await browser.newContext({
      locale,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1.5,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const f = page.frameLocator('iframe'),
      map = f.locator('.flows');
    const all = () => f.locator('[data-act=all]').click();
    const jump = f.locator('.hand[data-source="plan/filed"]');
    const selected = async (workflow, id) =>
      (await f.locator('#flow').inputValue()) === workflow && (await f.locator('.side h2').innerText()) === id;
    const capture = async name => {
      if (!out || !zh) return;
      await mkdir(out, { recursive: true });
      await page.mouse.move(1, 1);
      await page.screenshot({
        path: join(out, 'paseo-all-' + name + '.png'),
        scale: name === '1280' || name === 'dark' ? 'device' : 'css',
      });
    };
    try {
      await page.goto(url);
      await f.locator('[data-act=step][data-arg=build]').click();
      await openPart(f, 'describe');
      await f.locator('[data-field=describe]').fill('Draft description.');
      await all();
      await map.locator('.tag.new').waitFor();
      await capture('1280');
      check(await map.evaluate(clearRoutes), locale + ' five hand-offs clear boxes and labels at 1280');
      check(
        (await map.locator('.fbox').count()) === 6 &&
          (await map.locator('.asks').count()) === 3 &&
          (await map.locator('.call').count()) === 5,
        locale + ' six workflows, three asks and five hand-offs',
      );
      const label = zh ? '不等結果' : 'does not wait';
      check(
        (await jump.innerText()).includes(label) &&
          (await jump.getAttribute('title')).includes('Development workflow · scope') &&
          (await jump.getAttribute('aria-label')).includes('Development workflow · scope'),
        locale + ' jump identifies the target and wait state',
      );
      if (zh) {
        await page.emulateMedia({ colorScheme: 'dark' });
        await f.locator('html.dark').waitFor({ state: 'attached' });
        await capture('dark');
        await page.emulateMedia({ colorScheme: 'light' });
      }
      // WebKit on macOS uses Option-Tab to include buttons in keyboard navigation.
      const tab = browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
      await map.locator('.fcard').first().focus();
      for (const id of ['plan/intent', 'plan/cut', 'plan/try', 'plan/filed', 'dev/scope', 'learn']) {
        await page.keyboard.press(tab);
        check((await map.locator(':focus').getAttribute('data-arg')) === id, locale + ' ' + tab + ' reaches ' + id);
      }
      await jump.focus();
      check((await map.locator('.routes .hot').count()) === 1, locale + ' focus highlights only the selected route');
      await jump.press('Enter');
      check(await selected('dev', 'scope'), locale + ' label opens target step');
      await all();
      const filed = map.locator('.fstep[data-arg="plan/filed"]');
      await filed.hover();
      await map.locator('.routes .hot').first().waitFor({ state: 'attached' });
      check((await map.locator('.routes .hot').count()) === 1, locale + ' hover highlights only the source route');
      await filed.click();
      check(await selected('plan', 'filed'), locale + ' terminal step opens its own details');
      await all();
      await map.locator('.fcard[data-arg=dev]').click();
      check(
        (await f.locator('#flow').inputValue()) === 'dev' && (await f.locator('.side').isHidden()),
        locale + ' title opens the workflow',
      );
      await all();
      await f.locator('.cv').evaluate(el => (el.style.maxWidth = '700px'));
      await f.locator('.flows:not(.mapped)').waitFor();
      check(
        await jump.evaluate(el => el.offsetHeight >= 44),
        locale + ' a 700px container in a wide window uses inline targets',
      );
      await f.locator('.cv').evaluate(el => (el.style.maxWidth = ''));
      for (const width of [700, 390]) {
        await page.setViewportSize({ width, height: 2340 });
        await f.locator('.flows:not(.mapped)').waitFor();
        await capture(String(width));
        check(
          (await map.locator('.hand').evaluateAll(els => els.length === 5 && els.every(el => el.offsetHeight >= 44))) &&
            (await map.locator('.incoming').first().innerText()).includes(zh ? '來自' : 'from') &&
            (await map.evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth)),
          locale + ' inline targets and sources fit at ' + width,
        );
      }
      await jump.click();
      check(await selected('dev', 'scope'), locale + ' inline target opens the first step');
    } finally {
      await context.close();
    }
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkLocked({ browser, check, editor = new URL('../shared/editor.mjs', import.meta.url) }) {
  const bundle = await readFile(editor, 'utf8');
  const pages = {};
  for (const name of ['plan', 'dev']) {
    const path = 'docs/' + name + '/README.md';
    pages[path] = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
  }
  for (const state of ['read-only', 'stale', 'saving', 'uncertain']) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    try {
      await page.evaluate(
        async ({ bundle, pages, state }) => {
          const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
          const { mountWorkflowEditor } = await import(url);
          URL.revokeObjectURL(url);
          const canEdit = state !== 'read-only';
          document.body.style.height = '95vh';
          mountWorkflowEditor(document.body, {
            kind: canEdit ? 'paseo' : 'review',
            language: 'en',
            canEdit,
            initialWorkflow: 'dev',
            snapshot: { pages, version: '1' },
            async save() {
              if (state === 'saving') return new Promise(() => {});
              if (state === 'uncertain') throw Error('Missing receipt');
              const path = 'docs/dev/README.md';
              return { status: 'stale', current: { version: '2', pages: { ...pages, [path]: pages[path] + '\n' } } };
            },
          });
        },
        { bundle, pages, state },
      );
      const frame = page.frameLocator('iframe');
      const act = name => frame.locator('[data-act="' + name + '"]').first();
      if (state !== 'read-only') {
        await openPart(frame, 'describe');
        await frame.locator('[data-field=describe]').fill('Keep this edit.');
        await act('save').click();
        if (state === 'stale') await act('continue').waitFor();
        if (state === 'uncertain') await act('reload').waitFor();
        if (state === 'saving') await act('save').filter({ hasText: 'Saving' }).waitFor();
      }
      for (const [selector, workflow, step] of [
        ['.fstep[data-arg="plan/filed"]', 'plan', 'filed'],
        ['.hand[data-source="plan/filed"]', 'dev', 'scope'],
      ]) {
        if (await act('all').count()) await act('all').click();
        const link = frame.locator(selector);
        const available = (await link.count()) === 1;
        if (available) await link.click();
        if (state !== 'read-only') await openPart(frame, 'menu');
        check(
          available &&
            (await frame.locator('#flow').count()) === 1 &&
            (await frame.locator('#flow').inputValue()) === workflow &&
            (await frame.locator('.side h2').textContent()) === step &&
            (state === 'read-only'
              ? !(await act('save').count())
              : (await act('save').isDisabled()) &&
                (await frame.locator('.step-menu [data-arg=describe]').isDisabled()) &&
                !(await frame.locator('.side :is(input,textarea,select):enabled').count())),
          state + ' opens ' + workflow + '/' + step + ' with editing locked',
        );
      }
    } finally {
      await page.close();
    }
  }
}
