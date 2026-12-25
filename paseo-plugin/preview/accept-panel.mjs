import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { part, openPart, editInstructions } from './step-controls.mjs';
import { batch } from '../../workflow-core/dist/writer.mjs';

const pages = {};
for (const id of ['plan', 'dev', 'learn', 'docs', 'council', 'review']) {
  const path = 'docs/' + id + '/README.md';
  pages[path] = await readFile(new URL('../../' + path, import.meta.url), 'utf8');
}
const bundle = await readFile(new URL('../shared/editor.mjs', import.meta.url), 'utf8');
// What the first step of the Development page already lists; an import has to keep them.
const scopeSkills = [
  { name: 'delegated-engineering:read-adr' },
  { name: 'delegated-engineering:decision-records' },
  { name: 'delegated-engineering:design-align', if: 'a ui task' },
];
const skillPart = (f, name) =>
  f.locator('.side [data-act=part][data-arg^="skill:"]').filter({ hasText: name }).getAttribute('data-arg');

async function mount(
  browser,
  locale,
  { kind = 'paseo', canEdit = true, full = false, localDraft = false, customReturn = false } = {},
) {
  const page = await browser.newPage({
    locale,
    reducedMotion: 'reduce',
    colorScheme: locale === 'zh-TW' ? 'dark' : 'light',
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(4000);
  const snapshot = { pages: { ...pages }, version: '1' };
  if (localDraft) {
    await page.route('https://editor.invalid/', route =>
      route.fulfill({ contentType: 'text/html', body: '<body></body>' }),
    );
    await page.goto('https://editor.invalid/');
    await page.evaluate(
      base =>
        localStorage.setItem('de.workflow.draft.1.paseo.test', JSON.stringify({ base, entries: [], workflow: 'dev' })),
      snapshot,
    );
  }
  if (customReturn) {
    const path = 'docs/dev/README.md';
    snapshot.pages[path] = pages[path].replace(
      'stages:',
      `stages:
  transitions:
    - from: verify
      to: scope
      label: REJECTED`,
    );
  }
  if (full) {
    const path = 'docs/dev/README.md';
    const actions = [
      { kind: 'if', text: locale === 'zh-TW' ? '有改到程式' : 'code changed' },
      { kind: 'gate', on: true },
      { kind: 'skills', skills: [{ name: 'sample-check' }] },
      { kind: 'describe', text: locale === 'zh-TW' ? '檢查修改' : 'Check the changes' },
      { kind: 'result', label: locale === 'zh-TW' ? '資料不夠' : 'Not enough data', to: 'scope' },
    ].map(a => ({ ...a, workflow: 'dev', stage: 'verify' }));
    snapshot.pages[path] = batch({ pages, actions }).pages[path].replace(
      '    - name: verify\n',
      '    - name: verify\n      steps:\n        - uses: sample-hook\n          at: before\n',
    );
    snapshot.extensions = { dev: ['sample-hook'] };
  }
  await page.evaluate(
    async ({ bundle, kind, canEdit, snapshot, localDraft }) => {
      const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
      const { mountWorkflowEditor } = await import(url);
      URL.revokeObjectURL(url);
      document.body.style.cssText = 'height:100vh;margin:0';
      mountWorkflowEditor(document.body, {
        kind,
        canEdit,
        snapshot,
        initialWorkflow: 'dev',
        draftKey: localDraft ? 'test' : undefined,
        language: navigator.language,
        feedbackInRoom: true,
        onFeedback:
          kind === 'review'
            ? async entry => {
                window.sent = entry;
              }
            : undefined,
        allowSkillImport: kind === 'review',
        runMarks:
          kind === 'paseo'
            ? {
                dev: {
                  scope: {
                    blocked: 1,
                    total: 1,
                    cards: [{ blocked: true, slug: 'sample-card', title: 'Sample card' }],
                  },
                },
              }
            : undefined,
        loadSkills: async () => ({
          complete: true,
          skills: [
            { name: 'sample-check', source: 'project', description: 'Check the work.' },
            { name: 'sample-read', source: 'project', description: 'Read the decision.' },
          ],
        }),
        save: async request => {
          window.request = request;
          return { status: 'refused', actionIndex: 0, kind: 'locked', reason: 'Save refused' };
        },
      });
    },
    { bundle, kind, canEdit, snapshot, localDraft },
  );
  return page;
}

async function checkPressed(page, check, out, label) {
  const f = page.frameLocator('iframe');
  const appearance = el =>
    el.evaluate(node => {
      const style = node.ownerDocument.defaultView.getComputedStyle(node);
      return {
        focus: node.matches(':focus'),
        selected: node.matches('.on,[aria-expanded=true]'),
        paint: [style.backgroundColor, style.borderColor, style.color].join('/'),
        ring: node.matches('.tag') && style.outlineStyle === 'solid',
      };
    });
  async function press(selector, name) {
    const el = f.locator(selector);
    const before = await appearance(el);
    await el.click();
    // Rendering replaces the button. Keep the pointer on it through the repaint.
    await f.locator(selector + ':hover').waitFor();
    const pressed = await appearance(el);
    if (out) await el.screenshot({ path: join(out, label + '-' + name + '.png') });
    await el.focus();
    await f.locator(selector + ':hover:focus').waitFor();
    const focused = await appearance(el);
    await page.mouse.move(1, 1);
    await f.locator(selector + ':not(:hover)').waitFor();
    const away = await appearance(el);
    check(
      pressed.selected &&
        focused.focus &&
        pressed.paint === away.paint &&
        focused.paint === away.paint &&
        (pressed.ring ? focused.ring && away.ring : pressed.paint !== before.paint),
      label + ' ' + name + ' stays lit under the pointer and focus',
    );
  }
  await f.locator('.node[data-arg=verify]').click();
  await press('.node[data-arg=scope]', 'map');
  await press('.step-title [data-act=badge]', 'gate');
  await f.locator('[data-act=dismiss]').click();
  await press('.piece[data-arg=Outputs]', 'outputs');
  await f.locator('[data-act=back-text]').click();
  await f.locator('.node[data-arg=review]').click();
  await press('.piece[data-arg=link]', 'handoff');
  await f.locator('[data-act=dismiss]').click();
  await press('.exits [data-arg="route:REJECTED"]', 'result');
  await openPart(f, 'link');
  await f.locator('#step-link').selectOption('learn');
  const text = await f.locator('.part-card').innerText();
  const zh = (await f.locator('html').getAttribute('lang')) === 'zh-Hant';
  check(
    !text.includes('rests_on') &&
      (zh ? ['標題', '依據', '預期的改變'] : ['title', 'supporting evidence', 'expected change']).every(name =>
        text.includes(name),
      ),
    label + ' names the fields of a different hand-off in plain words',
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function walkPanel({ browser, check, out }) {
  if (out) await mkdir(out, { recursive: true });
  for (const locale of ['zh-TW', 'en-US']) {
    const zh = locale === 'zh-TW',
      lang = zh ? 'zh-TW' : 'en';
    const gate = zh
      ? '不管是哪個結果，卡片都會等你同意才繼續。'
      : 'Gate: the task waits for your decision on every result.';
    const prove = (ok, what) => check(ok, lang + ' ' + what);
    const capture = async (page, state) => {
      if (!out) return;
      await page.mouse.move(1, 1);
      await page.screenshot({ path: join(out, 'panel-' + state + '-' + lang + '.png') });
    };

    for (const kind of ['paseo', 'review']) {
      const pressed = await mount(browser, locale, { kind });
      try {
        await pressed.setViewportSize({ width: 2400, height: 1280 });
        await checkPressed(pressed, check, out, kind + '-' + (zh ? 'dark' : 'light'));
      } finally {
        await pressed.close();
      }
    }
    const page = await mount(browser, locale);
    const f = page.frameLocator('iframe'),
      side = f.locator('.side');
    const act = name => f.locator('[data-act="' + name + '"]').first();
    const step = id => f.locator('.node[data-arg="' + id + '"]').click();
    const open = id => openPart(f, id);
    const focused = el => el.evaluate(node => node === node.ownerDocument.activeElement);
    const pathStyles = () =>
      f.locator('.tracks>svg>path').evaluateAll(nodes =>
        nodes.map(node => {
          const style = node.ownerDocument.defaultView.getComputedStyle(node);
          return [style.strokeWidth, style.opacity, style.strokeDasharray].join('/');
        }),
      );
    try {
      await step('build');
      await open('title');
      const title = f.locator('[data-field=title]'),
        error = side.locator('.field-error');
      await title.fill('');
      const message = await error.innerText();
      await open('result');
      prove(
        (await error.isVisible()) &&
          (await error.innerText()) === message &&
          (await part(f, 'menu').getAttribute('aria-invalid')) === 'true',
        'name error remains visible while adding a result',
      );
      await open('title');
      prove((await title.inputValue()) === '', 'invalid name is kept');
      await act('dismiss').click();
      prove(
        (await error.isVisible()) &&
          (await error.innerText()) === message &&
          (await part(f, 'menu').getAttribute('aria-invalid')) === 'true',
        'name error remains visible after Done',
      );
      await open('title');
      await title.fill('build');
      prove(!(await error.count()), 'correcting the name clears the error');
      await step('verify');
      prove(
        (await side.locator('.phase').evaluateAll(nodes => nodes.map(n => n.ariaLabel))).join('|') ===
          (zh ? '什麼時候開始|做這一步|做完去哪' : 'When it starts|Do this stage|Where it goes'),
        'three stages in order',
      );
      prove(
        (await side.locator('.skill-picker,.part-card').count()) === 0 &&
          !(await side.locator('.exits').innerText()).includes('REJECTED') &&
          (await side.locator('.exits').innerText()).includes(zh ? '沒通過' : 'Rejected'),
        'summary has readable result words and no picker',
      );
      prove(!(await part(f, 'if').count()), 'no add control for an unenforced condition');
      if (!zh) {
        prove(
          (await side.innerText()).includes('Has not seen the earlier conversation; works in a separate copy'),
          'Who continues the sentence in lower case',
        );
        prove(
          await f.locator('.node.on').evaluate(node => {
            const style = node.ownerDocument.defaultView.getComputedStyle(node);
            const palette = node.ownerDocument.createElement('canvas').getContext('2d');
            palette.fillStyle = style.borderColor;
            return palette.fillStyle === style.getPropertyValue('--accent').trim();
          }),
          'light selection uses the green accent',
        );
      }
      const grip = f.locator('.grip');
      prove(await side.evaluate(el => el.offsetWidth === 460), 'default panel width');
      await grip.press('ArrowLeft');
      prove(await side.evaluate(el => el.offsetWidth === 476), 'resize with the keyboard');
      await grip.press('ArrowRight');
      prove(
        (await part(f, 'route:REJECTED').locator('..').getAttribute('title')) ===
          (zh ? '最多 2 次，再不行就由帶隊的 agent 決定' : 'Up to 2 times, then the first officer decides'),
        'dev/verify shows who decides at the limit',
      );
      await capture(page, 'open');
      const labelTone = el => {
        const style = el.ownerDocument.defaultView.getComputedStyle(el);
        return [style.color, style.backgroundColor].join('/');
      };
      const desktopReturn = await f.locator('.lbl.l').first().evaluate(labelTone);
      const desktopPass = await f.locator('.lbl.m').first().evaluate(labelTone);
      const before = await pathStyles(),
        rejected = part(f, 'route:REJECTED');
      await rejected.press('Enter');
      const lit = await pathStyles();
      prove(
        lit.filter(x => x.startsWith('4px/1/none')).length === 1 &&
          lit.filter(x => x.includes('/0.28/')).length === before.length - 1 &&
          (await f.locator('.draw path.lit.back').count()) === 1 &&
          (await rejected.getAttribute('aria-expanded')) === 'true',
        'keyboard opens the return and lights just its line',
      );
      prove(
        (await f.locator('.draw .lbl.lit').count()) === 1 &&
          (await f
            .locator('.draw .lbl:not(.lit)')
            .evaluateAll(labels =>
              labels.every(label => label.ownerDocument.defaultView.getComputedStyle(label).opacity === '0.4'),
            )),
        'unrelated labels dim',
      );
      await capture(page, 'result-open');
      await f.locator('[data-back]').press('Escape');
      prove(
        (await focused(rejected)) &&
          (await rejected.getAttribute('aria-expanded')) === 'false' &&
          String(await pathStyles()) === String(before),
        'Escape returns focus and restores every line',
      );
      await open('route:PASSED');
      const reporting = zh ? '執行的人就回報這個結果' : 'Whoever does this stage reports the result';
      prove((await f.locator('.part-card').innerText()).includes(reporting), 'named result explains when to report it');
      prove((await f.locator('.draw path.lit:not(.back)').count()) === 1, 'Passed lights the forward line');
      await open('result');
      prove(String(await pathStyles()) === String(before), 'switching parts restores the line');
      prove(
        (await side.locator('[data-open=result] label.field').innerText()).includes(zh ? '什麼情況' : 'What happens') &&
          (await act('route').innerText()) === (zh ? '加入' : 'Add'),
        'label and submission have distinct names',
      );
      prove(
        await side.evaluate(
          el =>
            el.querySelector('.part-card').getBoundingClientRect().bottom < el.getBoundingClientRect().bottom - 12 &&
            el.querySelector('[data-act=ask]').getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom,
        ),
        'scroll keeps the new result and following add visible',
      );
      await capture(page, 'add-result');
      await f.locator('#result').fill('Sample');
      await f.locator('#dest').selectOption('scope');
      await open('skill');
      await f.locator('[role=option]').first().waitFor();
      await capture(page, 'add-skill');
      await f.locator('#skill').fill('sample-read');
      await open('result');
      prove(
        (await side.locator('.part-card').count()) === 1 &&
          (await f.locator('#result').inputValue()) === 'Sample' &&
          (await f.locator('#dest').inputValue()) === 'scope',
        'one open editor retains the new name and destination',
      );
      await open('skill');
      prove((await f.locator('#skill').inputValue()) === 'sample-read', 'search survives switching parts');
      await open('result');
      await act('route').click();
      await open('route:Sample');
      await act('unroute').click();
      prove((await part(f, 'route:Sample').count()) === 0, 'remove a named result');
      await act('restore-part').click();
      prove((await f.locator('[data-result=Sample]').inputValue()) === 'scope', 'undo restores the exact result');
      await act('changes').click();
      await act('discard-all').click();
      await act('confirm-discard').click();
      const instructions = await editInstructions(f);
      await instructions.fill('Try a second example.');
      await act('back-text').click();
      const good = side.locator('[data-act=read][data-arg=Good]');
      await good.scrollIntoViewIfNeeded();
      const top = async () => (await good.boundingBox()).y;
      const y = await top();
      await good.press('Enter');
      prove(
        (await top()) === y && (await f.locator('.connector').isVisible()),
        'opening text leaves the row in place with a connector',
      );
      await grip.press('ArrowLeft');
      prove(
        (await side.evaluate(el => el.offsetWidth === 476)) && (await f.locator('.reader').isVisible()),
        'resize beside full text',
      );
      await grip.press('ArrowRight');
      await open('route:REJECTED');
      await f.locator('[data-back]').press('Escape');
      prove(
        (await f.locator('.reader').isVisible()) && !(await side.locator('.part-card').count()),
        'Escape closes the small setting before full text',
      );
      await good.click();
      prove((await top()) === y && (await focused(good)), 'press again returns to the same row');
      await good.press('Enter');
      await f.locator('.reader [data-act=edit-text]').click();
      await instructions.fill('The result is clear.');
      const revert = f.locator('.reader [data-act=revert-text]');
      prove((await revert.innerText()) === (zh ? '改回檔案裡的版本' : 'Revert to file'), 'Paseo reverts to the file');
      await revert.click();
      prove(
        (await instructions.inputValue()).startsWith('it ran the proof') &&
          (await side.locator('[data-act=read] .tag').count()) === 1,
        'revert only the selected section',
      );
      await act('recover-text').click();
      prove(
        (await instructions.inputValue()) === 'The result is clear.' &&
          (await side.locator('[data-act=read] .tag').count()) === 2,
        'recover section text alongside the other change',
      );
      await instructions.press('Escape');
      prove(
        (await good.innerText()).includes('The result is clear.') && (await good.locator('.tag').count()) === 1,
        'Escape retains unsaved text on its panel row',
      );
      await editInstructions(f);
      prove(
        (await instructions.inputValue()) === 'Try a second example.' && (await instructions.count()) === 1,
        'instructions survive switching parts',
      );
      await instructions.fill('~~~');
      prove(
        (await f.locator('article:has(textarea) .field-error').isVisible()) && (await act('save').isDisabled()),
        'invalid instructions marked next to their field',
      );
      await act('back-text').click();
      await act('changes').click();
      await act('discard-all').click();
      await act('confirm-discard').click();
      for (const [workflow, id, source] of [
        ['council', 'frame', zh ? '任何流程都可以開卡過來' : 'Councils can come from any workflow'],
        ['docs', 'claim', zh ? '目前沒有人或流程會開卡到這裡' : 'Nothing opens an update here yet'],
        ['learn', 'proposed', zh ? '卡片來自 人' : 'Changes come from a person'],
        [
          'plan',
          'intent',
          zh ? '卡片來自 Learning 流程，或由人開卡' : 'Plans come from the Learning workflow, or a person opens one',
        ],
        [
          'review',
          'intake',
          zh
            ? '卡片來自 Development 流程，或由人開卡'
            : 'Reviews come from the Development workflow, or a person opens one',
        ],
        [
          'dev',
          'scope',
          zh
            ? '卡片來自 Planning、Learning 或 Review 流程，或由人開卡'
            : 'Tasks come from the Planning, Learning or Review workflow, or a person opens one',
        ],
      ]) {
        await f.locator('#flow').selectOption(workflow);
        prove(
          await f.locator('.pill[data-act=start]').evaluate(box => {
            const text = box.querySelector('.dim'),
              bottom = box.getBoundingClientRect().bottom;
            return (
              text.clientHeight >= text.scrollHeight &&
              text.getBoundingClientRect().bottom <= bottom &&
              box.ownerDocument.querySelector('.node').getBoundingClientRect().top > bottom
            );
          }),
          workflow + ' Start fits its source text above the first arrow',
        );
        await step(id);
        if (workflow === 'review') {
          prove(
            await f.locator('.draw .lbl').evaluateAll(labels => {
              const wrapped = labels.filter(el => el.offsetHeight > 24);
              return (
                wrapped.length > 0 &&
                wrapped.length < labels.length &&
                labels.every(el => {
                  const style = el.ownerDocument.defaultView.getComputedStyle(el);
                  return (
                    style.padding === '4px 9px' &&
                    (el.offsetHeight > 24
                      ? style.borderRadius === '11px'
                      : parseFloat(style.borderRadius) >= el.offsetHeight / 2)
                  );
                })
              );
            }),
            'wrapped map results have small corners and single lines stay round',
          );
        }
        if (workflow === 'learn') {
          const lines = await side.locator('.phase').last().locator('.step-line,.branch .tag').allTextContents();
          prove(
            lines[0] === gate.replace('task', 'change') &&
              ['ruled', 'his', 'unavailable'].every((name, i) => lines[i + 1]?.startsWith(name)),
            'learn/proposed asks once above all three named answers',
          );
        }
        prove(
          (await side.locator('.predecessor').evaluate(
            (el, title) => {
              const detail = el.querySelector('small'),
                style = node => node.ownerDocument.defaultView.getComputedStyle(node);
              return (
                el.firstChild.textContent === title &&
                style(detail).color !== style(el).color &&
                detail.getBoundingClientRect().top >= el.getBoundingClientRect().top + parseFloat(style(el).lineHeight)
              );
            },
            zh ? '開始' : 'Start',
          )) &&
            (await side.locator('.predecessor small').innerText()) === source &&
            (await f.locator('[data-act=start] .dim').textContent()) === source,
          workflow + ' shows the same card sources in the panel and Start node',
        );
      }
      prove(
        (await f.locator('.node[data-arg=scope] .tag').allTextContents()).includes(zh ? '卡住 1' : 'Blocked 1'),
        'blocked badge uses the host language',
      );
      const from = await side.locator('.predecessor small').innerText();
      prove(
        from.includes('Planning') &&
          from.split('Learning').length === 2 &&
          from.includes(zh ? 'Review 流程' : 'Review workflow') &&
          !from.includes('filed') &&
          from.includes(zh ? '由人開卡' : 'or a person') &&
          (await part(f, 'done').innerText()).includes(zh ? '你同意後' : 'Gate: you approve'),
        'first step shows sources and a single approval',
      );
      prove(
        await side.locator('.phead .tag').evaluate(el => el.offsetWidth < el.parentElement.clientWidth / 2),
        'Gate tag hugs its text',
      );
      prove(
        await f.locator('.tracks>svg>path.back').evaluateAll(paths => {
          const [inner, outer] = paths.map(p => p.getPointAtLength(p.getTotalLength()));
          return outer.y < inner.y;
        }),
        'outer return arrives above the inner return',
      );
      await capture(page, 'first-step');
      await open('menu');
      prove(await act('del').isDisabled(), 'first step cannot be deleted');
      await open('done');
      const description = await f.locator('.part-card').innerText();
      prove(
        !description.includes(reporting) &&
          description.includes(
            zh ? '沒有另外列結果：做完就去「build」' : 'No results listed: when it is done the task goes to “build”',
          ),
        'first gate explains only the default route to build',
      );
      await capture(page, 'gate-settings');
      await f.locator('[data-gate]').click();
      prove((await act('ask').count()) === 1, 'turn off the approval in its row');
      await act('restore-part').click();
      prove(
        (await f.locator('[data-gate]').isChecked()) && (await act('save').isDisabled()),
        'undo restores the gate and clean draft',
      );
      await act('dismiss').click();
      await open('result');
      await f.locator('#result').fill('Ready');
      await act('route').click();
      const rows = await side.locator('.phase').last().locator('.step-line,.branch .tag').allTextContents();
      prove(
        rows.length === 2 && rows[0] === gate && rows[1].startsWith('Ready'),
        'single named result keeps its name and a separate approval',
      );
      await open('gate');
      await f.locator('[data-gate]').click();
      prove(
        !(await side.locator('[data-gate]').count()) &&
          (await act('ask').isEnabled()) &&
          (await part(f, 'route:Ready').innerText()).includes('Ready'),
        'turn off approval without removing the named result',
      );
      await act('changes').click();
      await act('discard-all').click();
      await act('confirm-discard').click();
      await side.locator('[data-act=cards]').click();
      prove((await side.innerText()).includes('sample-card'), 'Paseo shows the card');
      await step('review');
      await open('link');
      prove(
        !(await side.innerText()).includes('false') &&
          (await f.locator('#wait').isChecked()) &&
          (await side.innerText()).includes('Review workflow'),
        'hand-off keeps target and wait',
      );
      const given = await f
        .locator('[data-give]')
        .evaluateAll(fields => fields.map(el => [el.labels[0].firstChild.textContent, el.value]));
      prove(
        (await f.locator('#step-link').evaluate(el => el.labels[0].firstChild.textContent)) ===
          (zh ? '交給' : 'Handed to') &&
          isDeepStrictEqual(given, [
            [zh ? '新的卡會拿到（標題）' : 'What the new task gets (title)', "the task's title"],
            [zh ? '新的卡會拿到（pull request）' : 'What the new task gets (pull request)', "the task's pull request"],
          ]),
        'hand-off labels its destination and describes the card and pull request',
      );
      await capture(page, 'handed-off');
      await act('unlink').click();
      await act('restore-part').click();
      prove(
        (await f.locator('#step-link').inputValue()) === 'review' &&
          (await f.locator('#wait').isChecked()) &&
          (await part(f, 'route:REJECTED').count()) === 1,
        'undo restores link, wait and answers',
      );
      await step('verify');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await capture(page, 'phone');
      prove(
        await f.locator('.barrow .dot').evaluate(dot => {
          const { left, right, top, bottom } = dot.getBoundingClientRect();
          const first = dot.previousElementSibling.getBoundingClientRect(),
            second = dot.nextElementSibling.getBoundingClientRect();
          return (
            dot.textContent === '·' &&
            right > left &&
            left >= first.right &&
            right <= second.left &&
            top < first.bottom &&
            bottom > second.top
          );
        }),
        'phone shows the separator between status messages',
      );
      prove(
        await f
          .locator('.draw [data-act]')
          .evaluateAll(nodes => nodes.length > 0 && nodes.every(n => n.offsetHeight >= 44)),
        'phone diagram targets are 44px high',
      );
      prove(
        (await f.locator('.node[data-arg=verify] .inline-result.l').count()) === 1 &&
          !(await f.locator('.tracks svg>path.back').count()),
        'phone writes returns inside the step',
      );
      const results = f.locator('.draw .lbl,.node .inline-result');
      const pass = f
        .locator('.draw .lbl.m')
        .filter({ hasText: zh ? '通過' : 'Passed' })
        .first();
      const back = results.filter({ hasText: (zh ? '沒通過' : 'Rejected') + ' → build' }).first();
      prove(
        desktopPass !== desktopReturn &&
          (await pass.evaluate(labelTone)) === desktopPass &&
          (await back.evaluate(labelTone)) === desktopReturn.split('/')[0] + '/rgba(0, 0, 0, 0)',
        'phone forward and return colours match the diagram lines on desktop',
      );
      const readRow = side.locator('[data-act=read]');
      prove(
        (await readRow.count()) === 5 &&
          (await readRow.evaluateAll(rows => rows.every(el => el.getAttribute('aria-label') && el.offsetHeight >= 44))),
        'all standard and How rows are labelled phone targets',
      );
      await readRow.first().click();
      prove(
        (await f.locator('.mini-flow button:visible').count()) === 5 && (await side.evaluate(el => el.inert)),
        'phone shows a named row of parts above full text',
      );
      await f.locator('.mini-flow [data-arg=Outputs]').click();
      await f.locator('.reader [data-act=edit-text]').click();
      const field = f.locator('.reading textarea');
      prove(
        await field.evaluate(
          el =>
            el.scrollHeight <= el.clientHeight + 1 &&
            el.offsetHeight > 800 &&
            el.closest('.reading').scrollWidth <= el.closest('.reading').clientWidth,
        ),
        'long phone edit grows without inner scroll',
      );
      prove(
        await f
          .locator('header button,.reader button,footer button')
          .evaluateAll(els => els.every(el => !el.offsetWidth || el.offsetHeight >= 44)),
        'phone editor targets are 44px high',
      );
      await act('back-text').click();
      const litTags = f.locator('.draw .lbl.lit,.node .inline-result.lit');
      for (const key of ['route:PASSED', 'route:REJECTED', 'skill', 'result', 'menu']) {
        await open(key);
        if (key.startsWith('route:')) {
          const selected = key === 'route:PASSED' ? pass : back;
          prove(
            (await litTags.count()) === 1 && (await selected.evaluate(el => el.classList.contains('lit'))),
            'only the selected phone result lights up for ' + key,
          );
        } else if (key === 'skill') prove(!(await litTags.count()), 'leaving the result clears the phone highlight');
        prove(
          await side.evaluate(
            el =>
              el.offsetWidth === 366 &&
              el.scrollWidth <= el.clientWidth &&
              [...el.querySelectorAll('button,select,input:not([type=checkbox],[type=radio]),label.check')].every(n => {
                const rect = n.getBoundingClientRect();
                return !rect.width || (rect.height >= 44 && rect.width >= 44);
              }),
          ),
          'phone targets fit at 44px in ' + key,
        );
      }
    } finally {
      await page.close();
    }

    const locked = await mount(browser, locale, { localDraft: true });
    try {
      const frame = locked.frameLocator('iframe');
      const grip = frame.locator('.grip'),
        box = await grip.boundingBox();
      await locked.mouse.move(box.x + 4, box.y + 20);
      await locked.mouse.down();
      await locked.mouse.move(box.x - 76, box.y + 20);
      await locked.mouse.up();
      prove(
        await locked.evaluate(() => localStorage.getItem('workflow.panel.width') === '540'),
        'drag updates the remembered width',
      );
      await grip.press('End');
      prove(
        await frame.locator('.cv').evaluate(el => el.offsetWidth >= 360),
        'width stops before the map gets too small',
      );
      await frame.locator('.node[data-arg=build]').click();
      await openPart(frame, 'menu');
      const controls = frame.locator('.add-part,.step-menu button');
      prove(
        (await frame.locator('[data-act=restore]').isVisible()) &&
          (await controls.count()) === 7 &&
          (await controls.evaluateAll(nodes => nodes.every(n => n.disabled))),
        'local draft disables all four adds and three menu items',
      );
    } finally {
      await locked.close();
    }

    const custom = await mount(browser, locale, { customReturn: true });
    try {
      const frame = custom.frameLocator('iframe');
      await frame.locator('.node[data-arg=verify]').click();
      await openPart(frame, 'return');
      await frame.locator('[data-rounds]').fill('0');
      prove(
        (await frame.locator('[data-open=return] .field-error').isVisible()) &&
          (await part(frame, 'route:REJECTED').count()) === 1,
        'invalid count is on the return even with a custom REJECTED',
      );
    } finally {
      await custom.close();
    }

    const full = await mount(browser, locale, { full: true });
    const frame = full.frameLocator('iframe');
    const edit = id => openPart(frame, id);
    const click = name =>
      frame
        .locator('[data-act="' + name + '"]')
        .first()
        .click();
    try {
      await frame.locator('.node[data-arg=verify]').click();
      const summary = await frame.locator('.side').innerText();
      const condition = zh ? '有條件才做' : 'Only under a condition';
      await edit('if');
      prove(
        (await frame.locator('[data-open=if] .lab').innerText()) === (zh ? '條件' : 'Condition') &&
          (await frame.locator('[data-open=if] .field + small').innerText()) ===
            (zh ? '沒有保證會照做。' : 'This condition is not guaranteed to be followed.'),
        'existing condition explains the lack of a guarantee',
      );
      await edit('if');
      prove(
        (await frame.locator('.node[data-arg=verify] .tag').allTextContents()).includes(condition.trim()),
        'diagram condition badge matches the panel',
      );
      prove(
        [
          'sample-check',
          'sample-hook',
          zh ? '有改到程式' : 'code changed',
          gate,
          zh ? '資料不夠' : 'Not enough data',
          zh ? '檢查修改' : 'Check the changes',
        ].every(word => summary.includes(word)),
        'all settings and step-wide approval',
      );
      const words = await frame.locator('.phase').last().locator('.step-line,.branch .tag').allTextContents();
      prove(
        words[0] === gate &&
          words[1].startsWith(zh ? '通過' : 'Passed') &&
          words[2].includes(zh ? '沒通過' : 'Rejected'),
        'Passed and Rejected precede other situations',
      );
      await capture(full, 'full');
      for (const [key, remove, field] of [
        ['if', 'clear-if', '[data-field=if]'],
        ['skill:0', 'unskill', '[data-when]'],
        ['route:REJECTED', 'no-loop', '[data-rounds]'],
      ]) {
        await edit(key);
        const value = await frame.locator(field).inputValue();
        await click(remove);
        prove(
          !(await frame.locator(field).count()) && (await frame.locator('.step-undo').count()) === 1,
          'offer undo after ' + remove,
        );
        prove(
          await frame.locator('.step-undo').evaluate(el => {
            const bounds = el.closest('.side').getBoundingClientRect(),
              bar = el.getBoundingClientRect();
            return (
              bar.left >= bounds.left + 12 &&
              bar.right <= bounds.right - 12 &&
              bar.bottom <= bounds.bottom - 12 &&
              [...el.closest('.side').querySelectorAll('.step-adds')].every(
                add => add.getBoundingClientRect().bottom <= bar.top,
              )
            );
          }),
          'undo has 12px clearance and follows all controls after ' + remove,
        );
        if (key === 'if') await capture(full, 'undo');
        await click('restore-part');
        prove(
          (await frame.locator(field).inputValue()) === value && (await frame.locator('[data-act=save]').isDisabled()),
          'undo restores the clean draft for ' + key,
        );
      }
      await edit('if');
      await click('clear-if');
      await edit('describe');
      await frame.locator('[data-field=describe]').fill('Second edit');
      prove((await frame.locator('.step-undo').count()) === 0, 'next edit clears removal undo');
      await edit('result');
      await click('save');
      await frame.locator('[data-open=if] .field-error').waitFor();
      prove(
        (await frame.locator('.part-card').count()) === 1 &&
          (await frame.locator('[data-field=if]').inputValue()) === '',
        'refusal reopens the right part beside its field',
      );
    } finally {
      await full.close();
    }

    const reader = await mount(browser, locale, { kind: zh ? 'paseo' : 'review', canEdit: false });
    const read = reader.frameLocator('iframe');
    try {
      await read.locator('.node[data-arg=verify]').click();
      prove(
        (await read.locator('.phase').count()) === 3 &&
          !(await read.locator('.side input,.side select,.side .add-part,.side [data-arg=menu]').count()),
        'reader has no edit controls',
      );
      await capture(reader, 'read-only');
      await read.locator('[data-act=read][data-arg=how]').click();
      prove(
        (await read.locator('.reading').innerText()).length > 150 &&
          !(await read.locator('.reader button[data-act=edit-text]').count()),
        'reader can expand full instructions without editing',
      );
      await read.locator('.subsections button').last().click();
      prove(
        await read
          .locator('article')
          .last()
          .evaluate(card => {
            const rect = card.getBoundingClientRect(),
              list = card.parentElement.getBoundingClientRect();
            return rect.top >= list.top && rect.top < list.bottom;
          }),
        'How brings a distant section into view',
      );
      await read.locator('[data-act=back-text]').click();
      if (!zh) {
        const feedback = read.locator('[data-act=compose]');
        prove(
          await feedback.evaluate(el => {
            const title = el.closest('.phead').querySelector('h2'),
              shown = title.textContent;
            title.textContent = 'Pick an unblocked issue';
            const fits =
              title.scrollWidth <= title.clientWidth &&
              el.getBoundingClientRect().top >= title.getBoundingClientRect().bottom;
            title.textContent = shown;
            return fits;
          }),
          'a long title without a Gate stays whole above feedback',
        );
        await feedback.click();
        await checkComposer(read, check, 460);
        await read.locator('.grip').press('Home');
        await checkComposer(read, check, 320);
        await read.locator('.compose textarea').fill('Sample feedback');
        await read.locator('.compose button').click();
        prove(
          await reader.evaluate(() => window.sent.stage === 'verify' && window.sent.text === 'Sample feedback'),
          'Review sends feedback on the selected step',
        );
      }
      await read.locator('#flow').selectOption('learn');
      await read.locator('.node[data-arg=proposed]').click();
      const lines = await read.locator('.phase').last().locator('.step-line,.branch .tag').allTextContents();
      prove(
        lines[0] === gate.replace('task', 'change') &&
          lines.length === 4 &&
          !(await read.locator('[data-gate]').count()),
        'reader sees approval above the three answers without a checkbox',
      );
    } finally {
      await reader.close();
    }
  }

  for (const width of [390, 1440]) {
    const editor = await mount(browser, 'en-US');
    try {
      await editor.setViewportSize({ width, height: 480 });
      const frame = editor.frameLocator('iframe');
      await frame.locator('.side [data-act=close]').click();
      await frame.locator('.node[data-arg=verify]').click();
      await frame.locator('[data-act=read][data-arg=Good]').click();
      await checkSectionResize(editor, check, 'Paseo');
    } finally {
      await editor.close();
    }
  }
  await walkReviewSave(browser, check);
  await walkReviewFile(browser, check);
  const review = await mount(browser, 'en-US', { kind: 'review' });
  const f = review.frameLocator('iframe');
  try {
    const aligned = () =>
      f.locator('.phead').evaluate(header => {
        const box = selector => header.querySelector(selector).getBoundingClientRect();
        const title = box('h2'),
          gate = box('.tag'),
          feedback = box('[data-act=compose]');
        return (
          feedback.height === 28 &&
          gate.left > title.right &&
          feedback.top >= gate.bottom &&
          feedback.right <= header.getBoundingClientRect().right
        );
      });
    check(await aligned(), 'Gate and feedback align across the Review header');
    await f.locator('.grip').press('Home');
    check(await aligned(), 'Gate and feedback stay aligned at 320px');
    await review.setViewportSize({ width: 280, height: 844 });
    await f.locator('[data-act=more]').waitFor();
    check(
      await f.locator('.phead').evaluate(header => {
        const feedback = header.querySelector('[data-act=compose]').getBoundingClientRect();
        return (
          feedback.height === 44 &&
          feedback.top >= header.querySelector('.tag').getBoundingClientRect().bottom &&
          header.scrollWidth === header.clientWidth
        );
      }),
      'phone feedback wraps below the Gate when space is short',
    );
    await f.locator('[data-act=compose]').click();
    await checkComposer(f, check, 280, true);
    await f.locator('.fbcol [data-act=feedback]').click();
    await review.setViewportSize({ width: 1440, height: 900 });
    await f.locator('.grip').waitFor();
    await openPart(f, 'skill');
    await f.getByRole('button', { name: 'Import SKILL.md' }).click();
    const paste = f.locator('.skill-import textarea');
    await paste.fill(
      '---\nname: sample-import\ndescription: Use on request. Second sentence.\n---\nPrivate sample text.',
    );
    await openPart(f, 'result');
    await openPart(f, 'skill');
    check(
      (await paste.inputValue()).includes('Private sample text.'),
      'Review keeps the import text when switching parts',
    );
    await f.locator('.skill-import button').click();
    await openPart(f, await skillPart(f, 'sample-import'));
    check(
      (await f.locator('[data-when]').inputValue()) === 'Use on request.',
      'Review imports the first sentence into the skill condition',
    );
    await f.locator('[data-when]').fill('After approval');
    await f.locator('[data-act=save]').click();
    const request = await review.evaluate(() => window.request);
    check(
      request.actions.length === 1 &&
        request.actions[0].kind === 'skills' &&
        isDeepStrictEqual(request.actions[0].skills, [
          ...scopeSkills,
          { name: 'sample-import', if: 'After approval' },
        ]) &&
        !JSON.stringify(request).includes('Private sample text.'),
      'Review sends the skill and edited condition without the imported body',
    );
  } finally {
    await review.close();
  }
}

async function checkComposer(frame, check, width, phone = false) {
  const composer = frame.locator('.compose');
  await composer.locator('textarea').focus();
  check(
    await composer.evaluate(
      (el, { width, phone }) => {
        const box = node => node.getBoundingClientRect();
        const panel = box(el.closest('.side,.fbcol')),
          label = box(el.querySelector('label'));
        const field = el.querySelector('textarea'),
          input = box(field),
          button = box(el.querySelector('button'));
        const style = field.ownerDocument.defaultView.getComputedStyle(field);
        const padding = phone ? 16 : 21;
        return (
          panel.width === width &&
          input.left - panel.left === padding &&
          panel.right - input.right === padding &&
          button.left === input.left &&
          button.width < input.width &&
          button.height === (phone ? 44 : 34) &&
          input.top - label.top === 30 &&
          button.top - input.bottom === 8 &&
          style.outlineStyle !== 'none' &&
          el.scrollWidth === el.clientWidth
        );
      },
      { width, phone },
    ),
    'Review composer spacing, focus and button at ' + width,
  );
}

async function checkSectionResize(page, check, host) {
  const { width } = page.viewportSize();
  const frame = page.frameLocator('iframe');
  const list = frame.locator('.reading');
  const expectGood = async what => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    check(
      await list.evaluate(el => {
        const doc = el.ownerDocument,
          good = el.querySelector('[data-section=Good]').getBoundingClientRect(),
          rect = el.getBoundingClientRect();
        return (
          doc.querySelector('.piece[aria-expanded=true]').dataset.arg === 'Good' &&
          doc.querySelectorAll('article').length === 1 &&
          good.top >= rect.top - 1 &&
          good.bottom <= rect.bottom + 1
        );
      }),
      host + ' ' + width + ' Good selected and visible ' + what,
    );
  };
  await expectGood('on open');
  for (const height of [365, 920, 430]) {
    await page.setViewportSize({ width, height });
    await expectGood('at height ' + height);
  }
  await frame.locator('.neighbours [data-arg=Inputs]').click();
  check(
    (await frame.locator('[data-section=Inputs]').isVisible()) && (await list.evaluate(el => el.scrollTop === 0)),
    host + ' ' + width + ' previous opens Inputs at the top',
  );
}

async function walkReviewSave(browser, check) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(4500);
  const longName = 'Shipping one issue with a detailed checklist';
  const snapshot = { pages: { ...pages }, version: 'base-id' };
  snapshot.pages['docs/review/README.md'] = snapshot.pages['docs/review/README.md'].replace(
    '# Review workflow',
    '# ' + longName,
  );
  Object.assign(
    snapshot.pages,
    batch({
      pages: snapshot.pages,
      actions: [{ kind: 'how', workflow: 'dev', stage: 'learn', text: 'Read the result when it comes back.' }],
    }).pages,
  );
  const frame = page.frameLocator('iframe');
  const mount = current =>
    page.evaluate(
      async ({ bundle, current }) => {
        const { mountWorkflowEditor } = await import(
          URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }))
        );
        document.body.style.cssText = 'margin:0;height:100vh';
        mountWorkflowEditor(document.body, {
          kind: 'review',
          language: 'en',
          canEdit: true,
          draftKey: 'sample-room',
          snapshot: current,
          versionNumber: current.versionNumber ?? 7,
          save: async request => {
            const saved = { pages: { ...request.base.pages, ...request.pages }, version: 'saved-id', versionNumber: 8 };
            window.saved = saved;
            return { status: 'saved', current: saved };
          },
        });
      },
      { bundle, current },
    );
  try {
    await page.route('https://editor.invalid/', route =>
      route.fulfill({ contentType: 'text/html', body: '<body></body>' }),
    );
    await page.goto('https://editor.invalid/');
    await mount(snapshot);
    await frame.locator('#flow').selectOption('dev');
    check(
      await frame.locator('.node[data-arg=review] .handed').evaluate((tag, name) => {
        const text = tag.querySelector('span');
        return (
          tag.title === name &&
          text.textContent === name &&
          text.scrollWidth > text.clientWidth &&
          tag.ownerDocument.defaultView.getComputedStyle(text).textOverflow === 'ellipsis' &&
          tag.parentElement.scrollWidth <= tag.parentElement.clientWidth
        );
      }, longName),
      'a long hand-off ends in an ellipsis with the full workflow title',
    );
    await frame.locator('.node[data-arg=learn]').click();
    await frame.locator('[data-act=read][data-arg=Good]').click();
    const good = frame.locator('[data-section=Good]');
    await frame.locator('.reader [data-act=edit-text]').click();
    await good.locator('textarea').fill('The example runs twice.');
    check(
      (await frame.locator('.reader [data-act=revert-text]').innerText()) === 'Revert to version 7',
      'Review revert names the current version',
    );
    await frame.locator('[data-act=save]').click();
    await frame.locator('.state').filter({ hasText: 'Saved:' }).waitFor();
    const saved = await page.evaluate(() => window.saved);
    const stored = await page.evaluate(() => Object.entries(sessionStorage));
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 480 });
      await page.reload();
      if (width === 1440)
        await page.evaluate(items => {
          for (const [key, value] of items) sessionStorage.setItem(key, value);
        }, stored);
      await mount(saved);
      await checkSectionResize(page, check, 'Review');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.evaluate(items => {
      for (const [key, value] of items) sessionStorage.setItem(key, value);
    }, stored);
    await mount(saved);
    check(
      (await frame.locator('[data-act=back-text]').getAttribute('aria-label')) === 'Return to learn' &&
        (await frame.locator('.piece[aria-expanded=true]').getAttribute('data-arg')) === 'Good' &&
        (await good.innerText()).includes('The example runs twice.'),
      'Review reload restores the saved workflow, last stage and wide section',
    );
    await frame.locator('.reader [data-act=edit-text]').click();
    await good.locator('textarea').fill('One more example.');
    check(
      (await frame.locator('.reader [data-act=revert-text]').innerText()) === 'Revert to version 8',
      'revert follows the new version',
    );
    await frame.locator('.reader [data-act=revert-text]').click();
    await page.reload();
    await mount(saved);
    check(
      (await frame.locator('#flow').inputValue()) === 'plan' && (await frame.locator('.reader').isHidden()),
      'Review consumes the saved place once',
    );
    await page.evaluate(items => {
      for (const [key, value] of items) sessionStorage.setItem(key, value);
    }, stored);
    saved.pages['docs/dev/README.md'] = saved.pages['docs/dev/README.md'].replace(
      '    - name: learn',
      '    - name: finish',
    );
    await page.reload();
    await mount(saved);
    check(
      (await frame.locator('#flow').inputValue()) === 'plan' &&
        (await frame.locator('.reader').isHidden()) &&
        (await page.evaluate(() => sessionStorage.length === 0)),
      'a missing stage discards the saved place',
    );
  } finally {
    await page.close();
  }
}

