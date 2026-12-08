import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { hierarchy, orphanShapeId, pageId, placementId, room, shapeId } from '../lib/product-map.mjs'

const [source, runDir, mode = 'real'] = process.argv.slice(2)
if (!source || !runDir) throw new Error('Usage: node checks/browser.mjs BOARD_JSON NEW_RUN_DIR')
const runtime = resolve(runDir)
await mkdir(runtime)
const canonicalFile = resolve(runtime, 'product-map.json')
const baseline = JSON.parse(await readFile(resolve(source), 'utf8'))
const model = structuredClone(baseline)
const projectId = 'illustration-project'
const counts = new Map()
for (const { board, card } of model.placements) {
  if (board !== 'star') counts.set(board, [...(counts.get(board) ?? []), card])
}
const parent = [...counts].find(([, ids]) => ids.length >= 2)?.[0]
const sampleIssues = counts.get(parent)?.slice(0, 2) ?? []
if (mode === 'illustration' || mode === 'synthetic' || mode === 'milestone' || mode.startsWith('invalid-')) {
  assert.equal(sampleIssues.length, 2)
  model.cards.push({ id: projectId, text: '示意專案：首次交付', state: null,
    milestones: [{ id: 'first-walk', name: '第一次試走', target_day: '2026-12-08' }] })
  model.placements = model.placements.filter(({ card }) => !sampleIssues.includes(card))
  model.placements.push({ board: parent, card: projectId }, ...sampleIssues.map(card => ({ board: projectId, card })))
  if (mode === 'milestone' || mode.startsWith('invalid-')) delete model.cards.at(-1).milestones
  else model.cards.find(({ id }) => id === sampleIssues[0]).milestone_id = 'first-walk' 
  model.cards.find(({ id }) => id === sampleIssues[0]).plan = { workload_minutes: 60, start: '2026-12-03', end: '2026-12-08' }
  model.schema_version = 1
  if (mode === 'invalid-owner') {
    model.cards.push({ id: 'other-project', text: '另一個專案', state: null })
    model.placements.push({ board: parent, card: 'other-project' }, { board: 'other-project', card: sampleIssues[0] })
  }
  if (mode === 'invalid-milestone') model.cards.find(card => card.id === sampleIssues[0]).milestone_id = 'missing-milestone'
}
const before = JSON.stringify(model, null, 2) + '\n'
await writeFile(canonicalFile, before)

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

  console.log('Origin:', origin)
  browser = await chromium.launch({ executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined,
    args: ['--disable-background-networking', '--disable-component-update'] })
  const listButton = page => page.viewportSize().width <= 700
    ? page.getByRole('button', { name: '階層清單', exact: true })
    : page.getByTestId('product-map.outline')
  const set = (board, card) => shapeId(placementId(board, card))
  async function tab(width, height, suffix = '') {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600 })
    page.setDefaultTimeout(9000)
    page.on('pageerror', error => console.log('Page error:', error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.goto(origin + '/?room=product-map' + suffix)
    await page.waitForFunction(() => window.editor?.getCurrentPageShapes().length > 0)
    await listButton(page).click()
    await page.getByRole('complementary', { name: '清單' }).waitFor()
    return page
  }
  const screen = (page, name) => page.screenshot({ path: resolve(runtime, name + '.png'), animations: 'disabled' })
  const row = (page, key) => page.locator('[data-key="' + key + '"]')
  const countsText = page => page.locator('.probe-counts').innerText()
  async function cardSelected(page, id) {
    await page.waitForFunction(want => window.editor.getOnlySelectedShapeId() === want, id)
  }
  async function expand(page, key) {
    const toggle = row(page, key).locator('..').getByRole('button', { expanded: false }).first()
    if (await toggle.count()) await toggle.click()
  }
  async function split(page, side) {
    const [outline, canvas] = await Promise.all([page.locator('.probe-outline').boundingBox(), page.locator('.product-map-canvas').boundingBox()])
    assert(outline && canvas && canvas.width > 500)
    assert(side === 'left' ? outline.x + outline.width <= canvas.x : canvas.x + canvas.width <= outline.x)
    console.log(side + ' desktop widths:', outline.width, canvas.width)
  }

  if (['real', 'versioned'].includes(mode)) {
    const [initiative, project] = [...counts].find(([, ids]) => ids.length <= 4)
    const key = 'star>' + initiative
    const left = await tab(1440, 900)
    assert.equal(await countsText(left), '18 Initiative\n18 Project\n0 Issue')
    await expand(left, key)
    await row(left, key + '>' + project[0]).click()
    await cardSelected(left, set(initiative, project[0]))
    await left.locator('.tl-canvas').click({ position: { x: 450, y: 300 } })
    const desktopShape = left.locator('[data-shape-id="' + set(initiative, project[0]) + '"]').first()
    await desktopShape.click({ position: { x: 35, y: 35 } })
    await cardSelected(left, set(initiative, project[0]))
    await left.waitForFunction(key => document.querySelector('[data-key="' + key + '"]')?.getAttribute('aria-current') === 'true', key + '>' + project[0])
    await split(left, 'left')
    await screen(left, 'real-left-desktop')
    const orphan = baseline.cards.find(card => !hierarchy(baseline).get(card.id))
    assert.equal(orphan?.id, 'slice-11')
    const orphanRow = row(left, orphan.id)
    await orphanRow.scrollIntoViewIfNeeded()
    assert.equal(await orphanRow.locator('.probe-type').count(), 0)
    assert.match(await left.locator('.probe-unplaced h2').innerText(), /^未歸屬/)
    await orphanRow.click()
    await cardSelected(left, orphanShapeId(orphan.id))
    await screen(left, 'real-unplaced-desktop')
    const phone = await tab(390, 844)
    assert.equal(await phone.locator('.probe-outline').evaluate(node => node.getBoundingClientRect().width), 390)
    await expand(phone, key)
    const close = await phone.getByRole('button', { name: '關閉清單' }).boundingBox()
    const disclosure = await row(phone, key).locator('..').getByRole('button', { expanded: true }).boundingBox()
    assert(close.width >= 44 && close.height >= 44 && disclosure.width >= 44 && disclosure.height >= 44)
    await screen(phone, 'real-left-phone-list')
    await row(phone, key + '>' + project[0]).click()
    await cardSelected(phone, set(initiative, project[0]))
    await screen(phone, 'real-left-phone-canvas')
    await listButton(phone).click()
    const shape = set(initiative, project[0])
    await phone.waitForFunction(key => document.querySelector('[data-key="' + key + '"]')?.getAttribute('aria-current') === 'true', key + '>' + project[0])
    await phone.getByRole('button', { name: '關閉清單', exact: true }).click()
    await phone.locator('.tl-canvas').click({ position: { x: 200, y: 550 } })
    const canvasShape = phone.locator('[data-shape-id="' + shape + '"]').first()
    await canvasShape.click({ position: { x: 35, y: 35 } })
    await cardSelected(phone, shape)
    await listButton(phone).click()
    await phone.waitForFunction(key => document.querySelector('[data-key="' + key + '"]')?.getAttribute('aria-current') === 'true', key + '>' + project[0])
    assert.equal(await readFile(canonicalFile, 'utf8'), before)
    await phone.getByRole('button', { name: '關閉清單', exact: true }).click()
    await phone.getByRole('button', { name: '編輯卡片', exact: true }).click()
    await phone.getByRole('button', { name: '儲存卡片', exact: true }).click()
    await phone.getByText('卡片已儲存', { exact: true }).waitFor()
    const expected = { ...baseline, schema_version: 1,
      cards: baseline.cards.map(card => ({ ...card, ...(hierarchy(baseline).get(card.id) ? { type: hierarchy(baseline).get(card.id) } : {}) })) }
    assert.deepEqual(JSON.parse(await readFile(canonicalFile, 'utf8')), expected)
    await phone.getByRole('button', { name: '設定維運' }).click()
    await phone.getByLabel('系統代碼與名稱（每行一組，格式：代碼:名稱）').fill('example:範例系統')
    await phone.getByRole('button', { name: '確認設定維運' }).click()
    await phone.getByRole('button', { name: '確認設定維運' }).waitFor({ state: 'hidden' })
    await phone.getByText('維運已設定', { exact: true }).waitFor()
    const afterSetup = await readFile(canonicalFile, 'utf8')
    const setupModel = JSON.parse(afterSetup)
    assert(setupModel.cards.some(card => card.id === 'operations'))
    assert(setupModel.placements.some(edge => edge.board === 'operations' && edge.card === 'operations-example'))
    await phone.getByRole('button', { name: '設定維運' }).click()
    await phone.getByRole('button', { name: '確認設定維運' }).click()
    await phone.getByRole('button', { name: '確認設定維運' }).waitFor({ state: 'hidden' })
    await phone.getByText('維運已設定', { exact: true }).waitFor()
    assert.equal(await readFile(canonicalFile, 'utf8'), afterSetup)
    console.log('Real import: desktop and phone selection, compatibility save and idempotent operations setup passed.')
  } else if (mode.startsWith('invalid-')) {
    const page = await tab(1440, 900)
    const key = 'star>' + parent + '>' + projectId
    const issue = key + '>' + sampleIssues[0]
    await expand(page, 'star>' + parent)
    await expand(page, key)
    await row(page, issue).getByRole('alert').waitFor()
    await row(page, issue).click()
    await cardSelected(page, set(projectId, sampleIssues[0]))
    await page.getByRole('button', { name: '編輯卡片', exact: true }).click()
    await page.getByRole('button', { name: '儲存卡片', exact: true }).click()
    const alert = page.getByRole('form', { name: '編輯卡片' }).getByRole('alert')
    await alert.waitFor()
    const error = await alert.innerText()
    assert(error.includes(model.cards.find(card => card.id === sampleIssues[0]).text))
    assert(error.includes('示意專案：首次交付'))
    if (mode === 'invalid-owner') assert(error.includes('另一個專案'))
    assert.equal(await readFile(canonicalFile, 'utf8'), before)
    if (mode === 'invalid-milestone') {
      await page.getByRole('combobox').selectOption('')
      await page.getByRole('button', { name: '儲存卡片', exact: true }).click()
      await page.getByText('卡片已儲存', { exact: true }).waitFor()
      assert.equal(JSON.parse(await readFile(canonicalFile, 'utf8')).cards.find(card => card.id === sampleIssues[0]).milestone_id, undefined)
    }
    console.log('PASS invalid legacy map loads with visible warning; save names conflict and preserves bytes')
  } else if (mode === 'milestone') {
    const page = await tab(1440, 900, '&illustration=1')
    const viewer = await tab(1440, 900, '&illustration=1')
    const projectKey = 'star>' + parent + '>' + projectId
    const issueKey = projectKey + '>' + sampleIssues[0]
    for (const context of [page, viewer]) {
      await expand(context, 'star>' + parent)
      await expand(context, projectKey)
      await row(context, issueKey).waitFor()
    }
    const call = async (action, body, expected = 200) => {
      const response = await fetch(api + '/product-map-api/' + action, {
        method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: origin }, body: JSON.stringify(body),
      })
      assert.equal(response.status, expected, await response.clone().text())
      return response.json()
    }
    const titleFor = id => model.cards.find(card => card.id === id).text
    const request = (card, board, fields) => ({ id: set(board, card), card, board, revision: 0, text: titleFor(card), baseText: titleFor(card), ...fields })
    const bad = request(sampleIssues[0], projectId, { milestone_id: 'first-walk' })
    await call('save', bad, 422)
    assert.equal(await readFile(canonicalFile, 'utf8'), before)
    await row(page, projectKey).click()
    await cardSelected(page, set(parent, projectId))
    await page.getByRole('button', { name: '編輯卡片', exact: true }).click()
    await page.getByRole('button', { name: '新增里程碑' }).click()
    await page.getByLabel('里程碑名稱').fill('第一次試走')
    await page.getByLabel('目標日').fill('2026-12-08')
    await page.getByRole('button', { name: '新增里程碑' }).click()
    await page.getByLabel('里程碑名稱').nth(1).fill('後續修正')
    await page.getByRole('button', { name: '上移' }).nth(1).click()
    await page.getByLabel('里程碑名稱').nth(1).fill('第一次試走')
    await page.getByRole('button', { name: '儲存卡片', exact: true }).click()
    await page.getByText('卡片已儲存', { exact: true }).waitFor()
    const afterProject = JSON.parse(await readFile(canonicalFile, 'utf8'))
    const milestones = afterProject.cards.find(card => card.id === projectId).milestones
    await viewer.getByText('第一次試走', { exact: false }).waitFor()
    await row(page, issueKey).click()
    await cardSelected(page, set(projectId, sampleIssues[0]))
    await page.waitForTimeout(350)
    await page.getByRole('button', { name: '編輯卡片', exact: true }).click()
    assert.deepEqual(milestones.map(m => m.name), ['後續修正', '第一次試走'])
    await page.getByRole('combobox').selectOption(milestones[1].id)
    await page.getByRole('button', { name: '儲存卡片', exact: true }).click()
    await page.getByText('卡片已儲存', { exact: true }).waitFor()
    const group = context => context.locator('.probe-milestone').filter({ hasText: '第一次試走' }).locator('[data-key="' + issueKey + '"]')
    await group(page).waitFor()
    await group(viewer).waitFor()
    await viewer.reload()
    await viewer.waitForFunction(() => window.editor?.getCurrentPageShapes().length > 0)
    await viewer.getByTestId('product-map.outline').click()
    await expand(viewer, 'star>' + parent)
    await expand(viewer, projectKey)
    await group(viewer).waitFor()
    const types = hierarchy(model)
    const expectedCards = model.cards.map(card => ({
      ...card, ...(types.get(card.id) ? { type: types.get(card.id) } : {}),
      ...(card.id === projectId ? { milestones, revision: 1 } : {}),
      ...(card.id === sampleIssues[0] ? { milestone_id: milestones[1].id, revision: 1 } : {}),
    }))
    assert.deepEqual(JSON.parse(await readFile(canonicalFile, 'utf8')), { ...model, cards: expectedCards })
    console.log('Milestones: assigning a missing milestone returned 422 with identical bytes. Project saved ordered milestones; Issue saved its reference; two viewers showed membership; reload retained it; field comparison passed. Used the actual edit forms and a separate copied illustration graph.')
  } else {
    const demo = await tab(1440, 900, '&illustration=1')
    const parentKey = 'star>' + parent
    const projectKey = parentKey + '>' + projectId
    await expand(demo, parentKey)
    await expand(demo, projectKey)
    await row(demo, projectKey + '>' + sampleIssues[0]).click()
    await cardSelected(demo, set(projectId, sampleIssues[0]))
    await demo.getByText('第一次試走', { exact: false }).first().waitFor()
    await demo.getByText('沒有里程碑', { exact: true }).waitFor()
    await screen(demo, mode === 'illustration' ? 'real-illustration-desktop' : 'recommended-desktop')
    if (mode === 'synthetic') {
      const phone = await tab(390, 844, '&illustration=1')
      await expand(phone, parentKey)
      await expand(phone, projectKey)
      await screen(phone, 'recommended-phone-list')
      await row(phone, projectKey + '>' + sampleIssues[0]).click()
      await cardSelected(phone, set(projectId, sampleIssues[0]))
      await screen(phone, 'recommended-phone-canvas')
    }
    for (const issue of sampleIssues) assert.equal(await row(demo, projectKey + '>' + issue).locator('.probe-type').innerText(), 'Issue')
    assert.equal(await readFile(canonicalFile, 'utf8'), before)
    console.log('Illustration: both former slices rendered as Issue under inserted Project, date and milestone groups visible; input copy untouched by browsing.')
  }
} finally {
  try { await browser?.close() } finally { await Promise.all(children.map(close)) }
}
