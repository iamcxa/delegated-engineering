import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { prerequisites } from '../lib/tech-tree.mjs'
import { cardChips } from '../lib/tech-tree.mjs'
import { listService } from './list-service.mjs'

// Usage: HOME=<temp dir> PRODUCT_MAP_CHROMIUM=<test Chromium> node checks/list-browser.mjs NEW_RUN_DIR
// Opens the Blueprint list on a generated 335-card map in NEW_RUN_DIR; nothing outside it is written.
const [runDir] = process.argv.slice(2)
if (!runDir) throw new Error('Usage: node checks/list-browser.mjs NEW_RUN_DIR')
const { model, origin, api, stored, stateOf, parents, bottom, waitingIds, start, stop, check, until } = await listService(runDir)
const startWaiting = waitingIds()
assert(model.cards.length === 335 && model.dependencies.length >= 100 && startWaiting.length >= 40)

// An oracle for the chain, written from the rules alone and not from tech-tree.mjs: a card's blockers are its own
// dependencies plus those of every card above it, except a blocker that waits on the card itself. A bottom-level card
// is done when its stored state is person-observed. The chain is every bottom-level card reached through children and blockers.
const childrenOf = id => model.placements.filter(p => p.board === id).map(p => p.card)
const parentsOf = id => model.placements.filter(p => p.card === id).map(p => p.board)
const ownOf = id => model.dependencies.filter(d => d.blocked === id).map(d => d.blocker)
const reach = (start, next) => {
  const seen = new Set(start)
  const queue = [...start]
  for (let i = 0; i < queue.length; i++) for (const n of next(queue[i])) if (!seen.has(n)) { seen.add(n); queue.push(n) }
  return seen
}
const waitsOn = b => reach([...ownOf(b), ...childrenOf(b)], x => [...ownOf(x), ...childrenOf(x)])
const effectiveOf = id => {
  const above = [...reach(parentsOf(id), parentsOf)]
  return [...new Set([...ownOf(id), ...above.flatMap(ownOf).filter(b => b !== id && !waitsOn(b).has(id))])]
}
const doneNow = id => childrenOf(id).length ? childrenOf(id).every(doneNow) : stateOf(id) === 'person-observed'
const oracleWaiting = target => [...new Set(model.dependencies.filter(d => d.blocker === target).map(d => d.blocked))].sort()
function oracle(target) {
  const own = ownOf(target)
  const chain = [...reach([target], x => [...childrenOf(x), ...effectiveOf(x)])].filter(id => id !== target && !childrenOf(id).length).sort()
  const effective = effectiveOf(target)
  return {
    chain,
    notDone: chain.filter(id => !doneNow(id)),
    direct: own.filter(id => id !== target && !doneNow(id)).sort(),
    inherited: effective.filter(id => !own.includes(id) && !doneNow(id)).sort(),
  }
}

const print = (label, ids) => console.log(`STORED ${label}: ${ids.map(id => `${id}=${stored()[id].state}@r${stored()[id].revision ?? 0}`).join(' ')}`)

