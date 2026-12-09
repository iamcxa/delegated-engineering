import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { addDependency, room } from '../lib/product-map.mjs'
import { writeProductMap } from '../lib/product-map-file.mjs'

// Usage: node checks/tech-tree-browser.mjs MAP_JSON NEW_RUN_DIR SHOTS_DIR
// Opens 全圖 on a copy of a canonical map file, on a temp room store; nothing outside NEW_RUN_DIR and SHOTS_DIR is written.
const [source, runDir, shotsDir] = process.argv.slice(2)
if (!source || !runDir || !shotsDir) throw new Error('Usage: node checks/tech-tree-browser.mjs MAP_JSON NEW_RUN_DIR SHOTS_DIR')
const runtime = resolve(runDir)
const shots = resolve(shotsDir)
await mkdir(runtime)
await mkdir(shots, { recursive: true })
const canonicalFile = resolve(runtime, 'product-map.json')
const model = JSON.parse(await readFile(resolve(source), 'utf8'))
const byText = prefix => model.cards.find(card => card.text.startsWith(prefix)).id
const slice = {
  stores: byText('Blueprint stores card dependencies'),
  lays: byText('Blueprint lays out the whole tree'),
  view: byText('Blueprint shows the 全圖 view'),
  lights: byText('Blueprint lights the 前置路徑'),
  agent: byText('An agent switches the open Blueprint view'),
}
const bet = byText('Blueprint dependency arrows')
for (const card of model.cards) {
  if (card.id === slice.stores) card.state = 'done'
  if (card.id === slice.lays) card.state = 'in-progress'
}
for (const [blocker, blocked] of [['stores', 'lays'], ['lays', 'view'], ['stores', 'lights'], ['view', 'lights'], ['view', 'agent'], ['lights', 'agent']]) {
  addDependency(model, slice[blocker], slice[blocked])
}
writeProductMap(canonicalFile, model, { create: true })

