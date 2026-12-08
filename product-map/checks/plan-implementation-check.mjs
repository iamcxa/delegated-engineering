import assert from 'node:assert/strict'
import { expectedHierarchy } from './expected-hierarchy.mjs'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { importBoard, outcomeId, pageId, placementId, room, shapeId } from '../lib/product-map.mjs'

const [runDir, source] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/plan-probe.mjs NEW_RUN_DIR [BOARD_JSON]')
const runtime = resolve(runDir)
await mkdir(runtime)
const canonicalFile = resolve(runtime, 'product-map.json')
const raw = source ? JSON.parse(await readFile(resolve(source), 'utf8')) : {
  star: '示例產品',
  outcomes: [{ id: 'demo', title: '快速把工作排上畫布', slices: ['demo', 'other'] }],
  slices: [
    { id: 'demo', title: '在畫布上排定切片', serves: ['demo'] },
    { id: 'other', title: '確認發布流程', serves: ['demo'] },
  ],
}
const initialBytes = JSON.stringify(importBoard(raw), null, 2) + '\n'
const legacy = JSON.parse(initialBytes)
await writeFile(canonicalFile, initialBytes)
const sampleSlice = raw.slices.find(item => item.serves.length)
const parent = outcomeId(sampleSlice.serves[0])
const target = 'slice-' + sampleSlice.id
const targetShape = shapeId(placementId(parent, target))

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

  if (process.env.PLAN_PROBE_PREVIEW === '1') {
    console.log('Canvas open at ' + origin + ' (Ctrl+C stops both services)')
    await new Promise(resolve => process.once('SIGINT', resolve))
  } else {
  browser = await chromium.launch({
    executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined,
    args: ['--disable-background-networking', '--disable-component-update'],
  })
  console.log(`Local probe on ${origin}, API ${api}, model ${source ? 'private planning-board import' : 'synthetic legacy copy'}`)
  const open = async (query = '', width = 1440, height = 960) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width === 390, isMobile: width === 390 })
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    const tab = await context.newPage()
    tab.on('pageerror', error => console.error('Page error:', error.message))
    tab.setDefaultTimeout(8500)
    await tab.goto(origin + query)
    await tab.waitForFunction(() => window.editor?.getCurrentPageShapes().some(s => s.type === 'note'))
    return tab
  }

  const geometry = async tab => tab.evaluate(() => window.editor.getCurrentPageShapes()
    .filter(s => s.type === 'note').map(({ id, x, y, rotation, index, parentId }) => ({ id, x, y, rotation, index, parentId })))
  const waitCard = (tab, id) => tab.waitForFunction(key => window.editor?.getCurrentPageShapeIds().has(key), id)
  const select = async (tab, id) => {
    await waitCard(tab, id)
    if (await tab.evaluate(key => window.editor.getOnlySelectedShape()?.id === key, id)) return
    const { x, y } = await tab.evaluate(key => {
      const ed = window.editor
      const bounds = ed.getShapePageBounds(key)
      ed.centerOnPoint(bounds.center)
      return ed.pageToScreen(bounds.center).toJson()
    }, id)
    if (tab.viewportSize().width === 390) await tab.touchscreen.tap(x, y)
    else await tab.mouse.click(x, y)
    await tab.waitForFunction(key => window.editor.getOnlySelectedShape()?.id === key, id)
  }
  const action = (tab, name) => tab.getByRole('button', { name, exact: true })
  const getForm = tab => tab.getByRole('form', { name: '編輯卡片' })
  const enter = async tab => {
    await tab.waitForFunction(() => window.editor?.getCurrentPageShapes().some(s => s.type === 'note'))
    if (await tab.evaluate(() => window.editor.getCurrentPageId()) === pageId(parent)) return
    await select(tab, shapeId(placementId('star', parent)))
    await action(tab, '開啟白板').click()
    await waitCard(tab, targetShape)
  }
  const lines = tab => tab.locator('.product-map-card-plan')
  const matchingPlan = tab => lines(tab).filter({ hasText: /(?=.*12\/3–12\/5)(?=.*60 分)/ }).first().waitFor()
  const shot = async (tab, name) => {
    if (!source) await tab.screenshot({ path: resolve(runtime, name + '.png'), animations: 'disabled' })
  }
  const edit = async tab => {
    await select(tab, targetShape)
    await action(tab, '編輯卡片').click()
  }

  const writer = await open()
  const viewer = await open()
  await Promise.all([enter(writer), enter(viewer)])
  await lines(writer).filter({ hasText: /^未排程$/ }).first().waitFor()
  assert.equal(await readFile(canonicalFile, 'utf8'), initialBytes)
  const beforeGeometry = await geometry(writer)
  await shot(writer, 'recommended-desktop-unplanned')
  await edit(writer)
  const form = getForm(writer)
  await form.getByRole('button', { name: '儲存卡片', exact: true }).click()
  await writer.getByText('卡片已儲存', { exact: true }).waitFor()
  const versioned = { schema_version: 1, ...expectedHierarchy(legacy) }
  assert.deepEqual(await readModel(), versioned)
  assert.deepEqual(await geometry(writer), beforeGeometry)
  console.log('PASS AC-2 legacy loads without writes; first explicit unchanged save adds only schema_version and derived types; visible board note geometry unchanged')

  await edit(writer)
  await form.getByLabel('工作量（代理分鐘）').fill('60')
  await form.getByRole('button', { name: '儲存卡片', exact: true }).click()
  await form.getByRole('alert').waitFor()
  assert.deepEqual(await readModel(), versioned)
  await shot(writer, 'recommended-desktop-incomplete')
  await form.getByLabel('開始日').fill('2026-12-03')
  await form.getByLabel('結束日').fill('2026-12-05')
  await shot(writer, 'recommended-desktop-editor')
  await form.getByRole('button', { name: '儲存卡片', exact: true }).click()
  await writer.getByText('卡片已儲存', { exact: true }).waitFor()
  await Promise.all([matchingPlan(writer), matchingPlan(viewer)])
  const expected = structuredClone(versioned)
  const newPlan = { workload_minutes: 60, start: '2026-12-03', end: '2026-12-05' }
  Object.assign(expected.cards.find(card => card.id === target), { plan: newPlan, revision: 1 })
  assert.deepEqual(await readModel(), expected)
  assert.deepEqual(await geometry(writer), beforeGeometry)
  await viewer.reload()
  await enter(viewer)
  await matchingPlan(viewer)
  console.log('PASS AC-1 writer + separate viewer + viewer reload; plan and revision only; visible board note geometry unchanged')
  await writer.keyboard.press('Escape')
  await shot(writer, 'recommended-desktop-line')

  if (!source) {
    const phone = await open('', 390, 844)
    await enter(phone)
    await matchingPlan(phone)
    await select(phone, targetShape)
    const selectedPlan = phone.locator('.product-map-selected-plan')
    await selectedPlan.filter({ hasText: /12\/3–12\/5.*60 分/ }).waitFor()
    const selectedMetrics = await selectedPlan.evaluate(el => ({
      width: el.clientWidth, contents: el.scrollWidth, font: getComputedStyle(el).fontSize,
    }))
    assert.equal(selectedMetrics.font, '13px')
    assert.equal(selectedMetrics.width, selectedMetrics.contents)
    console.log('Mobile selected line: ' + JSON.stringify(selectedMetrics))
    await shot(phone, 'recommended-390-line')
    await action(phone, '編輯卡片').click()
    await getForm(phone).waitFor()
    await shot(phone, 'recommended-390-editor')
    const phoneForm = getForm(phone)
    await action(phone, '清除排程').click()
    await phoneForm.getByLabel('工作量（代理分鐘）').fill('60')
    await action(phone, '儲存卡片').click()
    await phoneForm.getByRole('alert').waitFor()
    assert.equal(await phoneForm.locator('[aria-invalid=true]').count(), 1)
    assert.equal(await phoneForm.getByLabel('開始日').evaluate(el => document.activeElement === el), true)
    await shot(phone, 'recommended-390-incomplete')
    await action(phone, '取消').click()
    await selectedPlan.waitFor()
    assert.deepEqual(await readModel(), expected)
    console.log('PASS 390×844 incomplete plan rejected, first invalid field focused, cancel retained committed plan')
    await action(phone, '編輯卡片').click()
    await phoneForm.getByLabel('工作量（代理分鐘）').fill('0')
    await action(phone, '儲存卡片').click()
    await phoneForm.getByText('工作量須為正整數。').first().waitFor()
    assert.equal(await phoneForm.getByLabel('工作量（代理分鐘）').evaluate(el => document.activeElement === el), true)
    assert.deepEqual(await readModel(), expected)
    await phoneForm.getByLabel('工作量（代理分鐘）').fill('75')
    await phoneForm.getByLabel('結束日').fill('2026-12-01')
    await action(phone, '儲存卡片').click()
    await phoneForm.getByText('結束日不得早於開始日。').first().waitFor()
    assert.equal(await phoneForm.getByLabel('結束日').evaluate(el => document.activeElement === el), true)
    assert.deepEqual(await readModel(), expected)
    await phoneForm.getByLabel('結束日').fill('2026-12-06')
    await action(phone, '儲存卡片').click()
    await phone.getByText('卡片已儲存', { exact: true }).waitFor()
    await lines(viewer).filter({ hasText: /12\/3–12\/6.*75 分/ }).first().waitFor()
    const updated = structuredClone(expected)
    Object.assign(updated.cards.find(card => card.id === target), { plan: {workload_minutes: 75, start: '2026-12-03', end: '2026-12-06'}, revision: 2 })
    assert.deepEqual(await readModel(), updated)
    const stale = await phone.evaluate(async input => { const response = await fetch('/product-map-api/save', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input) }); return {status:response.status, body:await response.json()} }, {id:targetShape, card:target, board:parent, text:updated.cards.find(c => c.id === target).text, baseText:updated.cards.find(c => c.id === target).text, revision:1, form:true, plan:newPlan})
    assert.equal(stale.body.code, 'conflict')
    assert.deepEqual(await readModel(), updated)
    await action(phone, '編輯卡片').click()
    await action(phone, '清除排程').click()
    assert.deepEqual(await readModel(), updated)
    await action(phone, '儲存卡片').click()
    await phone.getByText('卡片已儲存', { exact:true }).waitFor()
    const cleared = structuredClone(updated)
    const clearedCard = cleared.cards.find(card => card.id === target)
    delete clearedCard.plan
    clearedCard.revision = 3
    assert.deepEqual(await readModel(), cleared)
    console.log('PASS mobile edit propagates; invalid workload and range focus and preserve file; stale revision rejected; clear saves only on confirmation')
    await action(phone, '編輯卡片').click()
    await phoneForm.getByLabel('工作量（代理分鐘）').fill('30')
    await phone.getByTestId('product-map.back').click()
    const leave = phone.getByRole('dialog', {name:'離開前處理卡片'})
    await leave.getByRole('button', {name:'儲存並離開'}).click()
    await phoneForm.getByText('請輸入有效的開始日。').first().waitFor()
    assert.equal(await phoneForm.getByLabel('開始日').evaluate(el => document.activeElement === el), true)
    assert.equal(await phoneForm.getByLabel('工作量（代理分鐘）').inputValue(), '30')
    assert.deepEqual(await readModel(), cleared)
    await action(phone, '取消').click()
    const invalid = await phone.evaluate(async input => { const response = await fetch('/product-map-api/save', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input) }); return {status:response.status, body:await response.json()} }, {id:targetShape, card:target, board:parent, text:clearedCard.text, baseText:clearedCard.text, revision:3, form:true, plan:{workload_minutes: 30, start:'2026-02-30', end:'2026-03-01'}})
    assert.equal(invalid.body.code, 'invalid-start')
    assert.deepEqual(await readModel(), cleared)
    console.log('PASS guarded navigation returns to first invalid field and retains draft; invalid real-day value rejected server-side')
    await phone.close()
  }
  }
} finally {
  await browser?.close()
  await Promise.all(children.map(close))
}
