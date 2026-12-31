import { listService } from './list-service.mjs'

// Usage: HOME=<temp dir> PRODUCT_MAP_CHROMIUM=<test Chromium> node checks/card-door-touch.mjs NEW_RUN_DIR
// On a touch screen a tap on each link a card carries does what it says. Every link is tried; one that fails exits 1.
const [runDir] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/card-door-touch.mjs NEW_RUN_DIR')
const bet = { why: 'Nobody can borrow at night', reached: 'Ten books lent', taken: { day: '2026-01-02', by: 'terminal' } }
const cards = [['goal', 'Readers borrow books'], ['other', 'Readers return books'], ['bet', 'The first shelf', { bet, plan: { start: '2026-01-02', target_day: '2026-01-09' } }], ['box', 'A return slot']]
const { origin, stored, start, stop, check, until } = await listService(runDir, {
  title: 'Corner library', schema_version: 2, dependencies: [], cards: cards.map(([id, text, more]) => ({ id, text, state: null, ...more })),
  placements: [['star', 'goal', 1], ['star', 'other', 2], ['goal', 'bet', 1], ['other', 'box', 1]].map(([board, card, rank]) => ({ board, card, rank })),
})

async function touch(browser, viewport) {
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: 'en-US' }), tab = await context.newPage()
  tab.setDefaultTimeout(10000)
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  const card = id => tab.locator(`.tl-canvas [data-map-card="${id}"]`).last()
  const still = async at => until('it stands still', async () => { const seen = JSON.stringify(await at.boundingBox()); await tab.waitForTimeout(300); return seen === JSON.stringify(await at.boundingBox()) })
  const openBoard = async id => {
    await still(card(id))
    const box = await card(id).boundingBox()
    await tab.touchscreen.tap(box.x + 12, box.y + box.height - 6)
    await tab.getByRole('button', { name: 'Open board' }).tap()
  }
  const link = async (id, name) => {
    const at = card(id).getByRole('button', { name, exact: true })
    await at.waitFor()
    await still(at)
    return at
  }
  // The canvas takes the touch, not the card drawn on it.
  const press = async id => { await still(card(id)); const box = await card(id).boundingBox(); await tab.touchscreen.tap(box.x + 12, box.y + box.height - 6) }
  return { context, tab, card, press, openBoard, link }
}

const line = tab => tab.getByTestId('product-map.add-line')
const cases = {
  'what was agreed': async ({ tab, openBoard, link }) => {
    await openBoard('goal')
    await (await link('bet', 'Agreed')).tap()
    await tab.getByText('Ten books lent').filter({ visible: true }).last().waitFor()
  },
  'the days it is on': async ({ tab, openBoard, link }) => {
    await openBoard('goal')
    await (await link('bet', 'Its days')).tap()
    await tab.getByText('Running outcomes').waitFor()
  },
  'undo': async ({ tab, openBoard, link }) => {
    await openBoard('other')
    await tab.getByRole('button', { name: /^＋ Bets/ }).tap()
    await tab.getByRole('textbox', { name: /Add card to/ }).fill('A return box')
    await tab.getByRole('button', { name: 'Confirm add' }).tap()
    const added = () => Object.values(stored()).find(found => found.text === 'A return box')?.id
    await until('the card is in the map', () => Boolean(added()))
    await (await link(added(), 'Undo')).tap()
    await until('the card is gone again', () => !added())
  },
  // A phone has no columns, so no words wait under a goal there: this one needs a wider touch screen.
  'unfinished words': async ({ tab, press, link }) => {
    await press('goal')
    await tab.locator('.add-card[data-add-to="goal"]').tap()
    await line(tab).fill('Half a bet')
    await press('other')
    await line(tab).waitFor({ state: 'detached' })
    await (await link('goal', 'Unfinished')).tap()
    await until('the line is open again with his words', async () => await line(tab).count() === 1 && await line(tab).inputValue() === 'Half a bet')
  },
  'undo of a card taken away': async ({ tab, press, openBoard }) => {
    await openBoard('other')
    await press('box')
    await tab.locator('.product-map-card-actions button').last().tap()
    await tab.getByRole('menuitem', { name: 'Remove' }).tap()
    await until('the card is out of the map', () => !stored().box)
    const undo = tab.locator('.card-gone button')
    await undo.waitFor()
    await tab.waitForTimeout(1000)
    await undo.tap()
    await until('the card is back', () => Boolean(stored().box))
  },
}
const failed = []
try {
  const browser = await start()
  for (const [name, run] of Object.entries(cases)) {
    const page = await touch(browser, name === 'unfinished words' ? { width: 1180, height: 820 } : { width: 390, height: 844 })
    try {
      await run(page)
      check(`a tap does it: ${name}`, true)
    } catch (error) {
      failed.push(name)
      await page.tab.screenshot({ path: `${runDir}/${name.replaceAll(' ', '-')}.png` })
      console.log(`FAIL a tap does it: ${name} (${error.message.split('\n')[0]})`)
    }
    await page.context.close()
  }
} finally { await stop() }
if (failed.length) process.exit(1)
