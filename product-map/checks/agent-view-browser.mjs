import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { addDependency, room } from '../lib/product-map.mjs'
import { writeProductMap } from '../lib/product-map-file.mjs'

// Usage: node checks/agent-view-browser.mjs NEW_RUN_DIR SHOTS_DIR
// Drives the `blueprint` CLI against an open page, on a fictional map and a temp room store.
// PRODUCT_MAP_CHROMIUM names another Chromium binary.
const [runDir, shotsDir] = process.argv.slice(2)
if (!runDir || !shotsDir) throw new Error('Usage: node checks/agent-view-browser.mjs NEW_RUN_DIR SHOTS_DIR')
const runtime = resolve(runDir)
const shots = resolve(shotsDir)
await mkdir(runtime)
await mkdir(shots, { recursive: true })

const mapFile = resolve(runtime, 'product-map.json')
const cards = [], placements = []
const add = (id, text, board, type) => { cards.push({ id, text, type, state: null }); placements.push({ board, card: id, rank: placements.filter(p => p.board === board).length + 1 }) }
add('o1', '抵達軌道', 'star', 'outcome')
add('b1', '引擎', 'o1', 'bet')
add('b2', '導航', 'o1', 'bet')
add('b3', '著陸腳', 'o1', 'bet')
add('s1', '選感測器', 'b2', 'slice')
add('s2', '裝濾波器', 'b2', 'slice')
const model = { title: '火箭', cards, placements }
addDependency(model, 'b1', 'b2')
addDependency(model, 's1', 's2')
writeProductMap(mapFile, model, { create: true })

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
  PRODUCT_MAP_FILE: mapFile,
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