async function freePort() {
  const server = createServer()
  await new Promise((accept, reject) => server.once('error', reject).listen(0, '127.0.0.1', accept))
  const { port } = server.address()
  await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()))
  return port
}
const apiPort = await freePort()
let webPort = await freePort()
while (webPort === apiPort) webPort = await freePort()
assert(![3737, 3747, 5858].includes(apiPort) && ![3737, 3747, 5858].includes(webPort))
const origin = `http://127.0.0.1:${webPort}`
const api = `http://127.0.0.1:${apiPort}`
const env = {
  PATH: process.env.PATH,
  LANG: process.env.LANG,
  JOURNEY_API_PORT: String(apiPort),
  JOURNEY_CANVAS_PORT: String(webPort),
  JOURNEY_ORIGIN: origin,
  JOURNEY_ROOMS_DIR: resolve(runtime, 'rooms'),
  JOURNEY_SAVE_DIR: resolve(runtime, 'exports'),
  JOURNEY_ASSETS_DIR: resolve(runtime, 'assets'),
  PRODUCT_MAP_FILE: canonicalFile,
}
const children = []
function launch(name, args) {
  const logfile = createWriteStream(resolve(runtime, `${name}.log`))
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.pipe(logfile, { end: false })
  child.stderr.pipe(logfile, { end: false })
  child.on('close', () => logfile.end())
  children.push(child)
  return child
}
async function ready(url, child) {
  for (let n = 0; n < 100; n++) {
    if (child.exitCode !== null) throw new Error(`Service stopped with exit ${child.exitCode}`)
    try { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return } catch {}
    await pause(200)
  }
  throw new Error(`Service timed out at ${url}`)
}
async function close(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  const closed = new Promise(accept => child.once('exit', accept))
  child.kill('SIGTERM')
  if ((await Promise.race([closed.then(() => true), pause(4000, false, { ref: false })])) === false) {
    child.kill('SIGKILL')
    await closed
  }
}

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); assert(ok, name) }
let browser
try {
  const server = launch('api', ['--import', 'tsx', 'server/canvas-server.ts'])
  const vite = launch('web', ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--strictPort'])
  await Promise.all([ready(`${api}/doc?room=${room}`, server), ready(origin, vite)])
  browser = await chromium.launch({ executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined, args: ['--disable-background-networking'] })
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  tab.setDefaultTimeout(15000)
  const errors = []
  tab.on('pageerror', error => errors.push(error.message))
  tab.on('console', message => { if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text() + ' ' + message.location().url) })
  tab.on('response', response => { if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) errors.push(`${response.status()} ${new URL(response.url()).pathname}`) })
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  const shot = name => tab.screenshot({ path: resolve(shots, `${name}.png`) })
  const node = id => tab.locator(`.tt-node[data-id="${id}"]`)
  const chipsOf = async id => (await node(id).locator('.map-tag').allTextContents()).map(text => text.trim())
  const boxes = () => tab.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tt-node')].map(el => [el.dataset.id, { l: el.style.left, t: el.style.top, w: el.style.width, bw: el.getBoundingClientRect().width }])))

  await shot('board-chips')
  check('a 白板 card shows a state chip', await tab.locator('.ia-canvas-card-foot .map-tag').count() > 0)

  await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()
  await pause(400)
  await shot('tree-arrival')
  check('全圖 draws every card plus the star', await tab.locator('.tt-node').count() === model.cards.length + 1, `${model.cards.length} cards`)
  check('the switch marks 全圖 pressed', await tab.getByTestId('product-map.view-tree').getAttribute('aria-pressed') === 'true')
  check('the 白板 breadcrumb is not drawn in 全圖', await tab.locator('.map-breadcrumbs').count() === 0)
  check('a done card reads 完成', (await chipsOf(slice.stores)).includes('完成'), (await chipsOf(slice.stores)).join('/'))
  check('an in-progress card reads 進行中', (await chipsOf(slice.lays)).includes('進行中'))
  check('a card waiting for an unfinished card reads 受阻 and not 可直接做', (await chipsOf(slice.view)).includes('受阻') && !(await chipsOf(slice.view)).includes('可直接做'))
  check('a childless card with nothing to wait for reads 可直接做', await tab.locator('.tt-cc-foot .map-tag', { hasText: '可直接做' }).count() > 0)
  check('no parent card reads 可直接做', await tab.locator(`.tt-node[data-id="${bet}"] .map-tag`, { hasText: '可直接做' }).count() === 0)
  const arrows = await tab.locator('.tt-lines .tt-dep').count()
  check('one arrow per dependency, quiet at rest', arrows === 6 && await tab.locator('.tt-lines .tt-dep.hl, .tt-lines .tt-dep.dim').count() === 0, `${arrows} arrows`)
  await node(slice.view).hover()
  check('hovering a card makes its arrows full and fades the rest', await tab.locator('.tt-lines .tt-dep.hl').count() === 3 && await tab.locator('.tt-lines .tt-dep.dim').count() === 3)
  await shot('tree-hover')
  await tab.mouse.move(5, 500)

  await node(slice.view).click()
  await tab.locator('.product-map-detail').waitFor()
  check('clicking a card opens the detail panel on it', (await tab.locator('.product-map-detail').textContent()).includes('Blueprint shows the 全圖 view'))
  check('the panel header carries the same chips', (await tab.locator('.product-map-detail-header .map-tag').allTextContents()).includes('受阻'))
  await shot('tree-detail')
  const before = await boxes()
  check('the shelf in 全圖 is 選取, 聚焦, 圖例', (await tab.locator('.map-tool-shelf .map-shelf-icon-btn').evaluateAll(list => list.map(b => b.getAttribute('aria-label')))).join('|') === '選取|聚焦|畫布圖例')
  check('the shelf 聚焦 is enabled with a card selected', await tab.getByTestId('product-map.shelf-focus').isEnabled())

  await tab.locator('.map-header-zoom .map-control').first().click()
  check('the zoom item is named 縮放至全部', await tab.getByRole('menuitem', { name: '縮放至全部' }).count() > 0)
  check('縮小 is disabled at 100%', await tab.getByRole('menuitem', { name: '縮小' }).isDisabled())
  await tab.getByRole('menuitem', { name: '放大' }).click()
  await tab.getByRole('menuitem', { name: '放大' }).click()
  await tab.getByRole('menuitem', { name: '放大' }).click()
  await pause(200)
  const after = await boxes()
  check('130% keeps every card in the same place in the drawing, only larger',
    Object.keys(before).every(id => before[id].l === after[id].l && before[id].t === after[id].t && before[id].w === after[id].w && Math.abs(after[id].bw / before[id].bw - 1.3) < 0.02))
  check('the zoom button reads 130%', (await tab.locator('.map-header-zoom .map-control').first().textContent()).includes('130%'))
  await shot('tree-zoom-130')
  await tab.getByRole('menuitem', { name: '縮放至全部' }).click()
  check('縮放至全部 goes back to 100%', (await tab.locator('.map-header-zoom .map-control').first().textContent()).includes('100%'))
  await node(slice.view).click()
  await tab.getByTestId('product-map.shelf-focus').hover()
  await pause(300)
  await shot('shelf-focus')

  await node(slice.view).click()
  await tab.keyboard.press('f')
  await tab.getByTestId('tech-tree.modebar').waitFor()
  await pause(300)
  check('F focuses the selected card', (await tab.getByTestId('tech-tree.modebar').textContent()).includes('Blueprint shows the 全圖 view'))
  check('in 聚焦 the shelf 聚焦 is disabled for the focused card', await tab.getByTestId('product-map.shelf-focus').isDisabled())
  check('聚焦 draws a lane of cards that block the subtree and one that it blocks', await tab.locator('.tt-lane').count() === 2 && await tab.locator('.tt-lane-card[data-lane-card]').count() === 3)
  check('聚焦 shows 所屬', (await tab.getByTestId('tech-tree.owners').textContent()).startsWith('所屬：'))
  await shot('focus')
  await tab.locator(`.tt-lane-card[data-lane-card="${slice.lays}"]`).click()
  await pause(200)
  check('a lane card refocuses', (await tab.getByTestId('tech-tree.modebar').textContent()).includes('Blueprint lays out the whole tree'))
  await tab.getByRole('button', { name: '上一步' }).click()
  check('上一步 returns to the previous focus', (await tab.getByTestId('tech-tree.modebar').textContent()).includes('Blueprint shows the 全圖 view'))
  await tab.keyboard.press('Escape')
  check('Esc first closes the panel and keeps the focus', await tab.locator('.product-map-detail').count() === 0 && await tab.getByTestId('tech-tree.modebar').count() === 1)
  await tab.keyboard.press('Escape')
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  check('Esc steps out to 全圖', await tab.locator('.tt-stage').getAttribute('data-view') === 'tree')
  check('返回全圖 keeps the arrangement', JSON.stringify(Object.fromEntries(Object.entries(await boxes()).map(([id, b]) => [id, [b.l, b.t, b.w]]))) === JSON.stringify(Object.fromEntries(Object.entries(before).map(([id, b]) => [id, [b.l, b.t, b.w]]))))

  await node(slice.lights).click({ button: 'right' })
  await shot('card-menu')
  await tab.getByRole('menuitem', { name: '聚焦' }).click()
  await tab.getByTestId('tech-tree.modebar').waitFor()
  check('the card menu focuses', (await tab.getByTestId('tech-tree.modebar').textContent()).includes('Blueprint lights the 前置路徑'))
  check('the panel 聚焦 is disabled on the focused card', await tab.getByTestId('product-map.detail-focus').isDisabled())
  await tab.getByTestId('tech-tree.back').click()
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('dialog').waitFor()
  check('⌘K lists 切換白板 and 聚焦選取的卡', await tab.getByText('切換白板', { exact: true }).count() > 0 && await tab.getByText('聚焦選取的卡（F）', { exact: true }).count() > 0)
  await tab.keyboard.press('Escape')
  await node(slice.view).click()
  await tab.keyboard.press('Meta+k')
  await tab.getByText('聚焦選取的卡（F）', { exact: true }).click()
  await tab.getByTestId('tech-tree.modebar').waitFor()
  check('⌘K 聚焦選取的卡 focuses it', (await tab.getByTestId('tech-tree.modebar').textContent()).includes('Blueprint shows the 全圖 view'))
  await tab.getByTestId('tech-tree.back').click()
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  await tab.getByTestId('product-map.view-tree').focus()
  await tab.locator('.ia-legend-toggle').click()
  check('the 圖例 in 全圖 explains the lines and the F key', await tab.getByText('連線與標記', { exact: true }).count() === 1 && await tab.getByText('選一張卡再按 F＝聚焦它', { exact: true }).count() === 1)
  await shot('tree-legend')
  await tab.locator('.ia-legend-toggle').click()

  await tab.keyboard.press('Meta+k')
  await tab.getByRole('option', { name: /A proposed change is ruled/ }).click()
  await pause(300)
  check('⌘K picking a card selects it in 全圖', await tab.locator('.tt-node[data-selected="true"] .tt-cc-title').textContent().then(text => text.includes('A proposed change')) && await tab.getByTestId('product-map.shelf-focus').isEnabled())
  await tab.getByTestId('product-map.outline').click()
  await tab.locator('.product-map-outline-row', { hasText: 'The loop reads its own records' }).first().click()
  await pause(400)
  check('a 清單 row selects its card and 全圖 stays open', await tab.locator('.tt-stage').count() === 1 && (await tab.locator('.tt-node[data-selected="true"] .tt-cc-title').textContent()).includes('The loop reads its own records'))
  await tab.getByTestId('product-map.outline').click()
  const outline = await tab.evaluate(() => {
    const node = document.querySelector('.tt-node[data-selected="true"]')
    return { style: getComputedStyle(node, '::after').borderTopStyle, lane: getComputedStyle(node.closest('.product-map-room')).getPropertyValue('--tt-lane').trim() }
  })
  check('the selected card has its outline and the lane tint is defined', outline.style === 'solid' && outline.lane !== '')
  check('the selected card is not under the panel', await tab.evaluate(() => document.querySelector('.tt-node[data-selected="true"]').getBoundingClientRect().right <= document.querySelector('.product-map-detail').getBoundingClientRect().left))
  await node(slice.stores).click({ button: 'right' })
  await tab.getByRole('menuitem', { name: '開啟白板' }).click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  check('開啟白板 from 全圖 leaves 全圖 for that card board', await tab.getByTestId('product-map.view-board').getAttribute('aria-pressed') === 'true')
  await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()

  const count = () => tab.evaluate(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length)
  check('the load projection carries the dependencies', await count() === 6)
  const call = (action, body) => fetch(`${api}/product-map-api/${action}`, { method: 'POST', body: JSON.stringify(body) }).then(r => r.status)
  check('depend answers 200', await call('depend', { blocker: slice.stores, blocked: slice.agent }) === 200)
  await tab.waitForFunction(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length === 7)
  check('after depend the page has 7 dependencies and draws the new arrow', await tab.locator('.tt-lines .tt-dep').count() === 7)
  check('undepend answers 200', await call('undepend', { blocker: slice.stores, blocked: slice.agent }) === 200)
  await tab.waitForFunction(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length === 6)
  check('after undepend the page is back to 6', await tab.locator('.tt-lines .tt-dep').count() === 6)

  await node(slice.view).click()
  await tab.getByTestId('product-map.view-board').click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  await pause(500)
  check('back on a 白板 the selected card is open', (await tab.locator('.product-map-detail').textContent()).includes('Blueprint shows the 全圖 view'))
  await shot('board-after-switch')

  await tab.evaluate(() => window.editor.user.updateUserPreferences({ colorScheme: 'dark' }))
  await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()
  await pause(400)
  const luminance = () => tab.locator('.tt-stage').evaluate(el => getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0, 3).reduce((sum, v) => sum + Number(v), 0) / 3)
  check('全圖 follows the dark theme', await luminance() < 80)
  await shot('tree-dark')
  await tab.evaluate(() => window.editor.user.updateUserPreferences({ colorScheme: 'light' }))
  await tab.emulateMedia({ reducedMotion: 'reduce' })
  check('reduced motion turns the card transitions off', await tab.locator('.tt-node').first().evaluate(el => getComputedStyle(el).transitionDuration) === '0s')
  await shot('tree-reduced-motion')
  check('no console or page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n${results.filter(r => r.ok).length} of ${results.length} passed`)
} finally {
  await browser?.close()
  for (const child of children.reverse()) await close(child)
}
