import { setTimeout as pause } from 'node:timers/promises'
import { listService } from './list-service.mjs'
import { placementId, shapeId } from '../lib/product-map.mjs'

// Usage: HOME=<temp dir> PRODUCT_MAP_CHROMIUM=<test Chromium> node checks/list-recovery-browser.mjs NEW_RUN_DIR
// What the list does when the canvas stops updating, and when a card changed elsewhere. Both cases run; either failing exits 1.
const [runDir] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/list-recovery-browser.mjs NEW_RUN_DIR')
const { model, origin, stored, stateOf, waitingIds, start, stop, check, until } = await listService(runDir)
const print = ids => console.log(`STORED: ${ids.map(id => `${id}=${stored()[id].state}@r${stored()[id].revision ?? 0}`).join(' ')}`)

async function openList(browser) {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(20000)
  const canvas = { held: false, queue: [] }
  await tab.routeWebSocket(/\/connect\//, client => {
    const server = client.connectToServer()
    server.onMessage(message => canvas.held ? canvas.queue.push(() => client.send(message)) : client.send(message))
  })
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  await tab.getByTestId('product-map.view-list').click()
  return { tab, canvas, row: id => tab.locator(`.bp-row[data-card="${id}"]`), note: tab.getByTestId('blueprint-list.note') }
}

async function undoWithCanvasHeld(browser) {
  const { tab, canvas, row, note } = await openList(browser)
  const ids = waitingIds().slice(0, 3)
  const before = ids.map(stateOf)
  const undoButtons = []
  let undoing = false
  await tab.route(/\/product-map-api\/publish$/, async route => {
    if (!undoing && route.request().postDataJSON().card === ids[1]) canvas.held = true
    await route.continue()
  })
  await tab.route(/\/product-map-api\/save$/, async route => {
    if (undoing) undoButtons.push(await tab.getByTestId('blueprint-list.undo').count())
    await route.continue()
  })
  for (const id of ids) await row(id).getByTestId('blueprint-list.pick').check()
  await tab.getByTestId('blueprint-list.confirm-picked').click()
  await tab.getByTestId('blueprint-list.undo').waitFor()
  // Longer than the list waits for the canvas.
  await pause(5000)
  const confirmed = { outcome: await note.getAttribute('data-outcome'), screen: await note.getAttribute('data-screen') }
  undoing = true
  await tab.getByTestId('blueprint-list.undo').click()
  await tab.locator('[data-outcome="undone"], [data-outcome="undo-stopped"]').waitFor()
  print(ids)
  check('Undo with the canvas held restores every card', JSON.stringify(ids.map(stateOf)) === JSON.stringify(before), `${ids.map(stateOf)} vs ${before}`)
  check('Undo stays on screen for each write of the undo', undoButtons.length === 3 && undoButtons.every(n => n === 1), JSON.stringify(undoButtons))
  check('a canvas that is behind is not reported as a failed publish', confirmed.outcome === 'confirmed' && confirmed.screen === 'behind', JSON.stringify(confirmed))
  check('the result counts all three restored', await note.getAttribute('data-outcome') === 'undone' && await note.getAttribute('data-n') === '3')
  const rows = () => Promise.all(ids.map(async id => await row(id).count() ? row(id).getAttribute('data-status') : 'absent'))
  check('the rows show the restored cards while the canvas is still held', canvas.held && JSON.stringify(await rows()) === '["waiting","waiting","waiting"]', JSON.stringify(await rows()))
  await until('the result says the screen is behind', async () => await note.getAttribute('data-screen') === 'behind', 6000)
  canvas.held = false
  for (const send of canvas.queue.splice(0)) send()
  await pause(1000)
  check('the rows stay restored once the canvas catches up', JSON.stringify(await rows()) === '["waiting","waiting","waiting"]', JSON.stringify(await rows()))
  await tab.close()
}

