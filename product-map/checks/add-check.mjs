import assert from 'node:assert/strict'
import { expectedHierarchy } from './expected-hierarchy.mjs'
import { randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
const { chromium } = await import(pathToFileURL(resolve('node_modules/playwright/index.mjs')).href)
const { importBoard, noteText, outcomeId, pageId, pageLimit, placementId, room, shapeId } =
  await import(pathToFileURL(resolve('lib/product-map.mjs')).href)
const { writeProductMap } = await import(pathToFileURL(resolve('lib/product-map-file.mjs')).href)

const [source, runDir, size = String(pageLimit), lane = "capacity"] = process.argv.slice(2)
if (!source || !runDir) throw new Error('Usage: node checks/browser.mjs BOARD_JSON|synthetic NEW_RUN_DIR SIZE [capacity|ac1|ac2|preview|serve]')
const runtime = resolve(runDir)
await mkdir(runtime)
const canonicalFile = resolve(runtime, 'product-map.json')
if (source !== 'synthetic') throw new Error('Use synthetic test data')
const target = '示例成果'
const raw = {
  star: '示例產品的目標',
  outcomes: [
    { id: 'example', title: target, slices: ['06'] },
    { id: 'other', title: '另一項示例成果', slices: ['06'] },
  ],
  slices: [{ id: '06', title: '已在白板上的卡片', serves: ['example', 'other'] }],
}
const seed = JSON.parse(JSON.stringify(importBoard(raw)))
for (let n = seed.cards.length + 1; n < Number(size); n++) {
  const id = `capacity-${n}`
  seed.cards.push({ id, text: `Capacity probe ${n}`, state: null })
  seed.placements.push({ board: 'star', card: id })
}
assert.equal(seed.cards.length + 1, Number(size))
writeProductMap(canonicalFile, seed, { create: true })

async function freePort() {
  const server = createServer()
  await new Promise((accept, reject) => server.once('error', reject).listen(0, '127.0.0.1', accept))
  const { port } = server.address()
  await new Promise((accept, reject) => server.close((error) => error ? reject(error) : accept()))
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
  console.log(`Started ${name}, PID ${child.pid}`)
  return child
}
async function ready(url, child) {
  for (let n = 0; n < 100; n++) {
    if (child.exitCode !== null) throw new Error(`Service stopped with exit ${child.exitCode}`)
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return
    } catch {}
    await pause(200)
  }
  throw new Error(`Service timed out at ${url}`)
}
async function close(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  const closed = new Promise((accept) => child.once('exit', accept))
  child.kill('SIGTERM')
  const timeout = pause(4000, false, { ref: false })
  if ((await Promise.race([closed.then(() => true), timeout])) === false) {
    child.kill('SIGKILL')
    await closed
  }
  console.log(`Stopped PID ${child.pid}`)
}