// The waiting view with the detail panel open at one window width: each visible confirm button is the element under its
// centre, the parent column is shown in the header and every row, and the header and rows end left of the panel.
async function layoutWithDetail(browser, width) {
  const tab = await browser.newPage({ viewport: { width, height: 900 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(20000)
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  await tab.getByTestId('product-map.view-list').click()
  await tab.getByTestId('blueprint-list.view-waiting').click()
  await tab.locator('.bp-row').first().click()
  await tab.getByTestId('blueprint-list.detail').waitFor()
  const layout = await tab.evaluate(() => {
    const panel = document.querySelector('[data-testid="blueprint-list.detail"]').getBoundingClientRect()
    const viewport = document.querySelector('.bp-rows').getBoundingClientRect()
    const head = document.querySelector('.bp-head')
    const rows = [...document.querySelectorAll('.bp-rows .bp-row')]
    const blocked = []
    for (const row of rows) {
      const button = row.querySelector('.bp-confirm')
      if (!button) continue
      const box = button.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      if (y < viewport.top || y > viewport.bottom) continue
      const hit = document.elementFromPoint(x, y)
      if (!hit || !(hit === button || button.contains(hit))) blocked.push(row.dataset.card)
    }
    const parentShown = Boolean(head.querySelector('.bp-col-parent')) && rows.every(row => {
      const cell = row.querySelector('.bp-col-parent')
      return Boolean(cell) && getComputedStyle(cell).display !== 'none' && cell.getBoundingClientRect().width > 0
    })
    const beyond = [head, ...rows].filter(el => el.getBoundingClientRect().right > panel.left).map(el => el.dataset.card ?? 'header')
    return { rows: rows.length, blocked, parentShown, beyond, panelLeft: panel.left }
  })
  check(`at ${width} px with the detail panel open, each visible confirm button is the element under its centre`, layout.rows > 0 && layout.blocked.length === 0, layout.blocked.join(' '))
  check(`at ${width} px the parent column is shown in the header and every row`, layout.parentShown)
  check(`at ${width} px the header and every row end left of the detail panel`, layout.beyond.length === 0, `panel at ${layout.panelLeft}; beyond: ${layout.beyond.slice(0, 3).join(' ')}`)
  await tab.close()
}

try {
  const browser = await start()
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' })
  tab.setDefaultTimeout(20000)
  const errors = []
  const cardOf = request => { try { return request.postDataJSON()?.card } catch { return undefined } }
  tab.on('pageerror', error => errors.push({ text: error.message }))
  tab.on('console', message => { if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push({ text: message.text(), url: message.location().url }) })
  tab.on('response', response => {
    const path = new URL(response.url()).pathname
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) errors.push({ text: `${response.status()} ${path}`, status: response.status(), path, card: cardOf(response.request()) })
  })
  await tab.goto(origin)
  await tab.waitForFunction(() => window.editor?.getCurrentPageShapeIds().size > 0)
  await pause(1500)

  const timeOpen = (testid, rowsSelector, want) => tab.evaluate(async ({ testid, rowsSelector, want }) => {
    const button = document.querySelector(`[data-testid="${testid}"]`)
    const t0 = performance.now()
    button.click()
    await new Promise(done => { const look = () => document.querySelectorAll(rowsSelector).length >= want ? done() : requestAnimationFrame(look); look() })
    return Math.round(performance.now() - t0)
  }, { testid, rowsSelector, want })
  const sideList = []
  for (let n = 0; n < 3; n++) {
    sideList.push(await timeOpen('product-map.outline', '.product-map-outline:not([hidden]) .product-map-outline-row', 1))
    await tab.getByTestId('product-map.outline').click()
    await pause(500)
  }
  const listRows = []
  for (let n = 0; n < 3; n++) {
    await tab.getByTestId('product-map.view-list').click()
    await tab.getByTestId('blueprint-list').waitFor()
    await tab.getByTestId('blueprint-list.view-all').click()
    await until('335 rows', async () => await tab.locator('.bp-row').count() === 335)
    await tab.getByTestId('product-map.view-board').click()
    await tab.getByTestId('blueprint-list').waitFor({ state: 'detached' })
    await pause(300)
    listRows.push(await timeOpen('product-map.view-list', '.bp-row', 1))
    await tab.getByTestId('blueprint-list.view-waiting').click()
    const all = await timeOpen('blueprint-list.view-all', '.bp-row', 335)
    listRows[listRows.length - 1] = { open: listRows[listRows.length - 1], all335: all }
    await tab.getByTestId('product-map.view-board').click()
    await pause(300)
  }
  const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
  console.log(`TIMING side list opened (ms, 3 runs): ${sideList.join(', ')}; median ${median(sideList)}`)
  console.log(`TIMING list: first rows after click (ms): ${listRows.map(r => r.open).join(', ')}; median ${median(listRows.map(r => r.open))}`)
  console.log(`TIMING list: all 335 rows drawn after clicking 全部卡片 (ms): ${listRows.map(r => r.all335).join(', ')}; median ${median(listRows.map(r => r.all335))}`)

  await tab.getByTestId('product-map.view-list').click()
  await tab.getByTestId('blueprint-list').waitFor()
  const row = id => tab.locator(`.bp-row[data-card="${id}"]`)
  const counts = async () => Object.fromEntries(await Promise.all(['waiting', 'ready', 'all'].map(async key => [key, +(await tab.getByTestId(`blueprint-list.view-${key}`).locator('i').textContent())])))
  const c0 = await counts()
  check('等你確認 counts the bottom-level cards in agent-observed or waiting', c0.waiting === startWaiting.length, `${c0.waiting}`)
  check('全部卡片 counts every card', c0.all === 335)
  const chips = cardChips(model)
  check('可直接做 counts the cards the library marks startable', c0.ready === bottom.filter(card => chips[card.id].startable).length, `${c0.ready}`)
  check('the 等你確認 view draws one row per waiting card', await tab.locator('.bp-row').count() === startWaiting.length)

  const one = startWaiting[0]
  const before1 = stateOf(one)
  await row(one).getByTestId('blueprint-list.confirm').click()
  await until('one confirmed', () => stateOf(one) === 'person-observed')
  print('after confirming one', [one])
  check('confirming one row stores person-observed', stateOf(one) === 'person-observed' && before1 !== 'person-observed')
  await tab.getByTestId('blueprint-list.note').waitFor()
  await tab.getByTestId('blueprint-list.note').waitFor({ state: 'detached', timeout: 12000 })

  const three = waitingIds().slice(0, 3)
  const earlier = three.map(id => stateOf(id))
  for (const id of three) await row(id).getByTestId('blueprint-list.pick').check()
  // Hold each publish of the batch: the save of that card has persisted, its write has not finished. The tally must then
  // read the writes already finished (k - 1 of 3), and the file must hold k confirmed cards of the three.
  const progressTally = () => tab.getByTestId('blueprint-list.progress').evaluate(el => [+el.dataset.n, +el.dataset.m]).catch(() => null)
  const holds = []
  let watching = true
  await tab.route(/\/product-map-api\/publish$/, async route => {
    if (watching) {
      const k = holds.length + 1
      await pause(400)
      const rows = await Promise.all(three.slice(0, k - 1).map(async id => await row(id).count() ? row(id).getAttribute('data-status') : 'absent'))
      holds.push({ k, rows, tally: await progressTally(), confirmed: three.filter(id => stateOf(id) === 'person-observed').length })
    }
    await route.continue()
  })
  await tab.getByTestId('blueprint-list.confirm-picked').click()
  await until('three confirmed', () => three.every(id => stateOf(id) === 'person-observed'))
  await tab.getByTestId('blueprint-list.note').waitFor()
  watching = false
  await tab.unroute(/\/product-map-api\/publish$/)
  const wantTallies = [[0, 3], [1, 3], [2, 3]]
  check('the tally reads the finished writes at each publish (0, 1, 2 of 3)', JSON.stringify(holds.map(h => h.tally)) === JSON.stringify(wantTallies), JSON.stringify(holds.map(h => h.tally)))
  check('each hold has persisted one more card than it has finished', holds.every(h => h.confirmed === h.k), JSON.stringify(holds.map(h => [h.k, h.confirmed])))
  check('during the run each finished card stays in its row, shown done', holds.every(h => h.rows.every(status => status === 'done')), JSON.stringify(holds.map(h => h.rows)))
  print('after confirming three', three)
  check('confirming three selected stores person-observed for each', three.every(id => stateOf(id) === 'person-observed'))
  await tab.getByTestId('blueprint-list.undo').waitFor()
  await tab.getByTestId('blueprint-list.undo').click()
  await until('undone', () => three.every((id, i) => stateOf(id) === earlier[i]))
  print('after undo', [...three, one])
  check('undo writes the earlier state back for the three', three.every((id, i) => stateOf(id) === earlier[i]))
  check('undo leaves the card confirmed before it alone', stateOf(one) === 'person-observed')
  await tab.getByTestId('blueprint-list.note').waitFor({ state: 'detached', timeout: 12000 })

  const pick = model.cards.map(card => card.id).filter(id => parents.has(id)).map(id => ({ id, ranked: prerequisites(model, [id]).ranked.map(e => e.card) }))
    .find(({ ranked }) => ranked.some(id => ['agent-observed', 'waiting'].includes(stateOf(id))))
  const waitingBlocker = pick.ranked.find(id => ['agent-observed', 'waiting'].includes(stateOf(id)))
  await tab.getByTestId('product-map.view-tree').click()
  await tab.locator('.tt-stage').waitFor()
  await pause(600)
  await tab.locator(`.tt-node[data-id="${pick.id}"]`).click()
  await tab.getByTestId('product-map.detail-path').click()
  await tab.getByTestId('tech-tree.path-panel').waitFor()
  await tab.locator(`[data-rank="${waitingBlocker}"]`).click()
  await tab.getByTestId('product-map.detail-confirm').click()
  await until('confirmed from the panel', () => stateOf(waitingBlocker) === 'person-observed')
  print('after confirming from the detail panel over 全圖', [waitingBlocker])
  check('the detail panel\'s 確認完成 stores person-observed', stateOf(waitingBlocker) === 'person-observed')
  await tab.locator('.product-map-feedback.map-toast.saved').waitFor({ timeout: 10000 })
  await tab.getByTestId('tech-tree.back-to-path').click()
  await tab.getByTestId('tech-tree.path-panel').waitFor()
  check('the 前置路徑 stays open on its target', await tab.locator(`[data-target="${pick.id}"]`).count() === 1)
  await tab.locator(`[data-done="${waitingBlocker}"]`).waitFor()
  check('the confirmed card moved to the done part of the path', await tab.locator(`[data-done="${waitingBlocker}"]`).count() === 1)

  await tab.getByTestId('product-map.view-list').click()
  await tab.getByTestId('blueprint-list.view-waiting').click()
  check('the board save toast is still visible when the list batch starts', await tab.locator('.product-map-feedback.map-toast.saved').count() === 1)
  const partial = waitingIds().filter(id => !three.includes(id) && id !== one).slice(0, 3)
  const partialBefore = partial.map(stateOf)
  const saveRoute = /\/product-map-api\/save$/
  const conflicts = []
  await tab.route(saveRoute, async route => {
    const body = route.request().postDataJSON()
    if (body.card === partial[1]) {
      const competing = await tab.request.post(route.request().url(), { data: { ...body, state: 'in-progress' } })
      const published = await tab.request.post(origin + '/product-map-api/publish', { data: await competing.json() })
      conflicts.push([competing.status(), published.status()])
    }
    await route.continue()
  })
  const windowStart = errors.length
  for (const id of partial) await row(id).getByTestId('blueprint-list.pick').check()
  await tab.getByTestId('blueprint-list.confirm-picked').click()
  await tab.locator('[data-testid="blueprint-list.note"][data-kind="error"]').waitFor()
  await tab.unroute(saveRoute)
  check('the competing revision landed before the batch wrote its card', JSON.stringify(conflicts) === JSON.stringify([[200, 200]]), JSON.stringify(conflicts))
  print('after a 409 on card 2 of 3', partial)
  check('the batch stored the card before the changed one and stopped there', partial.map(stateOf).join() === ['person-observed', 'in-progress', partialBefore[2]].join())
  const note = tab.getByTestId('blueprint-list.note')
  check('the note is a conflict on card 2 of 3, with 1 done', await note.getAttribute('data-outcome') === 'conflict' && await note.getAttribute('data-card') === partial[1] && await note.getAttribute('data-n') === '1' && await note.getAttribute('data-m') === '3')
  check('the 409 note offers Undo', await tab.getByTestId('blueprint-list.undo').count() === 1)
  check('the 409 note contains exactly one button, Undo', await note.locator('button').count() === 1 && await note.getByTestId('blueprint-list.undo').count() === 1)
  check('the partial result lists only the unattempted card id', await note.getAttribute('data-untried-ids') === partial[2], await note.getAttribute('data-untried-ids'))
  check('only the card after the refused one stays ticked', JSON.stringify(await Promise.all(partial.map(async id => await row(id).getByTestId('blueprint-list.pick').count() ? row(id).getByTestId('blueprint-list.pick').isChecked() : false))) === '[false,false,true]')
  check('the list result is the only result on screen', await tab.locator('.product-map-feedback.map-toast:visible').count() === 0)
  const isResponse = e => e.status === 409 && e.path === '/product-map-api/save' && e.card === partial[1]
  await until('the deliberate 409 is logged', () => errors.slice(windowStart).some(isResponse), 5000)
  const windowEnd = errors.length
  check('the deliberate 409 is logged exactly once as a response', errors.slice(windowStart, windowEnd).filter(isResponse).length === 1)
  if (process.env.LIST_SHOT_DIR) await tab.screenshot({ path: resolve(process.env.LIST_SHOT_DIR, '409-batch-result.png') })
  await tab.getByTestId('blueprint-list.undo').click()
  await until('409 undo restores the card before it', () => stateOf(partial[0]) === partialBefore[0])
  check('undo writes back only the card the batch wrote', partial.map(stateOf).join() === [partialBefore[0], 'in-progress', partialBefore[2]].join())
  await tab.getByTestId('blueprint-list.note').waitFor({ state: 'detached', timeout: 12000 })

  // The two status pills: 完成 is a green fill with dark-green text; 尚未開始 stays grey. Text contrast by WCAG 2.x.
  await tab.getByTestId('blueprint-list.view-all').click()
  const contrast = () => tab.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const rgb = css => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)] }
    const lum = ([r, g, b]) => [r, g, b].map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
    const pill = status => {
      const el = document.querySelector(`.bp-row[data-status="${status}"] .bp-status`)
      if (!el) return null
      const style = getComputedStyle(el)
      const ink = rgb(style.color), bg = rgb(style.backgroundColor)
      const [hi, lo] = [lum(ink), lum(bg)].sort((a, b) => b - a)
      return { status, text: el.textContent, ink: `rgb(${ink})`, bg: `rgb(${bg})`, ratio: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100 }
    }
    return { done: pill('done'), notStarted: pill('not-started') }
  })
  await tab.getByTestId('blueprint-list.view-all').click()
  await until('a 完成 row and a 尚未開始 row are drawn', async () => await tab.locator('.bp-row[data-status="done"]').count() > 0 && await tab.locator('.bp-row[data-status="not-started"]').count() > 0)
  const light = await contrast()
  await tab.emulateMedia({ colorScheme: 'dark' })
  await pause(300)
  const dark = await contrast()
  await tab.emulateMedia({ colorScheme: 'light' })
  console.log(`CONTRAST light: ${JSON.stringify(light)}`)
  console.log(`CONTRAST dark: ${JSON.stringify(dark)}`)
  check('完成 text on its pill is at least 4.5:1 (light)', light.done.ratio >= 4.5, `${light.done.ratio}:1`)
  check('完成 text on its pill is at least 4.5:1 (dark)', dark.done.ratio >= 4.5, `${dark.done.ratio}:1`)
  check('完成 and 尚未開始 have visibly different pill colours', light.done.bg !== light.notStarted.bg && light.done.ink !== light.notStarted.ink)
  if (process.env.LIST_SHOT_DIR) await tab.screenshot({ path: resolve(process.env.LIST_SHOT_DIR, 'rows-done-and-not-started.png') })

  const tone = status => tab.locator(`.bp-row[data-status="${status}"] .bp-status`).first().evaluate(el => getComputedStyle(el).backgroundColor)
  const tones = await Promise.all(['not-started', 'in-progress', 'waiting', 'done'].map(tone))
  check('the four statuses have four different pill colours', new Set(tones).size === 4, tones.join(' '))

  // The target: a bottom-level card whose chain has both a direct and an inherited open blocker, so both counts are tested.
  const leaves = model.cards.map(card => card.id).filter(id => !parents.has(id))
  const pickTarget = leaves.find(id => { const w = oracle(id); return w.chain.length >= 3 && w.direct.length && w.inherited.length }) ?? leaves.find(id => oracle(id).chain.length >= 3)
  const target = pickTarget
  const wanted = oracle(target)
  await tab.getByTestId('blueprint-list.view-all').click()
  await row(target).click()
  const shownChain = await tab.getByTestId('blueprint-list.chain').locator('li').evaluateAll(list => list.map(li => li.dataset.card))
  check('the detail panel lists exactly the chain the rules give (oracle)', JSON.stringify([...shownChain].sort()) === JSON.stringify(wanted.chain), `${wanted.chain.length} cards`)
  const lib = prerequisites(model, [target])
  check("the same set 全圖's 前置路徑 ranks (library)", JSON.stringify([...lib.ranked, ...lib.done].map(e => e.card).sort()) === JSON.stringify([...shownChain].sort()))
  const sum = await tab.getByTestId('blueprint-list.chain-sum').textContent()
  console.log(`CHAIN SUMMARY ${target}: ${sum}`)
  const figures = await tab.getByTestId('blueprint-list.chain-sum').evaluate(el => ({ direct: +el.dataset.direct, inherited: +el.dataset.inherited, chain: +el.dataset.chain, notDone: +el.dataset.notDone }))
  const want = { direct: wanted.direct.length, inherited: wanted.inherited.length, chain: wanted.chain.length, notDone: wanted.notDone.length }
  check('the panel states the direct, inherited, chain and not-done counts the rules give', JSON.stringify(figures) === JSON.stringify(want), `${JSON.stringify(figures)} vs ${JSON.stringify(want)}`)
  const waitingShown = await tab.getByTestId('blueprint-list.waiting-on').locator('li[data-card]').evaluateAll(list => list.map(li => li.dataset.card))
  check('cards waiting on the target are listed in their own section', JSON.stringify(waitingShown.sort()) === JSON.stringify(oracleWaiting(target)), JSON.stringify(waitingShown))

  const tints = await tab.getByTestId('blueprint-list.chain-sum').evaluate(el => [...el.querySelectorAll('b')].map(b => [+b.textContent, getComputedStyle(b).color !== getComputedStyle(el).color]))
  check('only the counts that are not zero are tinted', tints.length === 3 && tints.every(([n, tinted]) => tinted === n > 0), JSON.stringify(tints))

  const upper = model.cards.map(card => card.id).find(id => {
    if (!parents.has(id)) return false
    const { ranked } = prerequisites(model, [id])
    return ranked.length > model.dependencies.filter(d => d.blocked === id).length + 1
  })
  await row(upper).click()
  const detailRows = tab.locator('.bp-list[data-has-detail] .bp-row')
  const parentCells = tab.locator('.bp-list[data-has-detail] .bp-row .bp-col-parent')
  const rowCount = await detailRows.count()
  check('the parent column stays visible in every row while the detail panel is open', rowCount > 0 && await parentCells.count() === rowCount && (await parentCells.evaluateAll(cells => cells.every(cell => cell.getBoundingClientRect().width > 0))) && await tab.locator('.bp-list[data-has-detail] .bp-head .bp-col-parent').isVisible(), `${rowCount} rows`)
  check('the list fits next to the detail panel at 1440 × 900', await tab.evaluate(() => ['.bp-head', '.bp-rows'].every(sel => { const el = document.querySelector(`.bp-list ${sel}`); return el.scrollWidth <= el.clientWidth })))
  await layoutWithDetail(browser, 1280)
  await layoutWithDetail(browser, 1440)
  check('an upper card says where the rest of its chain comes from', await tab.getByTestId('blueprint-list.chain-below').count() === 1, upper)
  const upperTints = await tab.getByTestId('blueprint-list.chain-sum').evaluate(el => [...el.querySelectorAll('b')].map(b => [+b.textContent, getComputedStyle(b).color !== getComputedStyle(el).color]))
  check('a zero count is not tinted', upperTints.some(([n]) => n === 0) && upperTints.every(([n, tinted]) => tinted === n > 0), JSON.stringify(upperTints))
  if (process.env.LIST_SHOT_DIR) await tab.screenshot({ path: resolve(process.env.LIST_SHOT_DIR, 'upper-card-chain.png') })
  const noChain = async state => {
    const id = leaves.find(leaf => stateOf(leaf) === state && !prerequisites(model, [leaf]).ranked.length && !prerequisites(model, [leaf]).done.length)
    await row(id).click()
    return { status: await tab.getByTestId('blueprint-list.no-chain').getAttribute('data-status') }
  }
  const [doneLine, openLine] = [await noChain('person-observed'), await noChain('agent-observed')]
  check('the no-chain note is for a done card only when the card is done', doneLine.status === 'done' && openLine.status !== 'done', `${doneLine.status} / ${openLine.status}`)

  // The undo note of the 409 block appears only after its rows settle, so wait for it to go before watching for the next result.
  await tab.getByTestId('blueprint-list.note').waitFor({ state: 'detached', timeout: 12000 })
  await tab.getByTestId('blueprint-list.view-waiting').click()
  const firstThree = waitingIds().slice(0, 3)
  for (const id of firstThree) await row(id).getByTestId('blueprint-list.pick').check()
  await tab.evaluate(ids => {
    const snapshots = window.snapshots = []
    const status = () => ids.map(id => document.querySelector(`.bp-row[data-card="${id}"]`)?.dataset.status)
    const monitor = new MutationObserver(() => {
      if (!document.querySelector('[data-testid="blueprint-list.note"][data-outcome="confirmed"]')) return
      const next = status()
      if (JSON.stringify(snapshots.at(-1)?.status) !== JSON.stringify(next)) snapshots.push({ status: next })
    })
    monitor.observe(document.body, { subtree: true, childList: true, attributes: true })
  }, firstThree)
  await tab.getByTestId('blueprint-list.confirm-picked').click()
  await tab.locator('[data-testid="blueprint-list.note"][data-outcome="confirmed"]').waitFor()
  await until('the three cards stored person-observed', () => firstThree.every(id => stateOf(id) === 'person-observed'))
  await pause(1000)
  const seen = await tab.evaluate(() => window.snapshots)
  check('the result shows only once all three rows read done', seen.length > 0 && JSON.stringify(seen[0].status) === JSON.stringify(['done', 'done', 'done']), JSON.stringify(seen))
  await tab.getByTestId('blueprint-list.note').waitFor({ state: 'detached', timeout: 12000 })

  const windowErrors = errors.slice(windowStart, windowEnd)
  const save409 = windowErrors.filter(isResponse)
  const saveConsole = windowErrors.filter(e => e.status === undefined && e.url?.endsWith('/product-map-api/save'))
  const deliberate = new Set([...save409, ...saveConsole.slice(0, save409.length)])
  const unexpected = errors.filter(e => !deliberate.has(e))
  check('no page error, console error or failed request except the deliberate 409', unexpected.length === 0, unexpected.slice(0, 3).map(e => e.text).join(' | '))
  console.log('ALL PASS')
} finally {
  await stop()
}