async function singleRowConflict(browser) {
  const { tab, row, note } = await openList(browser)
  const id = waitingIds()[0]
  await tab.route(/\/product-map-api\/save$/, async route => {
    const body = route.request().postDataJSON()
    const competing = await tab.request.post(route.request().url(), { data: { ...body, state: 'in-progress' } })
    await tab.request.post(origin + '/product-map-api/publish', { data: await competing.json() })
    await route.continue()
  })
  // Record the conflict note's text the first time it appears, before the reload.
  await tab.evaluate(() => new MutationObserver((_, observer) => {
    const conflict = document.querySelector('[data-outcome="conflict"]')
    if (conflict) { window.firstGuide = conflict.textContent; observer.disconnect() }
  }).observe(document.body, { subtree: true, childList: true, attributes: true }))
  await row(id).getByTestId('blueprint-list.confirm').click()
  await tab.waitForFunction(() => window.firstGuide)
  const guide = await tab.evaluate(() => window.firstGuide)
  await tab.unroute(/\/product-map-api\/save$/)
  await tab.reload()
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  await tab.getByTestId('product-map.view-list').click()
  await tab.locator('.bp-row').first().waitFor()
  const waitingRows = await row(id).count()
  await tab.getByTestId('blueprint-list.view-all').click()
  const status = await row(id).locator('.bp-status').textContent()
  const view = await tab.getByTestId('blueprint-list.view-all').locator('b').textContent()
  print([id])
  console.log(`GUIDANCE: ${guide}`)
  check('the changed card has left the waiting view', waitingRows === 0 && stateOf(id) === 'in-progress')
  // Both names are read from the list after the reload, so the guidance must lead to what the person then sees.
  check('the conflict names the status the row shows and the view that holds it', guide.includes(status) && guide.includes(view), `${status}, ${view}`)
  await tab.close()
}

// While card 1's publish is held, another writer moves card 2 from waiting to in-progress at its stored revision.
// Undo must restore the state that revision had, not the state the batch saw when it started.
async function undoAfterCompetingEdit(browser) {
  const { tab, row, note } = await openList(browser)
  const [first, second] = waitingIds().slice(0, 2)
  const before = [first, second].map(stateOf)
  const board = model.placements.find(item => item.card === second).board
  let competed = false
  await tab.route('**/product-map-api/publish', async route => {
    if (route.request().postDataJSON().card !== first || competed) return route.continue()
    competed = true
    try {
      const current = stored()[second]
      const save = await tab.request.post(origin + '/product-map-api/save', { data: {
        id: shapeId(placementId(board, second)), card: second, board, text: current.text, baseText: current.text,
        revision: current.revision ?? 0, state: 'in-progress', form: true,
      } })
      if (save.status() !== 200) throw new Error(`competing save ${save.status()} ${await save.text()}`)
      const publish = await tab.request.post(origin + '/product-map-api/publish', { data: await save.json() })
      if (publish.status() !== 200) throw new Error(`competing publish ${publish.status()} ${await publish.text()}`)
      await row(second).waitFor({ state: 'detached' })
    } finally {
      await route.continue()
    }
  })
  for (const id of [first, second]) await row(id).getByTestId('blueprint-list.pick').check()
  await tab.getByTestId('blueprint-list.confirm-picked').click()
  await note.waitFor()
  await note.getByTestId('blueprint-list.undo').click()
  await tab.locator('[data-outcome="undone"], [data-outcome="undo-stopped"]').waitFor()
  print([first, second])
  check('undo after a competing edit restores the state the replaced revision had', stateOf(second) === 'in-progress', `${stateOf(second)} vs in-progress (before the batch: ${before[1]})`)
  check('undo restores the first card to its state before the batch', stateOf(first) === before[0], `${stateOf(first)} vs ${before[0]}`)
  await tab.close()
}

const failed = []
try {
  const browser = await start()
  for (const [name, run] of [['undo with the canvas held', undoWithCanvasHeld], ['single-row conflict', singleRowConflict], ['undo after a competing edit', undoAfterCompetingEdit]]) {
    console.log(`CASE ${name}`)
    try { await run(browser) } catch (error) { failed.push(name); console.log(`CASE FAILED ${name}: ${error.message.split('\n')[0]}`) }
    for (const context of browser.contexts()) await context.close()
  }
} finally {
  await stop()
}
if (failed.length) process.exitCode = 1
else console.log('ALL PASS')