async function walkReviewFile(browser, check) {
  const page = await mount(browser, 'en-US', { kind: 'review' });
  const f = page.frameLocator('iframe');
  try {
    const pending = page.waitForEvent('download');
    await f.locator('[data-act=download]').click();
    const download = await pending;
    check(
      download.suggestedFilename() === 'dev-README.md' &&
        (await readFile(await download.path(), 'utf8')) === pages['docs/dev/README.md'],
      'Review downloads the selected workflow unchanged',
    );
    await openPart(f, 'skill');
    await f.getByRole('button', { name: 'Import SKILL.md' }).click();
    const text = '---\nname: sample-file\ndescription: When needed. Second sentence.\n---\nExample body.';
    await f
      .locator('.skill-import input[type=file]')
      .setInputFiles({ name: 'SKILL.md', mimeType: 'text/markdown', buffer: Buffer.from(text) });
    await f.locator('.skill-import button').click();
    await skillPart(f, 'sample-file');
    await f.locator('[data-act=save]').click();
    const request = await page.evaluate(() => window.request);
    check(
      isDeepStrictEqual(request.actions[0].skills, [...scopeSkills, { name: 'sample-file', if: 'When needed.' }]) &&
        !JSON.stringify(request).includes('Example body.'),
      'Review imports a file and saves only the skill name and condition',
    );
  } finally {
    await page.close();
  }
}
