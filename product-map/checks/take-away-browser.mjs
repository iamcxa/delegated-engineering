import { listService } from './list-service.mjs'

// Usage: HOME=<temp dir> PRODUCT_MAP_CHROMIUM=<test Chromium> node checks/take-away-browser.mjs NEW_RUN_DIR
// Presses 復原 and 拿掉 on the whiteboard at the moments when his words, or an agent's, are at stake. Every case runs; one that fails exits 1.
const [runDir] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/take-away-browser.mjs NEW_RUN_DIR')
const cards = [['books', '讀者自己借得到書'], ['night', '夜間沒有人也開著'], ['shelf', '第一個書架'], ['lamp', '門口的燈'], ['bell', '門口的鈴'], ['cup', '門口的杯子']]
const { origin, stored, start, stop, check, until } = await listService(runDir, {
  title: '拿掉檢查', schema_version: 2, dependencies: [],
  cards: cards.map(([id, text]) => ({ id, text, state: null })),
  placements: [['star', 'books'], ['star', 'night'], ['books', 'shelf'], ['books', 'lamp'], ['books', 'bell'], ['books', 'cup']].map(([board, card], at) => ({ board, card, rank: board === 'star' ? at + 1 : at - 1 })),
  ideas: [{ id: 'idea-tap', revision: 0, words: '第一個想法，給別的', day: '2030-03-01', place: '討論' }, { id: 'idea-bell', revision: 0, words: '鈴可以換成燈', day: '2030-03-01', place: '討論', about: 'bell' }],
})

async function open(browser) {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(20000)
  // What the canvas sends arrives late, as on a busy computer.
  let late = 0
  await tab.routeWebSocket(/\/connect\//, client => {
    const server = client.connectToServer()
    server.onMessage(message => setTimeout(() => client.send(message), late))
  })
  await tab.goto(origin)
  const card = id => tab.locator(`.tl-canvas [data-map-card="${id}"]`)
  await card('books').waitFor()
  // The canvas itself takes the press, not the card drawn on it.
  const press = async (id, x, y, button) => { const box = await card(id).boundingBox(); await tab.mouse.click(box.x + x, box.y + y, { button }) }
  return {
    tab, card, slow: ms => { late = ms }, holder: tab.locator('.card-held'), gone: tab.locator('.card-gone button'),
    choose: async id => { await press(id, 30, 70); await tab.locator(`[data-map-card="${id}"][data-chosen="true"]`).waitFor(); await tab.keyboard.press('Escape') },
    takeAway: async id => { await press(id, 40, 24, 'right'); await tab.getByRole('menuitem', { name: '拿掉' }).click() },
    add: async (kind, text) => { await tab.locator('.add-card', { hasText: kind }).click(); await tab.getByTestId('product-map.add-line').fill(text) },
  }
}
const idOf = text => Object.values(stored()).find(card => card.text === text)?.id

const cases = {
  '復原 at once after 拿掉': async ({ slow, takeAway, gone }) => {
    slow(700)
    await takeAway('lamp')
    await gone.click()
    await until('the card is back after one press', () => Boolean(stored().lamp), 6000)
  },
  '復原 after an agent wrote on the card': async ({ tab, add, card }) => {
    await add('賭注', '借書的櫃台')
    await tab.keyboard.press('Enter')
    await until('the card is in the map', () => Boolean(idOf('借書的櫃台')))
    const id = idOf('借書的櫃台'), undo = card(id).getByRole('button', { name: '復原' })
    await undo.waitFor()
    const wrote = await tab.request.post(`${origin}/product-map-api/record`, { data: { change: { kind: 'card', card: id, revision: 0, set: { why: '櫃台太遠' } } } })
    check('the agent wrote', wrote.ok())
    await undo.click()
    await tab.getByText('這張卡後來改過了').waitFor()
    check('its words are still there', stored()[id].bet.why === '櫃台太遠')
    check('what can no longer be done is not offered', await undo.count() === 0)
  },
  'words left under a goal that goes': async ({ tab, choose, add, takeAway, card }) => {
    await choose('night')
    await add('賭注', '寫到一半的賭注')
    await tab.mouse.click(1200, 600)
    await takeAway('night')
    const yes = tab.getByRole('button', { name: '拿掉', exact: true }), line = tab.getByTestId('product-map.add-line')
    await tab.getByText('：「寫到一半的賭注」').waitFor()
    await tab.getByRole('button', { name: '留著' }).click()
    check('the goal and his words stay', Boolean(stored().night) && await tab.getByText('寫到一半的賭注').count() > 0)
    // A yes is to what the question showed: more words, or a goal somebody else changed, and it asks again.
    await takeAway('night')
    await yes.waitFor()
    await line.fill('寫到一半的賭注，又多一句')
    await yes.click()
    await tab.getByText('：「寫到一半的賭注，又多一句」').waitFor()
    check('words he was not asked about stay', Boolean(stored().night))
    const wrote = await tab.request.post(`${origin}/product-map-api/record`, { data: { change: { kind: 'card', card: 'night', revision: stored().night.revision ?? 0, set: { reached: '夜裡借出十本書' } } } })
    check('the agent wrote', wrote.ok(), await wrote.text())
    await tab.waitForTimeout(1500)
    await yes.click()
    await tab.waitForTimeout(1500)
    check('a goal changed after the question stays', Boolean(stored().night))
    await yes.click()
    await until('the goal goes after his yes', () => !stored().night)
    await card('night').waitFor({ state: 'detached' })
  },
  '復原 of one card while another goes': async ({ tab, takeAway, gone }) => {
    let answer
    await takeAway('lamp')
    await until('the first is gone', () => !stored().lamp)
    await gone.waitFor()
    await tab.waitForTimeout(1500)
    await tab.route('**/product-map-api/take-away', async route => { const response = await route.fetch(); await new Promise(resolve => { answer = resolve }); await route.fulfill({ response }) })
    await takeAway('cup')
    await until('the second is out of the map', () => !stored().cup && answer)
    await gone.click()
    answer()
    await tab.getByText('已經不能復原了').waitFor()
    check('the card he did not mean stays away', !stored().cup && !stored().lamp)
    check('the second can still come back', await gone.count() === 1)
  },
  'an idea that keeps a card': async ({ tab, takeAway, holder }) => {
    await takeAway('bell')
    await holder.getByRole('button', { name: '看這個想法' }).click()
    const idea = tab.locator('[data-idea="idea-bell"]')
    await idea.waitFor()
    check('the idea is in sight and marked', await idea.getAttribute('data-ringed') === 'true' && await tab.locator('[data-idea][data-ringed]').count() === 1)
  },
}
const failed = []
try {
  const browser = await start()
  for (const [name, run] of Object.entries(cases)) {
    const page = await open(browser)
    try { await run(page); console.log(`PASS ${name}`) } catch (error) { failed.push(name); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`) }
    if (process.env.PICTURES) await page.tab.screenshot({ path: `${process.env.PICTURES}/${Object.keys(cases).indexOf(name)}.png` })
    await page.tab.close()
  }
} finally {
  await stop()
}
if (failed.length) process.exitCode = 1
else console.log('ALL PASS')
