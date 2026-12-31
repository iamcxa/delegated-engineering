import { listService } from './list-service.mjs'

// Usage: HOME=<temp dir> PRODUCT_MAP_CHROMIUM=<test Chromium> node checks/ask-mark-touch.mjs NEW_RUN_DIR
// On a phone the mark of a new answer can be read where the board opens, covers no other words, and a tap on its words opens the answer. The questions are the page's own: nothing is asked.
const [runDir] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/ask-mark-touch.mjs NEW_RUN_DIR')
const bet = { why: 'Nobody can borrow at night', reached: 'Ten books lent', taken: { day: '2026-01-02', by: 'terminal' } }
const cards = [['goal', 'Readers borrow books'], ['bet', 'The first shelf', { bet, plan: { start: '2026-01-02', target_day: '2026-01-09' } }], ['piece', 'Cut the boards', { state: 'in-progress' }]]
const { origin, start, stop, check, until } = await listService(runDir, {
  title: 'Corner library', schema_version: 2, dependencies: [], cards: cards.map(([id, text, more]) => ({ id, text, state: null, ...more })),
  placements: [['star', 'goal'], ['goal', 'bet'], ['bet', 'piece']].map(([board, card]) => ({ board, card, rank: 1 })),
})
const at = '2026-01-02T03:04:05.000Z'
const question = card => ({ id: card, agent: 'main', asked: at, sent: at, settled: at, said: `What about the ${card}?`, answer: `All is well with the ${card}.`, state: 'answered', via: 'board', about: null, before: null, error: null, cards: [card], board: 'star', opened: false })

async function phone(browser, locale) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale }), tab = await context.newPage(), opened = []
  tab.setDefaultTimeout(20000)
  await tab.route(/\/product-map-api\/questions$/, route => route.fulfill({ json: { questions: ['bet', 'piece'].map(question) } }))
  await tab.route(/\/product-map-api\/opened$/, route => { opened.push(...route.request().postDataJSON().opened.map(({ id }) => id)); return route.fulfill({ json: {} }) })
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  for (const [above, card] of [['goal', 'bet'], ['bet', 'piece']]) {
    const box = await tab.locator(`.tl-canvas [data-map-card="${above}"]`).last().boundingBox()
    await tab.touchscreen.tap(box.x + 12, box.y + box.height - 6)
    await tab.getByRole('button', { name: /^(Open board|開啟白板)$/ }).tap()
    const mark = tab.locator(`.tl-canvas [data-map-card="${card}"] > .ask-mark`)
    await mark.waitFor()
    await until('the board stands still', async () => { const seen = JSON.stringify(await mark.boundingBox()); await tab.waitForTimeout(300); return seen === JSON.stringify(await mark.boundingBox()) })
    const { words, inside, covered } = await mark.evaluate(mark => {
      const range = document.createRange()
      range.selectNodeContents(mark)
      const box = mark.getBoundingClientRect(), last = [...range.getClientRects()].at(-1)
      return {
        words: { x: last.x + last.width / 2, y: last.y + last.height / 2 }, inside: box.left >= 0 && box.right <= innerWidth,
        covered: [...mark.parentElement.querySelectorAll('.ia-canvas-title, .card-lines > *')].filter(other => { const at = other.getBoundingClientRect(); return at.width && at.right > box.left && at.left < box.right && at.bottom > box.top + 1 && at.top < box.bottom - 1 }).map(other => other.textContent),
      }
    })
    check(`${locale} ${card}: the whole mark is on the screen`, inside, JSON.stringify(await mark.boundingBox()))
    check(`${locale} ${card}: it covers no other words`, !covered.length, covered.join())
    await tab.touchscreen.tap(words.x, words.y)
    await tab.getByTestId('product-map.ask-answer').getByText(`All is well with the ${card}.`).waitFor()
    await until('the answer counts as seen', () => opened.includes(card))
    check(`${locale} ${card}: a tap on its words opens the answer`, true)
    await tab.locator('.product-map-ask .map-control-icon').tap()
  }
  await context.close()
}

try {
  const browser = await start()
  for (const locale of ['en-US', 'zh-TW']) await phone(browser, locale)
} finally { await stop() }