const blueprint = (...args) => new Promise(done => {
  execFile(process.execPath, ['cli/blueprint.mjs', '--map', mapFile, '--service', api, ...args], { env }, (error, stdout) => {
    const code = error ? error.code : 0
    console.log(`$ blueprint ${args.join(' ')} -> exit ${code}`)
    done({ code, out: JSON.parse(stdout) })
  })
})

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); assert(ok, name) }
let browser
try {
  const server = launch('api', ['--import', 'tsx', 'server/canvas-server.ts'])
  const vite = launch('web', ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--strictPort'])
  await Promise.all([ready(`${api}/doc?room=${room}`, server), ready(origin, vite)])
  browser = await chromium.launch({ executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined, args: ['--disable-background-networking'] })
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(15000)
  const errors = []
  tab.on('pageerror', error => errors.push(error.message))
  tab.on('console', message => { if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text()) })
  await tab.goto(origin)
  const opened = () => tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  await opened()

  const shot = name => tab.screenshot({ path: resolve(shots, `${name}.png`) })
  const meta = () => tab.evaluate(() => window.editor.getDocumentSettings().meta)
  const notice = tab.getByTestId('product-map.agent-notice')
  const says = async text => { await notice.filter({ hasText: `代理切換到「${text}」` }).waitFor(); return true }
  const pressed = async key => await tab.getByTestId(`product-map.view-${key}`).getAttribute('aria-pressed') === 'true'
  const modebar = tab.getByTestId('tech-tree.modebar')
  const panel = tab.locator('.product-map-detail')
  const state = async () => JSON.stringify([await pressed('board'), await modebar.count(), await panel.count(), await notice.count(), await meta()])
  const load = async () => (await fetch(`${api}/product-map-api/load`, { method: 'POST', body: '{}' })).status

  const untouched = await state()
  const unknown = await blueprint('focus', '不存在')
  await pause(800)
  check('focus on an unknown card exits 1 and says so', unknown.code === 1 && /不存在/.test(unknown.out.error), unknown.out.error)
  check('the page is unchanged by it', await state() === untouched)

  const focused = await blueprint('focus', '導航')
  check('focus by title exits 0', focused.code === 0)
  await modebar.filter({ hasText: '導航' }).waitFor()
  check('the open page turns to 聚焦 on 導航 with the notice', await says('聚焦：導航'))
  check('the switch keeps the dependencies', (await meta()).productMap.dependencies.length === 2)
  await pause(500)
  await shot('agent-focus')

  const at = (await meta()).blueprintView.at
  check('load answers 200', await load() === 200)
  await pause(800)
  check('after load the page is still in 聚焦 and the room still holds the switch', (await meta()).blueprintView?.at === at && await modebar.filter({ hasText: '導航' }).count() === 1)

  await tab.getByTestId('product-map.agent-undo').click()
  await modebar.waitFor({ state: 'detached' })
  check('回到上一個檢視 returns to 白板 with the panel closed', await pressed('board') && await panel.count() === 0 && await notice.count() === 0)
  await load()
  await pause(800)
  check('a later load does not apply the same switch again', await pressed('board') && await notice.count() === 0)

  check('path exits 0', (await blueprint('path', 's2', '著陸腳')).code === 0)
  await tab.getByTestId('tech-tree.path-panel').waitFor()
  check('path lights both targets with the notice', await says('前置路徑：裝濾波器、著陸腳') && await tab.locator('[data-target="s2"], [data-target="b3"]').count() === 2)
  await pause(500)
  await shot('agent-path')

  check('view list exits 0', (await blueprint('view', 'list')).code === 0)
  await tab.locator('.product-map-outline-row').first().waitFor()
  check('view list opens 清單 and leaves the view', await says('清單') && await pressed('tree'))
  await tab.getByTestId('product-map.agent-undo').click()
  await tab.locator('.product-map-outline-row').first().waitFor({ state: 'hidden' })
  check('回到上一個檢視 closes 清單 and keeps 前置路徑', await tab.getByTestId('tech-tree.path-panel').count() === 1)

  await tab.getByTestId('product-map.view-list').click()
  await tab.getByTestId('blueprint-list').waitFor()
  await blueprint('view', 'canvas')
  await says('白板')
  await tab.getByTestId('product-map.agent-undo').click()
  await tab.getByTestId('blueprint-list').waitFor()
  check('回到上一個檢視 returns to 清單 when he was there', await pressed('list'))
  await tab.getByTestId('product-map.view-tree').click()

  check('view tree exits 0', (await blueprint('view', 'tree')).code === 0)
  check('view tree leaves 前置路徑 for the whole 全圖', await says('全圖') && await tab.getByTestId('tech-tree.path-panel').count() === 0)
  await blueprint('focus', 's1')
  await modebar.filter({ hasText: '選感測器' }).waitFor()
  check('view canvas exits 0', (await blueprint('view', 'canvas')).code === 0)
  check('view canvas turns to 白板', await says('白板') && await pressed('board'))
  await tab.getByTestId('product-map.agent-undo').click()
  await modebar.filter({ hasText: '選感測器' }).waitFor()
  check('回到上一個檢視 returns to 聚焦 on the card it left', await pressed('tree'))

  await tab.locator('.product-map-detail-title').click()
  const input = tab.locator('.product-map-detail-title-input')
  await input.waitFor()
  await blueprint('view', 'canvas')
  await pause(1000)
  check('a switch waits while an untouched title edit is open', await pressed('tree') && await input.count() === 1 && await notice.count() === 0)
  await input.fill('選更好的感測器')
  await blueprint('focus', '引擎')
  await pause(1000)
  check('a typed title is not lost while a switch waits', await input.inputValue() === '選更好的感測器' && await modebar.filter({ hasText: '引擎' }).count() === 0)
  await shot('agent-held')
  await input.press('Enter')
  await modebar.filter({ hasText: '引擎' }).waitFor()
  check('the latest held switch applies once the edit is saved', await says('聚焦：引擎') && await pressed('tree'))
  const written = JSON.parse(await readFile(mapFile, 'utf8'))
  check('the typed title reached the map file', written.cards.find(card => card.id === 's1').text === '選更好的感測器')

  await tab.reload()
  await opened()
  await pause(1500)
  check('a reopened page does not replay the old switch', await pressed('board') && await notice.count() === 0)
  check('the page raised no errors', errors.length === 0, errors.join(' | '))
} finally {
  await browser?.close()
  for (const child of children) await close(child)
}
console.log(`${results.filter(r => r.ok).length}/${results.length} checks passed`)
