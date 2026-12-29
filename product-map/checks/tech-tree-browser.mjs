import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream, readFileSync } from 'node:fs'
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
// The cards are picked by their place in the tree, so no card wording is needed: the map must have a bet
// with five childless slices, a childless card outside it and a second card of its level with slices.
// checks/tech-tree-map.mjs writes one.
const parentOf = id => model.placements.find(p => p.card === id)?.board
const kidsOf = id => model.placements.filter(p => p.board === id).sort((p, q) => p.rank - q.rank).map(p => p.card)
const ids = model.cards.map(card => card.id)
const bet = ids.find(id => parentOf(id) !== 'star' && kidsOf(id).length >= 5 && kidsOf(id).every(kid => !kidsOf(kid).length))
const slice = Object.fromEntries(['stores', 'lays', 'view', 'lights', 'agent'].map((key, i) => [key, kidsOf(bet)[i]]))
const picked = ids.find(id => !kidsOf(id).length && parentOf(id) !== bet && parentOf(id) !== 'star')
const listed = ids.find(id => id !== bet && parentOf(id) !== 'star' && kidsOf(id).length)
const other = kidsOf(listed).find(id => id !== picked)
assert(bet && picked && listed && other, 'the map lacks the cards this check needs')
const dayFrom = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
model.dependencies = []
model.schema_version ??= 2
for (const card of model.cards) {
  if (Object.values(slice).includes(card.id)) card.state = null
  if (card.id === slice.stores) card.state = 'done'
  if (card.id === slice.lays) card.state = 'in-progress'
  if (card.id === picked) card.state = 'waiting'
  if (card.id === other) card.state = null
  // Taken and in its days, so that what holds up its cards is red.
  if (card.id === bet) { card.bet = { ...card.bet, days: 5, taken: { day: dayFrom(-1), by: 'terminal' } }; card.plan = { ...card.plan, start: dayFrom(-1), target_day: dayFrom(3) } }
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
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(15000)
  const errors = []
  // Refusals this check provokes on purpose; they are counted apart and must be exactly as many as provoked.
  const refused = []
  const isRefusal = (status, url) => (status === 409 || status === 422) && new URL(url).pathname === '/product-map-api/depend'
  tab.on('pageerror', error => errors.push(error.message))
  tab.on('console', message => { if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico') && !/status of (409|422)/.test(message.text())) errors.push(message.text() + ' ' + message.location().url) })
  tab.on('response', response => { if (isRefusal(response.status(), response.url())) refused.push(response.status()); else if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) errors.push(`${response.status()} ${new URL(response.url()).pathname}`) })
  // Theme: each context is someone who never chose a colour scheme, on a system set to it.
  // It runs before the main tab joins the room: another viewer's cursor has a colour of its own, which the hue count would catch.
  const themed = async colorScheme => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW', colorScheme })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin)
    await page.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
    await page.getByTestId('product-map.view-tree').click()
    await page.locator('.tt-stage').waitFor()
    await pause(400)
    return { context, page }
  }
  // Text of every chip, link and line of Blueprint's own UI against what is painted behind it; faded and disabled ones are left out.
  const contrast = () => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
    const g = canvas.getContext('2d', { willReadFrequently: true })
    const paint = colour => { g.fillStyle = colour; g.fillRect(0, 0, 1, 1) }
    const read = () => [...g.getImageData(0, 0, 1, 1).data].slice(0, 3)
    const light = rgb => rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const found = []
    for (const el of document.querySelectorAll('.product-map-room *')) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
      if (!el.getBoundingClientRect().width || el.closest('option, :disabled, [aria-disabled="true"], .tl-canvas')) continue
      const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(e)
      if (chain.some(e => +getComputedStyle(e).opacity < 1 || getComputedStyle(e).visibility === 'hidden')) continue
      g.clearRect(0, 0, 1, 1)
      for (const e of chain.slice(chain.findIndex(e => e.classList.contains('product-map-room')))) paint(getComputedStyle(e).backgroundColor)
      const behind = read(); paint(getComputedStyle(el).color)
      const [hi, lo] = [light(read()), light(behind)].sort((a, b) => b - a)
      const chip = el.closest('.map-tag'), line = el.closest('.card-line')
      found.push({ role: chip ? `chip ${chip.dataset.tone ?? 'plain'}` : line ? `line ${line.dataset.tone ?? 'plain'}` : el.closest('.tt-link') ? 'link' : 'text', ratio: (hi + 0.05) / (lo + 0.05), text: el.textContent.trim().slice(0, 20) })
    }
    return found
  }
  // Saturated pixels of a screenshot, counted by hue.
  const hues = async png => tab.evaluate(async data => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode()
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height
    const g = canvas.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, canvas.width, canvas.height).data, n = { blue: 0, amber: 0, red: 0, other: 0 }
    for (let i = 0; i < d.length; i += 4) {
      const [r, green, b] = [d[i], d[i + 1], d[i + 2]], max = Math.max(r, green, b), diff = max - Math.min(r, green, b)
      if (diff < 60) continue
      const h = (60 * (max === r ? (green - b) / diff : max === green ? 2 + (b - r) / diff : 4 + (r - green) / diff) + 360) % 360
      n[h >= 180 && h <= 235 ? 'blue' : h >= 25 && h <= 55 ? 'amber' : h >= 340 || h < 15 ? 'red' : 'other']++
    }
    return n
  }, png.toString('base64'))

  const measured = {}
  for (const scheme of ['light', 'dark']) {
    const { context, page } = await themed(scheme)
    const lowest = {}, seen = []
    const plain = await page.locator(`.tt-node[data-id="${slice.stores}"] .tt-cc`).evaluate(el => getComputedStyle(el).backgroundColor)
    const card = page.locator(`.tt-node[data-id="${slice.view}"]`)
    // The path is measured with one prerequisite waiting for him, set and put back through the panel.
    const setState = async (id, state) => {
      await page.locator(`.tt-node[data-id="${id}"]`).click()
      const select = page.locator('.product-map-detail label select')
      await page.locator('.product-map-detail-title').filter({ hasText: model.cards.find(c => c.id === id).text }).waitFor()
      await select.selectOption(state)
      await page.locator(`.tt-node[data-id="${id}"] .map-tag[data-tone="${state === 'waiting' ? 'waiting' : 'wip'}"]`).waitFor()
      await card.click()
    }
    const reach = {
      selected: () => card.click(),
      path: async () => { await setState(slice.lays, 'waiting'); await page.keyboard.press('p'); await page.locator('.tt-now.yours').waitFor() },
      focus: async () => { await page.getByTestId('tech-tree.back').click(); await setState(slice.lays, 'in-progress'); await page.keyboard.press('f'); await page.locator('.tt-stage[data-view="focus"]').waitFor() },
      board: async () => { await page.getByTestId('product-map.view-board').click(); await page.locator('.tt-stage').waitFor({ state: 'detached' }) },
      list: async () => { await page.getByTestId('product-map.outline').click(); await page.locator('.probe-outline:not([hidden])').waitFor() },
    }
    for (const [state, go] of Object.entries(reach)) {
      await go()
      await page.waitForFunction(() => window.editor.getCollaborators().length === 0)
      await pause(700)
      await page.mouse.move(0, 899)
      seen.push({ state, ...await hues(await page.screenshot({ path: resolve(shots, `theme-${scheme}-${state}.png`) })) })
      for (const m of await page.evaluate(contrast)) if (!lowest[m.role] || m.ratio < lowest[m.role].ratio) lowest[m.role] = m
    }
    measured[scheme] = { lowest, seen, card: plain, canvas: await page.locator('.product-map-room').evaluate(el => getComputedStyle(el).backgroundColor) }
    await context.close()
  }
  for (const [scheme, { lowest, seen, canvas }] of Object.entries(measured)) {
    console.log(`${scheme} canvas ${canvas}`)
    for (const n of seen) console.log(`${scheme} ${n.state} saturated pixels: blue ${n.blue}, amber ${n.amber}, red ${n.red}, other ${n.other}`)
    for (const [role, m] of Object.entries(lowest)) console.log(`${scheme} lowest ${role}: ${m.ratio.toFixed(2)} (${m.text})`)
  }
  for (const [scheme, { lowest, seen }] of Object.entries(measured)) {
    const missing = ['chip wip', 'chip waiting', 'chip done', 'line stuck', 'chip accent', 'chip target', 'link'].filter(role => !lowest[role])
    check(`${scheme}: every kind of chip and a link were measured`, missing.length === 0, missing.join())
    const low = Object.entries(lowest).filter(([, m]) => m.ratio < 4.5)
    check(`${scheme}: every chip, link and text is at AA`, low.length === 0, low.map(([role, m]) => `${role} ${m.ratio.toFixed(2)} ${m.text}`).join(' | '))
    check(`${scheme}: saturated pixels are blue, amber and red only`, seen.every(n => n.other === 0 && n.blue > 0) && ['amber', 'red'].every(hue => seen.some(n => n[hue] > 0)) && seen.find(n => n.state === 'path').amber > 0, JSON.stringify(seen))
  }
  check('the canvas is #191A22 in dark', measured.dark.canvas === 'rgb(25, 26, 34)', measured.dark.canvas)
  check('a card is #21222C in dark', measured.dark.card === 'rgb(33, 34, 44)', measured.dark.card)

  const { context: followed, page: follower } = await themed('dark')
  const isDark = () => follower.evaluate(() => document.querySelector('.tl-container').classList.contains('tl-theme__dark') && getComputedStyle(document.querySelector('.tt-stage')).backgroundColor === 'rgb(25, 26, 34)')
  const isLight = () => follower.evaluate(() => document.querySelector('.tl-container').classList.contains('tl-theme__light') && getComputedStyle(document.querySelector('.tt-stage')).backgroundColor !== 'rgb(25, 26, 34)')
  const system = async colorScheme => { await follower.emulateMedia({ colorScheme }); await pause(400) }
  const themeMenu = async () => {
    await follower.getByTestId('product-map.options').click()
    await follower.getByRole('menuitem', { name: '白板設定' }).click()
    await follower.getByRole('menuitem', { name: '配色' }).click()
  }
  const option = name => follower.getByRole('menuitemcheckbox', { name })
  const ticked = () => follower.locator('.map-utility-menu [aria-checked="true"]').allTextContents()
  const closeMenu = async () => { await follower.mouse.click(300, 700); await follower.locator('.map-utility-menu').waitFor({ state: 'detached' }) }
  check('with no stored choice a dark system gives the dark theme', await isDark())
  await system('light')
  check('and the page switches when the system does', await isLight())
  await system('dark')
  check('and switches back', await isDark())
  await themeMenu()
  check('配色 shows 跟隨系統 for someone who never chose', (await ticked()).join().includes('跟隨系統'), (await ticked()).join())
  await option('淺色').click()
  await closeMenu()
  await pause(400)
  check('a chosen 淺色 wins over a dark system', await isLight())
  await follower.reload()
  await follower.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  if (await follower.locator('.tt-stage').count() === 0) await follower.getByTestId('product-map.view-tree').click()
  await follower.locator('.tt-stage').waitFor()
  await pause(400)
  check('and is still 淺色 after a reload', await isLight())
  await themeMenu()
  await option('深色').click()
  await closeMenu()
  await system('light')
  check('a chosen 深色 wins over a light system', await isDark())
  await followed.close()

  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  const shot = name => tab.screenshot({ path: resolve(shots, `${name}.png`) })
  const node = id => tab.locator(`.tt-node[data-id="${id}"]`)
  const chipsOf = id => node(id).locator('.map-tag').evaluateAll(list => list.map(tag => tag.dataset.tone))
  // The whiteboard's own words for what a card waits for: the name of the other card, red when this one should be moving.
  const waitsFor = (id, on) => node(id).locator('.card-line').evaluateAll((lines, name) => lines.filter(line => line.textContent.includes(name)).map(line => line.dataset.tone ?? 'quiet').join(), model.cards.find(card => card.id === on).text)
  const titleOf = id => model.cards.find(card => card.id === id).text
  const shows = async (locator, id) => (await locator.textContent()).includes(titleOf(id))
  const modebar = () => tab.getByTestId('tech-tree.modebar')
  const entry = key => tab.locator(`[data-entry="${key}"]`)
  const menu = action => tab.locator(`[data-action="${action}"]`)
  const zoomButton = () => tab.locator('.map-header-zoom .map-control').first()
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
  check('a done card reads 完成', (await chipsOf(slice.stores)).join() === 'done', (await chipsOf(slice.stores)).join('/'))
  check('an in-progress card reads 進行中', (await chipsOf(slice.lays)).join() === 'wip')
  check('a card of a running bet names in red the unfinished card it waits for, and does not read 可直接做', await waitsFor(slice.view, slice.lays) === 'stuck' && !(await chipsOf(slice.view)).length)
  check('a childless card with nothing to wait for reads 可直接做', await tab.locator('.tt-cc-foot .map-tag[data-tone="accent"]').count() > 0)
  check('no parent card reads 可直接做', !(await chipsOf(bet)).includes('accent'))
  const arrows = await tab.locator('.tt-lines .tt-dep').count()
  check('one arrow per dependency, quiet at rest', arrows === 6 && await tab.locator('.tt-lines .tt-dep.hl, .tt-lines .tt-dep.dim').count() === 0, `${arrows} arrows`)
  await node(slice.view).hover()
  check('hovering a card makes its arrows full and fades the rest', await tab.locator('.tt-lines .tt-dep.hl').count() === 3 && await tab.locator('.tt-lines .tt-dep.dim').count() === 3)
  await shot('tree-hover')
  await tab.mouse.move(5, 500)

  const rectOf = selector => tab.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom } }, selector)
  const cardSelector = id => `.tt-node[data-id="${id}"]`
  const unopened = await rectOf(cardSelector(slice.view))
  await node(slice.view).click()
  await pause(800)
  const opened = await rectOf(cardSelector(slice.view))
  const panelLeft = (await rectOf('.product-map-detail')).l
  check('the clicked card was where the panel opens', unopened.r > panelLeft, `${Math.round(unopened.r)} > ${Math.round(panelLeft)}`)
  check('a click slides the map just far enough to clear the panel', opened.r <= panelLeft - 6 && panelLeft - opened.r <= 60, `gap ${Math.round(panelLeft - opened.r)}`)
  await tab.locator('.product-map-detail').waitFor()
  check('clicking a card opens the detail panel on it', await shows(tab.locator('.product-map-detail'), slice.view))
  check('the panel header says the same', await tab.locator('.product-map-detail-header .card-line[data-tone="stuck"]').count() === 1)
  await shot('tree-detail')
  const before = await boxes()
  const relations = tab.getByTestId('product-map.detail-relations')
  const related = key => relations.locator(`[data-rel="${key}"] [data-rel-card]`).evaluateAll(list => list.map(el => el.dataset.relCard).sort())
  const idsOf = (...list) => list.map(key => slice[key]).sort().join()
  check('相依 lists what blocks the card and what it blocks', (await related('blocked-by')).join() === idsOf('lays') && (await related('blocks')).join() === idsOf('lights', 'agent'))
  check('相依 rows carry the card state', await relations.locator('[data-rel="blocked-by"] .map-tag[data-tone="wip"]').count() === 1)
  check('相依 offers one ✕ per row and a 新增相依 button', await relations.locator('[data-rel-remove]').count() === 3 && await tab.getByTestId('product-map.detail-depend').count() === 1)
  check('no subtree line outside 聚焦', await tab.getByTestId('product-map.detail-subtree').count() === 0)
  await relations.locator(`[data-rel-card="${slice.lays}"]`).click()
  await pause(500)
  check('a 相依 name selects that card', await node(slice.lays).getAttribute('data-selected') === 'true' && await shows(tab.locator('.product-map-detail-title'), slice.lays))
  await node(slice.view).click()
  await pause(500)
  check('the shelf in 全圖 is 選取, 移動畫面, 聚焦, 前置路徑, 圖例', (await tab.locator('.map-tool-shelf .map-shelf-icon-btn').evaluateAll(list => list.map(b => b.dataset.testid))).join() === 'product-map.select,product-map.shelf-move,product-map.shelf-focus,product-map.shelf-path,product-map.legend')
  check('the shelf 聚焦 is enabled with a card selected', await tab.getByTestId('product-map.shelf-focus').isEnabled())

  await zoomButton().click()
  check('縮小 is disabled at 100%', await tab.getByTestId('tech-tree.zoom-out').isDisabled())
  for (let step = 0; step < 3; step++) await tab.getByTestId('tech-tree.zoom-in').click()
  await pause(200)
  const after = await boxes()
  check('130% keeps every card in the same place in the drawing, only larger',
    Object.keys(before).every(id => before[id].l === after[id].l && before[id].t === after[id].t && before[id].w === after[id].w && Math.abs(after[id].bw / before[id].bw - 1.3) < 0.02))
  check('the zoom button reads 130%', (await zoomButton().textContent()).includes('130%'))
  await shot('tree-zoom-130')
  await tab.getByTestId('tech-tree.zoom-fit').click()
  check('縮放至全部 goes back to 100%', (await zoomButton().textContent()).includes('100%'))
  // A trackpad pinch reaches the page as wheel events with ctrlKey; it must scale the drawing, never the browser page.
  const pinch = (deltaY, at) => tab.evaluate(({ deltaY, at }) => {
    const stage = document.querySelector('.tt-stage')
    const event = new WheelEvent('wheel', { deltaY, ctrlKey: true, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y })
    const hit = document.elementFromPoint(at.x, at.y)
    ;(hit ?? stage).dispatchEvent(event)
    return { prevented: event.defaultPrevented, page: window.visualViewport.scale }
  }, { deltaY, at })
  const middle = async id => { const b = await node(id).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  // A card whose middle is painted by the stage itself, not by the detail panel floating over it.
  let free = null
  for (const id of ids) {
    if (!await node(id).count()) continue
    const at = await middle(id)
    if (await tab.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.tt-stage'), at)) { free = id; break }
  }
  assert(free, 'no card is clear of the detail panel')
  const under = await middle(free)
  const pinched = await pinch(-20, under)
  await pause(200)
  const pinchedPercent = parseInt(await zoomButton().textContent(), 10)
  check('a ctrl+wheel pinch on 全圖 zooms the drawing, not the page', pinched.prevented && pinched.page === 1 && pinchedPercent > 100 && pinchedPercent <= 160, `${pinchedPercent}%, default prevented ${pinched.prevented}, page scale ${pinched.page}`)
  const kept = await middle(free)
  check('the card under the fingers stays under them', Math.abs(kept.x - under.x) < 4 && Math.abs(kept.y - under.y) < 4, `${Math.round(kept.x - under.x)},${Math.round(kept.y - under.y)}`)
  await pinch(-500, under)
  await pause(200)
  check('a pinch stops at 160%', (await zoomButton().textContent()).includes('160%'))
  await pinch(500, under)
  await pause(200)
  check('a pinch stops at 100%', (await zoomButton().textContent()).includes('100%'))
  for (const [name, selector] of [['detail panel', '.product-map-detail'], ['shelf', '.map-tool-shelf'], ['header', '.map-header-zoom']]) {
    const box = await tab.locator(selector).first().boundingBox()
    const result = await pinch(-20, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    await pause(200)
    const percent = parseInt(await zoomButton().textContent(), 10)
    check(`a pinch over the ${name} zooms the drawing, not the page`, result.prevented && result.page === 1 && percent > 100, `${percent}%, default prevented ${result.prevented}, page scale ${result.page}`)
    await pinch(500, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    await pause(200)
  }
  const scrolled = () => tab.locator('.tt-stage').evaluate(el => [el.scrollLeft, el.scrollTop].join())
  const panFrom = await scrolled()
  await tab.mouse.move(under.x, under.y)
  await tab.mouse.wheel(30, 30)
  await pause(300)
  check('a plain two-finger scroll still pans the drawing', await scrolled() !== panFrom && (await zoomButton().textContent()).includes('100%'))
  await node(slice.view).click()
  await tab.getByTestId('product-map.shelf-focus').hover()
  await pause(300)
  await shot('shelf-focus')

  await node(slice.view).click()
  await tab.keyboard.press('f')
  await tab.getByTestId('tech-tree.modebar').waitFor()
  await pause(300)
  check('F focuses the selected card', await shows(modebar(), slice.view))
  check('in 聚焦 the shelf 聚焦 is disabled for the focused card', await tab.getByTestId('product-map.shelf-focus').isDisabled())
  check('聚焦 draws a lane of cards that block the subtree and one that it blocks', await tab.locator('.tt-lane').count() === 2 && await tab.locator('.tt-lane-card[data-lane-card]').count() === 3)
  check('聚焦 says how many cards block the subtree and how many it blocks', (await tab.getByTestId('product-map.detail-subtree').textContent()).match(/\d+/g).join() === '1,2')
  check('聚焦 lanes have no grey well', await tab.locator('.tt-lane').first().evaluate(el => getComputedStyle(el).backgroundColor) === 'rgba(0, 0, 0, 0)')
  check('the owner line sits under the mode strip', (await rectOf('.tt-crumbs')).t < 120)
  check('聚焦 shows the owners from the star down', (await tab.locator('[data-owner]').evaluateAll(list => list.map(el => el.dataset.owner))).join() === ['star', model.placements.find(p => p.card === bet).board, bet].join())
  await shot('focus')
  await tab.locator(`.tt-lane-card[data-lane-card="${slice.lays}"]`).click()
  await pause(200)
  check('a lane card refocuses', await shows(modebar(), slice.lays))
  await tab.getByTestId('tech-tree.step').click()
  check('上一步 returns to the previous focus', await shows(modebar(), slice.view))
  await tab.keyboard.press('Escape')
  check('Esc first closes the panel and keeps the focus', await tab.locator('.product-map-detail').count() === 0 && await tab.getByTestId('tech-tree.modebar').count() === 1)
  await tab.keyboard.press('Escape')
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  check('Esc steps out to 全圖', await tab.locator('.tt-stage').getAttribute('data-view') === 'tree')
  check('返回全圖 keeps the arrangement', JSON.stringify(Object.fromEntries(Object.entries(await boxes()).map(([id, b]) => [id, [b.l, b.t, b.w]]))) === JSON.stringify(Object.fromEntries(Object.entries(before).map(([id, b]) => [id, [b.l, b.t, b.w]]))))

  await node(slice.lights).click({ button: 'right' })
  await tab.locator('.map-menu').waitFor()
  await pause(500)
  check('a right-click selects its card and the panel follows', await node(slice.lights).getAttribute('data-selected') === 'true' && await shows(tab.locator('.product-map-detail-title'), slice.lights))
  const menuBox = await rectOf('.map-menu')
  const title = await rectOf(`${cardSelector(slice.lights)} .tt-cc-title`)
  check('the card menu leaves the card title visible', menuBox.r <= title.l || menuBox.l >= title.r || menuBox.b <= title.t || menuBox.t >= title.b)
  check('the card menu stays clear of the panel', menuBox.r <= (await rectOf('.product-map-detail')).l)
  await shot('card-menu')
  await menu('focus').click()
  await tab.getByTestId('tech-tree.modebar').waitFor()
  check('the card menu focuses', await shows(modebar(), slice.lights))
  check('the panel 聚焦 is disabled on the focused card', await tab.getByTestId('product-map.detail-focus').isDisabled())
  await tab.getByTestId('tech-tree.back').click()
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('dialog').waitFor()
  check('⌘K offers the switch back to 白板', await entry('cmd:view-board').count() === 1)
  await tab.keyboard.press('Escape')
  await node(slice.view).click()
  await tab.keyboard.press('Meta+k')
  await entry('cmd:focus-selected').click()
  await tab.getByTestId('tech-tree.modebar').waitFor()
  check('⌘K 聚焦選取的卡 focuses it', await shows(modebar(), slice.view))
  await tab.getByTestId('tech-tree.back').click()
  await tab.getByTestId('tech-tree.modebar').waitFor({ state: 'detached' })
  await tab.getByTestId('product-map.view-tree').focus()
  await tab.locator('.ia-legend-toggle').click()
  check('the 圖例 in 全圖 explains the lines and the F key', await tab.getByTestId('tech-tree.legend-marks').count() === 1 && await tab.getByTestId('tech-tree.legend-focus').count() === 1)
  check('the legend swatch uses the 全圖 selection colour', await tab.evaluate(() => getComputedStyle(document.querySelector('.ia-legend-card-swatch')).outlineColor === getComputedStyle(document.querySelector('.tt-node[data-selected="true"]'), '::after').borderTopColor))
  check('the legend draws the line, chip and key samples', await tab.evaluate(() => ['.tt-legend-line', '.tt-legend-line.dep', '.card-line[data-tone="stuck"]', '.map-tag[data-tone="accent"]', '.tt-kbd'].every(s => document.querySelector(`[data-testid="tech-tree.legend-marks"] ${s}`))))
  check('the open 圖例 is not covered by its button tooltip', await tab.locator('.ia-legend-toggle .map-tooltip').count() === 0 && await tab.getByTestId('tech-tree.legend-marks').evaluate(el => {
    const row = el.lastElementChild.getBoundingClientRect()
    return el.contains(document.elementFromPoint(row.left + 12, row.top + row.height / 2))
  }))
  await shot('tree-legend')
  await tab.locator('.ia-legend-toggle').click()

  await tab.keyboard.press('Meta+k')
  await entry(`card:${picked}`).click()
  await pause(300)
  check('⌘K picking a card selects it in 全圖', await node(picked).getAttribute('data-selected') === 'true' && await tab.getByTestId('product-map.shelf-focus').isEnabled())
  await tab.getByTestId('product-map.outline').click()
  await tab.locator('.product-map-outline-row', { hasText: titleOf(listed) }).first().click()
  await pause(400)
  check('a 清單 row selects its card and 全圖 stays open', await tab.locator('.tt-stage').count() === 1 && await node(listed).getAttribute('data-selected') === 'true')
  await tab.getByTestId('product-map.outline').click()
  const outline = await tab.evaluate(() => {
    const node = document.querySelector('.tt-node[data-selected="true"]')
    return { style: getComputedStyle(node, '::after').borderTopStyle }
  })
  check('the selected card has its outline', outline.style === 'solid')
  check('the selected card is not under the panel', await tab.evaluate(() => document.querySelector('.tt-node[data-selected="true"]').getBoundingClientRect().right <= document.querySelector('.product-map-detail').getBoundingClientRect().left))
  await node(slice.stores).click({ button: 'right' })
  await menu('open').click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  check('開啟白板 from 全圖 leaves 全圖 for that card board', await tab.getByTestId('product-map.view-board').getAttribute('aria-pressed') === 'true')
  const emptyHint = tab.locator('.product-map-notices', { hasText: '這張白板還沒有卡片' })
  await emptyHint.waitFor()
  check('an empty 白板 says it has no cards', await emptyHint.count() === 1)
  await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()
  check('全圖 after a 白板 visit does not say the 白板 is empty', await emptyHint.count() === 0)

  const count = () => tab.evaluate(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length)
  check('the load projection carries the dependencies', await count() === 6)
  const call = (action, body) => fetch(`${api}/product-map-api/${action}`, { method: 'POST', body: JSON.stringify(body) }).then(r => r.status)
  check('depend answers 200', await call('depend', { blocker: slice.stores, blocked: slice.agent }) === 200)
  await tab.waitForFunction(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length === 7)
  check('after depend the page has 7 dependencies and draws the new arrow', await tab.locator('.tt-lines .tt-dep').count() === 7)
  check('undepend answers 200', await call('undepend', { blocker: slice.stores, blocked: slice.agent }) === 200)
  await tab.waitForFunction(() => window.editor.getDocumentSettings().meta.productMap.dependencies.length === 6)
  check('after undepend the page is back to 6', await tab.locator('.tt-lines .tt-dep').count() === 6)

  while (await tab.locator('.product-map-detail').count()) await tab.keyboard.press('Escape')
  const bytes = () => readFileSync(canonicalFile, 'utf8')
  const links = () => (JSON.parse(bytes()).dependencies ?? []).map(d => `${d.blocker}>${d.blocked}`)
  const linked = (blocker, blocked) => links().includes(`${blocker}>${blocked}`)
  const settled = n => tab.waitForFunction(count => window.editor.getDocumentSettings().meta.productMap.dependencies.length === count, n)
  const panel = tab.getByTestId('tech-tree.path-panel')
  const ranked = () => panel.locator('[data-rank]').evaluateAll(list => list.map(el => el.dataset.rank))
  const note = tab.getByTestId('tech-tree.link-note')
  const handle = tab.getByTestId('tech-tree.link-handle')
  const center = async locator => { const r = await locator.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2] }
  const dragLink = async (from, to, hold) => {
    await node(to).locator('.tt-cc').scrollIntoViewIfNeeded()
    await node(from).locator('.tt-cc').hover()
    await handle.hover()
    await tab.mouse.down()
    await tab.mouse.move(...await center(node(to).locator('.tt-cc')), { steps: 8 })
    if (hold) {
      const label = await rectOf('[data-testid="tech-tree.link-label"]')
      const pointer = (await center(node(to).locator('.tt-cc')))[0]
      check('the drag label stays inside the window, left of the pointer at the right edge', label.l >= 0 && label.r <= 1440 && label.r < pointer, `${Math.round(label.l)}..${Math.round(label.r)}`)
      await shot(hold)
    }
    await tab.mouse.up()
  }

  await node(slice.agent).click()
  await tab.getByTestId('product-map.detail-path').click()
  await panel.waitFor()
  await pause(500)
  check('the panel button makes 前置路徑 for the card', await tab.locator(`[data-target="${slice.agent}"]`).count() === 1)
  check('for the fifth slice the list is the second, third and fourth', (await ranked()).join() === [slice.lays, slice.view, slice.lights].join(), (await ranked()).map(titleOf).join(' / '))
  check('the finished prerequisite is listed apart', await panel.locator(`[data-done="${slice.stores}"]`).count() === 1)
  check('the target, the work and the unrelated cards each look their part', await node(slice.agent).getAttribute('data-look') === 'target' && await node(slice.view).getAttribute('data-look') === 'work' && await node(other).getAttribute('data-look') === 'faded')
  await shot('path-one')
  check('全圖 in 前置路徑 does not say the 白板 is empty', await emptyHint.count() === 0)
  await tab.evaluate(() => window.editor.user.updateUserPreferences({ colorScheme: 'dark' }))
  await pause(400)
  await shot('dark-path')
  await tab.evaluate(() => window.editor.user.updateUserPreferences({ colorScheme: 'light' }))
  await pause(400)
  await panel.locator(`[data-rank="${slice.view}"]`).click()
  await tab.getByTestId('tech-tree.back-to-path').waitFor()
  await pause(500)
  await shot('path-selected')
  await node(slice.view).click({ button: 'right' })
  await tab.locator('.map-menu').waitFor()
  await pause(500)
  const modeMenu = await tab.locator('.map-menu').textContent()
  check('the card menu inside 前置路徑 offers 加為終點 and no 前置路徑', modeMenu.includes('加為終點') && !modeMenu.includes('前置路徑'), modeMenu)
  await shot('menu-path')
  await tab.keyboard.press('Escape')
  await tab.locator('.map-menu').waitFor({ state: 'detached' })
  await tab.getByTestId('tech-tree.back-to-path').click()
  check('a row opens its detail and the detail goes back to the list', await panel.count() === 1)
  await tab.locator('.ia-legend-toggle').click()
  check('the 圖例 explains the 前置路徑 looks', await tab.getByTestId('tech-tree.legend-path').count() === 1)
  await tab.locator('.ia-legend-toggle').click()
  await tab.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  check('Esc steps out of 前置路徑', await tab.getByTestId('tech-tree.modebar').count() === 0)

  check('depend sets up a second prerequisite chain', await call('depend', { blocker: picked, blocked: other }) === 200 && await call('depend', { blocker: slice.lights, blocked: other }) === 200)
  await settled(8)
  await node(slice.agent).click({ modifiers: ['Shift'] })
  await panel.waitFor()
  await node(other).click({ modifiers: ['Shift'] })
  await pause(600)
  check('Shift+click adds targets', await tab.locator('[data-target]').count() === 2)
  check('two targets list the shared work first, blockers before blocked', (await ranked()).join() === [slice.lays, slice.view, slice.lights, picked].join(), (await ranked()).map(titleOf).join(' / '))
  check('the box on top names the card waiting for you', (await tab.getByTestId('tech-tree.now-yours').textContent()).includes(titleOf(picked)))
  await shot('path-two')
  await node(other).click({ modifiers: ['Shift'] })
  check('Shift+click on a target removes it', await tab.locator('[data-target]').count() === 1)
  await tab.getByTestId('tech-tree.pick-target').click()
  await node(other).click()
  check('加終點 then a click adds a target', await tab.locator('[data-target]').count() === 2)
  await node(other).click({ button: 'right' })
  check('the card menu of a target offers 移除終點', (await menu('path').textContent()).includes('移除終點'))
  await menu('path').click()
  check('the card menu removes a target', await tab.locator('[data-target]').count() === 1)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  check('depend setup is taken back', await call('undepend', { blocker: picked, blocked: other }) === 200 && await call('undepend', { blocker: slice.lights, blocked: other }) === 200)
  await settled(6)
  while (await tab.locator('.product-map-detail').count()) await tab.keyboard.press('Escape')
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('combobox').fill(titleOf(slice.view))
  await shot('palette')
  await tab.locator(`[data-card-action="${slice.view}"]`).first().click()
  await panel.waitFor()
  check('⌘K makes a card the target', await tab.locator(`[data-target="${slice.view}"]`).count() === 1)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await tab.locator('.product-map-detail').count()) await tab.keyboard.press('Escape')
  await tab.getByTestId('product-map.view-board').click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('combobox').fill(titleOf(slice.view))
  await tab.locator(`[data-card-action="${slice.view}"]`).first().click()
  await panel.waitFor()
  await pause(300)
  check('⌘K from a 白板 opens 前置路徑 on its list', await tab.locator(`[data-target="${slice.view}"]`).count() === 1 && await tab.locator('.tt-node[data-selected="true"]').count() === 0)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await tab.locator('.product-map-detail').count()) await tab.keyboard.press('Escape')

  await node(slice.agent).click({ modifiers: ['Shift'] })
  await panel.waitFor()
  await pause(600)
  const cover = await panel.boundingBox()
  await node(other).locator('.tt-cc').evaluate((card, x) => {
    const r = card.getBoundingClientRect()
    card.closest('.tt-stage').scrollLeft += r.left + r.width / 2 - x
  }, cover.x + cover.width / 2)
  await pause(300)
  const hidden = await center(node(other).locator('.tt-cc'))
  check('a card is hidden under the 前置路徑 panel', await tab.evaluate(([x, y, id]) => {
    const stack = document.elementsFromPoint(x, y)
    return Boolean(stack[0].closest('[data-testid="tech-tree.path-panel"]')) && stack.some(el => el.closest('.tt-node')?.dataset.id === id)
  }, [...hidden, other]))
  const untouched = bytes()
  await node(slice.lays).locator('.tt-cc').hover()
  await handle.hover()
  await tab.mouse.down()
  await tab.mouse.move(...hidden, { steps: 8 })
  const overPanel = await tab.getByTestId('tech-tree.link-label').textContent()
  await tab.mouse.up()
  await pause(800)
  check('a release over the 前置路徑 panel leaves the map file byte-identical', bytes() === untouched && await note.count() === 0, links().join())
  check('the drag label over the panel names no card', !overPanel.includes(titleOf(other)), overPanel)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await tab.locator('.product-map-detail').count()) await tab.keyboard.press('Escape')

  check('before the drag the card names no blocker', !await waitsFor(other, slice.lays))
  await dragLink(slice.lays, other, 'drag-progress')
  await note.waitFor()
  await settled(7)
  check('dragging adds the link to the map file', linked(slice.lays, other))
  check('the card names what it waits for, not in red while nobody took its bet, and the arrow is drawn', await waitsFor(other, slice.lays) === 'quiet' && await tab.locator(`.tt-dep[data-f="${slice.lays}"][data-t="${other}"]`).count() === 1)
  check('the drop opens no panel', await tab.locator('.product-map-detail').count() === 0)
  await pause(400)
  await shot('drag-result')
  await tab.getByTestId('tech-tree.link-undo').click()
  await settled(6)
  check('復原 removes the link, the arrow and the words', !linked(slice.lays, other) && !await waitsFor(other, slice.lays) && await tab.locator(`.tt-dep[data-f="${slice.lays}"][data-t="${other}"]`).count() === 0)
  await shot('drag-undone')
  await dragLink(slice.lays, other)
  await tab.getByTestId('tech-tree.link-undo').waitFor()
  await settled(7)
  await tab.keyboard.press('Meta+z')
  await settled(6)
  check('⌘Z takes the dragged link back', !linked(slice.lays, other))

  const refusal = async (from, to, expected, name) => {
    const before = bytes()
    await dragLink(from, to)
    await note.waitFor()
    await tab.waitForFunction(() => document.querySelector('[data-testid="tech-tree.link-note"]')?.dataset.tone === 'no')
    const text = await note.textContent()
    check(`${name}: names the reason and leaves the map file unchanged`, expected.every(part => text.includes(part)) && bytes() === before, text)
    check(`${name}: has no 復原`, await tab.getByTestId('tech-tree.link-undo').count() === 0)
  }
  await refusal(slice.agent, slice.lays, ['已經在等', '不能反過來'], 'a drag that would make a cycle is refused')
  await pause(400)
  await shot('drag-refused-cycle')
  const noteHues = await hues(await note.screenshot())
  check('a refused drag says so without red', noteHues.red === 0 && noteHues.other === 0, JSON.stringify(noteHues))
  await refusal(slice.lays, slice.lays, ['不能等自己'], 'a drag onto the same card is refused')
  await shot('drag-refused-same')
  await refusal(slice.lays, slice.view, ['本來就在等'], 'a drag over an existing link is refused')

  await node(other).click()
  check('the next click takes the drag refusal down', await note.count() === 0)
  await pause(500)
  const addButton = tab.getByTestId('product-map.detail-depend')
  const popover = tab.getByTestId('product-map.depend-popover')
  await addButton.click()
  await popover.locator('input').fill(titleOf(slice.view))
  await shot('dep-popover')
  await popover.locator(`[data-pick="${slice.view}"]`).click()
  await shot('dep-direction')
  await popover.locator('[data-dir="other-first"]').click()
  await popover.waitFor({ state: 'detached' })
  await settled(7)
  check('the popover adds the link to the map file', linked(slice.view, other))
  await relations.locator(`[data-rel-remove="${slice.view}"]`).click()
  await settled(6)
  check('✕ removes it again', !linked(slice.view, other))
  await node(slice.lays).click()
  await pause(500)
  await refusal(slice.lays, slice.view, ['本來就在等'], 'a drag refused with the panel open')
  const unchanged = bytes()
  await addButton.click()
  check('opening the popover takes the drag refusal down', await note.count() === 0)
  await popover.locator('input').fill(titleOf(slice.agent))
  await popover.locator(`[data-pick="${slice.agent}"]`).click()
  await popover.locator('[data-dir="other-first"]').click()
  await tab.getByTestId('product-map.depend-error').waitFor()
  check('the popover refuses a cycle with one line and no change', (await tab.getByTestId('product-map.depend-error').textContent()).includes('不能反過來') && bytes() === unchanged)
  await shot('dep-refused-cycle')
  const errorHues = await hues(await tab.getByTestId('product-map.depend-error').screenshot())
  check('the popover refusal is not red', errorHues.red === 0 && errorHues.other === 0, JSON.stringify(errorHues))
  await popover.locator('.tt-pop-picked .tt-link').click()
  await popover.locator('input').fill('zzz-no-such-card')
  check('a search with no match says 找不到這張卡', (await popover.textContent()).includes('找不到這張卡'))
  await tab.keyboard.press('Escape')
  check('Esc closes the popover and keeps the panel', await popover.count() === 0 && await tab.locator('.product-map-detail').count() === 1)
  check('the refusals provoked, and only those, were answered', refused.length === 5, refused.join())

  await node(slice.view).click()
  await tab.getByTestId('product-map.view-board').click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  await pause(500)
  check('back on a 白板 the selected card is open', await shows(tab.locator('.product-map-detail'), slice.view))
  await relations.locator(`[data-rel-card="${slice.lays}"]`).click()
  await pause(700)
  check('on a 白板 a 相依 name moves the panel to that card', await shows(tab.locator('.product-map-detail-title'), slice.lays))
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

  await tab.emulateMedia({ reducedMotion: 'no-preference' })
  await tab.reload()
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  if (await tab.locator('.tt-stage').count() === 0) await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()
  while (await tab.locator('.product-map-detail, .product-map-outline:not([hidden])').count()) {
    if (await tab.locator('.product-map-outline:not([hidden])').count()) await tab.getByTestId('product-map.outline').click()
    else await tab.keyboard.press('Escape')
    await pause(200)
  }
  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(500)
  const at = () => tab.evaluate(() => { const r = document.querySelector('.tt-world').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)] })
  const moved = async (from, dx, dy) => { const to = await at(); return Math.abs(to[0] - from[0] - dx) <= 2 && Math.abs(to[1] - from[1] - dy) <= 2 }
  const drag = async ([x, y], dx, dy) => { await tab.mouse.move(x, y); await tab.mouse.down(); await tab.mouse.move(x + dx, y + dy, { steps: 6 }); await tab.mouse.up(); await pause(150) }
  const shelf = name => tab.getByTestId(`product-map.${name}`)
  const pressed = async name => await shelf(name).getAttribute('aria-pressed') === 'true'
  const tip = name => shelf(name).locator('.map-tooltip')
  const selectedCards = () => tab.locator('.tt-node[data-selected="true"]').count()
  const panels = () => tab.locator('.product-map-detail').count()
  const empty = [200, 780]
  check('the shelf tooltips name the keys', (await tip('select').textContent()) === '選取（V）' && (await tip('shelf-move').textContent()) === '移動畫面（H，或按住空白鍵拖）' && (await tip('shelf-focus').textContent()) === '聚焦（F）' && (await tip('shelf-path').textContent()) === '前置路徑（P）')
  await shot('pan-arrival')

  await tab.keyboard.press('h')
  check('H takes the hand', await pressed('shelf-move') && !await pressed('select'))
  let from = await at()
  await drag(await center(node(slice.view).locator('.tt-cc')), 170, 110)
  check('with the hand a drag that starts on a card moves the drawing', await moved(from, 170, 110), `${from} to ${await at()}`)
  check('the hand drag selects nothing, opens no panel and shows no link dot', await selectedCards() === 0 && await panels() === 0 && await handle.count() === 0)
  check('the hand pointer is a grab', await tab.locator('.tt-stage').evaluate(el => getComputedStyle(el).cursor) === 'grab')
  await node(slice.view).click()
  check('a click with the hand selects nothing', await selectedCards() === 0 && await panels() === 0)
  await shot('pan-hand')
  // A pan keeps 140px of the drawing in sight; its own margin is PAD, so 90px of a card is the floor.
  const edges = () => tab.locator('.tt-node').evaluateAll(list => { const r = list.map(el => el.getBoundingClientRect()); return [Math.min(...r.map(c => c.left)), Math.max(...r.map(c => c.right))] })
  const limits = async width => {
    await drag([700, 500], 6000, 0)
    const [left] = await edges()
    check(`at ${width} wide the drawing cannot be dragged out of sight to the right`, left <= width - 90, `leftmost card edge ${Math.round(left)}`)
    await drag([700, 500], -9000, 0)
    const [, right] = await edges()
    check(`at ${width} wide nor to the left`, right >= 90, `rightmost card edge ${Math.round(right)}`)
  }
  await limits(1440)
  await tab.keyboard.press('Escape')
  check('Esc goes back to 選取', await pressed('select') && !await pressed('shelf-move'))
  await shelf('shelf-move').click()
  check('the shelf button takes the hand', await pressed('shelf-move'))
  await tab.keyboard.press('v')
  check('V goes back to 選取', await pressed('select'))
  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(300)

  from = await at()
  await tab.keyboard.down('Space')
  check('held Space is the hand', await pressed('shelf-move'))
  await drag(await center(node(slice.view).locator('.tt-cc')), -90, 60)
  await tab.keyboard.up('Space')
  check('a Space drag moves the drawing', await moved(from, -90, 60), `${from} to ${await at()}`)
  check('letting Space go returns to 選取 and nothing was selected', await pressed('select') && await selectedCards() === 0)

  // A header button keeps the focus after a click; Space must still be the hand, not a press of that button.
  const headerFocused = testId => tab.evaluate(id => document.activeElement?.dataset.testid === id, testId)
  const listOpen = async () => await tab.getByTestId('product-map.outline').getAttribute('aria-pressed') === 'true'
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  check('the 清單 button keeps the focus after a click', await headerFocused('product-map.outline'))
  from = await at()
  await tab.keyboard.down('Space')
  check('held Space is the hand after a 清單 click', await pressed('shelf-move'))
  await drag([700, 780], -60, 40)
  await tab.keyboard.up('Space')
  await pause(300)
  check('that Space drag moves the drawing', await moved(from, -60, 40), `${from} to ${await at()}`)
  check('and letting go does not press 清單: the list stays open', await listOpen() && await pressed('select'))
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  await tab.getByTestId('product-map.view-tree').click()
  check('the 全圖 button keeps the focus after a click', await headerFocused('product-map.view-tree'))
  from = await at()
  await tab.keyboard.down('Space')
  check('held Space is the hand after a 全圖 click', await pressed('shelf-move'))
  await drag(await center(node(slice.view).locator('.tt-cc')), 80, -50)
  await tab.keyboard.up('Space')
  check('and that drag, from a card, moves the drawing', await moved(from, 80, -50), `${from} to ${await at()}`)
  check('selecting nothing', await pressed('select') && await selectedCards() === 0)
  await zoomButton().click()
  const unzoomed = await zoomButton().textContent()
  await tab.getByTestId('tech-tree.zoom-in').focus()
  await tab.keyboard.press('Space')
  await pause(300)
  check('Space on a header menu item still presses it', await zoomButton().textContent() !== unzoomed && await pressed('select'))
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(300)

  // The same with the list and the detail panel open, where focus is on one of their buttons.
  const selectedNode = () => tab.locator('.tt-node[data-selected="true"] .tt-cc')
  const presses = async (locator, name) => {
    await locator.evaluate(el => { window.spacePresses = 0; el.addEventListener('click', () => window.spacePresses++) })
    from = await at()
    await tab.keyboard.down('Space')
    check(`held Space is the hand with focus on ${name}`, await pressed('shelf-move'))
    await drag(await center(selectedNode()), -60, 40)
    await tab.keyboard.up('Space')
    await pause(300)
    check(`and a drag from a card moves the drawing (${name})`, await moved(from, -60, 40), `${from} to ${await at()}`)
    check(`and letting go does not press it (${name})`, await tab.evaluate(() => window.spacePresses) === 0 && await pressed('select') && await selectedCards() === 1 && await panels() === 1 && await listOpen())
  }
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  const row = tab.locator('.product-map-outline-row').nth(3)
  await row.click()
  await pause(900)
  check('the clicked 清單 row keeps the focus', await row.evaluate(el => document.activeElement === el))
  await presses(row, 'a 清單 row')
  const closeDetail = tab.locator('.product-map-detail button').first()
  await closeDetail.focus()
  await presses(closeDetail, 'the detail close button')
  const status = tab.locator('.product-map-detail select')
  await status.evaluate(el => { window.spaceKeys = 0; el.addEventListener('keydown', event => { if (event.key === ' ') window.spaceKeys++ }) })
  await status.focus()
  await tab.keyboard.down('Space')
  check('Space on the status list reaches it, not the hand', !await pressed('shelf-move') && await tab.evaluate(() => window.spaceKeys) === 1)
  await tab.keyboard.up('Space')
  await status.blur()
  await tab.getByTestId('product-map.outline').click()
  while (await panels()) await tab.keyboard.press('Escape')
  await tab.mouse.click(...empty)
  await pause(300)

  // A dialog covers the drawing, so Space keeps pressing its buttons.
  await tab.getByTestId('product-map.options').click()
  await tab.locator('.map-utility-menu [role="menuitem"]', { hasText: '鍵盤捷徑' }).click()
  const dialog = tab.locator('.tlui-dialog__content')
  await dialog.waitFor()
  await dialog.locator('button').first().focus()
  await tab.keyboard.press('Space')
  await dialog.waitFor({ state: 'detached' })
  check('Space still presses a button in a dialog', !await pressed('shelf-move'))
  // The keys stay with a dialog or a popup menu: the pick waiting behind it and both views' tools are left alone.
  const boardTool = () => tab.evaluate(() => window.editor.getCurrentToolId())
  await tab.keyboard.press('p')
  await tab.getByTestId('product-map.options').click()
  await tab.locator('.map-utility-menu [role="menuitem"]', { hasText: '鍵盤捷徑' }).click()
  await dialog.waitFor()
  await tab.keyboard.press('h')
  check('H in a dialog does not take the hand behind it', !await pressed('shelf-move') && await pressed('shelf-path') && await boardTool() === 'select')
  await tab.keyboard.press('Escape')
  await pause(300)
  check('one Esc closes the dialog and the pick still waits', await dialog.count() === 0 && await pressed('shelf-path'))
  await tab.keyboard.press('Escape')
  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-in').focus()
  await tab.keyboard.press('h')
  check('H on a popup menu item does nothing', !await pressed('shelf-move') && await boardTool() === 'select', `hand ${await pressed('shelf-move')}, 白板 tool ${await boardTool()}`)
  await tab.keyboard.press('Escape')
  await pause(300)
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('combobox').fill('a')
  await tab.keyboard.press('Space')
  check('Space typed into the ⌘K field stays text', await tab.getByRole('combobox').inputValue() === 'a ' && !await pressed('shelf-move'))
  await tab.keyboard.press('Escape')
  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(400)

  await node(slice.view).click()
  await pause(700)
  from = await at()
  await drag(empty, 130, -70)
  check('in 選取 a drag on empty canvas moves the drawing', await moved(from, 130, -70), `${from} to ${await at()}`)
  check('that drag keeps the selection and its panel', await selectedCards() === 1 && await panels() === 1)
  await tab.keyboard.down('Space')
  await tab.keyboard.up('Space')
  check('Space on a focused card does not unselect it', await selectedCards() === 1)
  await tab.mouse.click(...empty)
  await pause(200)
  check('a click on empty canvas still clears the selection', await selectedCards() === 0 && await panels() === 0)

  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(400)
  const unlisted = await at()
  const shape = JSON.stringify(await boxes())
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  const listRight = (await rectOf('.product-map-outline:not([hidden])')).r
  const lefts = await tab.locator('.tt-node').evaluateAll(list => list.map(el => el.getBoundingClientRect()).filter(r => r.right > 0 && r.left < innerWidth).map(r => r.left))
  const pushedBy = (await at())[0] - unlisted[0]
  check('opening the list leaves no card under it', Math.min(...lefts) >= listRight + 15, `leftmost ${Math.round(Math.min(...lefts))}, list ends ${Math.round(listRight)}`)
  check('the drawing moves only far enough, 16px past the list', Math.abs(Math.min(...lefts) - listRight - 16) <= 2 && pushedBy > 0, `moved ${pushedBy}, list ${Math.round(listRight)}`)
  check('the push keeps the zoom, the layout and the height', JSON.stringify(await boxes()) === shape && (await at())[1] === unlisted[1])
  await shot('pan-list')
  await tab.mouse.click(700, 780)
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  check('closing the list moves it back by the same distance', Math.abs((await at())[0] - unlisted[0]) <= 2, `${unlisted[0]} then ${(await at())[0]}`)

  await node(slice.view).click()
  await pause(700)
  await tab.getByTestId('product-map.outline').click()
  await pause(900)
  const both = await rectOf(cardSelector(slice.view))
  const bothList = (await rectOf('.product-map-outline:not([hidden])')).r
  const bothDetail = (await rectOf('.product-map-detail')).l
  check('with both panels open the selected card stays visible', both.l >= bothList && both.r <= bothDetail, `${Math.round(both.l)}..${Math.round(both.r)} in ${Math.round(bothList)}..${Math.round(bothDetail)}`)
  await shot('pan-both-panels')
  await tab.getByTestId('product-map.outline').click()
  while (await panels()) await tab.keyboard.press('Escape')
  await tab.mouse.click(...empty)
  await pause(300)

  await tab.keyboard.press('p')
  const slot = tab.getByTestId('tech-tree.pick-slot')
  const prompt = '點一張卡當終點 · Esc 取消'
  check('P with no card asks for one', await pressed('shelf-path') && (await tip('shelf-path').textContent()) === prompt && await tip('shelf-path').isVisible() && await slot.count() === 1)
  check('and covers nothing: no panel, nothing faded', await panels() === 0 && await tab.locator('.tt-node[data-look="faded"]').count() === 0)
  await node(slice.view).hover()
  check('the card under the pointer is outlined and named as the target', await node(slice.view).getAttribute('data-pick') === 'true' && (await tab.getByTestId('tech-tree.pick-hover').textContent()) === '點一下，設為終點')
  await shot('pan-pick')
  await node(slice.view).focus()
  const ring = await node(slice.view).evaluate(el => [el.matches(':focus-visible'), getComputedStyle(el).outlineStyle])
  check('a focused card has no focus ring while picking', ring[0] && ring[1] === 'none', `${ring}`)
  await tab.keyboard.press('Escape')
  check('Esc cancels the pick', !await pressed('shelf-path') && await slot.count() === 0 && await tab.getByTestId('tech-tree.modebar').count() === 0)
  await shelf('shelf-path').click()
  check('the shelf button with no card asks too', await slot.count() === 1)
  await node(slice.view).click()
  await panel.waitFor()
  check('the clicked card is the 前置路徑 target', await tab.locator(`[data-target="${slice.view}"]`).count() === 1 && await tab.locator('[data-target]').count() === 1 && await slot.count() === 0)
  check('inside 前置路徑 the button reads 加終點', (await tip('shelf-path').textContent()) === '加終點（P）')
  await tab.keyboard.press('p')
  check('P there with no card asks for another target', await pressed('shelf-path') && await tab.getByTestId('tech-tree.pick-target').getAttribute('aria-pressed') === 'true')
  await node(other).click()
  check('and adds the clicked one', await tab.locator('[data-target]').count() === 2)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await panels()) await tab.keyboard.press('Escape')

  await node(slice.view).click()
  await pause(300)
  await shelf('shelf-path').click()
  await panel.waitFor()
  check('with a card selected the button opens 前置路徑 for it', await tab.locator(`[data-target="${slice.view}"]`).count() === 1)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await panels()) await tab.keyboard.press('Escape')
  await tab.mouse.click(...empty)
  await pause(300)
  while (await selectedCards()) { await tab.mouse.click(...empty); await pause(200) }

  await tab.keyboard.press('f')
  check('F with no card asks for one', await pressed('shelf-focus') && (await tip('shelf-focus').textContent()) === prompt && await slot.count() === 1)
  await tab.keyboard.press('Escape')
  check('Esc cancels the 聚焦 pick', !await pressed('shelf-focus') && await slot.count() === 0)
  await shelf('shelf-focus').click()
  await node(slice.view).click()
  await tab.getByTestId('tech-tree.modebar').waitFor()
  check('the clicked card is focused', await tab.locator('.tt-stage').getAttribute('data-view') === 'focus' && await shows(modebar(), slice.view))
  await tab.keyboard.press('Escape')
  await pause(300)
  await tab.keyboard.press('p')
  await panel.waitFor()
  check('in 聚焦 with nothing selected P targets the focused card', await tab.locator(`[data-target="${slice.view}"]`).count() === 1)
  await tab.getByTestId('tech-tree.back').click()
  await panel.waitFor({ state: 'detached' })
  while (await panels()) await tab.keyboard.press('Escape')
  await tab.keyboard.press('Meta+k')
  await tab.getByRole('combobox').fill('hp')
  check('H and P typed into a field stay text', await tab.getByRole('combobox').inputValue() === 'hp' && !await pressed('shelf-move') && await panel.count() === 0)
  await tab.keyboard.press('Escape')

  // A window wider than the map, where the drawing is centred.
  await tab.setViewportSize({ width: 2800, height: 900 })
  await pause(400)
  await zoomButton().click()
  await tab.getByTestId('tech-tree.zoom-fit').click()
  await tab.keyboard.press('Escape')
  await pause(400)
  const [centredLeft, centredRight] = await edges()
  check('a map narrower than the window is centred', centredLeft > 200 && Math.abs(centredLeft - (2800 - centredRight)) <= 4, `${Math.round(centredLeft)}..${Math.round(centredRight)}`)
  await tab.keyboard.press('h')
  await limits(2800)
  await tab.keyboard.press('v')
  await tab.keyboard.press('Meta+k')
  check('⌘K offers the hand in 全圖', await entry('cmd:tool-hand').count() === 1)
  await tab.keyboard.press('Escape')
  await tab.getByTestId('product-map.view-board').click()
  await tab.locator('.tt-stage').waitFor({ state: 'detached' })
  check('the 白板 shelf is unchanged', await tab.getByTestId('product-map.shelf-path').count() === 0 && await tab.getByTestId('product-map.shelf-move').count() === 0 && (await tab.getByTestId('product-map.select').locator('.map-tooltip').textContent()) === '選取')
  check('no console or page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
  console.log(`\n${results.filter(r => r.ok).length} of ${results.length} passed`)
} finally {
  await browser?.close()
  for (const child of children.reverse()) await close(child)
}