let browser
try {
  const server = launch('api', ['--import', 'tsx', 'server/canvas-server.ts'])
  const vite = launch('web', ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--strictPort'])
  const doc = `${api}/doc?room=${room}`
  await Promise.all([ready(doc, server), ready(origin, vite)])
  const checkFile = () => execFileSync(process.execPath, ['lib/product-map-file.mjs', 'check', canonicalFile])
  const readModel = async () => JSON.parse(await readFile(canonicalFile, 'utf8'))
  const records = async () => (await (await fetch(doc)).json()).snapshot.documents.map(({ state }) => state)
  const findRecord = async (id) => (await records()).find(record => record.id === id)
  async function until(check, failure) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const value = await check()
      if (value) return value
      await pause(100)
    }
    throw new Error(failure)
  }

  browser = await chromium.launch({
    executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined,
    args: ['--disable-background-networking', '--disable-component-update'],
  })
  const firstOutcome = raw.outcomes.find(item => item.title === target)
  const first = outcomeId(firstOutcome.id)
  const names = new Map(seed.cards.map(({ id, text }) => [id, text]))
  names.set('star', raw.star)
  const placed = (parent, id) => shapeId(placementId(parent, id))
  const errors = []
  const deniedAssets = new Set()

  async function openTab(options) {
    const tab = await browser.newPage(options)
    tab.setDefaultTimeout(15000)
    tab.on('pageerror', error => errors.push(error.message))
    await tab.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin) return route.continue()
      deniedAssets.add(url.hostname)
      return route.abort()
    })
    return tab
  }

  function actions(tab, touch = false) {
    const dock = tab.getByRole('region', { name: '白板訊息' })
    const canvas = tab.getByTestId('canvas')
    const button = (name) => tab.getByRole('button', { name, exact: true })
    const visible = (text) => dock.getByText(text, { exact: true }).first().waitFor()
    const input = tab.locator('.tl-shape [contenteditable="true"]').first()
    const tap = locator => touch ? locator.tap() : locator.click()
    async function board(id, text = names.get(id)) {
      await tab.waitForFunction(expected => window.editor?.getCurrentPageId() === expected, pageId(id))
      if (text) await tab.waitForFunction(expected => window.editor?.getCurrentPage()?.name === expected, text)
    }
    async function point(id, center = false) {
      await tab.waitForFunction(key => window.editor?.getCurrentPageShapeIds().has(key), id)
      return tab.evaluate(({ key, center }) => {
        const editor = window.editor
        const bounds = editor.getShapePageBounds(key)
        if (center) editor.centerOnPoint(bounds.center)
        return editor.pageToScreen(bounds.center).toJson()
      }, { key: id, center })
    }
    async function select(id, center = false) {
      const { x, y } = await point(id, center)
      if (touch) await tab.touchscreen.tap(x, y)
      else await tab.mouse.click(x, y)
      await tab.waitForFunction(expected => window.editor.getOnlySelectedShape()?.id === expected, id)
    }
    async function enter(parent, id, text, center = false) {
      await select(placed(parent, id), center)
      await tap(button('開啟白板'))
      await board(id, text)
    }
    async function beginEdit(id, mode) {
      if (!await tab.evaluate(expected => window.editor.getOnlySelectedShape()?.id === expected, id)) {
        await select(id, touch)
      }
      if (await button('完成編輯').isVisible()) await tap(button('完成編輯'))
      const edit = button('編輯文字')
      if (mode === 'keyboard') {
        await edit.focus()
        await tab.keyboard.press('Enter')
      } else {
        await tap(edit)
      }
      await input.waitFor()
    }
    async function edit(id, text) {
      await select(id, true)
      await tap(button('編輯卡片'))
      await tab.getByRole('form', { name: '編輯卡片' }).getByLabel('卡片文字').fill(text)
      await tab.getByRole('form', { name: '編輯卡片' }).getByText('卡片變更尚未儲存').waitFor()
    }
    const shot = (name) => tab.screenshot({ path: resolve(runtime, `${name}.png`), animations: 'disabled' })
    return { dock, canvas, button, visible, input, tap, board, point, select, enter, beginEdit, edit, shot }
  }


  async function open(viewport = { width: 1440, height: 960 }) {
    const tab = await openTab({ viewport })
    const ui = actions(tab)
    await tab.goto(origin)
    await ui.board('star')
    return { tab, ui }
  }

  async function add(ui, label) {
    await ui.button('新增卡片').click()
    await ui.dock.getByLabel('卡片文字', { exact: true }).fill(label)
    await ui.button('確認新增').click()
    await ui.visible('卡片已新增')
    await ui.canvas.getByText(label, { exact: true }).waitFor()
  }

  async function requestCreate(input) {
    return fetch(api + '/product-map-api/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify(input),
    })
  }

  async function criterionOne() {
    const { tab, ui } = await open()
    const peer = await open()
    await ui.enter('star', first, undefined, true)
    await peer.ui.enter('star', first, undefined, true)
    const label = '新增卡片試走'
    await add(ui, label)
    await peer.ui.canvas.getByText(label, { exact: true }).waitFor()
    const after = await readModel()
    const added = after.cards.find(card => card.text === label)
    assert.match(added.id, /^card-[0-9a-f-]{36}$/)
    assert.deepEqual(after.cards, expectedHierarchy({ ...seed, cards: [...seed.cards, { id: added.id, text: label, state: null }], placements: [...seed.placements, { board: first, card: added.id }] }).cards)
    assert.deepEqual(after.placements, [...seed.placements, { board: first, card: added.id }])
    await tab.reload()
    await ui.board(first)
    await ui.canvas.getByText(label, { exact: true }).waitFor()
    await ui.enter(first, added.id, label, true)
    await ui.visible('這張白板還沒有卡片')
    assert.equal(await tab.evaluate(() => window.editor.getCurrentPageShapes().length), 0)
    await tab.getByTestId('product-map.back').click()
    await ui.board(first)
    await ui.select(placed(first, added.id), true)
    const edited = '新增卡片試走，文字已修訂'
    await ui.edit(placed(first, added.id), edited)
    await ui.button('儲存卡片').click()
    await ui.visible('卡片已儲存')
    await peer.ui.canvas.getByText(edited, { exact: true }).waitFor()
    const final = await readModel()
    assert.equal(final.cards.find(card => card.id === added.id).text, edited)
    assert.equal(final.cards.find(card => card.id === added.id).revision, 1)
    assert.deepEqual(final.placements, after.placements)
    const replay = await requestCreate({ id: added.id, board: first, text: label })
    assert.equal(replay.status, 200)
    assert.deepEqual(await readModel(), final)
    checkFile()
    console.log('PASS AC-1: add on designated parent; one card and placement; peer, reload, empty child, edited text, stable retry')
    await tab.close()
    await peer.tab.close()
  }

  async function criterionTwo() {
    const { ui, tab } = await open()
    assert.equal(seed.cards.length + 1, 199)
    const firstAdd = { id: 'card-' + randomUUID(), board: 'star', text: '容量競爭 A' }
    const secondAdd = { id: 'card-' + randomUUID(), board: 'star', text: '容量競爭 B' }
    const result = await Promise.all([requestCreate(firstAdd), requestCreate(secondAdd)])
    assert.deepEqual(result.map(response => response.status).sort(), [200, 422])
    const winner = result[0].ok ? firstAdd : secondAdd
    const loser = result[0].ok ? secondAdd : firstAdd
    await ui.visible(`已達 ${pageLimit} 頁上限（含星）`)
    const before = await readFile(canonicalFile)
    const roomBefore = await records()
    assert.equal(roomBefore.filter(record => record.typeName === 'page').length, pageLimit)
    assert(roomBefore.some(record => record.id === pageId(winner.id)))
    assert(!roomBefore.some(record => record.id === pageId(loser.id)))
    const persisted = await readModel()
    assert.deepEqual(persisted.cards, expectedHierarchy({ ...seed, cards: [...seed.cards, { id: winner.id, text: winner.text, state: null }], placements: [...seed.placements, { board: 'star', card: winner.id }] }).cards)
    assert.deepEqual(persisted.placements, [...seed.placements, { board: 'star', card: winner.id }])
    const add = ui.button('新增卡片')
    assert.equal(await add.getAttribute('aria-disabled'), 'true')
    const bounds = await add.boundingBox()
    assert(bounds)
    await tab.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await ui.visible(`已達 ${pageLimit} 頁上限（含星）`)
    assert.equal(await ui.dock.getByText(`已達 ${pageLimit} 頁上限（含星）`, { exact: true }).count(), 1)
    assert.equal(await ui.dock.getByLabel('卡片文字', { exact: true }).count(), 0)
    assert.deepEqual(await readFile(canonicalFile), before)
    assert.deepEqual(await records(), roomBefore)
    const replay = await requestCreate(winner)
    assert.equal(replay.status, 200)
    assert.deepEqual(await readFile(canonicalFile), before)
    assert.deepEqual(await records(), roomBefore)
    checkFile()
    console.log(`PASS AC-2: one of two concurrent additions fills slot ${pageLimit}; next click and success replay change neither file nor room`)
    await tab.close()
  }

  if (lane === 'ac1') await criterionOne()
  else if (lane === 'ac2') await criterionTwo()
  else throw new Error('Unknown lane: ' + lane)
  console.log('External requests denied:', [...deniedAssets].join(', '))
  console.log('Page errors observed:', JSON.stringify(errors))
  assert.deepEqual(errors.filter(error => error !== 'Failed to fetch'), [])
} finally {
  await browser?.close()
  await Promise.all(children.map(close))
}
