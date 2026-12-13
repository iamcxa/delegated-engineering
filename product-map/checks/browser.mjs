import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { importBoard, noteText, orphanShapeId, outcomeId, pageId, pageLimit, placementId, room, shapeId } from '../lib/product-map.mjs'
import { writeProductMap } from '../lib/product-map-file.mjs'

const [source, runDir] = process.argv.slice(2)
if (!source || !runDir) throw new Error('Usage: node checks/browser.mjs BOARD_JSON NEW_RUN_DIR')
const runtime = resolve(runDir)
await mkdir(runtime)
const canonicalFile = resolve(runtime, 'product-map.json')
const raw = JSON.parse(await readFile(resolve(source), 'utf8'))
writeProductMap(canonicalFile, importBoard(raw), { create: true })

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

  browser = await chromium.launch({
    executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined,
    args: ['--disable-background-networking', '--disable-component-update'],
  })
  const firstOutcome = raw.outcomes.find(item => item.title === '持續性：做到第六十分之後，方向還是對的')
  const first = outcomeId(firstOutcome.id)
  const sharedParents = raw.slices.find(item => item.id === '06').serves
  const second = outcomeId(sharedParents.find(id => id !== firstOutcome.id))
  const card = 'slice-06'
  const names = new Map(importBoard(raw).cards.map(({ id, text }) => [id, text]))
  names.set('star', raw.star)
  const oldText = names.get(card)
  const newText = `${oldText}（試走修訂）`
  const placed = (parent, id) => shapeId(placementId(parent, id))
  const firstShape = placed(first, card)
  const secondShape = placed(second, card)
  const errors = []
  const deniedAssets = new Set()
  let initial = await readModel()
  const cycle = structuredClone(initial)
  cycle.placements.push({ board: card, card: first })
  assert.throws(() => writeProductMap(canonicalFile, cycle), /循環/)
  assert.deepEqual(await readModel(), initial)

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
    const input = tab.getByRole('form', { name: '編輯卡片' }).getByLabel('卡片文字')
    const tap = locator => touch ? locator.tap() : locator.click()
    async function board(id, text = names.get(id)) {
      await tab.waitForFunction(({ page, text }) => {
        const current = window.editor?.getCurrentPage()
        return current?.id === page && (!text || current.name === text)
      }, { page: pageId(id), text })
    }
    async function zoom(action) {
      if (action === 'unlinked') {
        await tap(tab.getByTestId('product-map.unlinked'))
        return
      }
      await tap(tab.getByTestId('product-map.' + action))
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
      const edit = button('編輯卡片')
      if (mode === 'keyboard') {
        await edit.focus()
        await tab.keyboard.press('Enter')
      } else {
        await tap(edit)
      }
      await input.waitFor()
    }
    async function edit(id, text) {
      await beginEdit(id)
      await input.fill(text)
      await visible('卡片變更尚未儲存')
    }
    const shot = (name) => tab.screenshot({ path: resolve(runtime, `${name}.png`), animations: 'disabled' })
    return { dock, canvas, button, visible, input, tap, board, point, select, enter, beginEdit, edit, shot, zoom }
  }

  const tab = await openTab({ viewport: { width: 1440, height: 960 } })
  const desktop = actions(tab)
  const { button, canvas, board, dock, edit, enter, shot, visible } = desktop
  try {
    await tab.goto(origin)
    await board('star')
    await canvas.getByText('尚未標記狀態', { exact: true }).first().waitFor()
    const focus = process.env.PRODUCT_MAP_CHECK
    async function check(name, run) {
      if (!focus || focus === name) {
        await run()
        console.log(`PASS ${name}`)
      }
    }
    await check('overlap', async () => {
      // The row must not cover a card wholly inside the visible canvas.
      const covered = await tab.evaluate(() => {
        const buttons = [...document.querySelectorAll('.tlui-navigation-panel [data-testid]')]
          .filter(e => /^(product-map\.(back|fit|normal|outline|unlinked)|minimap\.zoom-menu-button)$/.test(e.dataset.testid))
          .map(e => e.getBoundingClientRect())
        const canvas = document.querySelector('.tl-container').getBoundingClientRect()
        const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        return window.editor.getCurrentPageShapes().filter(s => s.type === 'note').filter(s => {
          const bounds = window.editor.getShapePageBounds(s.id)
          const a = window.editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
          const b = window.editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
          const card = { left: a.x + canvas.left, top: a.y + canvas.top, right: b.x + canvas.left, bottom: b.y + canvas.top }
          const visible = card.left >= Math.max(canvas.left, 0) && card.top >= Math.max(canvas.top, 0) && card.right <= Math.min(canvas.right, innerWidth) && card.bottom <= Math.min(canvas.bottom, innerHeight)
          return visible && buttons.some(button => intersects(button, card))
        }).length
      })
      assert.equal(covered, 0, 'The navigation row covers a card')
    })
    await check('icons', async () => {
      // Icons must have usable names and tooltips, even without visible words.
      for (const [id, label] of [['fit', '縮放查看全圖'], ['normal', '回到卡片視圖']]) {
        const control = tab.getByTestId(`product-map.${id}`)
        assert.equal(await control.getAttribute('aria-label'), label)
        assert.equal((await control.innerText()).trim(), '')
        await control.hover()
        await tab.getByRole('tooltip').getByText(label, { exact: true }).waitFor()
      }
      const listControl = tab.getByTestId('product-map.outline')
      assert.equal(await listControl.count(), 1)
      await listControl.click()
      await tab.locator('.product-map-outline').waitFor()
      assert.equal(await tab.locator('.product-map-outline').isVisible(), true)
      await listControl.click()
      assert.equal(await tab.locator('.product-map-outline').isVisible(), false)
      assert.equal(await tab.getByTestId('product-map.back').count(), 0)
      const unlinked = tab.getByTestId('product-map.unlinked')
      assert.match(await unlinked.getAttribute('aria-label'), /^未連到星（\d+）$/)
      assert.equal(Number((await unlinked.innerText()).trim()), initial.cards.filter(c => !initial.placements.some(p => p.card === c.id)).length)
      await unlinked.hover()
      await tab.getByRole('tooltip').getByText(/^未連到星（\d+）$/).waitFor()
      await enter('star', first)
      const back = tab.getByTestId('product-map.back')
      assert.equal(await back.getAttribute('aria-label'), `返回 ${names.get('star')}`)
      assert.equal((await back.innerText()).trim(), '')
      await back.hover()
      await tab.getByRole('tooltip').getByText(`返回 ${names.get('star')}`, { exact: true }).waitFor()
      await desktop.zoom('back')
      await board('star')
      await tab.reload()
      await board('star')
    })
    await check('plan-child-overlap', async () => {
      const placement = initial.placements.find(p => p.board === 'star' && initial.placements.some(c => c.board === p.card))
      assert(placement, 'A card with children is needed to check the labels')
      for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
        await tab.setViewportSize(viewport)
        await tab.waitForFunction(() => { if (!window.editor) return false; window.editor.setCamera({ x: 0, y: 0, z: 1 }); return true })
        const shape = tab.locator(`[data-shape-id="${placed('star', placement.card)}"]`)
        const plan = shape.locator('.product-map-card-plan')
        const badge = shape.locator('.product-map-card-children')
        await plan.waitFor()
        assert.equal(await plan.innerText(), '未排程')
        assert.match(await badge.innerText(), /^子卡 \d+$/)
        const a = await plan.boundingBox(), b = await badge.boundingBox()
        assert(a && b && (a.x + a.width < b.x || b.x + b.width < a.x || a.y + a.height < b.y || b.y + b.height < a.y), 'Schedule and child count touch or overlap')
        assert.equal(await plan.evaluate(el => el.scrollWidth <= el.clientWidth), true, 'Unplanned label is clipped')
      }
      await tab.setViewportSize({ width: 1440, height: 960 })
      await tab.reload()
      await board('star')
    })
    await check('children', async () => {
      // Every root card with children must display its actual child count.
      for (const placement of initial.placements.filter(p => p.board === 'star')) {
        const count = initial.placements.filter(p => p.board === placement.card).length
        const shape = tab.locator(`[data-shape-id="${placed('star', placement.card)}"]`)
        const marker = shape.locator('.product-map-card-children')
        assert.equal(await marker.count(), count ? 1 : 0)
        if (count) assert.equal(await marker.innerText(), `子卡 ${count}`)
      }
    })
    await check('list', async () => {
      // Choosing a descendant retains the tree and selects that exact placement.
      const toggle = tab.getByTestId('product-map.outline')
      await toggle.click()
      const outline = tab.getByRole('complementary', { name: '清單' })
      await outline.waitFor()
      assert.equal(await outline.locator('.product-map-outline-row').count(), initial.placements.filter(p => p.board === 'star').length + 1)
      await desktop.select(placed('star', first), true)
      const rootKey = `star>${first}`
      await tab.waitForFunction(key => document.querySelector(`[data-key="${key}"]`)?.classList.contains('is-current'), rootKey)
      assert.equal(await outline.locator('.product-map-outline-row').count(), initial.placements.filter(p => p.board === 'star').length + initial.placements.filter(p => p.board === first).length + 1)
      const childKey = `${rootKey}>${card}`
      const child = outline.locator(`[data-key="${childKey}"]`)
      assert.equal((await child.locator('.shared').innerText()).trim(), `${initial.placements.filter(p => p.card === card).length} 處`)
      await tab.evaluate(() => {
        window.__outlineRemovals = 0
        window.__outlineObserver = new MutationObserver(records => {
          for (const record of records) for (const node of record.removedNodes) {
            if (node.nodeType === 1 && (node.matches('.tree-row') || node.querySelector('.tree-row'))) window.__outlineRemovals++
          }
        })
        window.__outlineObserver.observe(document.querySelector('.product-map-outline'), { childList: true, subtree: true })
      })
      await child.click()
      await board(first)
      await tab.waitForFunction(id => window.editor.getOnlySelectedShapeId() === id, firstShape)
      await tab.waitForFunction(() => window.editor.getZoomLevel() <= 0.850001)
      await tab.waitForFunction(key => document.querySelector(`[data-key="${key}"]`)?.classList.contains('is-current'), childKey)
      assert.equal(await tab.evaluate(() => window.__outlineRemovals), 0, 'Tree collapsed during board switch')
      await tab.evaluate(() => window.__outlineObserver.disconnect())
      assert.equal(await outline.locator('.product-map-outline-row').count(), initial.placements.filter(p => p.board === 'star').length + initial.placements.filter(p => p.board === first).length + initial.placements.filter(p => p.board === card).length + 1)
      await toggle.click()
      assert.equal(await outline.isVisible(), false)
      await desktop.zoom('back')
      await board('star')
    })
    await check('unlinked', async () => {
      await tab.getByTestId('product-map.unlinked').click()
      await canvas.getByText('未歸屬', { exact: true }).waitFor()
      await desktop.zoom('normal')
    })
    if (focus) {
      await browser.close()
      await Promise.all(children.map(close))
      process.exit(0)
    }
    assert.equal(initial.cards.filter(({ id }) => id.startsWith('outcome-')).length, 18)
    assert.equal(initial.cards.filter(({ id }) => id.startsWith('slice-')).length, 19)
    assert.equal(initial.placements.filter(({ board }) => board !== 'star').length, 64)
    assert.equal(initial.placements.filter(({ card }) => card === 'slice-11').length, 0)
    assert.equal((await records()).filter(({ typeName }) => typeName === 'page').length, 38)
    assert.equal(await tab.evaluate(() => window.editor.options.maxPages), pageLimit)
    // A misplaced action, a duplicate write, or an unguarded board change can fail these walks.
    const mobile = await openTab({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const phone = actions(mobile, true)
    try {
      await mobile.goto(origin)
      await phone.board('star')
      await enter('star', first)
      await phone.enter('star', first)
      for (const [view, ui, observer, other, size] of [
        [tab, desktop, mobile, phone, 'desktop'],
        [mobile, phone, tab, desktop, 'phone'],
      ]) {
        const add = view.locator('.tlui-main-toolbar').getByRole('button', { name: '新增卡片' })
        await add.waitFor()
        const bytes = await readFile(canonicalFile)
        await ui.tap(add)
        const input = view.getByLabel('卡片文字', { exact: true })
        assert(await ui.button('確認新增').isDisabled())
        await input.fill('會取消的新增')
        await ui.tap(ui.button('取消'))
        assert.deepEqual(await readFile(canonicalFile), bytes)
        assert(await add.evaluate(node => node === document.activeElement))
        await ui.tap(add)
        const text = `工具列新增 ${size}`
        await input.fill(text)
        await ui.tap(ui.button('確認新增'))
        await ui.visible('卡片已新增')
        const next = await readModel()
        const created = next.cards.find(item => item.text === text)
        assert(created, 'New card was not saved')
        assert.deepEqual(next.cards, [...initial.cards, created])
        assert.deepEqual(next.placements, [...initial.placements, { board: first, card: created.id }])
        initial = next
        const id = placed(first, created.id)
        await other.point(id, true)
        await other.canvas.getByText(text, { exact: true }).waitFor()
        await observer.reload()
        await other.board(first)
        await other.point(id, true)
        await other.canvas.getByText(text, { exact: true }).waitFor()

        await ui.select(id, true)
        const key = await ui.point(id)
        await ui.button('開啟白板').waitFor()
        await ui.button('編輯卡片').waitFor()
        assert.equal(await view.getByTestId('quick-actions.delete').isVisible(), false)
        assert.equal(await view.getByTestId('quick-actions.duplicate').isVisible(), false)
        assert.equal((await findRecord(id)).props.color, 'grey')
        await ui.canvas.locator('[data-state="unset"]:visible').first().waitFor()
        if (size === 'desktop') {
          await view.mouse.click(key.x, key.y, { button: 'right' })
          const menu = view.getByTestId('context-menu')
          await menu.waitFor()
          assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['開啟白板', '編輯卡片'])
          await ui.shot('desktop-card-menu')
          await menu.getByRole('menuitem', { name: '編輯卡片' }).click()
          await ui.input.waitFor()
          await ui.button('取消').click()
          await other.select(id, true)
          await view.mouse.dblclick(key.x, key.y)
        } else {
          await ui.shot('phone-selected-card')
          await ui.tap(ui.button('開啟白板'))
        }
        await ui.board(created.id, text)
        await ui.visible('這張白板還沒有卡片')
        await ui.zoom('back')
        await ui.board(first)

        await ui.select(id, true)
        await ui.beginEdit(id)
        await ui.input.fill('未儲存的入板文字')
        await ui.visible('卡片變更尚未儲存')
        await ui.zoom('back')
        const prompt = view.getByRole('dialog', { name: '離開前處理卡片' })
        await prompt.waitFor()
        await ui.board(first)
        await ui.tap(prompt.getByRole('button', { name: '留在這裡' }))
        await ui.visible('卡片變更尚未儲存')
        await ui.zoom('back')
        await prompt.waitFor()
        await ui.board(first)
        await ui.shot(`${size}-leave-prompt`)
        await ui.tap(prompt.getByRole('button', { name: '捨棄並離開' }))
        await ui.board('star')
        assert.deepEqual(await readModel(), initial)
        assert.equal(noteText(await findRecord(id)), text)
        await ui.enter('star', first)
        await ui.zoom('fit')
        await ui.zoom('normal')
        await ui.board(first)
      }
      console.log('AC-2: selected and opened with desktop double-click and 390×844 card actions, created one record and placement per Add, confirmed peer and reload, guarded entry and back, then fit and restored using the bottom-left controls.')
    } catch (error) {
      await phone.shot('phone-controls-debug').catch(() => {})
      console.error('Browser exceptions:', errors)
      throw error
    } finally {
      await mobile.close()
    }
    await desktop.zoom('back')
    await board('star')
    await enter('star', first)
    await canvas.getByText(oldText, { exact: true }).waitFor()
    await enter(first, card)
    await visible('這張白板還沒有卡片')
    await desktop.zoom('back')
    await board(first)
    await desktop.zoom('back')
    await enter('star', second)
    await canvas.getByText(oldText, { exact: true }).waitFor()
    assert(await tab.evaluate(() => {
      const editor = window.editor
      const boxes = editor.getCurrentPageShapes().map(shape => editor.getShapePageBounds(shape.id))
      return boxes.every((a, index) => boxes.slice(index + 1).every(b =>
        a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y))
    }), 'New cards on the second board should have independent hit areas')
    async function moveShared(view, ui) {
      const oldPosition = await findRecord(secondShape)
      const { x, y } = await ui.point(secondShape)
      await view.mouse.move(x, y)
      await view.mouse.down()
      await view.mouse.move(x + 44, y + 24, { steps: 6 })
      await view.mouse.up()
      const expected = await view.evaluate(id => {
        const shape = window.editor.getShape(id)
        return { x: shape.x, y: shape.y }
      }, secondShape)
      assert.notDeepEqual([expected.x, expected.y], [oldPosition.x, oldPosition.y])
      return until(async () => {
        const record = await findRecord(secondShape)
        return record.x === expected.x && record.y === expected.y && record
      }, 'Completed drag did not persist to the room')
    }
    let moved = await moveShared(tab, desktop)
    await desktop.select(secondShape)
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
    for (const key of ['Delete', 'Backspace', modifier + '+d', modifier + '+c', modifier + '+v', modifier + '+x', modifier + '+v']) {
      await tab.keyboard.press(key)
      assert.equal(await tab.evaluate(id => window.editor.getOnlySelectedShapeId() === id, secondShape), true)
    }
    await tab.getByTestId('main-menu.button').click()
    await tab.getByTestId('main-menu-sub.edit-button').hover()
    await tab.getByTestId('main-menu.delete').click()
    assert(await findRecord(secondShape))
    assert.deepEqual(await readModel(), initial)
    assert.equal((await records()).filter(record => record.type === 'note').length, initial.placements.length + 1)
    await tab.reload()
    await board(second)
    const afterDelete = await findRecord(secondShape)
    assert.deepEqual([afterDelete.x, afterDelete.y], [moved.x, moved.y])
    console.log('Cards-only regression: selection Delete, Backspace, main menu Delete and copy/cut/duplicate shortcuts leave the card count, map and dragged position intact after reload.')
    await desktop.zoom('back')
    await enter('star', first)
    await desktop.beginEdit(firstShape, 'keyboard')
    await button('取消').click()
    await tab.getByRole('form', { name: '編輯卡片' }).waitFor({ state: 'hidden' })
    await button('開啟白板').waitFor()
    assert.equal(await button('儲存卡片').count(), 0)
    assert.deepEqual(await readModel(), initial)

    const peer = await openTab({ viewport: { width: 1440, height: 960 } })
    const peerActions = actions(peer)
    await peer.goto(origin)
    await peerActions.board('star')
    await peerActions.enter('star', second)
    await edit(firstShape, newText)
    let release
    const hold = new Promise(resolve => { release = resolve })
    await tab.route('**/product-map-api/publish', async route => {
      await hold
      await route.fulfill({ status: 503, json: { code: 'unavailable', error: '試走：白板暫時無法更新' } })
    }, { times: 1 })
    await button('儲存卡片').click()
    await visible('正在儲存卡片…')
    await until(async () => (await readModel()).cards.find(item => item.id === card).text === newText, 'Canonical text was not committed first')
    assert.equal(noteText(await findRecord(secondShape)), oldText)
    assert.equal(await dock.getByText('卡片已儲存', { exact: true }).count(), 0)
    moved = await moveShared(peer, peerActions)
    await peer.close()
    release()
    await visible('卡片已寫入檔案，白板尚未更新。請重試更新。')
    await shot('desktop-projection-failure')
    await button('重試更新白板').click()
    await visible('卡片已儲存')
    assert.equal(await button('儲存卡片').count(), 0)
    assert.equal(await button('取消').count(), 0)
    await button('開啟白板').waitFor()
    await desktop.zoom('back')
    await enter('star', second)
    await canvas.getByText(newText, { exact: true }).waitFor()
    assert.equal(await canvas.getByText(oldText, { exact: true }).count(), 0)
    const persisted = await readModel()
    assert.equal(persisted.cards.filter(({ id }) => id === card).length, 1)
    assert.equal(persisted.cards.find(({ id }) => id === card).revision, 1)
    assert.deepEqual(persisted.placements, initial.placements)
    assert.deepEqual(persisted.cards.filter(({ id }) => id !== card), initial.cards.filter(({ id }) => id !== card))
    const shared = (await records()).filter(record => record.meta?.productMap?.card === card)
    assert.equal(shared.length, 4)
    assert(shared.every(record => noteText(record) === newText))
    assert.deepEqual([shared.find(record => record.id === secondShape).x, shared.find(record => record.id === secondShape).y], [moved.x, moved.y])
    console.log('AC-1: 18 outcomes, 19 slices, 64 slice links, 18 star links. Four occurrences share one card. A dragged position and all links survive a text save. Projection failure leaves one committed revision, and retry publishes it.')

    let savedText = newText
    for (const [parent, shape] of [[second, secondShape], [second, secondShape], [first, firstShape]]) {
      if (parent === first) {
        await desktop.zoom('back')
        await enter('star', first)
      }
      const previous = (await readModel()).cards.find(item => item.id === card)
      savedText = `連續儲存 ${previous.revision + 1}`
      await edit(shape, savedText)
      await button('儲存卡片').click()
      await visible('卡片已儲存')
      const model = await readModel()
      assert.equal(model.cards.find(item => item.id === card).text, savedText)
      assert.equal(model.cards.find(item => item.id === card).revision, previous.revision + 1)
      assert.deepEqual(model.placements, initial.placements)
      assert((await records()).filter(record => record.meta?.productMap?.card === card)
        .every(record => noteText(record) === savedText))
    }
    await desktop.zoom('back')
    await enter('star', second)
    console.log('Two-save regression: two successive saves under one parent followed by a save under a different parent update one revision and all four placements each time.')

    await edit(secondShape, '瀏覽器返回草稿')
    await tab.goBack()
    const dialog = dock.getByRole('dialog')
    await dialog.waitFor()
    await board(second)
    await dialog.getByRole('button', { name: '留在這裡' }).click()
    await board(second)
    await desktop.zoom('back')
    await dialog.getByRole('button', { name: '捨棄並離開' }).click()
    await board('star')
    assert.equal(noteText(await findRecord(secondShape)), savedText)
    await enter('star', second)

    await edit(secondShape, '頁面選單草稿')
    await tab.getByTestId('page-menu.button').click()
    await tab.getByTestId('page-menu.item').filter({ hasText: names.get('star') }).locator('.tlui-page-menu__item__button').click()
    await dialog.waitFor()
    await board(second)
    await dialog.getByRole('button', { name: '留在這裡' }).click()
    await button('取消').click()
    await until(async () => noteText(await findRecord(secondShape)) === savedText, 'Discard did not restore the canonical text')

    await edit(secondShape, '過期草稿')
    const newer = await readModel()
    const newerCard = newer.cards.find(({ id }) => id === card)
    newerCard.text = '另一個編輯者已更新'
    newerCard.revision++
    writeProductMap(canonicalFile, newer)
    await button('儲存卡片').click()
    await visible('卡片已在其他位置更新。請捨棄草稿後重新編輯。')
    await button('取消').click()
    await until(async () => noteText(await findRecord(secondShape)) === newerCard.text, 'Discard did not reveal the current revision')
    await edit(secondShape, '重載前未儲存')
    tab.once('dialog', dialog => dialog.accept())
    await tab.reload()
    await board(second)
    await canvas.getByText(newerCard.text, { exact: true }).waitFor()
    assert.deepEqual(await readModel(), newer)

    // The publish route may finish in the room before its response reaches the editor.
    await edit(secondShape, '延遲回覆')
    let sendPublishReply
    const heldReply = new Promise(resolve => { sendPublishReply = resolve })
    await tab.route('**/product-map-api/publish', async route => {
      const response = await route.fetch()
      await heldReply
      await route.fulfill({ response })
    }, { times: 1 })
    await button('儲存卡片').click()
    await visible('正在儲存卡片…')
    await until(async () => noteText(await findRecord(firstShape)) === '延遲回覆', 'Publish did not reach the room before the held reply')
    assert.equal(await dock.getByText('卡片已儲存', { exact: true }).count(), 0)
    await desktop.zoom('back')
    await board('star')
    sendPublishReply()
    await visible('卡片已儲存')
    await board('star')
    await enter('star', second)

    const full = await readModel()
    for (let n = full.cards.length + 1; n < pageLimit; n++) {
      const id = `extra-${n}`
      names.set(id, `上限測試 ${n}`)
      full.cards.push({ id, text: names.get(id), state: 'agent-observed' })
      full.placements.push({ board: 'star', card: id })
    }
    writeProductMap(canonicalFile, full)
    await tab.reload()
    await board(second)
    await visible(`已達 ${pageLimit} 頁上限（含星）`)
    assert.equal((await records()).filter(({ typeName }) => typeName === 'page').length, pageLimit)
    await desktop.zoom('back')
    const last = full.cards.at(-1).id
    await enter('star', last, undefined, true)
    await visible('這張白板還沒有卡片')
    const validBytes = await readFile(canonicalFile)
    const overflow = structuredClone(full)
    overflow.cards.push({ id: 'overflow', text: '不得加入', state: null })
    assert.throws(() => writeProductMap(canonicalFile, overflow), /白板最多/)
    assert.deepEqual(await readFile(canonicalFile), validBytes)
    await writeFile(canonicalFile, JSON.stringify(overflow))
    await tab.reload()
    await dock.getByRole('alert').getByText(new RegExp(`白板最多 ${pageLimit} 頁`)).waitFor()
    await board(last)
    assert.equal((await records()).filter(({ typeName }) => typeName === 'page').length, pageLimit)
    assert.equal(await findRecord(pageId('overflow')), undefined)
    assert.deepEqual([ (await findRecord(secondShape)).x, (await findRecord(secondShape)).y ], [moved.x, moved.y])
    await writeFile(canonicalFile, validBytes)
    await button('重試開啟').click()
    await visible(`已達 ${pageLimit} 頁上限（含星）`)
    await desktop.zoom('back')
    await enter('star', second)
    await edit(secondShape, '滿頁後仍能儲存')
    await button('儲存卡片').click()
    await visible('卡片已儲存')
    await tab.reload()
    await board(second)
    await canvas.getByText('滿頁後仍能儲存', { exact: true }).waitFor()
    const reloaded = await readModel()
    assert.deepEqual(reloaded.placements, full.placements)
    assert.equal(reloaded.cards.find(({ id }) => id === last).state, 'agent-observed')
    assert.deepEqual([ (await findRecord(secondShape)).x, (await findRecord(secondShape)).y ], [moved.x, moved.y])
    console.log(`Capacity: native page ${pageLimit} opened, page ${pageLimit + 1} rejected with a visible message, and existing cards, links and moved geometry survived recovery, a save and browser reload.`)
    console.log('Drafts: board controls, native Page menu and browser Back guarded; discard restores canonical text. Opposed revision and reload preserve canonical text. A held reply cannot announce success or redirect another board.')

    const brokenRoom = 'unavailable-room'
    await writeFile(resolve(runtime, 'rooms', `${brokenRoom}.db`), 'deliberately invalid SQLite', { flag: 'wx' })
    await tab.getByTestId('room-trigger').click()
    await tab.getByRole('button', { name: 'Refresh rooms' }).click()
    await tab.locator(`[data-room-id="${brokenRoom}"]`).click()
    await tab.getByText(/Original room retained/).first().waitFor()
    await board(second)
    assert.equal(new URL(tab.url()).searchParams.get('room'), room)
    console.log('Room recovery: failing a target room connection left the prior room and card board intact.')
  } catch (error) {
    await shot('desktop-debug').catch(() => {})
    throw error
  }

  const firstRoot = placed('star', outcomeId(raw.outcomes[0].id))
  const sampleText = '滿頁後仍能儲存'
  for (const [scheme, touch] of [['dark', false], ['light', true], ['dark', true]]) {
    const example = await readModel()
    const sample = example.cards.find(item => item.id === card)
    if (sample.text !== sampleText) {
      sample.text = sampleText
      sample.revision++
      writeProductMap(canonicalFile, example)
    }
    const width = touch ? 390 : 1440
    const height = touch ? 844 : 960
    const view = await openTab({ colorScheme: scheme, viewport: { width, height }, isMobile: touch, hasTouch: touch })
    const ui = actions(view, touch)
    const label = `${scheme}-${touch ? 'phone' : 'desktop'}`
    try {
      let startLoad
      const loadHeld = new Promise(resolve => { startLoad = resolve })
      await view.route('**/product-map-api/load', async route => {
        await loadHeld
        await route.continue()
      }, { times: 1 })
      await view.goto(origin)
      await view.getByText('正在開啟藍圖…').waitFor()
      assert.equal(await ui.dock.count(), 0)
      startLoad()
      await ui.board('star')
      await view.evaluate(scheme => { window.editor.user.updateUserPreferences({ colorScheme: scheme }) }, scheme)
      const firstNote = await ui.point(firstRoot)
      const canvasBox = await ui.canvas.boundingBox()
      assert.equal(await view.locator('.product-map-dock').count(), 0)
      assert(firstNote.x > 0 && firstNote.x < width && firstNote.y > 44 && firstNote.y < canvasBox.height - 44,
        'The first card label must fit within the initial viewport')
      await ui.select(firstRoot)
      await ui.button('編輯卡片').waitFor()
      await ui.shot(`${label}-first-card`)
      const tool = view.getByTestId('tools.select')
      assert.equal(await tool.getAttribute('aria-pressed'), 'true')
      assert.equal(await tool.evaluate(element => getComputedStyle(element, '::before').content), '"選取"')
      if (touch) {
        const styles = view.getByTestId('mobile-styles.button')
        assert.equal(await styles.isVisible(), false, 'Mobile style control was offered for a selected card')
        await view.keyboard.press('Escape')
        const toolbar = await styles.boundingBox()
        assert(toolbar && toolbar.x >= 0 && toolbar.x + toolbar.width <= width, 'Mobile style control is clipped')
      }
      const exp = view.getByRole('button', { name: '匯出房間' })
      const download = view.getByRole('button', { name: '下載房間' })
      const expBox = await exp.boundingBox()
      const downloadBox = await download.boundingBox()
      assert(expBox.height >= 44 && downloadBox.height >= 44 && expBox.x + expBox.width <= downloadBox.x)
      if (touch) {
        await exp.tap()
        await view.getByRole('textbox', { name: 'Filename' }).waitFor()
        await view.getByRole('button', { name: 'Cancel' }).tap()
        const downloadEvent = view.waitForEvent('download')
        await download.tap()
        assert.match((await downloadEvent).suggestedFilename(), /\.tldr$/)
        await view.getByRole('button', { name: 'Dismiss' }).tap()
      }
      const readableZoom = await view.evaluate(() => window.editor.getZoomLevel())
      await ui.zoom('fit')
      const overviewZoom = await view.evaluate(() => window.editor.getZoomLevel())
      assert(overviewZoom < readableZoom, 'Overview did not fit the full map')
      await ui.zoom('normal')
      assert((await view.evaluate(() => window.editor.getZoomLevel())) > overviewZoom, 'Card view did not restore readable zoom')
      await ui.zoom('unlinked')
      await ui.select(orphanShapeId('slice-11'))
      assert.equal(await ui.button('編輯卡片').count(), 0)
      await ui.tap(ui.button('開啟白板'))
      await ui.board('slice-11')
      await ui.visible('這張白板還沒有卡片')
      await ui.zoom('back')
      // At first fit, selection must not move a native quick action under this touch.
      await ui.enter('star', first)
      if (!touch) {
        await view.evaluate(() => { window.editor.updateInstanceState({ isReadonly: true }) })
        await ui.visible('唯讀')
        await ui.select(firstShape)
        assert.equal(await ui.button('編輯卡片').count(), 0)
        assert.equal(await ui.button('儲存卡片').count(), 0)
        await ui.tap(ui.button('開啟白板'))
        await ui.board(card, sampleText)
        await ui.zoom('back')
        await view.evaluate(() => { window.editor.updateInstanceState({ isReadonly: false }) })
      }

      await ui.beginEdit(firstShape)
      if (touch) await view.setViewportSize({ width, height: 520 })
      const long = `${label} ${'用完整的長卡片文字來確認可讀和可儲存。'.repeat(16)}`
      await ui.input.fill(long)
      assert.equal(await ui.input.inputValue(), long)
      await ui.shot(`${label}-inline-edit`)
      await ui.visible('卡片變更尚未儲存')
      let releaseFault
      const replied = new Promise(resolve => { releaseFault = resolve })
      await view.route('**/product-map-api/save', async route => {
        await replied
        await route.fulfill({ status: 503, json: { code: 'unavailable', error: '儲存失敗，請重試。' } })
      }, { times: 1 })
      await ui.tap(ui.button('儲存卡片'))
      await ui.visible('正在儲存卡片…')
      await ui.shot(`${label}-saving`)
      releaseFault()
      await ui.visible('儲存失敗，請重試。')
      if (touch) {
        const viewport = await view.evaluate(() => window.visualViewport.height)
        for (const control of [ui.dock.getByText('儲存失敗，請重試。', { exact: true }), ui.button('儲存卡片')]) {
          const rect = await control.boundingBox()
          assert(rect && rect.y + rect.height <= viewport, 'The failure and retry must fit above the keyboard')
        }
      }
      await ui.shot(`${label}-retry`)
      await ui.tap(ui.button('儲存卡片'))
      await ui.visible('卡片已儲存')
      assert.equal((await readModel()).cards.find(item => item.id === card).text, long)
      assert.equal(await ui.button('儲存卡片').count(), 0)
      await ui.shot(`${label}-saved`)
    } catch (error) {
      await ui.shot(`${label}-debug`).catch(() => {})
      throw error
    } finally {
      await view.close()
    }
  }
  console.log('Design checks: real pointer, touch and keyboard action paths. Light/dark mobile viewport and dark desktop showed edit, finish, pending, failure/retry and saved controls. Phone keyboard occlusion was simulated by reducing the live viewport during native editing.')
  console.log('Asset requests outside loopback were denied:', [...deniedAssets].join(', '))
  assert.deepEqual(errors.filter(error => error !== 'Failed to fetch'), [])
} finally {
  try { await browser?.close() } finally { await Promise.all(children.map(close)) }
}
