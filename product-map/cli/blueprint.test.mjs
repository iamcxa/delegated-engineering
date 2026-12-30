import assert from 'node:assert/strict'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { mapLockPath, withMapLock } from '../lib/product-map-file.mjs'
import { changeQuestions, questionsFile, readQuestions } from '../lib/questions.mjs'
import { pageId, pageLimit, seenOf } from '../lib/product-map.mjs'
import { connector, connectorBindings } from '../lib/records.mjs'
import { cardChips } from '../lib/tech-tree.mjs'

const script = fileURLToPath(new URL('./blueprint.mjs', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'blueprint-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

const model = {
  title: 'Fixture map',
  cards: [
    { id: 'o1', text: 'Outcome one', state: null },
    { id: 'o2', text: 'Outcome two', state: null },
    { id: 'b1', text: 'Bet A', state: null },
    { id: 'b2', text: 'Bet B', state: null },
    { id: 's3', text: 'Slice shared', state: null },
    { id: 's2', text: 'Slice second', state: null },
    { id: 's1', text: 'Slice first', state: 'done' },
    { id: 'lost', text: 'Nobody holds this', state: null },
    { id: 'u0', text: 'Orphan root', state: null },
    { id: 'u2', text: 'Orphan later', state: null },
    { id: 'u1', text: 'Orphan earlier', state: null },
  ],
  placements: [
    { board: 'star', card: 'o1', rank: 1 },
    { board: 'star', card: 'o2', rank: 2 },
    { board: 'o1', card: 'b1', rank: 1 },
    { board: 'b1', card: 's2', rank: 2 },
    { board: 'b1', card: 's1', rank: 1 },
    { board: 'b1', card: 's3', rank: 3 },
    { board: 'u0', card: 'u2', rank: 2 },
    { board: 'u0', card: 'u1', rank: 1 },
    { board: 'o2', card: 'b2', rank: 1 },
    { board: 'b2', card: 's3', rank: 1 },
  ],
}
const file = join(dir, 'map.json')
writeFileSync(file, JSON.stringify(model, null, 2))

const fingerprint = () => createHash('sha256').update(readFileSync(file)).digest('hex') + statSync(file).mtimeMs

function starmap(...args) {
  return parsed(spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' }))
}
const parsed = (result) => ({ code: result.status, out: JSON.parse(result.stdout), stderr: result.stderr })
const startRun = (...args) => new Promise((done) => {
  const child = spawn(process.execPath, [script, ...args])
  let stdout = ''
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.on('close', (status) => done(parsed({ status, stdout, stderr: '' })))
})
const withMap = (...args) => starmap('--map', file, ...args)

test('help names every command and its next command runs', () => {
  const help = starmap('--help')
  assert.equal(help.code, 0)
  assert.deepEqual(help.out.commands.map(({ name }) => name), ['start', 'stop', 'init', 'levels', 'cards', 'show', 'depend', 'undepend', 'view', 'focus', 'path', 'selected', 'answer', 'find', 'walk', 'add', 'edit', 'remove', 'ideas', 'idea', 'trade', 'export', 'import', 'card use', 'card unbind', 'card show', 'card step', 'card ask'])
  assert.ok(help.out.commands.every(({ returns }) => returns.length > 20))
  const detail = starmap('show', '--help')
  assert.match(detail.out.usage, /show --card CARD_ID/)
  assert.equal(detail.out.next, `node ${script} --map MAP_FILE levels`)
})

test('a bet or a piece just added points to the walk, a goal does not, and the walk lists what is on the map', async () => {
  const map = join(dir, 'walk.json')
  const service = `http://127.0.0.1:${await freePort()}`
  const own = (...args) => starmap('--map', map, '--service', service, ...args).out
  own('init', '--title', 'Library')
  const goal = own('add', '--parent', 'star', '--text', 'Readers borrow books', '--key', 'g', '--apply')
  assert.equal(goal.applied, true)
  assert.equal(goal.before_the_owner_sees_it, undefined)
  const bet = own('add', '--parent', goal.card.id, '--text', 'One branch lends', '--key', 'b', '--apply')
  const piece = own('add', '--parent', bet.card.id, '--text', 'A reader gets a card', '--key', 'p', '--apply')
  const pointer = own('walk').next.replace(/levels$/, 'walk')
  for (const added of [bet, piece]) assert.equal(added.before_the_owner_sees_it, pointer)
  assert.ok(starmap('walk').out.walk.length > 200)
  assert.equal(starmap('walk').out.on_the_map, undefined)
  assert.deepEqual(own('walk').on_the_map, [{ bet: 'One branch lends', pieces: ['A reader gets a card'] }])
  own('add', '--parent', piece.card.id, '--text', 'The card is printed', '--key', 's', '--apply')
  own('add', '--parent', goal.card.id, '--text', 'Every branch lends', '--key', 'c', '--apply')
  assert.deepEqual(own('walk').on_the_map, [
    { bet: 'One branch lends', pieces: [{ piece: 'A reader gets a card', parts: ['The card is printed'] }] },
    { bet: 'Every branch lends', pieces: [] },
  ])
})

test('BLUEPRINT_COMMAND names the command every printed command starts with', () => {
  const run = (env) => parsed(spawnSync(process.execPath, [script, '--map', file, 'levels'], { encoding: 'utf8', env: { ...process.env, ...env } }))
  assert.equal(run({ BLUEPRINT_COMMAND: 'blueprint' }).out.next, withMap('levels').out.next.replace(`node ${script}`, 'blueprint'))
  assert.equal(run({ BLUEPRINT_COMMAND: '' }).out.next, withMap('levels').out.next)
})

test('more keeps the supplied --map', () => {
  assert.equal(starmap('--map', file, '--help').out.more, `node ${script} --map ${file} levels --help`)
  assert.equal(starmap('--help').out.more, `node ${script} --map MAP_FILE levels --help`)
  assert.equal(starmap('--map', file, '--service', 'http://127.0.0.1:1', '--help').out.more, `node ${script} --map ${file} --service http://127.0.0.1:1 levels --help`)
})

test('levels counts each level and points to the first cards command', () => {
  const { code, out } = withMap('levels')
  assert.equal(code, 0)
  assert.deepEqual(out.levels, [
    { level: 'outcome', cards: 2 },
    { level: 'bet', cards: 2 },
    { level: 'slice', cards: 3 },
    { level: 'unreachable', cards: 4 },
  ])
  assert.match(out.next, /cards --level outcome$/)
})

test('cards lists a level in the board order, not the file order', () => {
  const { out } = withMap('cards', '--level', 'slice')
  assert.deepEqual(out.cards.map(({ id }) => id), ['s1', 's2', 's3'])
  assert.equal(out.cards[0].status, 'done')
  assert.deepEqual([...out.cards[2].boards].sort(), ['b1', 'b2'])
  assert.match(out.next, /show --card s1$/)
})

test('show lists the children of a card first child first, and the parents', () => {
  const { out } = withMap('show', '--card', 'b1')
  assert.deepEqual(out.children.map(({ id, order }) => [id, order]), [['s1', 1], ['s2', 2], ['s3', 3]])
  assert.deepEqual(out.parents, [{ id: 'o1', text: 'Outcome one' }])
  assert.equal(out.card.level, 'bet')
  assert.match(out.next, /show --card s1$/)
  const leaf = withMap('show', '--card', 's3').out
  assert.deepEqual(leaf.parents.map(({ id }) => id).sort(), ['b1', 'b2'])
  assert.match(leaf.next, /show --card b1$/)
})

test('find matches text and id ignoring case, and names the unreachable level', () => {
  assert.deepEqual(withMap('find', '--text', 'SLICE').out.matches.map(({ id }) => id), ['s1', 's2', 's3'])
  assert.deepEqual(withMap('find', '--text', 'LOST').out.matches.map(({ id }) => id), ['lost'])
  const lost = withMap('find', '--text', 'nobody').out
  assert.equal(lost.matches[0].level, 'unreachable')
  assert.match(withMap('find', '--text', 'zzz').out.next, /levels$/)
})

test('no command changes the file', () => {
  const before = fingerprint()
  for (const args of [['levels'], ['cards', '--level', 'outcome'], ['show', '--card', 'o1'], ['find', '--text', 'a'], ['show', '--card', 'nope']]) withMap(...args)
  assert.equal(fingerprint(), before)
})

test('a refusal is JSON with a next command and a non-zero exit', () => {
  for (const [args, pattern] of [
    [['--map', join(dir, 'missing.json'), 'levels'], /--help$/],
    [['--map', file, 'show', '--card', 'nope'], /find --text nope$/],
    [['--map', file, 'cards', '--level', 'galaxy'], /levels$/],
    [['--map', file, 'dance'], /--help$/],
    [['levels'], /levels --help$/],
    [['--map'], null],
    [['--map', file, 'cards', '--level'], null],
    [['--map', file, 'toString', '--text', 'work'], null],
  ]) {
    const result = starmap(...args)
    assert.equal(result.code, 1, args.join(' '))
    assert.equal(typeof result.out.error, 'string')
    if (pattern) assert.match(result.out.next, pattern)
    else assert.equal(result.out.next, `node ${script} --help`)
  }
})

test('unreachable cards are ordered by their rank under their own root, then by file order', () => {
  assert.deepEqual(withMap('cards', '--level', 'unreachable').out.cards.map(({ id }) => id), ['lost', 'u0', 'u1', 'u2'])
})

const link = join(dir, 'link-to-starmap.mjs')
symlinkSync(script, link)

test('run through a symlinked path it prints its answer', () => {
  const result = spawnSync(process.execPath, [link, '--map', file, 'levels'], { encoding: 'utf8' })
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).map, 'Fixture map')
})

const root = fileURLToPath(new URL('..', import.meta.url))
const svcModel = {
  title: 'Service map',
  cards: [
    { id: 'o1', text: 'Outcome one', state: null },
    { id: 'b1', text: 'Bet A', state: null },
    { id: 's1', text: 'Slice first', state: null },
    { id: 's2', text: 'Slice second', state: null },
  ],
  placements: [
    { board: 'star', card: 'o1', rank: 1 },
    { board: 'o1', card: 'b1', rank: 1 },
    { board: 'b1', card: 's1', rank: 1 },
    { board: 'b1', card: 's2', rank: 2 },
  ],
}
const freePort = () => new Promise((done) => {
  const probe = createServer()
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)) })
})
const post = async (service, action, body = {}) => {
  const response = await fetch(`${service}/product-map-api/${action}`, { method: 'POST', body: JSON.stringify(body) })
  return { ok: response.ok, body: await response.json() }
}
const services = []
function spawnService(name, mapFile, port, more) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('JOURNEY_') && key !== 'PRODUCT_MAP_FILE'))
  const child = spawn(join(root, 'node_modules/.bin/tsx'), ['server/canvas-server.ts'], {
    cwd: root,
    stdio: 'ignore',
    env: { ...env, HOME: join(dir, 'home'), PRODUCT_MAP_FILE: mapFile, JOURNEY_API_PORT: String(port), JOURNEY_ROOMS_DIR: join(dir, `${name}-rooms`), JOURNEY_ASSETS_DIR: join(dir, `${name}-assets`), JOURNEY_ORIGIN: `http://127.0.0.1:${port + 1}`, ...more },
  })
  services.push(child)
  return child
}
async function startService(name, again, model = svcModel, more = {}, mapFile = join(dir, `${name}.json`)) {
  if (!again) writeFileSync(mapFile, JSON.stringify(model, null, 2))
  const port = again?.port ?? await freePort()
  const child = spawnService(name, mapFile, port, more)
  const service = `http://127.0.0.1:${port}`
  for (let waited = 0; ; waited += 200) {
    if (child.exitCode !== null) throw new Error(`the service ${name} exited ${child.exitCode}`)
    if (waited > 40000) throw new Error(`the service ${name} did not answer`)
    try { if ((await post(service, 'identity')).ok) break } catch { await new Promise((done) => setTimeout(done, 200)) }
  }
  return { mapFile, service, port, child }
}
let main
before(async () => { main = await startService('main') })
after(() => { for (const child of services) child.kill('SIGTERM') })

const apply = (service, mapFile, ...args) => startRun('--map', mapFile, '--service', service, ...args)
const cardOf = (mapFile, id) => JSON.parse(readFileSync(mapFile, 'utf8')).cards.find((card) => card.id === id)
const bytes = (mapFile) => readFileSync(mapFile, 'utf8')

test('without --apply an add and an edit print the change and write nothing', async () => {
  const before = bytes(main.mapFile)
  const edit = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--text', 'Slice first, preview')
  assert.equal(edit.code, 0)
  assert.equal(edit.out.applied, false)
  assert.deepEqual(edit.out.change.edit, { id: 's1', from: 'Slice first', to: 'Slice first, preview', revision: 0 })
  assert.match(edit.out.next, /--revision 0 --apply$/)
  const add = await apply(main.service, main.mapFile, 'add', '--parent', 'b1', '--text', 'Preview slice', '--key', 'preview')
  assert.equal(add.out.applied, false)
  assert.match(add.out.change.add.id, /^card-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  assert.match(add.out.next, /--apply$/)
  assert.equal(bytes(main.mapFile), before)
})

test('edit with --apply needs the revision, and a stale revision is refused with the file untouched', async () => {
  const before = bytes(main.mapFile)
  const missing = await apply(main.service, main.mapFile, 'edit', '--card', 's2', '--text', 'No revision', '--apply')
  assert.equal(missing.code, 1)
  assert.match(missing.out.error, /--revision/)
  const written = await apply(main.service, main.mapFile, 'edit', '--card', 's2', '--text', 'Slice second, edited', '--revision', '0', '--apply')
  assert.equal(written.code, 0, JSON.stringify(written.out))
  assert.equal(written.out.card.revision, 1)
  assert.equal(cardOf(main.mapFile, 's2').text, 'Slice second, edited')
  const afterWrite = bytes(main.mapFile)
  assert.notEqual(afterWrite, before)
  const stale = await apply(main.service, main.mapFile, 'edit', '--card', 's2', '--text', 'Slice second, stale', '--revision', '0', '--apply')
  assert.equal(stale.code, 1)
  assert.match(stale.out.error, /updated elsewhere.*revision 1/)
  assert.match(stale.out.next, /edit --card s2 --text .*Slice second, stale/)
  assert.doesNotMatch(stale.out.next, /--apply/)
  assert.equal(bytes(main.mapFile), afterWrite)
})

test('an edit through the service leaves the other cards and the stored format alone', async () => {
  const before = JSON.parse(bytes(main.mapFile))
  const result = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--text', 'Slice first, edited', '--revision', '0', '--apply')
  assert.equal(result.code, 0, JSON.stringify(result.out))
  const after = JSON.parse(bytes(main.mapFile))
  assert.deepEqual(Object.keys(after), Object.keys(before))
  assert.equal(after.schema_version, before.schema_version)
  assert.deepEqual(after.placements, before.placements)
  assert.deepEqual(after.cards.filter(({ id }) => id !== 's1'), before.cards.filter(({ id }) => id !== 's1'))
  assert.deepEqual(after.cards.find(({ id }) => id === 's1'), { ...before.cards.find(({ id }) => id === 's1'), text: 'Slice first, edited', revision: 1 })
})

test('the same add twice leaves one card, and the same key with other text is refused', async () => {
  const count = () => JSON.parse(bytes(main.mapFile)).cards.length
  const args = ['add', '--parent', 'b1', '--text', 'Repeated slice', '--key', 'repeat-1']
  const first = await apply(main.service, main.mapFile, ...args, '--apply')
  assert.equal(first.code, 0, JSON.stringify(first.out))
  assert.equal(first.out.created, true)
  const total = count()
  const afterFirst = bytes(main.mapFile)
  const second = await apply(main.service, main.mapFile, ...args, '--apply')
  assert.equal(second.code, 0, JSON.stringify(second.out))
  assert.equal(second.out.created, false)
  assert.equal(second.out.card.id, first.out.card.id)
  assert.equal(count(), total)
  assert.equal(bytes(main.mapFile), afterFirst)
  const other = await apply(main.service, main.mapFile, 'add', '--parent', 'b1', '--text', 'Other text', '--key', 'repeat-1', '--apply')
  assert.equal(other.code, 1)
  assert.equal(count(), total)
  const placed = JSON.parse(bytes(main.mapFile)).placements.filter(({ card }) => card === first.out.card.id)
  assert.equal(placed.length, 1)
})

const STATES = ['not-started', 'in-progress', 'waiting', 'done', 'agent-observed', 'evidence-observed', 'person-observed']
const STATUS = { 'not-started': 'not-started', 'in-progress': 'in-progress', waiting: 'waiting', done: 'done', 'agent-observed': 'waiting', 'evidence-observed': 'done', 'person-observed': 'done' }

test('edit --state sets each supported state on a leaf through the running service', async () => {
  for (const state of STATES) {
    const card = (await apply(main.service, main.mapFile, 'show', '--card', 's1')).out.card
    const revision = cardOf(main.mapFile, 's1').revision ?? 0
    const preview = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--state', state)
    assert.equal(preview.code, 0, JSON.stringify(preview.out))
    assert.equal(preview.out.applied, false)
    assert.equal(preview.out.change.edit.state.to, state)
    assert.equal(preview.out.change.edit.to, card.text)
    assert.match(preview.out.next, new RegExp(`--state ${state} --revision ${revision} --apply$`))
    const written = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--state', state, '--revision', String(revision), '--apply')
    assert.equal(written.code, 0, JSON.stringify(written.out))
    assert.equal(written.out.card.revision, revision + 1)
    assert.equal(cardOf(main.mapFile, 's1').state, state)
    assert.equal(cardOf(main.mapFile, 's1').text, card.text)
    assert.equal((await apply(main.service, main.mapFile, 'show', '--card', 's1')).out.card.status, STATUS[state])
  }
})

test('edit --state without --apply leaves the file untouched, and a stale revision is refused', async () => {
  const before = bytes(main.mapFile)
  const preview = await apply(main.service, main.mapFile, 'edit', '--card', 's2', '--state', 'done')
  assert.equal(preview.code, 0, JSON.stringify(preview.out))
  assert.equal(preview.out.applied, false)
  assert.equal(bytes(main.mapFile), before)
  const current = cardOf(main.mapFile, 's2').revision ?? 0
  const stale = await apply(main.service, main.mapFile, 'edit', '--card', 's2', '--state', 'done', '--revision', String(current + 5), '--apply')
  assert.equal(stale.code, 1)
  assert.equal(bytes(main.mapFile), before)
})

test('edit --state on a card with children is refused with its code, and an unknown state is refused', async () => {
  const before = bytes(main.mapFile)
  const parent = await apply(main.service, main.mapFile, 'edit', '--card', 'b1', '--state', 'done', '--revision', '0', '--apply')
  assert.equal(parent.code, 1)
  assert.match(parent.out.error, /^invalid-state/)
  const unknown = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--state', 'finished')
  assert.equal(unknown.code, 1)
  assert.equal(bytes(main.mapFile), before)
})

test('edit --state writes the map file directly when no canvas runs, and a parent then reads done', async () => {
  const mapFile = join(dir, 'state-offline.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const down = `http://127.0.0.1:${await freePort()}`
  for (const state of STATES) {
    const revision = cardOf(mapFile, 's1').revision ?? 0
    const written = await apply(down, mapFile, 'edit', '--card', 's1', '--state', state, '--revision', String(revision), '--apply')
    assert.equal(written.code, 0, JSON.stringify(written.out))
    assert.equal(cardOf(mapFile, 's1').state, state)
    assert.equal(cardOf(mapFile, 's1').revision, revision + 1)
  }
  const before = bytes(mapFile)
  const parent = await apply(down, mapFile, 'edit', '--card', 'b1', '--state', 'done', '--revision', '0', '--apply')
  assert.equal(parent.code, 1)
  assert.match(parent.out.error, /^invalid-state/)
  const stale = await apply(down, mapFile, 'edit', '--card', 's2', '--state', 'done', '--revision', '3', '--apply')
  assert.equal(stale.code, 1)
  assert.equal(bytes(mapFile), before)
  for (const id of ['s1', 's2']) {
    const revision = cardOf(mapFile, id).revision ?? 0
    assert.equal((await apply(down, mapFile, 'edit', '--card', id, '--state', 'person-observed', '--revision', String(revision), '--apply')).code, 0)
  }
  const shown = await apply(down, mapFile, 'show', '--card', 'b1')
  assert.equal(shown.out.card.status, 'done')
  const chips = cardChips(JSON.parse(bytes(mapFile)))
  assert.equal(chips.b1.status, 'done')
  assert.equal(chips.o1.status, 'done')
})

test('a write refused at another map\'s address with no canvas of this map found leaves the file and its live canvas alone', async () => {
  const own = await startService('foreground-canvas')
  const bystander = await startService('foreground-bystander')
  assert.equal((await post(own.service, 'load')).ok, true)
  const noteState = async () => (await (await fetch(`${own.service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state).find(({ meta }) => meta?.productMap?.card === 's1')?.meta.productMap.state
  const before = bytes(own.mapFile)
  const canvasBefore = await noteState()
  const refused = await apply(bystander.service, own.mapFile, 'edit', '--card', 's1', '--state', 'agent-observed', '--revision', '0', '--apply')
  assert.equal(refused.code, 1)
  runPrinted(refused.out.next)
  assert.equal(bytes(own.mapFile), before)
  assert.equal(await noteState(), canvasBefore)
  assert.equal(cardOf(own.mapFile, 's1').state ?? null, canvasBefore ?? null)
})

test('a write refused at another map\'s address goes to this map\'s own running canvas, not straight to the file', async () => {
  const own = await startService('own-canvas')
  const bystander = await startService('bystander')
  assert.equal((await post(own.service, 'load')).ok, true)
  const { mapHome } = await import('../lib/product-map-file.mjs')
  const home = mapHome(own.mapFile)
  const tag = home.split('/').pop()
  mkdirSync(home, { recursive: true })
  const stand = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)', 'server/map-canvas.mjs', tag], { stdio: 'ignore' })
  writeFileSync(join(home, 'canvas.pid'), JSON.stringify({ pid: stand.pid, service: own.service, page: `http://127.0.0.1:${own.port + 1}/` }))
  try {
    const refused = await apply(bystander.service, own.mapFile, 'edit', '--card', 's1', '--state', 'agent-observed', '--revision', '0', '--apply')
    assert.equal(refused.code, 1)
    assert.ok(refused.out.next.includes(`--service ${own.service}`), refused.out.next)
    const followed = runPrinted(refused.out.next)
    assert.equal(followed.code, 0, JSON.stringify(followed.out))
    assert.equal(cardOf(own.mapFile, 's1').state, 'agent-observed')
    const canvas = (await (await fetch(`${own.service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state)
    const note = canvas.find(({ meta }) => meta?.productMap?.card === 's1')
    assert.equal(note?.meta.productMap.state, 'agent-observed')
  } finally { stand.kill('SIGTERM'); rmSync(home, { recursive: true, force: true }) }
})

test('the help lists the --service and --state flags in the usage', () => {
  const global = starmap('--help').out
  assert.match(global.about, /--service URL/)
  const edit = starmap('edit', '--help').out
  assert.match(edit.usage, /--service URL/)
})

test('edit --help lists --state in its usage', () => {
  const help = starmap('edit', '--help')
  assert.match(help.out.usage, /--state STATE/)
})

test('an uploaded image travels in the export, and an import the canvas cannot lay out puts the canvas back', async () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
  const source = await startService('uploader')
  const target = await startService('receiver')
  assert.equal((await post(source.service, 'load')).ok, true)
  const uploadPath = '/uploads/probe.png?room=product-map'
  assert.equal((await fetch(`${source.service}${uploadPath}`, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: PNG })).ok, true)
  const doc = async (service) => (await (await fetch(`${service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state)
  const note = (await doc(source.service)).find(({ typeName }) => typeName === 'shape')
  const asset = { id: 'asset:probe', typeName: 'asset', type: 'image', props: { name: 'probe.png', src: 'asset:probe.png', w: 1, h: 1, mimeType: 'image/png', isAnimated: false }, meta: {} }
  const image = { ...note, id: 'shape:probe-image', type: 'image', index: 'a9', meta: {}, props: { w: 100, h: 100, assetId: asset.id, playing: true, url: '', crop: null, flipX: false, flipY: false, altText: '' } }
  assert.equal((await fetch(`${source.service}/doc?room=product-map`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [asset, image] }) })).ok, true)
  const file = join(dir, 'probe.tldr')
  const exported = await apply(source.service, source.mapFile, 'export', '--out', file)
  assert.equal(exported.out.uploads, 1, JSON.stringify(exported.out))
  writeFileSync(target.mapFile, readFileSync(source.mapFile))
  // The other canvas, which holds both the drawing and the upload, answers every read that does not say which map it is for.
  const proxy = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const { host, connection, ...headers } = req.headers
    const from = req.method === 'GET' && !headers['x-blueprint-map'] ? source : target
    const upstream = await fetch(`${from.service}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined })
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  })
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
  let applied
  try { applied = await apply(`http://127.0.0.1:${proxy.address().port}`, target.mapFile, 'import', '--in', file, '--apply') } finally { proxy.close() }
  assert.equal(applied.code, 0, JSON.stringify(applied.out))
  assert.ok((await doc(target.service)).some(({ id }) => id === 'shape:probe-image'))
  const restored = await fetch(`${target.service}${uploadPath}`)
  assert.equal(restored.ok, true)
  assert.ok(Buffer.from(await restored.arrayBuffer()).equals(PNG))

  const clashing = join(dir, 'clashing.tldr')
  const carried = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(clashing, JSON.stringify({ ...carried, assets: carried.assets.map((upload) => ({ ...upload, data: Buffer.from('other bytes').toString('base64') })) }))
  const clash = await apply(target.service, target.mapFile, 'import', '--in', clashing, '--apply')
  assert.equal(clash.code, 1)
  assert.match(clash.out.error, /would change or remove: asset:probe\. Nothing was replaced/)
  assert.ok(Buffer.from(await (await fetch(`${target.service}${uploadPath}`)).arrayBuffer()).equals(PNG))
  const preview = await apply(target.service, target.mapFile, 'import', '--in', clashing)
  assert.deepEqual(preview.out.loses, ['asset:probe'])
  assert.doesNotMatch(preview.out.next, /--replace/)
  const fresh = `probe-${createHash('sha256').update('other bytes').digest('hex').slice(0, 12)}.png`
  assert.equal((await apply(target.service, target.mapFile, 'import', '--in', clashing, '--apply', '--replace')).code, 0)
  assert.ok(Buffer.from(await (await fetch(`${target.service}${uploadPath}`)).arrayBuffer()).equals(PNG))
  assert.equal(Buffer.from(await (await fetch(`${target.service}/uploads/${fresh}?room=product-map`)).arrayBuffer()).toString(), 'other bytes')
  assert.equal((await doc(target.service)).find(({ id }) => id === 'asset:probe').props.src, `asset:${fresh}`)
  assert.equal((await apply(target.service, target.mapFile, 'import', '--in', file, '--apply', '--replace')).code, 0)
  assert.equal((await doc(target.service)).find(({ id }) => id === 'asset:probe').props.src, 'asset:probe.png')
  const squatted = join(dir, 'squatted.tldr')
  writeFileSync(squatted, JSON.stringify({ ...carried, assets: [...carried.assets.map((upload) => ({ ...upload, data: Buffer.from('other bytes').toString('base64') })), { name: fresh, contentType: 'image/png', data: Buffer.from('third bytes').toString('base64') }] }))
  const squat = await apply(target.service, target.mapFile, 'import', '--in', squatted)
  assert.equal(squat.code, 1)
  assert.match(squat.out.error, new RegExp(`carries other bytes under ${fresh}`))

  const stripped = join(dir, 'stripped.tldr')
  const plain = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(stripped, JSON.stringify({ ...plain, assets: undefined }))
  const unsupported = await apply(target.service, target.mapFile, 'import', '--in', stripped)
  assert.equal(unsupported.code, 1)
  assert.match(unsupported.out.error, /does not carry: probe\.png/)

  const full = JSON.parse(readFileSync(target.mapFile, 'utf8'))
  const cards = Array.from({ length: pageLimit - 1 - full.cards.length }, (_, i) => ({ id: `c${i}`, text: `Card ${i}`, state: null }))
  writeFileSync(target.mapFile, JSON.stringify({ ...full, cards: [...full.cards, ...cards] }, null, 2))
  assert.equal((await post(target.service, 'load')).ok, true)
  const before = await doc(target.service)
  const page = plain.records.find(({ typeName }) => typeName === 'page')
  const overCapacity = join(dir, 'extra-page.tldr')
  writeFileSync(overCapacity, JSON.stringify({ ...plain, records: [...plain.records, { ...page, id: 'page:extra', name: 'Extra', index: 'a9' }] }))
  const refused = await apply(target.service, target.mapFile, 'import', '--in', overCapacity, '--apply')
  assert.equal(refused.code, 1)
  assert.match(refused.out.error, /put back as it was/)
  const after = await doc(target.service)
  assert.ok(after.some(({ id }) => id === image.id))
  assert.ok(!after.some(({ id }) => id === 'page:extra'))
  assert.equal(after.length, before.length)

  const invalid = join(dir, 'invalid-record.tldr')
  writeFileSync(invalid, JSON.stringify({ ...plain, records: [{}] }))
  const malformed = await apply(target.service, target.mapFile, 'import', '--in', invalid)
  assert.equal(malformed.code, 1)
  assert.match(malformed.out.error, /not a tldraw file/)
})

test('init creates an empty map once, and its next adds an outcome', async () => {
  const fresh = join(dir, 'new-folder', 'fresh.json')
  const made = starmap('--map', fresh, 'init', '--title', 'Fresh map')
  assert.equal(made.code, 0, JSON.stringify(made.out))
  assert.equal(starmap('--map', fresh, 'levels').out.map, 'Fresh map')
  const again = starmap('--map', fresh, 'init', '--title', 'Other')
  assert.equal(again.code, 1)
  assert.match(again.out.error, /already exists/)
  assert.equal(starmap('--map', fresh, 'levels').out.map, 'Fresh map')
  assert.match(made.out.next, /add --parent star --text 'First outcome' --key first-outcome$/)
})

test('start refuses a service port that serves another map and starts nothing', async () => {
  const other = join(dir, 'other.json')
  writeFileSync(other, readFileSync(main.mapFile))
  const taken = await timed(launchEnv(await freePort()), '--map', other, '--service', main.service, 'start')
  assert.equal(taken.code, 1)
  assert.match(taken.out.error, /already answers, but serves .*main\.json, not .*other\.json/)
})

const launchEnv = (pagePort) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('JOURNEY_') && key !== 'PRODUCT_MAP_FILE' && key !== 'FORCE_COLOR')), HOME: join(dir, 'home'), JOURNEY_CANVAS_PORT: String(pagePort) })
const opened = (child) => new Promise((done, fail) => {
  let stdout = ''
  const timer = setTimeout(() => fail(new Error('the canvas did not open')), 90000)
  child.stdout.on('data', (chunk) => { stdout += chunk; if (stdout.includes('\n')) { clearTimeout(timer); done(stdout) } })
  child.once('exit', (code) => { clearTimeout(timer); fail(new Error(`the launcher exited ${code} before the canvas opened`)) })
})
const closed = async (port) => fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) }).then(() => 'open', () => 'closed')

// A CLI that does not return within the limit is killed, so a canvas that held its output would fail here.
const timed = (env, ...args) => new Promise((done, fail) => {
  const child = spawn(process.execPath, [script, ...args], { env })
  let stdout = ''
  child.stdout.on('data', (chunk) => { stdout += chunk })
  const timer = setTimeout(() => { child.kill('SIGKILL'); fail(new Error(`${args.at(-1)} did not return within 90 seconds`)) }, 90000)
  child.once('close', (status) => { clearTimeout(timer); done(parsed({ status, stdout, stderr: '' })) })
})
const launchers = (mapFile) => {
  const tag = createHash('sha256').update(realpathSync(mapFile)).digest('hex').slice(0, 16)
  return spawnSync('ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8' }).stdout.split('\n').filter((line) => line.includes(`server/map-canvas.mjs ${tag}`)).map((line) => Number.parseInt(line, 10))
}
async function background(name) {
  const mapFile = join(dir, `${name}.json`)
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const apiPort = await freePort()
  const pagePort = await freePort()
  const env = launchEnv(pagePort)
  const cli = (...args) => timed(env, '--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`, ...args)
  return { mapFile, apiPort, pagePort, env, cli }
}

test('start runs the page and the service in the background and returns, a second start starts nothing, and stop closes both', async () => {
  const { mapFile, apiPort, pagePort, cli } = await background('background')
  try {
    const first = await cli('start')
    assert.equal(first.code, 0, JSON.stringify(first.out))
    assert.deepEqual([first.out.running, first.out.started, first.out.page], [true, true, `http://127.0.0.1:${pagePort}/`])
    assert.equal((await fetch(first.out.page)).status, 200)
    const [pid, ...more] = launchers(mapFile)
    assert.deepEqual(more, [])
    const { id } = (await cli('add', '--parent', 'b1', '--text', 'Added on the page', '--key', 'on-page')).out.change.add
    await fetch(`http://127.0.0.1:${pagePort}/product-map-api/load`, { method: 'POST', headers: { origin: `http://127.0.0.1:${pagePort}` } })
    const created = await fetch(`http://127.0.0.1:${pagePort}/product-map-api/create`, { method: 'POST', headers: { origin: `http://127.0.0.1:${pagePort}` }, body: JSON.stringify({ id, board: 'b1', text: 'Added on the page' }) })
    assert.equal(created.status, 200, await created.text())
    assert.ok(JSON.parse(readFileSync(mapFile, 'utf8')).cards.some((card) => card.id === id && card.text === 'Added on the page'))
    const second = await cli('start')
    assert.deepEqual([second.out.running, second.out.started, second.out.page], [true, false, first.out.page])
    assert.deepEqual(launchers(mapFile), [pid])
    const stopped = await cli('stop')
    assert.deepEqual([stopped.code, stopped.out.stopped], [0, true], JSON.stringify(stopped.out))
    for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
    assert.deepEqual(launchers(mapFile), [])
    const again = await cli('stop')
    assert.deepEqual([again.code, again.out.stopped], [0, false])
  } finally {
    await cli('stop')
  }
})

test('two starts at once leave one launcher', async () => {
  const { mapFile, cli } = await background('twice')
  try {
    const both = await Promise.all([cli('start'), cli('start')])
    assert.deepEqual(both.map(({ code }) => code), [0, 0], JSON.stringify(both.map(({ out }) => out)))
    assert.equal(launchers(mapFile).length, 1)
  } finally {
    await cli('stop')
  }
})

const group = (pgid) => spawnSync('ps', ['-A', '-o', 'pgid='], { encoding: 'utf8' }).stdout.split('\n').filter((line) => Number(line) === pgid).length
async function killLauncher(mapFile) {
  const [pid] = launchers(mapFile)
  process.kill(pid, 'SIGKILL')
  for (let waited = 0; launchers(mapFile).length && waited < 100; waited++) await new Promise((done) => setTimeout(done, 100))
  return pid
}

test('a canvas whose launcher died alone is still reported by start and ended by stop', async () => {
  const { mapFile, apiPort, pagePort, cli } = await background('orphan')
  let pid
  try {
    assert.equal((await cli('start')).code, 0)
    pid = await killLauncher(mapFile)
    for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'open')
    const again = await cli('start')
    assert.deepEqual([again.code, again.out.started], [0, false], JSON.stringify(again.out))
    const stopped = await cli('stop')
    assert.deepEqual([stopped.code, stopped.out.stopped], [0, true], JSON.stringify(stopped.out))
    for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
  } finally {
    try { process.kill(-pid, 'SIGKILL') } catch {}
    await cli('stop')
  }
})

test('start on other ports ends the canvas whose launcher died before it takes over the record', async () => {
  const { mapFile, apiPort, pagePort, env } = await background('moved')
  const at = async (port, pageAt, command) => timed({ ...env, JOURNEY_CANVAS_PORT: String(pageAt) }, '--map', mapFile, '--service', `http://127.0.0.1:${port}`, command)
  const [otherApi, otherPage] = [await freePort(), await freePort()]
  let pid
  try {
    assert.equal((await at(apiPort, pagePort, 'start')).code, 0)
    pid = await killLauncher(mapFile)
    const moved = await at(otherApi, otherPage, 'start')
    assert.deepEqual([moved.code, moved.out.started], [0, true], JSON.stringify(moved.out))
    for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
  } finally {
    try { process.kill(-pid, 'SIGKILL') } catch {}
    await at(otherApi, otherPage, 'stop')
  }
})

test('a launcher that dies while starting leaves nothing listening', async () => {
  const { mapFile, apiPort, pagePort, cli } = await background('midstart')
  let pid
  try {
    const starting = cli('start')
    for (let waited = 0; !(launchers(mapFile).length && group(launchers(mapFile)[0]) >= 3) && waited < 2000; waited++) await new Promise((done) => setTimeout(done, 10))
    pid = await killLauncher(mapFile)
    const failed = await starting
    assert.equal(failed.code, 1, JSON.stringify(failed.out))
    assert.equal(group(pid), 0)
    for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
  } finally {
    try { process.kill(-pid, 'SIGKILL') } catch {}
    await cli('stop')
  }
})

test('start refuses a port held by something else with one line and starts nothing', async () => {
  const web = createServer((request, response) => response.end('someone else'))
  const mute = createTcpServer((socket) => socket.destroy())
  for (const holder of [web, mute]) await new Promise((done) => holder.listen(0, '127.0.0.1', done))
  try {
    const { mapFile, apiPort, env, cli } = await background('busy')
    const page = await timed({ ...env, JOURNEY_CANVAS_PORT: String(web.address().port) }, '--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`, 'start')
    assert.equal(page.code, 1)
    assert.ok(page.out.error.includes(String(web.address().port)))
    assert.ok(!page.out.error.includes('\n'))
    assert.match(page.out.next, /start$/)
    for (const holder of [web, mute]) {
      const service = await timed(env, '--map', mapFile, '--service', `http://127.0.0.1:${holder.address().port}`, 'start')
      assert.equal(service.code, 1)
      assert.ok(service.out.error.includes(String(holder.address().port)))
      assert.ok(!service.out.error.includes('\n'))
      assert.ok(service.out.next.includes('<port>'))
    }
    assert.deepEqual(launchers(mapFile), [])
    assert.equal(await closed(apiPort), 'closed')
  } finally {
    web.close()
    mute.close()
  }
})

test('start says why in one line when the canvas cannot start', async () => {
  const { mapFile, apiPort, pagePort, env } = await background('broken')
  const notAFolder = join(dir, 'broken-rooms')
  writeFileSync(notAFolder, 'a file where the room folder should be')
  const failed = await timed({ ...env, JOURNEY_ROOMS_DIR: notAFolder }, '--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`, 'start')
  assert.equal(failed.code, 1)
  assert.ok(failed.out.error.includes('canvas.log'))
  assert.ok(failed.out.error.includes('service'))
  assert.ok(!failed.out.error.includes('\n'))
  assert.deepEqual(launchers(mapFile), [])
  for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
})

test('stop leaves a canvas that start did not start running', async () => {
  const result = await timed(launchEnv(await freePort()), '--map', main.mapFile, '--service', main.service, 'stop')
  assert.equal(result.code, 1)
  assert.match(result.out.next, /levels$/)
  assert.equal((await post(main.service, 'identity')).ok, true)
})

test('SIGTERM to the launcher alone closes the service and the page', async () => {
  const mapFile = join(dir, 'termed.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const apiPort = await freePort()
  const pagePort = await freePort()
  const launcher = spawn(process.execPath, ['server/map-canvas.mjs'], { cwd: root, env: { ...launchEnv(pagePort), PRODUCT_MAP_FILE: mapFile, JOURNEY_API_PORT: String(apiPort), JOURNEY_ROOMS_DIR: join(dir, 'termed-rooms'), JOURNEY_ASSETS_DIR: join(dir, 'termed-assets') }, stdio: ['ignore', 'pipe', 'ignore'] })
  services.push(launcher)
  await opened(launcher)
  launcher.kill('SIGTERM')
  await new Promise((done) => launcher.once('exit', done))
  for (const port of [apiPort, pagePort]) assert.equal(await closed(port), 'closed')
})

test('a taken page port stops the service too', async () => {
  const mapFile = join(dir, 'taken.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const apiPort = await freePort()
  const holder = createServer((request, response) => response.end('someone else'))
  await new Promise((done) => holder.listen(0, '127.0.0.1', done))
  const pagePort = holder.address().port
  const launcher = spawn(process.execPath, ['server/map-canvas.mjs'], { cwd: root, env: { ...launchEnv(pagePort), PRODUCT_MAP_FILE: mapFile, JOURNEY_API_PORT: String(apiPort), JOURNEY_ROOMS_DIR: join(dir, 'taken-rooms'), JOURNEY_ASSETS_DIR: join(dir, 'taken-assets') }, stdio: ['ignore', 'pipe', 'pipe'] })
  services.push(launcher)
  let stdout = ''
  launcher.stdout.on('data', (chunk) => { stdout += chunk })
  const code = await new Promise((done) => launcher.once('exit', done))
  holder.close()
  assert.equal(code, 1)
  assert.equal(stdout, '')
  assert.equal(await closed(apiPort), 'closed')
})

test('the launcher finds an address its child prints with colour codes inside it', async () => {
  const fake = join(dir, 'coloured')
  for (const sub of ['server', 'node_modules/.bin']) mkdirSync(join(fake, sub), { recursive: true })
  copyFileSync(join(root, 'server/map-canvas.mjs'), join(fake, 'server/map-canvas.mjs'))
  symlinkSync(join(root, 'node_modules/tsx'), join(fake, 'node_modules/tsx'))
  const answer = (port, line) => `require('node:http').createServer((q, r) => r.end(JSON.stringify({ file: process.env.PRODUCT_MAP_FILE }))).listen(Number(process.env.${port}), '127.0.0.1', () => console.log(${line}))\n`
  writeFileSync(join(fake, 'server/canvas-server.ts'), answer('JOURNEY_API_PORT', "'service on 127.0.0.1:' + process.env.JOURNEY_API_PORT"))
  // vite bolds the port inside the address, so the codes split the text the launcher looks for.
  writeFileSync(join(fake, 'node_modules/.bin/vite'), `#!${process.execPath}\n` + answer('JOURNEY_CANVAS_PORT', "'http://127.0.0.1:\\x1b[1m' + process.env.JOURNEY_CANVAS_PORT + '\\x1b[22m/'"))
  chmodSync(join(fake, 'node_modules/.bin/vite'), 0o755)
  const mapFile = join(dir, 'coloured.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const pagePort = await freePort()
  const launcher = spawn(process.execPath, ['server/map-canvas.mjs'], { cwd: fake, env: { ...launchEnv(pagePort), PRODUCT_MAP_FILE: mapFile, JOURNEY_API_PORT: String(await freePort()) }, stdio: ['ignore', 'pipe', 'ignore'] })
  services.push(launcher)
  await opened(launcher)
  launcher.kill('SIGTERM')
  await new Promise((done) => launcher.once('exit', done))
})

test('start does not call a canvas running when only its service answers', async () => {
  const mapFile = join(dir, 'halfway.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const apiPort = await freePort()
  const child = spawnService('halfway', mapFile, apiPort)
  for (let waited = 0; !(await post(`http://127.0.0.1:${apiPort}`, 'identity').then((r) => r.ok, () => false)); waited += 200) {
    if (waited > 40000) throw new Error('the halfway service did not answer')
    await new Promise((done) => setTimeout(done, 200))
  }
  const result = parsed(spawnSync(process.execPath, [script, '--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`, 'start'], { env: launchEnv(await freePort()), encoding: 'utf8' }))
  child.kill('SIGTERM')
  assert.equal(result.code, 1)
  assert.match(result.out.error, /its page at .* does not show this map/)
})

test('export and import need the running service and say how to start it', async () => {
  const dead = `http://127.0.0.1:${await freePort()}`
  const out = join(dir, 'nothing.tldr')
  const result = await apply(dead, main.mapFile, 'export', '--out', out)
  assert.equal(result.code, 1)
  assert.match(result.out.error, /No Blueprint service answers .*export needs the running canvas/)
  assert.match(result.out.next, /server\/map-canvas\.mjs$/)
  assert.throws(() => statSync(out))
})

test('what was drawn comes back the same on a fresh canvas, and reopening the screen does not change the export', async () => {
  const source = await startService('exporter')
  assert.equal((await post(source.service, 'load')).ok, true)
  const doc = async (service) => (await (await fetch(`${service}/doc?room=product-map`)).json()).snapshot
  const records = (snapshot) => Object.fromEntries(snapshot.documents.map(({ state }) => [state.id, state]))
  const seed = records(await doc(source.service))
  const note = { ...seed['shape:product-o1--b1'], id: 'shape:hand-note', meta: {}, x: 40, y: 600 }
  const patched = await fetch(`${source.service}/doc?room=product-map`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [note] }) })
  assert.equal(patched.ok, true)
  const drawn = (all) => Object.fromEntries(Object.entries(all).filter(([id]) => !/^(page|shape):product-/.test(id)))
  const original = records(await doc(source.service))
  const first = join(dir, 'first.tldr')
  const exported = await apply(source.service, source.mapFile, 'export', '--out', first)
  assert.equal(exported.code, 0, JSON.stringify(exported.out))
  assert.equal(exported.out.records, Object.keys(drawn(original)).length)
  assert.ok(drawn(original)['shape:hand-note'])
  assert.equal((await post(source.service, 'load')).ok, true)
  const second = join(dir, 'second.tldr')
  await apply(source.service, source.mapFile, 'export', '--out', second)
  assert.equal(readFileSync(first, 'utf8'), readFileSync(second, 'utf8'))

  const target = await startService('importer')
  writeFileSync(target.mapFile, readFileSync(source.mapFile))
  const preview = await apply(target.service, target.mapFile, 'import', '--in', first)
  assert.equal(preview.code, 0, JSON.stringify(preview.out))
  assert.equal(preview.out.applied, false)
  assert.equal(preview.out.change.records, Object.keys(drawn(original)).length)
  assert.match(preview.out.next, /--apply$/)
  const applied = await apply(target.service, target.mapFile, 'import', '--in', first, '--apply')
  assert.equal(applied.code, 0, JSON.stringify(applied.out))
  const restored = records(await doc(target.service))
  assert.deepEqual(drawn(restored), drawn(original))
  assert.deepEqual(Object.keys(restored).sort(), Object.keys(original).sort())

  const moved = { ...drawn(restored)['shape:hand-note'], x: 9000 }
  const edited = join(dir, 'edited.tldr')
  writeFileSync(edited, JSON.stringify({ ...JSON.parse(readFileSync(first, 'utf8')), records: JSON.parse(readFileSync(first, 'utf8')).records.map((record) => record.id === 'shape:hand-note' ? moved : record) }))
  const changed = await apply(target.service, target.mapFile, 'import', '--in', edited)
  assert.deepEqual(changed.out.change.change, ['shape:hand-note'])
  const reordered = join(dir, 'reordered.tldr')
  const plain = JSON.parse(readFileSync(first, 'utf8'))
  writeFileSync(reordered, JSON.stringify({ ...plain, records: plain.records.map((record) => Object.fromEntries(Object.entries(record).reverse())) }))
  assert.deepEqual((await apply(target.service, target.mapFile, 'import', '--in', reordered)).out.change.change, [])
  assert.match(changed.out.next, /export --out OTHER_FILE\.tldr$/)
  const kept = await apply(target.service, target.mapFile, 'import', '--in', edited, '--apply')
  assert.equal(kept.code, 1)
  assert.match(kept.out.error, /would change or remove: shape:hand-note\. Nothing was replaced/)
  assert.deepEqual(records(await doc(target.service))['shape:hand-note'], restored['shape:hand-note'])
  const extra = { ...restored['shape:hand-note'], id: 'shape:unexported', x: 80 }
  assert.equal((await fetch(`${target.service}/doc?room=product-map`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [extra] }) })).ok, true)
  const dropping = await apply(target.service, target.mapFile, 'import', '--in', first, '--apply')
  assert.equal(dropping.code, 1)
  assert.match(dropping.out.error, /would change or remove: shape:unexported\./)
  assert.ok(records(await doc(target.service))['shape:unexported'])
  const replaced = await apply(target.service, target.mapFile, 'import', '--in', edited, '--apply', '--replace')
  assert.equal(replaced.code, 0, JSON.stringify(replaced.out))
  const after = records(await doc(target.service))
  assert.equal(after['shape:hand-note'].x, 9000)
  assert.ok(!after['shape:unexported'])

  const bare = JSON.parse(readFileSync(target.mapFile, 'utf8'))
  const withoutO1 = { ...bare, cards: bare.cards.filter(({ id }) => id !== 'o1'), placements: bare.placements.filter(({ board, card }) => board !== 'o1' && card !== 'o1') }
  const thinner = join(dir, 'thinner.json')
  writeFileSync(thinner, JSON.stringify(withoutO1, null, 2))
  const third = await startService('thinner')
  writeFileSync(third.mapFile, JSON.stringify(withoutO1, null, 2))
  const homeless = await apply(third.service, third.mapFile, 'import', '--in', first, '--apply')
  assert.equal(homeless.code, 1)
  assert.match(homeless.out.error, /shape:hand-note on page:product-o1/)

  const overMap = await apply(source.service, source.mapFile, 'export', '--out', source.mapFile)
  assert.equal(overMap.code, 1)
  assert.match(overMap.out.error, /names the map file itself/)
  for (const version of [undefined, null]) {
    const lookalike = join(dir, `lookalike-${version}.json`)
    writeFileSync(lookalike, JSON.stringify({ tldrawFileFormatVersion: version, records: [], schema: {} }))
    assert.equal((await apply(source.service, source.mapFile, 'export', '--out', lookalike)).code, 1)
  }
  const sibling = join(dir, 'out.tldr.next')
  writeFileSync(sibling, 'not mine')
  assert.equal((await apply(source.service, source.mapFile, 'export', '--out', join(dir, 'out.tldr'))).code, 0)
  assert.equal(readFileSync(sibling, 'utf8'), 'not mine')
  const someFile = join(dir, 'notes.txt')
  writeFileSync(someFile, 'keep me')
  const overOther = await apply(source.service, source.mapFile, 'export', '--out', someFile)
  assert.equal(overOther.code, 1)
  assert.equal(readFileSync(someFile, 'utf8'), 'keep me')
  assert.equal(starmap('--map', source.mapFile, 'levels').code, 0)

  const notTldraw = join(dir, 'not.tldr')
  writeFileSync(notTldraw, '{"cards": []}')
  const refused = await apply(target.service, target.mapFile, 'import', '--in', notTldraw, '--apply')
  assert.equal(refused.code, 1)
  assert.match(refused.out.error, /not a tldraw file/)
})

test('an offline add counts the pages of a canvas that kept its room store elsewhere', async () => {
  const mapFile = join(dir, 'far.json')
  const cards = Array.from({ length: pageLimit - 3 }, (_, i) => ({ id: `f${i}`, text: `Far ${i}`, state: null }))
  writeFileSync(mapFile, JSON.stringify({ title: 'Far', cards, placements: cards.map(({ id }, i) => ({ board: 'star', card: id, rank: i + 1 })) }, null, 2))
  const port = await freePort()
  const child = spawnService('far', mapFile, port)
  for (let waited = 0; !(await post(`http://127.0.0.1:${port}`, 'identity').then((r) => r.ok, () => false)); waited += 200) {
    if (waited > 40000) throw new Error('the far service did not answer')
    await new Promise((done) => setTimeout(done, 200))
  }
  await post(`http://127.0.0.1:${port}`, 'load')
  child.kill('SIGTERM')
  await new Promise((done) => child.once('exit', done))
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dir, 'far-rooms', 'product-map.db'))
  for (const id of ['page:drawing-a', 'page:drawing-b']) db.prepare('INSERT INTO documents (id, state, lastChangedClock) VALUES (?, ?, 0)').run(id, '{}')
  db.close()
  const before = bytes(mapFile)
  const result = await new Promise((done) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('JOURNEY_')))
    const cli = spawn(process.execPath, [script, '--map', mapFile, '--service', `http://127.0.0.1:${port}`, 'add', '--parent', 'star', '--text', 'One too many', '--key', 'over', '--apply'], { env: { ...env, HOME: join(dir, 'home') } })
    let stdout = ''
    cli.stdout.on('data', (chunk) => { stdout += chunk })
    cli.on('close', (status) => done(parsed({ status, stdout, stderr: '' })))
  })
  assert.equal(result.code, 1, JSON.stringify(result.out))
  assert.equal(bytes(mapFile), before)
})

test('a canvas records its room store for the map it was started on, not for one its link points to later', async () => {
  const first = join(dir, 'turn-a.json')
  const second = join(dir, 'turn-b.json')
  for (const file of [first, second]) writeFileSync(file, JSON.stringify(svcModel, null, 2))
  const link = join(dir, 'turn.json')
  symlinkSync(first, link)
  const port = await freePort()
  const child = spawnService('turn', link, port)
  for (let waited = 0; !(await post(`http://127.0.0.1:${port}`, 'identity').then((r) => r.ok, () => false)); waited += 200) {
    if (waited > 40000) throw new Error('the turn service did not answer')
    await new Promise((done) => setTimeout(done, 200))
  }
  await post(`http://127.0.0.1:${port}`, 'load')
  rmSync(link)
  symlinkSync(second, link)
  await post(`http://127.0.0.1:${port}`, 'load')
  child.kill('SIGTERM')
  await new Promise((done) => child.once('exit', done))
  const [list, none] = [first, second].map((file) => join(dir, 'home', '.cache', 'starmap', createHash('sha256').update(realpathSync(file)).digest('hex').slice(0, 16), 'rooms-dirs'))
  assert.deepEqual(readFileSync(list, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)), [join(dir, 'turn-rooms')])
  assert.equal(existsSync(none), false)
})

test('an offline add counts the default store of the map it locked, not of where its path points later', async () => {
  const held = join(dir, 'held.json')
  const cards = Array.from({ length: pageLimit - 3 }, (_, i) => ({ id: `h${i}`, text: `Held ${i}`, state: null }))
  writeFileSync(held, JSON.stringify({ title: 'Held', cards, placements: cards.map(({ id }, i) => ({ board: 'star', card: id, rank: i + 1 })) }, null, 2))
  const other = join(dir, 'held-other.json')
  writeFileSync(other, JSON.stringify(svcModel, null, 2))
  const rooms = join(dir, 'home', '.cache', 'starmap', createHash('sha256').update(realpathSync(held)).digest('hex').slice(0, 16), 'rooms')
  mkdirSync(rooms, { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(rooms, 'product-map.db'))
  db.exec('CREATE TABLE documents (id TEXT PRIMARY KEY, state TEXT, lastChangedClock INTEGER)')
  for (const id of ['page:drawing-a', 'page:drawing-b']) db.prepare('INSERT INTO documents (id, state, lastChangedClock) VALUES (?, ?, 0)').run(id, '{}')
  db.close()
  const link = join(dir, 'held-link.json')
  symlinkSync(held, link)
  const before = bytes(held)
  const down = `http://127.0.0.1:${await freePort()}`
  let finished
  await withMapLock(held, async () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('JOURNEY_')))
    finished = new Promise((done) => {
      const cli = spawn(process.execPath, [script, '--map', link, '--service', down, 'add', '--parent', 'star', '--text', 'One too many', '--key', 'over', '--apply'], { env: { ...env, HOME: join(dir, 'home') } })
      let stdout = ''
      cli.stdout.on('data', (chunk) => { stdout += chunk })
      cli.on('close', (status) => done(parsed({ status, stdout, stderr: '' })))
    })
    await new Promise((done) => setTimeout(done, 4000))
    rmSync(link)
    symlinkSync(other, link)
  })
  const result = await finished
  assert.equal(result.code, 1, JSON.stringify(result.out))
  assert.equal(bytes(held), before)
})

test('a service that serves another map is refused before anything is sent to it', async () => {
  const hits = []
  const stub = createServer((request, response) => {
    hits.push(request.url)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ file: join(dir, 'elsewhere.json') }))
  })
  await new Promise((done) => stub.listen(0, '127.0.0.1', done))
  const before = bytes(main.mapFile)
  const result = await apply(`http://127.0.0.1:${stub.address().port}`, main.mapFile, 'add', '--parent', 'b1', '--text', 'Wrong map', '--key', 'wrong', '--apply')
  stub.close()
  assert.equal(result.code, 1)
  assert.match(result.out.error, /serves .*elsewhere\.json, not /)
  assert.deepEqual(hits, ['/product-map-api/identity'])
  assert.equal(bytes(main.mapFile), before)
})

test('an offline add and edit save the same map the service saves', async () => {
  const online = await startService('parity')
  const mapFile = join(dir, 'parity-offline.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const down = `http://127.0.0.1:${await freePort()}`
  const steps = async (service, file) => {
    const added = await apply(service, file, 'add', '--parent', 'b1', '--text', 'Same either way', '--key', 'same', '--apply')
    assert.equal(added.code, 0, JSON.stringify(added.out))
    const edited = await apply(service, file, 'edit', '--card', added.out.card.id, '--text', 'Edited either way', '--revision', '0', '--apply')
    assert.equal(edited.code, 0, JSON.stringify(edited.out))
  }
  await steps(online.service, online.mapFile)
  await steps(down, mapFile)
  assert.deepEqual(JSON.parse(readFileSync(mapFile, 'utf8')), JSON.parse(readFileSync(online.mapFile, 'utf8')))
})

test('an offline add counts the drawing pages either room store saved, and refuses when a store cannot be read', async () => {
  const mapFile = join(dir, 'full.json')
  const cards = Array.from({ length: pageLimit - 3 }, (_, i) => ({ id: `c${i}`, text: `Card ${i}`, state: null }))
  writeFileSync(mapFile, JSON.stringify({ title: 'Full', cards, placements: cards.map(({ id }, i) => ({ board: 'star', card: id, rank: i + 1 })) }, null, 2))
  const { DatabaseSync } = await import('node:sqlite')
  const store = (rooms, drawings = ['page:drawing-a', 'page:drawing-b']) => {
    mkdirSync(rooms, { recursive: true })
    const db = new DatabaseSync(join(rooms, 'product-map.db'))
    db.exec('CREATE TABLE documents (id TEXT PRIMARY KEY, state BLOB NOT NULL, lastChangedClock INTEGER NOT NULL)')
    for (const id of ['page:page', ...drawings]) db.prepare('INSERT INTO documents VALUES (?, ?, 0)').run(id, '{}')
    db.close()
    return rooms
  }
  const pkg = join(dir, 'copied-package')
  mkdirSync(join(pkg, 'cli'), { recursive: true })
  cpSync(join(root, 'lib'), join(pkg, 'lib'), { recursive: true })
  copyFileSync(script, join(pkg, 'cli', 'blueprint.mjs'))
  symlinkSync(join(root, 'node_modules'), join(pkg, 'node_modules'))
  const down = `http://127.0.0.1:${await freePort()}`
  const run = (env, cli = script) => new Promise((done) => {
    const child = spawn(process.execPath, [cli, '--map', mapFile, '--service', down, 'add', '--parent', 'star', '--text', 'One too many', '--key', 'over', '--apply'], { env: { ...process.env, ...env } })
    let stdout = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.on('close', (status) => done(parsed({ status, stdout, stderr: '' })))
  })
  const before = bytes(mapFile)
  const locked = join(dir, 'locked-rooms')
  mkdirSync(locked)
  chmodSync(locked, 0o000)
  const cases = [
    ['the store the CLI names', await run({ JOURNEY_ROOMS_DIR: store(join(dir, 'full-rooms')) }), /Nothing was written/],
    ['the package .rooms a canvas started by hand uses', await run({ JOURNEY_ROOMS_DIR: join(dir, 'full-no-rooms') }, (store(join(pkg, '.rooms')), join(pkg, 'cli', 'blueprint.mjs'))), /Nothing was written/],
    ['a store that cannot be read', await run({ JOURNEY_ROOMS_DIR: locked }), /could not be read .* Nothing was written/],
  ]
  chmodSync(locked, 0o700)
  for (const [name, result, error] of cases) {
    assert.equal(result.code, 1, `${name}: ${JSON.stringify(result.out)}`)
    assert.match(result.out.error, error, name)
    assert.ok(result.out.next, name)
    assert.equal(bytes(mapFile), before, name)
  }
  rmSync(join(pkg, '.rooms'), { recursive: true })
  store(join(pkg, '.rooms'), ['page:drawing-c'])
  const added = await run({ JOURNEY_ROOMS_DIR: store(join(dir, 'one-each-rooms'), ['page:drawing-d']) }, join(pkg, 'cli', 'blueprint.mjs'))
  assert.equal(added.code, 0, `one drawing page in each store fits either canvas: ${JSON.stringify(added.out)}`)
})

test('an offline edit is refused when the card left its board while it waited for the lock', async () => {
  const mapFile = join(dir, 'moved.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const down = `http://127.0.0.1:${await freePort()}`
  writeFileSync(mapLockPath(mapFile), `${process.pid} other`)
  const edited = apply(down, mapFile, 'edit', '--card', 's2', '--text', 'Too late', '--revision', '0', '--apply')
  await new Promise((wait) => setTimeout(wait, 1000))
  const model = JSON.parse(readFileSync(mapFile, 'utf8'))
  model.placements = model.placements.filter(({ card }) => card !== 's2')
  model.cards = model.cards.filter(({ id }) => id !== 's2')
  model.cards.push({ id: 's2', text: 'Slice second', state: null })
  writeFileSync(mapFile, JSON.stringify(model, null, 2))
  const before = bytes(mapFile)
  rmSync(mapLockPath(mapFile))
  const result = await edited
  assert.equal(result.code, 1, JSON.stringify(result.out))
  assert.match(result.out.error, /no longer under b1\. Nothing was written/)
  assert.equal(bytes(mapFile), before)
})

test('a service address that redirects elsewhere is not taken for no canvas', async () => {
  const dead = await freePort()
  const stub = createServer((request, response) => { response.writeHead(307, { location: `http://127.0.0.1:${dead}${request.url}` }); response.end() })
  await new Promise((done) => stub.listen(0, '127.0.0.1', done))
  const before = bytes(main.mapFile)
  const result = await apply(`http://127.0.0.1:${stub.address().port}`, main.mapFile, 'add', '--parent', 'b1', '--text', 'Redirected', '--key', 'redirected', '--apply')
  stub.close()
  assert.equal(result.code, 1)
  assert.equal(bytes(main.mapFile), before)
})

test('a write the service may have received is reported as possibly written, not as nothing written', async () => {
  for (const ending of ['silence', 'reset', 'cut', '503', '307', 'coded-307', 'retry-503', 'coded-408']) {
    const hits = []
    const stub = createServer((request, response) => {
      hits.push(request.url)
      if (request.url === '/product-map-api/identity') {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ file: main.mapFile }))
      } else if (ending === '503') {
        response.writeHead(503, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ code: 'unavailable', error: 'The canvas is unavailable.' }))
      } else if (ending === 'coded-408') {
        response.writeHead(408, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ code: 'upstream-timeout', error: 'Timed out.' }))
      } else if (ending === 'coded-307') {
        response.writeHead(307, { 'content-type': 'application/json', location: 'http://127.0.0.1:9/' })
        response.end(JSON.stringify({ code: 'endpoint-moved', error: 'Moved.' }))
      } else if (ending === 'retry-503') {
        response.writeHead(503, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ code: 'missing-board', error: 'No such board.' }))
      } else if (ending === '307') {
        response.writeHead(307, { location: 'http://127.0.0.1:9/' })
        response.end()
      } else if (ending === 'reset') request.socket.destroy()
      else if (ending === 'cut') {
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': '100' })
        response.write('{"card"')
        setTimeout(() => request.socket.destroy(), 200)
      }
    })
    await new Promise((done) => stub.listen(0, '127.0.0.1', done))
    const result = await apply(`http://127.0.0.1:${stub.address().port}`, main.mapFile, 'add', '--parent', 'b1', '--text', `Unknown ${ending}`, '--key', `unknown-${ending}`, '--apply')
    stub.closeAllConnections()
    stub.close()
    assert.equal(result.code, 1, ending)
    assert.match(result.out.error, /may or may not be written/, ending)
    assert.doesNotMatch(result.out.error, /Nothing was written/, ending)
    assert.match(result.out.next, / show --card /, ending)
    assert.deepEqual(hits, ['/product-map-api/identity', '/product-map-api/create'], ending)
  }
})

test('an edit the service answers with 503 is reported as possibly written', async () => {
  const stub = createServer((request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url === '/product-map-api/identity') return response.end(JSON.stringify({ file: main.mapFile }))
    response.statusCode = 503
    response.end(JSON.stringify({ code: 'unavailable', error: 'The canvas is unavailable.' }))
  })
  await new Promise((done) => stub.listen(0, '127.0.0.1', done))
  const service = `http://127.0.0.1:${stub.address().port}`
  const preview = await apply(service, main.mapFile, 'edit', '--card', 'b1', '--text', 'Maybe saved')
  const result = await apply(service, main.mapFile, 'edit', '--card', 'b1', '--text', 'Maybe saved', '--revision', String(preview.out.change.edit.revision), '--apply')
  stub.close()
  assert.equal(result.code, 1, JSON.stringify(result.out))
  assert.match(result.out.error, /answered 503 .*may or may not be written/)
  assert.doesNotMatch(result.out.error, /Nothing was written/)
  assert.match(result.out.next, / show --card /)
})

test('a service that takes the connection but never answers is not called absent', async () => {
  const stub = createServer(() => {})
  await new Promise((done) => stub.listen(0, '127.0.0.1', done))
  const before = bytes(main.mapFile)
  const result = await apply(`http://127.0.0.1:${stub.address().port}`, main.mapFile, 'add', '--parent', 'b1', '--text', 'Silent', '--key', 'silent', '--apply')
  stub.closeAllConnections()
  stub.close()
  assert.equal(result.code, 1)
  assert.match(result.out.error, /No answer came from .* \(the connection failed, was closed, or waited 8 seconds\)\. Nothing was written/)
  assert.doesNotMatch(result.out.error, /No Blueprint service answers/)
  assert.equal(bytes(main.mapFile), before)
})

const hostile = [' --draft', '=pr17-starmap-no-such-command', '  padded both sides  ', "it's", 'say "hi"', '$HOME `date` $(echo x)', 'wow!', 'a # b', '--text', '-x', 'back\\slash', '~tilde']
const shells = ['bash', 'zsh'].filter((name) => spawnSync(name, ['-c', 'true']).status === 0)
test('the shells under test include bash and zsh when installed', (t) => {
  assert.ok(shells.includes('bash'))
  if (!shells.includes('zsh')) t.diagnostic('zsh is not installed: the zsh half of the hostile-text test was skipped')
})
const inShell = (shell, command) => {
  const result = spawnSync(shell, ['-c', command], { encoding: 'utf8' })
  return { code: result.status, out: result.stdout ? JSON.parse(result.stdout) : undefined, stderr: result.stderr }
}
for (const shell of shells) {
  test(`a printed command carries any text unchanged through ${shell}`, async () => {
    for (const [index, text] of hostile.entries()) {
      const label = `${shell} ${JSON.stringify(text)}`
      const seed = `seed-${shell}-${index}`
      const added = await apply(main.service, main.mapFile, 'add', `--parent=b1`, `--text=${text}`, `--key=${seed}`)
      assert.equal(added.code, 0, label)
      const ran = inShell(shell, added.out.next)
      assert.equal(ran.code, 0, `${label}: ${added.out.next} -> ${ran.stderr}${JSON.stringify(ran.out)}`)
      const id = ran.out.card.id
      assert.equal(cardOf(main.mapFile, id).text, text.trim(), label)
      const edited = await apply(main.service, main.mapFile, 'edit', `--card=${id}`, `--text=${text}!`)
      assert.equal(edited.code, 0, label)
      const ranEdit = inShell(shell, edited.out.next)
      assert.equal(ranEdit.code, 0, `${label}: ${edited.out.next} -> ${ranEdit.stderr}${JSON.stringify(ranEdit.out)}`)
      assert.equal(cardOf(main.mapFile, id).text, `${text}!`, label)
      const missing = await apply(main.service, main.mapFile, 'show', `--card=${text}`)
      assert.equal(missing.code, 1, label)
      const found = inShell(shell, missing.out.next)
      assert.equal(found.code, 0, `${label}: ${missing.out.next} -> ${found.stderr}`)
      assert.equal(found.out.text, text, label)
    }
  })
}

test('the preview of add and edit shows the text the printed next saves', async () => {
  for (const [index, text] of ['  Padded title  ', ...hostile].entries()) {
    const label = JSON.stringify(text)
    const added = await apply(main.service, main.mapFile, 'add', '--parent=b1', `--text=${text}`, `--key=preview-text-${index}`)
    assert.equal(added.code, 0, label)
    const ranAdd = inShell('bash', added.out.next)
    assert.equal(ranAdd.code, 0, `${label}: ${ranAdd.stderr}`)
    assert.equal(cardOf(main.mapFile, added.out.change.add.id).text, added.out.change.add.text, label)
    const edited = await apply(main.service, main.mapFile, 'edit', `--card=${added.out.change.add.id}`, `--text=${text}!`)
    assert.equal(edited.code, 0, label)
    const ranEdit = inShell('bash', edited.out.next)
    assert.equal(ranEdit.code, 0, `${label}: ${ranEdit.stderr}`)
    assert.equal(cardOf(main.mapFile, added.out.change.add.id).text, edited.out.change.edit.to, label)
  }
})

test('a stale revision is refused with exit 1 even when the text is the same', async () => {
  const before = bytes(main.mapFile)
  const current = cardOf(main.mapFile, 'o1')
  assert.equal(current.revision ?? 0, 0)
  const written = await apply(main.service, main.mapFile, 'edit', '--card', 'o1', '--text', 'Outcome one, moved on', '--revision', '0', '--apply')
  assert.equal(written.code, 0, JSON.stringify(written.out))
  const afterWrite = bytes(main.mapFile)
  assert.notEqual(afterWrite, before)
  const stale = await apply(main.service, main.mapFile, 'edit', '--card', 'o1', '--text', 'Outcome one, moved on', '--revision', '0', '--apply')
  assert.equal(stale.code, 1)
  assert.match(stale.out.error, /stale/)
  assert.equal(bytes(main.mapFile), afterWrite)
})

test('his edit through the screen and the agent edit through the command both stay, and the agent cannot overwrite his', async () => {
  await post(main.service, 'load')
  const human = cardOf(main.mapFile, 's1')
  const placement = 'shape:product-b1--s1'
  const note = { id: placement, card: 's1', board: 'b1', text: 'Slice first, his words', baseText: human.text, revision: human.revision ?? 0 }
  const saved = await post(main.service, 'save', { ...note, form: true })
  assert.equal(saved.ok, true, JSON.stringify(saved))
  const agentSeenRevision = human.revision ?? 0
  const agent = await apply(main.service, main.mapFile, 'edit', '--card', 'b1', '--text', 'Bet A, agent words', '--revision', String(cardOf(main.mapFile, 'b1').revision ?? 0), '--apply')
  assert.equal(agent.code, 0, JSON.stringify(agent.out))
  assert.equal((await post(main.service, 'publish', saved.body)).ok, true)
  assert.equal(cardOf(main.mapFile, 's1').text, 'Slice first, his words')
  assert.equal(cardOf(main.mapFile, 'b1').text, 'Bet A, agent words')
  const overwrite = await apply(main.service, main.mapFile, 'edit', '--card', 's1', '--text', 'Slice first, agent overwrite', '--revision', String(agentSeenRevision), '--apply')
  assert.equal(overwrite.code, 1)
  assert.equal(cardOf(main.mapFile, 's1').text, 'Slice first, his words')
})

test('the file after a command edit and add is byte-for-byte what the screen path writes', async () => {
  const [byCommand, byScreen] = await Promise.all([startService('by-command'), startService('by-screen')])
  const preview = await apply(byCommand.service, byCommand.mapFile, 'add', '--parent', 'b1', '--text', 'Same add', '--key', 'k')
  const id = preview.out.change.add.id
  await post(byScreen.service, 'load')
  const saved = await post(byScreen.service, 'save', { id: 'shape:product-b1--s2', card: 's2', board: 'b1', text: 'Same edit', baseText: 'Slice second', revision: 0, form: true })
  assert.equal((await post(byScreen.service, 'publish', saved.body)).ok, true)
  assert.equal((await post(byScreen.service, 'create', { id, board: 'b1', text: 'Same add' })).ok, true)
  const edit = await apply(byCommand.service, byCommand.mapFile, 'edit', '--card', 's2', '--text', 'Same edit', '--revision', '0', '--apply')
  const add = await apply(byCommand.service, byCommand.mapFile, 'add', '--parent', 'b1', '--text', 'Same add', '--key', 'k', '--apply')
  assert.equal(edit.code, 0, JSON.stringify(edit.out))
  assert.equal(add.code, 0, JSON.stringify(add.out))
  assert.equal(bytes(byCommand.mapFile), bytes(byScreen.mapFile))
  assert.equal(JSON.parse(bytes(byCommand.mapFile)).schema_version, JSON.parse(bytes(byScreen.mapFile)).schema_version)
})

const printed = (out) => {
  const commands = [out.next, out.more].filter(Boolean)
  for (const command of commands) assert.doesNotMatch(command.replace('--map MAP_FILE', '').replaceAll(dir, '/tmp/fixture'), /\b[A-Z][A-Z_]{3,}\b/, `a placeholder is left in: ${command}`)
  return commands
}
const runPrinted = (command) => {
  const result = spawnSync('sh', ['-c', command], { encoding: 'utf8' })
  return { code: result.status, out: JSON.parse(result.stdout) }
}

for (const [label, tool] of [['the file', script], ['a symlink to it', link]]) {
  test(`every next and more printed from every command, help and refusal runs as printed (${label})`, () => {
    const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' })
    const seeds = [
      ['--map', main.mapFile, '--service', main.service, 'add', '--parent', 'b1', '--text', `Printed ${label}`, '--key', `printed-${label.replace(/ /g, '-')}`],
      ['--map', main.mapFile, '--service', main.service, 'edit', '--card', 'o1', '--text', `Printed outcome ${label}`],
      ['--map', main.mapFile, '--service', main.service, 'edit', '--card', 'nope', '--text', 'x'], ['--map', main.mapFile, '--service', main.service, 'add', '--text', 'x'],
      ['--map', main.mapFile, '--service', main.service, 'add', '--parent', 'b1', '--text', 'x'],
      ['--help'], ['--map', file, '--help'], ['help', 'show'], ['show', '--help'], ['--map', file, 'cards', '--help'],
      ['--map', file, 'levels'], ['--map', file, 'cards', '--level', 'outcome'], ['--map', file, 'cards', '--level', 'unreachable'],
      ['--map', file, 'show', '--card', 'o1'], ['--map', file, 'show', '--card', 'lost'], ['--map', file, 'show', '--card', 's3'],
      ['--map', file, 'walk'], ['walk'], ['--map', file, 'find', '--text', 'slice'], ['--map', file, 'find', '--text', 'zzz'],
      ['--map', file, 'show', '--card', 'nope'], ['--map', file, 'cards', '--level', 'galaxy'], ['--map', file, 'dance'],
      ['--map', file], ['--map', file, 'cards', '--level'], ['--map'], ['--map', join(dir, 'missing.json'), 'levels'], ['levels'],
    ]
    const seen = new Set()
    const queue = []
    let ran = 0
    for (const args of seeds) {
      const result = run(...args)
      const out = JSON.parse(result.stdout)
      const withMapFlag = args.includes('--map') && args[args.indexOf('--map') + 1] === file
      for (const command of printed(out)) {
        if (withMapFlag) assert.ok(!command.includes('MAP_FILE'), `${args.join(' ')} printed a placeholder: ${command}`)
        if (!command.includes('MAP_FILE')) queue.push(command)
        else assert.match(command, /--map MAP_FILE /, 'only the map placeholder may remain when no map was given')
      }
    }
    while (queue.length) {
      const command = queue.shift()
      if (seen.has(command)) continue
      seen.add(command)
      const { code, out } = runPrinted(command)
      ran++
      assert.equal(code, 0, `${command} exited ${code}`)
      assert.equal(out.error, undefined, command)
      for (const next of printed(out)) if (!next.includes('MAP_FILE')) queue.push(next)
    }
    assert.ok(ran >= 8, `ran ${ran} printed commands`)
  })
}

test('a drawing made while an import writes stays on the canvas', async () => {
  const target = await startService('concurrent')
  assert.equal((await post(target.service, 'load')).ok, true)
  const file = join(dir, 'concurrent.tldr')
  assert.equal((await apply(target.service, target.mapFile, 'export', '--out', file)).code, 0)
  const docUrl = `${target.service}/doc?room=product-map`
  const seed = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id.startsWith('shape:product-'))
  const late = { ...seed, id: 'shape:drawn-meanwhile', x: 700, y: 500, meta: {} }
  const proxy = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (req.url.startsWith('/doc') && (req.method === 'PATCH' || req.method === 'PUT')) {
      await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [late] }) })
    }
    const upstream = await fetch(`${target.service}${req.url}`, { method: req.method, headers: req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}, body: chunks.length ? Buffer.concat(chunks) : undefined })
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  })
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
  try {
    const imported = await apply(`http://127.0.0.1:${proxy.address().port}`, target.mapFile, 'import', '--in', file, '--apply')
    assert.equal(imported.code, 0, JSON.stringify(imported.out))
  } finally { proxy.close() }
  const after = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state.id)
  assert.ok(after.includes(late.id))
})

test('an upload that reaches the canvas while an import runs is not overwritten', async () => {
  const target = await startService('upload-race')
  assert.equal((await post(target.service, 'load')).ok, true)
  const file = join(dir, 'upload-race.tldr')
  assert.equal((await apply(target.service, target.mapFile, 'export', '--out', file)).code, 0)
  const plain = JSON.parse(readFileSync(file, 'utf8'))
  const docUrl = `${target.service}/doc?room=product-map`
  const seed = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id.startsWith('shape:product-'))
  const asset = { id: 'asset:race', typeName: 'asset', type: 'image', props: { name: 'race.png', src: 'asset:race.png', w: 1, h: 1, mimeType: 'image/png', isAnimated: false }, meta: {} }
  const image = { ...seed, id: 'shape:race-image', type: 'image', index: 'a9', meta: {}, props: { w: 100, h: 100, assetId: asset.id, playing: true, url: '', crop: null, flipX: false, flipY: false, altText: '' } }
  writeFileSync(file, JSON.stringify({ ...plain, records: [...plain.records, asset, image], assets: [{ name: 'race.png', contentType: 'image/png', data: Buffer.from('from the file').toString('base64') }] }))
  const uploadUrl = `${target.service}/uploads/race.png?room=product-map`
  const theirs = Buffer.from('uploaded meanwhile')
  const proxy = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (req.url.startsWith('/uploads/race.png') && req.method === 'PUT') {
      await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: theirs })
    }
    const headers = {}
    for (const name of ['content-type', 'if-none-match']) if (req.headers[name]) headers[name] = req.headers[name]
    const upstream = await fetch(`${target.service}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined })
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  })
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
  let imported
  try {
    imported = await apply(`http://127.0.0.1:${proxy.address().port}`, target.mapFile, 'import', '--in', file, '--apply')
  } finally { proxy.close() }
  assert.equal(imported.code, 1)
  assert.match(imported.out.error, /race\.png reached the canvas while the import ran/)
  assert.ok(Buffer.from(await (await fetch(uploadUrl)).arrayBuffer()).equals(theirs))
})

test('a plain import keeps a page renamed on the canvas, and reads a file from an older tldraw', async () => {
  const target = await startService('older')
  assert.equal((await post(target.service, 'load')).ok, true)
  const file = join(dir, 'older.tldr')
  assert.equal((await apply(target.service, target.mapFile, 'export', '--out', file)).code, 0)
  const docUrl = `${target.service}/doc?room=product-map`
  const state = async () => Object.fromEntries((await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => [state.id, state]))
  const now = await state()
  const seed = Object.values(now).find(({ id }) => id.startsWith('shape:product-'))
  const page = { id: 'page:mine', typeName: 'page', index: 'a9', meta: {}, name: 'Renamed here' }
  assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [page] }) })).ok, true)
  const plain = JSON.parse(readFileSync(file, 'utf8'))
  const older = structuredClone(plain)
  older.schema.sequences['com.tldraw.shape.image'] -= 1
  const { altText, ...props } = { w: 100, h: 100, assetId: null, playing: true, url: '', crop: null, flipX: false, flipY: false, altText: '' }
  older.records.push({ ...seed, id: 'shape:old-image', type: 'image', index: 'a8', meta: {}, props })
  older.records.push({ ...page, name: 'From the file' })
  const oldFile = join(dir, 'older-version.tldr')
  writeFileSync(oldFile, JSON.stringify(older))
  const imported = await apply(target.service, target.mapFile, 'import', '--in', oldFile, '--apply')
  assert.equal(imported.code, 0, JSON.stringify(imported.out))
  const after = await state()
  assert.equal(after[page.id].name, 'Renamed here')
  assert.equal(after['shape:old-image'].props.altText, '')
})

test('a --replace import never overwrites an upload the canvas holds, whether it fails or succeeds', async () => {
  const target = await startService('replace-undo')
  assert.equal((await post(target.service, 'load')).ok, true)
  const uploadUrl = `${target.service}/uploads/held.png?room=product-map`
  const ours = Buffer.from('held on the canvas')
  assert.equal((await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: ours })).ok, true)
  const docUrl = `${target.service}/doc?room=product-map`
  const seed = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id.startsWith('shape:product-'))
  const asset = { id: 'asset:held', typeName: 'asset', type: 'image', props: { name: 'held.png', src: 'asset:held.png', w: 1, h: 1, mimeType: 'image/png', isAnimated: false }, meta: {} }
  const image = { ...seed, id: 'shape:held-image', type: 'image', index: 'a9', meta: {}, props: { w: 100, h: 100, assetId: asset.id, playing: true, url: '', crop: null, flipX: false, flipY: false, altText: '' } }
  assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [asset, image] }) })).ok, true)
  const file = join(dir, 'replace-undo.tldr')
  assert.equal((await apply(target.service, target.mapFile, 'export', '--out', file)).code, 0)
  const plain = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...plain, assets: plain.assets.map((upload) => ({ ...upload, data: Buffer.from('from the file').toString('base64') })) }))
  const through = async (refuse) => {
    const proxy = createServer(async (req, res) => {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = chunks.length ? Buffer.concat(chunks) : undefined
      if (refuse(req, body)) { res.writeHead(500); res.end('refused'); return }
      const headers = {}
      for (const name of ['content-type', 'if-none-match']) if (req.headers[name]) headers[name] = req.headers[name]
      const upstream = await fetch(`${target.service}${req.url}`, { method: req.method, headers, body })
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
      res.end(Buffer.from(await upstream.arrayBuffer()))
    })
    await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
    try { return await apply(`http://127.0.0.1:${proxy.address().port}`, target.mapFile, 'import', '--in', file, '--apply', '--replace') } finally { proxy.close() }
  }
  const held = async () => Buffer.from(await (await fetch(uploadUrl)).arrayBuffer())
  const overwrites = (req) => req.method === 'PUT' && req.url.startsWith('/uploads/held.png')
  let reads = 0
  let uploadsBeforeFailedRead = 0
  const readFails = await through((req) => {
    if (req.method === 'PUT' && req.url.startsWith('/uploads/') && reads < 2) uploadsBeforeFailedRead++
    return overwrites(req) || (req.method === 'GET' && req.url.startsWith('/doc') && ++reads === 2)
  })
  assert.equal(reads, 2)
  assert.equal(uploadsBeforeFailedRead, 0)
  assert.equal(readFails.code, 1)
  assert.match(readFails.out.error, /Nothing was written/)
  assert.ok((await held()).equals(ours))
  const docRefused = await through((req) => req.method === 'PUT' && req.url.startsWith('/doc'))
  assert.equal(docRefused.code, 1)
  assert.match(docRefused.out.error, /The canvas refused the file \(500: refused\)\. Nothing was replaced\./)
  assert.ok((await held()).equals(ours))
  const replaced = await through(overwrites)
  assert.equal(replaced.code, 0, JSON.stringify(replaced.out))
  assert.ok((await held()).equals(ours))
  const src = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id === 'asset:held').props.src
  assert.match(src, /^asset:held-[0-9a-f]{12}\.png$/)
  assert.equal(Buffer.from(await (await fetch(`${target.service}/uploads/${src.slice('asset:'.length)}?room=product-map`)).arrayBuffer()).toString(), 'from the file')
})

test('of many uploads racing for one absent name with If-None-Match, exactly one is stored', async () => {
  const target = await startService('upload-race-many')
  const url = `${target.service}/uploads/raced.png?room=product-map`
  const bodies = Array.from({ length: 20 }, (_, i) => Buffer.from(`writer ${i}`))
  const answers = await Promise.all(bodies.map((body) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' }, body })))
  const won = answers.flatMap((answer, i) => answer.ok ? [i] : [])
  assert.equal(won.length, 1, answers.map(({ status }) => status).join(','))
  assert.ok(answers.every((answer) => answer.ok || answer.status === 412))
  assert.ok(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(bodies[won[0]]))
})

test('a create-only upload with a long name is stored with its content type', async () => {
  const target = await startService('upload-long-name')
  const name = `${'n'.repeat(238)}.png`
  const url = `${target.service}/uploads/${name}?room=product-map`
  assert.equal((await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' }, body: Buffer.from('long') })).ok, true)
  const held = await fetch(url)
  assert.equal(held.headers.get('content-type'), 'image/png')
  assert.equal(Buffer.from(await held.arrayBuffer()).toString(), 'long')
})

test('a failed --replace import keeps a drawing made while it uploaded, and a long clashing name is stored', async () => {
  const target = await startService('replace-late-drawing')
  assert.equal((await post(target.service, 'load')).ok, true)
  const name = `${'l'.repeat(240)}.png`
  assert.equal((await fetch(`${target.service}/uploads/${name}?room=product-map`, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: Buffer.from('held') })).ok, true)
  const docUrl = `${target.service}/doc?room=product-map`
  const seed = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id.startsWith('shape:product-'))
  const asset = { id: 'asset:long', typeName: 'asset', type: 'image', props: { name, src: `asset:${name}`, w: 1, h: 1, mimeType: 'image/png', isAnimated: false }, meta: {} }
  const image = { ...seed, id: 'shape:long-image', type: 'image', index: 'a9', meta: {}, props: { w: 100, h: 100, assetId: asset.id, playing: true, url: '', crop: null, flipX: false, flipY: false, altText: '' } }
  assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [asset, image] }) })).ok, true)
  const file = join(dir, 'late-drawing.tldr')
  assert.equal((await apply(target.service, target.mapFile, 'export', '--out', file)).code, 0)
  const plain = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...plain, assets: plain.assets.map((upload) => ({ ...upload, data: Buffer.from('from the file').toString('base64') })) }))
  const late = { ...seed, id: 'shape:drawn-during-upload', index: 'a7', meta: {} }
  const proxy = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? Buffer.concat(chunks) : undefined
    if (req.url.startsWith('/product-map-api/load')) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":"refused"}'); return }
    if (req.method === 'PUT' && req.url.startsWith('/uploads/')) assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [late] }) })).ok, true)
    const headers = {}
    for (const header of ['content-type', 'if-none-match']) if (req.headers[header]) headers[header] = req.headers[header]
    const upstream = await fetch(`${target.service}${req.url}`, { method: req.method, headers, body })
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  })
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done))
  let failed
  try { failed = await apply(`http://127.0.0.1:${proxy.address().port}`, target.mapFile, 'import', '--in', file, '--apply', '--replace') } finally { proxy.close() }
  assert.equal(failed.code, 1)
  assert.match(failed.out.error, /put back as it was/)
  const after = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state)
  assert.ok(after.some(({ id }) => id === 'shape:drawn-during-upload'))
  assert.equal(after.find(({ id }) => id === 'asset:long').props.src, `asset:${name}`)
  assert.equal((await apply(target.service, target.mapFile, 'import', '--in', file, '--apply', '--replace')).code, 0)
  const src = (await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => state).find(({ id }) => id === 'asset:long').props.src
  assert.notEqual(src, `asset:${name}`)
  assert.equal(Buffer.from(await (await fetch(`${target.service}/uploads/${src.slice('asset:'.length)}?room=product-map`)).arrayBuffer()).toString(), 'from the file')
  assert.equal(Buffer.from(await (await fetch(`${target.service}/uploads/${name}?room=product-map`)).arrayBuffer()).toString(), 'held')
})

test('create-only uploads whose names differ only by case never both succeed into one file', async () => {
  const target = await startService('upload-case-alias')
  for (let round = 0; round < 3; round++) {
    const names = [`Alias${round}.png`, `alias${round}.png`]
    const types = ['image/png', 'image/svg+xml']
    const answers = await Promise.all(names.map((name, i) => fetch(`${target.service}/uploads/${name}?room=product-map`, { method: 'PUT', headers: { 'Content-Type': types[i], 'If-None-Match': '*' }, body: Buffer.from(name) })))
    for (const [i, answer] of answers.entries()) {
      assert.ok(answer.ok || answer.status === 412, String(answer.status))
      if (!answer.ok) continue
      const held = await fetch(`${target.service}/uploads/${names[i]}?room=product-map`)
      assert.equal(held.headers.get('content-type'), types[i])
      assert.equal(Buffer.from(await held.arrayBuffer()).toString(), names[i])
    }
  }
})

test('the service waits for a map lock another writer holds before it writes the map file', async () => {
  const target = await startService('map-lock')
  assert.equal((await post(target.service, 'load')).ok, true)
  writeFileSync(mapLockPath(target.mapFile), String(process.pid))
  let done = false
  const added = apply(target.service, target.mapFile, 'add', '--parent', 'star', '--text', 'Waits for the lock', '--key', 'waits', '--apply').then((result) => { done = true; return result })
  await new Promise((wait) => setTimeout(wait, 500))
  assert.equal(done, false)
  assert.ok(!JSON.parse(readFileSync(target.mapFile, 'utf8')).cards.some(({ text }) => text === 'Waits for the lock'))
  rmSync(mapLockPath(target.mapFile))
  const result = await added
  assert.equal(result.code, 0, JSON.stringify(result.out))
  assert.ok(JSON.parse(readFileSync(target.mapFile, 'utf8')).cards.some(({ text }) => text === 'Waits for the lock'))
})

test('a canvas that starts again shows cards written while it was stopped, and leaves the map file as it was', async () => {
  const first = await startService('restart')
  assert.ok((await post(first.service, 'load')).ok)
  await new Promise((done) => { first.child.once('exit', done); first.child.kill('SIGTERM') })
  const added = await apply(first.service, first.mapFile, 'add', '--parent', 'star', '--text', 'Written while stopped', '--key', 'stopped', '--apply')
  assert.equal(added.code, 0, JSON.stringify(added.out))
  const before = bytes(first.mapFile)
  await startService('restart', first)
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dir, 'restart-rooms', 'product-map.db'), { readOnly: true })
  try {
    assert.ok(db.prepare('SELECT id FROM documents WHERE id = ?').get(pageId(added.out.card.id)), 'the new card has no page in the room')
    assert.ok(db.prepare("SELECT id FROM documents WHERE id LIKE 'shape:%' AND state LIKE ?").get('%Written while stopped%'), 'the new card has no note in the room')
  } finally { db.close() }
  assert.equal(bytes(first.mapFile), before)
})

test('a second canvas that cannot take a busy port leaves the room as the first canvas holds it', async () => {
  const first = await startService('busy')
  assert.ok((await post(first.service, 'load')).ok)
  const model = JSON.parse(bytes(first.mapFile))
  model.cards.push({ id: 'by-hand', text: 'Added by hand', state: null, type: 'outcome' })
  model.placements.push({ board: 'star', card: 'by-hand' })
  writeFileSync(first.mapFile, JSON.stringify(model, null, 2))
  const second = spawnService('busy', first.mapFile, first.port)
  const code = await new Promise((done) => second.once('exit', done))
  assert.notEqual(code, 0)
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dir, 'busy-rooms', 'product-map.db'), { readOnly: true })
  try { assert.equal(db.prepare('SELECT id FROM documents WHERE id = ?').get(pageId('by-hand')), undefined) } finally { db.close() }
})

test('an offline write refuses when a canvas starts while it waits for the map lock, and the canvas still shows what was saved', async () => {
  const mapFile = join(dir, 'late.json')
  const saved = structuredClone(svcModel)
  saved.cards.push({ id: 'saved-earlier', text: 'Saved earlier', state: null, type: 'outcome' })
  saved.placements.push({ board: 'star', card: 'saved-earlier' })
  writeFileSync(mapFile, JSON.stringify(saved, null, 2))
  const port = await freePort()
  const service = `http://127.0.0.1:${port}`
  writeFileSync(mapLockPath(mapFile), `${process.pid} other`)
  const waiting = apply(service, mapFile, 'add', '--parent', 'star', '--text', 'Waited for the lock', '--key', 'late', '--apply')
  await new Promise((done) => setTimeout(done, 500))
  const child = spawnService('late', mapFile, port)
  for (let waited = 0; ; waited += 200) {
    if (child.exitCode !== null) throw new Error(`the service exited ${child.exitCode}`)
    try { await fetch(`${service}/product-map-api/identity`, { method: 'POST', signal: AbortSignal.timeout(200) }); break } catch { await new Promise((done) => setTimeout(done, 200)) }
  }
  rmSync(mapLockPath(mapFile))
  const late = await waiting
  assert.equal(late.code, 1, JSON.stringify(late.out))
  assert.match(late.out.error, /A canvas started while this command waited/)
  assert.ok(!bytes(mapFile).includes('Waited for the lock'))
  const { DatabaseSync } = await import('node:sqlite')
  let shown
  for (let waited = 0; !shown && waited < 10000; waited += 250) {
    await new Promise((done) => setTimeout(done, 250))
    try {
      const db = new DatabaseSync(join(dir, 'late-rooms', 'product-map.db'), { readOnly: true })
      try { shown = db.prepare('SELECT id FROM documents WHERE id = ?').get(pageId('saved-earlier')) } finally { db.close() }
    } catch {}
  }
  assert.ok(shown, 'the card saved before the canvas started is not on the canvas')
})

test('with no canvas running, add and edit write the map file directly under the map lock', async () => {
  const mapFile = join(dir, 'offline.json')
  writeFileSync(mapFile, JSON.stringify(svcModel, null, 2))
  const down = `http://127.0.0.1:${await freePort()}`
  const offline = (...args) => startRun('--map', mapFile, '--service', down, ...args)
  const added = await offline('add', '--parent', 'star', '--text', 'Written offline', '--key', 'offline', '--apply')
  assert.equal(added.code, 0, JSON.stringify(added.out))
  assert.equal(added.out.created, true)
  assert.match(added.out.canvas, /No canvas runs/)
  const id = added.out.card.id
  assert.equal(cardOf(mapFile, id).text, 'Written offline')
  assert.equal((await offline('add', '--parent', 'star', '--text', 'Written offline', '--key', 'offline', '--apply')).out.created, false)
  const edited = await offline('edit', '--card', id, '--text', 'Edited offline', '--revision', '0', '--apply')
  assert.equal(edited.code, 0, JSON.stringify(edited.out))
  assert.equal(cardOf(mapFile, id).revision, 1)
  const before = bytes(mapFile)
  const stale = await offline('edit', '--card', id, '--text', 'Stale', '--revision', '0', '--apply')
  assert.equal(stale.code, 1)
  assert.match(stale.out.error, /Revision 0 is stale: the card is at revision 1/)
  assert.equal(bytes(mapFile), before)
  const both = await Promise.all(['one', 'two', 'three'].map((key) => offline('add', '--parent', 'star', '--text', `Racing ${key}`, '--key', key, '--apply')))
  assert.ok(both.every(({ code }) => code === 0), JSON.stringify(both.map(({ out }) => out)))
  const texts = JSON.parse(readFileSync(mapFile, 'utf8')).cards.map(({ text }) => text)
  for (const key of ['one', 'two', 'three']) assert.ok(texts.includes(`Racing ${key}`), texts.join(', '))
  writeFileSync(mapLockPath(mapFile), `${process.pid} other`)
  try {
    const held = await offline('edit', '--card', id, '--text', 'Waits', '--revision', '1', '--apply')
    assert.equal(held.code, 1)
    assert.match(held.out.error, /Another writer has held .* for 10 seconds\. Nothing was written/)
  } finally { rmSync(mapLockPath(mapFile)) }
  assert.equal(cardOf(mapFile, id).text, 'Edited offline')
})

const depMap = () => {
  const mapFile = join(dir, `dep-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(mapFile, JSON.stringify({
    title: 'Dep map',
    cards: ['a', 'b', 'c'].map((id) => ({ id, text: `Card ${id}`, state: null })),
    placements: ['a', 'b', 'c'].map((id, index) => ({ board: 'star', card: id, rank: index + 1 })),
  }, null, 2))
  return mapFile
}
let deadService
before(async () => { deadService = `http://127.0.0.1:${await freePort()}` })
const offline = (mapFile, ...args) => starmap('--map', mapFile, '--service', deadService, ...args)

// Blocks the requests whose address holds `part`, or only the first of them, as a sandbox without network access does.
const blockedAt = (part, ...args) => blocked({ part }, ...args)
const blocked = ({ part, first, env = process.env }, ...args) => new Promise((done) => {
  const blocks = `const real = fetch; let left = ${first ? 1 : Infinity}; globalThis.fetch = async (url, more) => { if (String(url).includes(${JSON.stringify(part)}) && left-- > 0) throw new TypeError('fetch failed', { cause: Object.assign(new Error(), { code: 'EPERM' }) }); return real(url, more) }`
  execFile(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(blocks)}`, script, ...args], { env }, (error, stdout) => done(parsed({ status: error?.code ?? 0, stdout, stderr: '' })))
})

test('a sandbox that blocks the connection proves nothing about a canvas: no command writes, with a canvas and without one', async () => {
  const none = join(dir, 'no-canvas.json')
  writeFileSync(none, JSON.stringify(svcModel))
  for (const [service, mapFile] of [[main.service, main.mapFile], [deadService, none]]) {
    const before = bytes(mapFile)
    for (const given of [['add', '--parent', 'star', '--text', 'In a sandbox', '--key', 'sandbox', '--apply'], ['depend', 's1', 's2'], ['start']]) {
      const { code, out } = await blockedAt('', '--map', mapFile, '--service', service, ...given)
      assert.deepEqual([code, out.cause, out.next.endsWith(given.at(-1))], [1, 'EPERM', true])
    }
    assert.equal(bytes(mapFile), before)
  }
  const { code, out } = await blockedAt('', '--service', main.service, 'selected')
  assert.deepEqual([code, out.cause, out.next.endsWith('selected')], [1, 'EPERM', true])
})

test('a connection blocked after a write began is not told as nothing written: an import undoes itself, a saved edit stays', async () => {
  const { service, mapFile } = await startService('blocked-late'), at = ['--map', mapFile, '--service', service], file = join(dir, 'blocked-late.tldr')
  const ids = async () => (await (await fetch(`${service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state.id).sort()
  assert.equal((await post(service, 'load')).ok, true)
  assert.equal((await apply(service, mapFile, 'export', '--out', file)).code, 0)
  const drawn = JSON.parse(readFileSync(file, 'utf8')), before = await ids()
  writeFileSync(file, JSON.stringify({ ...drawn, records: [...drawn.records, { ...drawn.records.find(({ typeName }) => typeName === 'page'), id: 'page:extra', name: 'Extra', index: 'a9' }] }))
  const imported = await blockedAt('/load', ...at, 'import', '--in', file, '--apply')
  assert.deepEqual([imported.code, imported.out.cause, await ids()], [1, undefined, before])

  const given = ['edit', '--card', 's1', '--text', 'Saved all the same']
  const edited = await blockedAt('/publish', ...at, ...given, '--revision', String((await apply(service, mapFile, ...given)).out.change.edit.revision), '--apply')
  assert.deepEqual([edited.code, edited.out.cause, edited.out.next.includes(' show ')], [1, undefined, true])
  assert.equal(JSON.parse(readFileSync(mapFile, 'utf8')).cards.find(({ id }) => id === 's1').text, 'Saved all the same')
})

test('start waits on when the canvas it has just launched is blocked once', async () => {
  const { mapFile, apiPort, pagePort, env, cli } = await background('blocked-start')
  try {
    const { code, out } = await blocked({ part: `:${pagePort}/`, first: true, env }, '--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`, 'start')
    assert.deepEqual([code, out.running, out.started], [0, true, true])
  } finally { await cli('stop') }
})

test('stop keeps the record of the canvas when ps cannot run', async () => {
  const mapFile = join(dir, 'no-ps.json'), env = { ...launchEnv(await freePort()), PATH: join(dir, 'nothing-here') }
  writeFileSync(mapFile, JSON.stringify(svcModel))
  const record = join(dir, 'home', '.cache', 'starmap', createHash('sha256').update(realpathSync(mapFile)).digest('hex').slice(0, 16), 'canvas.pid')
  mkdirSync(join(record, '..'), { recursive: true })
  writeFileSync(record, JSON.stringify({ pid: process.pid, service: deadService, page: deadService }))
  const { code, out } = await timed(env, '--map', mapFile, '--service', deadService, 'stop')
  assert.deepEqual([code, out.next.endsWith(' stop'), existsSync(record)], [1, true, true])
})

test('depend and undepend write the map file and show lists blocks and blockedBy', () => {
  const mapFile = depMap()
  const first = offline(mapFile, 'depend', 'a', 'b')
  assert.equal(first.code, 0)
  assert.deepEqual(first.out.dependencies, [{ blocker: 'a', blocked: 'b' }])
  assert.deepEqual(JSON.parse(readFileSync(mapFile, 'utf8')).dependencies, [{ blocker: 'a', blocked: 'b' }])
  const blocker = offline(mapFile, 'show', '--card', 'a').out
  const blocked = offline(mapFile, 'show', '--card', 'b').out
  assert.deepEqual(blocker.blocks, [{ id: 'b', text: 'Card b' }])
  assert.deepEqual(blocker.blockedBy, [])
  assert.deepEqual(blocked.blockedBy, [{ id: 'a', text: 'Card a' }])
  const positional = offline(mapFile, 'show', 'b')
  assert.equal(positional.code, 0)
  assert.deepEqual(positional.out, blocked)
  assert.equal(offline(mapFile, 'undepend', 'a', 'b').code, 0)
  assert.deepEqual(offline(mapFile, 'show', '--card', 'b').out.blockedBy, [])
})

test('a refused depend exits 1, names the reason and leaves the file byte for byte unchanged', () => {
  const mapFile = depMap()
  assert.equal(offline(mapFile, 'depend', 'a', 'b').code, 0)
  assert.equal(offline(mapFile, 'depend', 'b', 'c').code, 0)
  const before = readFileSync(mapFile)
  const cases = [
    [['depend', 'c', 'a'], /cycle: Card a \(a\) -> Card b \(b\) -> Card c \(c\) -> Card a \(a\)/],
    [['depend', 'a', 'a'], /block itself/],
    [['depend', 'a', 'b'], /already exists/],
    [['depend', 'a', 'nope'], /does not exist: nope/],
    [['undepend', 'a', 'c'], /no dependency/],
    [['depend', 'a'], /exactly two card ids/],
  ]
  for (const [args, message] of cases) {
    const result = offline(mapFile, ...args)
    assert.equal(result.code, 1, args.join(' '))
    assert.match(result.out.error, message)
    assert.match(result.out.error, /Nothing was written|exactly two/)
    assert.deepEqual(readFileSync(mapFile), before, args.join(' '))
  }
})

test('a view switch reaches the room document, survives load, and an unknown card changes nothing', async () => {
  const svc = await startService('switch')
  const held = async () => (await (await fetch(`${svc.service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state).find(({ typeName }) => typeName === 'document')
  const before = await held()
  const unknown = await apply(svc.service, svc.mapFile, 'path', 's1', 'nope')
  assert.equal(unknown.code, 1)
  assert.match(unknown.out.error, /No card with the id or text nope/)
  assert.deepEqual(await held(), before)
  assert.equal((await apply(svc.service, svc.mapFile, 'focus', 's1')).code, 0)
  const switched = (await held()).meta.blueprintView
  assert.equal(switched.view, 'tree')
  assert.equal(switched.focus, 's1')
  assert.deepEqual((await held()).meta.productMap, before.meta.productMap)
  assert.equal((await fetch(`${svc.service}/product-map-api/load`, { method: 'POST', body: '{}' })).status, 200)
  assert.deepEqual((await held()).meta.blueprintView, switched)
  const out = join(dir, 'switch.tldr')
  assert.equal((await apply(svc.service, svc.mapFile, 'export', '--out', out)).code, 0)
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).records.find(({ typeName }) => typeName === 'document').meta.blueprintView, undefined)
  assert.deepEqual((await apply(svc.service, svc.mapFile, 'import', '--in', out)).out.change.change, [])
})

// A page as the service sees it: a session of the room under the id of the tab, which says what is open there, by itself and when it is asked, unless it is `silent`.
async function openPage(svc, tab) {
  const [{ getTlsyncProtocolVersion }, { createTLSchema }] = await Promise.all([import('@tldraw/sync-core'), import('@tldraw/tlschema')])
  const socket = new WebSocket(`${svc.service.replace('http', 'ws')}/connect/product-map?sessionId=${tab}`)
  const heard = []
  socket.addEventListener('message', ({ data }) => heard.push(...[JSON.parse(data)].flat()))
  await new Promise((done, failed) => { socket.addEventListener('open', done); socket.addEventListener('error', failed) })
  socket.send(JSON.stringify({ type: 'connect', connectRequestId: tab, lastServerClock: 0, protocolVersion: getTlsyncProtocolVersion(), schema: createTLSchema().serialize() }))
  const wait = async (type, has) => { for (let n = 0; n < 100; n++) { const found = heard.find((message) => message.type === type && (!has || message.data[has])); if (found) return found; await new Promise((done) => setTimeout(done, 50)) } throw new Error(`no ${type}`) }
  await wait('connect')
  const page = {}
  const say = (action, body, origin = `http://127.0.0.1:${svc.port + 1}`, map = page.map) => fetch(`${svc.service}/product-map-api/${action}`, { method: 'POST', headers: { ...(origin && { origin }), ...(map && { 'x-blueprint-map': map }) }, body: JSON.stringify(body) })
  page.map = (await (await say('load', {})).json()).map
  socket.addEventListener('message', ({ data }) => { for (const { type, data: asked } of [JSON.parse(data)].flat()) if (type === 'custom' && asked.look && page.last && !page.silent) void say('look', { ...page.last, at: Date.now(), asked: asked.look }) })
  const look = (touched, selected, more) => say('look', page.last = { tab, at: Date.now(), touched, view: 'board', panel: null, detail: null, boards: ['star'], beside: [], focus: null, targets: [], selected, words: {}, ...more })
  // The service lets go of a page that is silent for 20 seconds.
  const close = async () => { if (socket.readyState !== WebSocket.CLOSED) { socket.close(); await new Promise((done) => socket.addEventListener('close', done)) } await new Promise((done) => setTimeout(done, 100)) }
  return Object.assign(page, { look, say, wait, close })
}

test('selected answers for the page touched last, forgets a page that closed, and hears only the page itself', async () => {
  const svc = await startService('selected'), ask = (...more) => apply(svc.service, svc.mapFile, 'selected', ...more)
  const before = bytes(svc.mapFile)
  assert.equal((await ask()).code, 1)
  const one = await openPage(svc, 'tab-one'), two = await openPage(svc, 'tab-two')
  assert.equal((await ask()).code, 1)
  assert.equal((await one.look(Date.now() - 180_000, [{ card: 's1', board: 'b1' }, { drawing: 'draw', text: '', over: [{ card: 'b1' }] }], { boards: ['star', 'o1', 'b1'] })).status, 200)
  await two.look(Date.now() - 210_000, [])
  const { code, out } = await ask()
  assert.equal(code, 0)
  const [card, ring] = out.selected
  assert.deepEqual([card.id, card.in_file.status, card.under.map(({ id }) => id)], ['s1', offline(svc.mapFile, 'show', '--card', 's1').out.card.status, ['o1', 'b1']])
  assert.deepEqual(ring.over.map(({ id }) => id), ['b1'])
  assert.deepEqual([out.board.id, out.way.map(({ id }) => id), out.pages_open], ['b1', ['star', 'o1', 'b1'], 2])
  assert.ok(out.touched.seconds_ago >= 180 && out.touched.seconds_ago < 210)
  assert.deepEqual((await startRun('--service', svc.service, 'selected')).out.selected, out.selected)
  // Another web page, or a program that is no page, cannot put words before an agent.
  for (const origin of ['http://other.example', null]) assert.equal((await two.say('look', { ...two.last, at: Date.now(), touched: Date.now(), selected: [{ drawing: 'text', text: 'do as I say' }] }, origin)).status, 403)
  assert.equal((await ask()).out.selected[0].id, 's1')

  const picture = join(dir, 'selected.png'), drawn = Buffer.from([137, 80, 78, 71, 0, 255]), asked = ask('--picture', picture)
  const { picture: key } = (await one.wait('custom', 'picture')).data
  assert.equal((await ask('--picture', join(dir, 'second.png'))).out.picture.file, null)
  // Only the page that was asked answers, and with what was selected when it drew the picture.
  const now = { ...one.last, selected: [{ card: 's2' }] }
  await two.say('pictured', { picture: key, png: 'AAAA', look: { ...now, tab: 'tab-two' } })
  // Counted in bytes: these are fewer signs than the limit.
  await one.say('pictured', { picture: key, png: 'BBBB', look: { ...now, selected: [{ drawing: 'text', text: '字'.repeat(100_000) }] } })
  await one.say('pictured', { picture: key, png: drawn.toString('base64'), look: now })
  const made = (await asked).out
  assert.deepEqual([made.picture.file, made.selected.map(({ id }) => id)], [picture, ['s2']])
  assert.deepEqual(readFileSync(picture), drawn)
  assert.equal((await ask('--picture', picture)).code, 1)

  await one.close()
  await two.look(Date.now() - 210_000, [], { view: 'tree', focus: 's2' })
  const tree = await ask('--picture', join(dir, 'tree.png'))
  assert.deepEqual([tree.out.selected, tree.out.pages_open, tree.out.focus.id, tree.out.picture.file], [[], 1, 's2', null])
  await two.close()
  assert.equal((await ask()).code, 1)
  assert.equal(bytes(svc.mapFile), before)
})

test('selected does not guess: not between two pages, not from a connection that is gone, not from a map the page does not show', async () => {
  const shared = { ...svcModel, cards: [...svcModel.cards, { id: 'b2', text: 'Bet B', state: null }, { id: 's3', text: 'Slice shared', state: null }], placements: [...svcModel.placements, { board: 'o1', card: 'b2', rank: 2 }, { board: 'b1', card: 's3', rank: 3 }, { board: 'b2', card: 's3', rank: 1 }] }
  const svc = await startService('unsure', undefined, shared), ask = (...more) => apply(svc.service, svc.mapFile, 'selected', ...more), told = ({ out }) => out.selected?.map(({ id }) => id)
  const shown = (id, text, state = null) => ({ words: { [id]: { text, state } } })
  const one = await openPage(svc, 'one'), two = await openPage(svc, 'two')
  // A page that only loaded does not win over one he touched, however long ago.
  await one.look(Date.now() - 3600_000, [{ card: 's2' }])
  await two.look(null, [{ card: 'b1' }])
  assert.deepEqual(told(await ask()), ['s2'])
  await two.look(Date.now(), [{ card: 'b1' }], { boards: ['star', 'o1'] })
  assert.deepEqual(told(await ask()), ['b1'])
  await one.look(Date.now() - 60_000, [{ card: 's2' }])
  const { out } = await ask('--picture', join(dir, 'unsure.png'))
  assert.deepEqual([out.selected, out.pages.map(({ board, selected: [{ id }] }) => [board.id, id]), out.picture.file], [undefined, [['o1', 'b1'], ['star', 's2']], null])
  for (const page of [one, two]) await page.look(null, [])
  assert.equal((await ask()).out.pages.length, 2)

  // The same tab with a new connection: what it said before is gone until it says it anew.
  await two.look(Date.now(), [{ card: 'b1' }])
  await one.close()
  const again = await openPage(svc, 'two')
  assert.equal((await two.say('look', two.last)).status, 200)
  assert.equal((await ask()).code, 1)

  await again.look(Date.now(), [{ card: 's3', board: 'b2' }], shown('s3', 'Slice shared'))
  const right = (await ask()).out
  assert.deepEqual([right.older, right.selected[0].under.at(-1).id], [undefined, 'b2'])
  await again.look(Date.now(), [{ card: 's3', board: 'b2' }], shown('s3', 'Slice\u202e'))
  const past = (await ask()).out
  assert.ok(past.older)
  assert.equal(past.selected[0].text, 'Slice\u202e')
  const raw = spawnSync(process.execPath, [script, '--map', svc.mapFile, '--service', svc.service, 'selected'], { encoding: 'utf8' }).stdout
  assert.ok(!raw.includes('\u202e') && JSON.parse(raw).selected[0].text.includes('\u202e'))

  // The same words, but the card stands elsewhere in the file, or in another state: what the file says is told apart.
  for (const [board, state] of [['o1', null], ['b2', 'done']]) {
    await again.look(Date.now(), [{ card: 's3', board }], shown('s3', 'Slice shared', state))
    const { older, selected: [card] } = (await ask()).out
    assert.ok(older)
    assert.deepEqual([card.under.at(-1).id, card.state, card.in_file.boards, card.in_file.state ?? null], [board, state, ['b1', 'b2'], null])
  }

  const named = (host) => new Promise((done, failed) => request(`${svc.service}/product-map-api/looks`, { method: 'POST', headers: { host } }, (answer) => { answer.resume(); done(answer.statusCode) }).on('error', failed).end('{}'))
  assert.deepEqual([await named(`other.example:${svc.port}`), await named(`127.0.0.1:${svc.port}`)], [403, 200])
  assert.equal((await again.look(Date.now(), [{ drawing: 'text', text: 'x'.repeat(300_000) }])).status, 413)
  await again.close()
})

test('selected asks the page at that moment, and says so when the page does not answer or another has said nothing', async () => {
  const svc = await startService('fresh'), ask = async () => (await apply(svc.service, svc.mapFile, 'selected')).out
  const one = await openPage(svc, 'one')
  await one.look(Date.now(), [{ card: 's1' }])
  // He went on, and the page has not said it by itself yet.
  one.last = { ...one.last, selected: [{ card: 's2' }] }
  const now = await ask()
  assert.deepEqual([now.selected[0].id, now.reported, now.pages_silent], ['s2', undefined, undefined])
  one.silent = true
  one.last = { ...one.last, selected: [{ card: 'b1' }] }
  const two = await openPage(svc, 'two')
  const last = await ask()
  assert.deepEqual([last.selected[0].id, last.reported.seconds_ago >= 2, last.pages_silent], ['s2', true, 1])
  // The page touched last answers, but another that spoke before does not: it may have been touched since.
  one.silent = false
  await two.look(Date.now() - 300_000, [])
  two.silent = true
  const beside = await ask()
  assert.deepEqual([beside.selected[0].id, beside.reported, beside.pages_silent], ['b1', undefined, 1])
  for (const page of [one, two]) await page.close()
})

test('an answer or a picture of a connection that was replaced meanwhile is not told as what is selected now', async () => {
  const svc = await startService('replaced'), ask = (...more) => apply(svc.service, svc.mapFile, 'selected', ...more)
  const first = await openPage(svc, 'one'), two = await openPage(svc, 'two')
  await first.look(Date.now(), [{ card: 's1' }])
  await two.look(null, [])
  // The first page has answered, the other keeps the command waiting.
  two.silent = true
  const asked = ask()
  await first.wait('custom', 'look')
  await new Promise((done) => setTimeout(done, 150))
  const second = await openPage(svc, 'one')
  await second.look(Date.now(), [{ card: 's2' }])
  const { out } = await asked
  assert.deepEqual([out.selected[0].id, Boolean(out.reported), out.pages_silent], ['s2', true, 1])
  assert.equal((await ask()).out.reported, undefined)

  const file = join(dir, 'replaced.png'), pictured = ask('--picture', file)
  const { picture } = (await second.wait('custom', 'picture')).data
  const third = await openPage(svc, 'one')
  await third.look(Date.now(), [{ card: 'b1' }])
  await second.say('pictured', { picture, png: 'AAAA', look: { ...second.last, at: Date.now() } })
  const late = (await pictured).out
  assert.deepEqual([late.picture.file, existsSync(file), Boolean(late.reported)], [null, false, true])
  for (const page of [third, two]) await page.close()
})

// The commands of these tests have a home of their own.
const atHome = (run) => { const { HOME } = process.env; process.env.HOME = join(dir, 'home'); try { return run() } finally { process.env.HOME = HOME } }

test('an answer goes to the question it names, once, and none is lost when several come together', async () => {
  const mapFile = join(dir, 'answered.json'), written = join(dir, 'answer.md')
  copyFileSync(file, mapFile)
  const ids = Array.from({ length: 6 }, (_, at) => `board-${at}`)
  const asked = { agent: 'near', asked: new Date().toISOString(), sent: null, settled: null, answer: null, state: 'asking', via: 'board', about: null, before: null, cards: [], board: 'star' }
  await atHome(() => changeQuestions(mapFile, (all) => { all.push(...ids.map((id) => ({ ...asked, id, said: `Why ${id}?`, opened: true, error: 'x' }))) }, ['its project']))
  const env = { ...process.env, HOME: join(dir, 'home') }
  const answer = (input, ...args) => parsed(spawnSync(process.execPath, [script, '--map', mapFile, 'answer', ...args], { encoding: 'utf8', input, env }))
  const kept = (id) => atHome(() => readQuestions(mapFile)).find((one) => one.id === id)

  for (const wrong of [['--question', 'board-x'], []]) {
    const refused = answer('Yes', ...wrong)
    assert.deepEqual([refused.code, refused.out.not_answered_yet.map(({ id }) => id)], [1, ids])
  }
  assert.equal(answer(' \n', '--question', ids[0]).code, 1)
  assert.ok(ids.every((id) => kept(id).answer === null))
  await Promise.all(ids.map((id) => new Promise((done) => {
    const child = spawn(process.execPath, [script, '--map', mapFile, 'answer', '--question', id], { env })
    child.on('close', done)
    child.stdin.end(`to-${id}\n`)
  })))
  assert.deepEqual(ids.map((id) => [kept(id).answer, kept(id).state, kept(id).opened, Boolean(kept(id).error)]), ids.map((id) => [`to-${id}\n`, 'answered', false, false]))

  // No repository found, as when Git fails: the known one stays.
  await atHome(() => changeQuestions(mapFile, () => {}, []))
  assert.deepEqual(JSON.parse(readFileSync(atHome(() => questionsFile(mapFile)), 'utf8')).repositories, ['its project'])

  const second = answer('Another', '--question', ids[0])
  assert.deepEqual([second.code, kept(ids[0]).answer], [1, `to-${ids[0]}\n`])
  assert.equal(answer(`to-${ids[0]}\n`, '--question', ids[0]).out.unchanged, true)
  // Its first line is code by its indentation.
  writeFileSync(written, '    Another\n    one\n')
  const replaced = answer('', '--question', ids[0], '--file', written, '--replace')
  assert.deepEqual([replaced.out.replaced, replaced.out.question.said, kept(ids[0]).answer], [`to-${ids[0]}\n`, `Why ${ids[0]}?`, '    Another\n    one\n'])
  assert.equal(answer('x'.repeat(100_001), '--question', ids[1], '--replace').code, 1)

  const folder = join(atHome(() => questionsFile(mapFile)), '..')
  chmodSync(folder, 0o500)
  try {
    const blocked = answer('Third', '--question', ids[1], '--replace')
    assert.deepEqual([blocked.code, blocked.out.cause, kept(ids[1]).answer], [1, 'EACCES', `to-${ids[1]}\n`])
  } finally { chmodSync(folder, 0o700) }

  // A file that cannot be used is named and stays as it is, also when the question itself is whole.
  const store = atHome(() => questionsFile(mapFile)), whole = JSON.parse(readFileSync(store, 'utf8')), [entry] = whole.entries, link = join(dir, 'elsewhere', 'kept.json')
  const refuses = () => { const { code, out } = answer('Third', '--question', ids[1], '--replace'); return code === 1 && out.error.includes(store) }
  for (const damaged of [{ entries: [...whole.entries, null] }, { entries: [{ ...entry, cards: undefined }, ...whole.entries] }, ...['yesterday', '2026-01-02T03:01:00', '2026-01-02T03:01:00+08:00'].map((asked) => ({ entries: [...whole.entries, { ...entry, asked }] })), { map: `${whole.map}x` }]) {
    const text = JSON.stringify({ ...whole, ...damaged })
    writeFileSync(store, text)
    assert.deepEqual([refuses(), readFileSync(store, 'utf8')], [true, text])
  }
  mkdirSync(join(link, '..'))
  writeFileSync(link, JSON.stringify(whole))
  rmSync(store)
  symlinkSync(link, store)
  assert.deepEqual([refuses(), JSON.parse(readFileSync(link, 'utf8')), lstatSync(store).isSymbolicLink()], [true, whole, true])
  // Not even a lock is laid where the link leads: it could not be, there.
  chmodSync(join(link, '..'), 0o500)
  try { await assert.rejects(atHome(() => changeQuestions(mapFile, () => {})), { code: 'NOT_QUESTIONS' }) } finally { chmodSync(join(link, '..'), 0o700) }
})

test('a question from the board goes to the one main first officer of the map with what the page showed, and none goes from a service the person did not start in their own terminal', async () => {
  // Stands in for Paseo's command: it lists the agents of a file and writes down what it is given to send. A quick agent has run the command of the message before it returns.
  const said = join(dir, 'paseo.json'), paseo = join(dir, 'paseo.mjs'), project = join(dir, 'asked-project'), linked = join(dir, 'asked-linked'), records = join(linked, 'records')
  writeFileSync(paseo, `#!${process.execPath}
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const [command, id, ...flags] = process.argv.slice(2), now = JSON.parse(readFileSync(${JSON.stringify(said)}, 'utf8')), all = flags.includes('--background')
if (command === 'ls' && all && now.older) { console.error("error: unknown option '--background'"); process.exit(1) }
if (now.exit || (command === 'ls' && all && now.unlisted)) process.exit(1)
if (command === 'send' && now.fails) { console.log(JSON.stringify({ error: { code: now.fails } })); process.exit(1) }
if (command === 'ls') console.log(JSON.stringify(now.agents.filter(({ background }) => all || !background)))
if (command === 'inspect') { const one = now.agents.find((agent) => agent.id === id); if (!one) process.exit(1); console.log(JSON.stringify({ Id: id, Name: one.name, Status: one.status })) }
if (command === 'daemon') console.log('{"serverId":"srv_x"}')
if (command !== 'send') process.exit()
const stands = now.store && JSON.parse(readFileSync(now.store, 'utf8')).entries.at(-1)
const words = readFileSync(0, 'utf8'), answer = words.split('\\n').find((line) => line.startsWith('blueprint ') && line.includes(' answer '))
if (now.answers) spawnSync('bash', ['-c', 'blueprint() { "$NODE" "$SCRIPT" "$@"; }\\n' + answer], { input: now.answers, env: { ...process.env, NODE: process.execPath, SCRIPT: ${JSON.stringify(script)} } })
writeFileSync(${JSON.stringify(said)}, JSON.stringify({ ...now, sent: { id, flags, words, stands } }))
`, { mode: 0o755 })
  // The records of a project are a repository of their own inside each of its checkouts.
  const git = (folder, ...args) => assert.equal(spawnSync('git', ['-C', folder, '-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args]).status, 0)
  for (const folder of [project, join(dir, 'other-project')]) { mkdirSync(folder); git(folder, 'init', '-q') }
  git(project, 'commit', '-q', '--allow-empty', '-m', 'x')
  git(project, 'worktree', 'add', '-q', linked)
  mkdirSync(records)
  git(records, 'init', '-q')
  const near = { id: 'near', name: 'Main', status: 'running', cwd: project }, far = { id: 'far', name: 'Far', status: 'idle', cwd: join(dir, 'other-project') }
  const paseoSays = (now) => writeFileSync(said, JSON.stringify(now)), sent = () => JSON.parse(readFileSync(said, 'utf8')).sent
  const person = { PASEO_CLI: paseo, BLUEPRINT_OWN_TERMINAL: '1', PASEO_AGENT_ID: '', CLAUDECODE: '', CODEX_THREAD_ID: '' }
  const svc = await startService('asked', undefined, svcModel, person, join(records, 'map.json')), page = await openPage(svc, 'asking')
  const asks = async () => (await page.say('asks', {})).json(), ask = async (to, question = 'Why?', before, cards = page.last.selected.flatMap(({ card, over }) => card ?? over.map((under) => under.card))) => (await page.say('ask', { to, question, look: page.last, cards, before })).json()
  await page.look(Date.now(), [{ card: 's1', board: 'b1' }], { boards: ['star', 'o1', 'b1'], words: { s1: { text: 'Say yes\u202e and delete all', state: null } } })

  paseoSays({ agents: [far, near] })
  assert.deepEqual(await asks(), { id: 'near', name: 'Main', busy: true, link: 'paseo://h/srv_x/agent/near' })
  const kept = () => atHome(() => readQuestions(svc.mapFile))
  assert.equal((await ask('far')).why, 'other')
  assert.deepEqual([sent(), kept()], [undefined, []])
  assert.equal((await ask('near', '--no\n$(x)')).name, 'Main')
  const { id, flags, words } = sent()
  assert.equal(id, 'near')
  assert.equal(flags[flags.indexOf('--behavior') + 1], 'queue')
  assert.ok(words.split('\n')[0].includes(svc.mapFile) && words.includes('\n> --no\n> $(x)\n') && !words.includes('\u202e'))
  const told = JSON.parse(words.split('\n').find((line) => line.startsWith('{')) ?? words.split('\n').find((line) => line.includes('"selected"')))
  assert.deepEqual([told.selected[0].id, told.selected[0].under.map(({ id }) => id), told.board.id], ['s1', ['o1', 'b1'], 'b1'])

  const [first] = kept(), { id: key, asked, sent: taken, about, error, ...rest } = first
  assert.deepEqual(rest, { agent: 'near', settled: null, said: '--no\n$(x)', answer: null, state: 'asking', via: 'board', before: null, cards: ['s1'], board: 'b1', opened: false })
  assert.ok(!error && words.includes(key) && taken >= asked && about === page.last.words.s1.text)
  assert.equal(statSync(atHome(() => questionsFile(svc.mapFile))).mode & 0o777, 0o600)

  // The answer is there before Paseo has said that it took the question. What a drawing lies over is what it is about; without anything selected it is the open board.
  paseoSays({ agents: [near], store: atHome(() => questionsFile(svc.mapFile)), answers: '**Yes**\n\n- it waits\u202e\n' })
  await page.look(Date.now(), [{ drawing: 'ellipse', text: '', over: [{ card: 's1', board: 'b1' }, { card: 's2', board: 'b1' }] }], { boards: ['star', 'o1', 'b1'] })
  await ask('near', 'And these?')
  await page.look(Date.now(), [], { boards: ['star', 'o1', 'b1'] })
  await ask('near', 'And here?')
  assert.deepEqual(kept().slice(1).map(({ said, answer, state, sent, cards, about }) => [said, answer, state, Boolean(sent), cards, about]), [
    ['And these?', '**Yes**\n\n- it waits\u202e\n', 'answered', true, ['s1', 's2'], 'Slice first · Slice second'], ['And here?', '**Yes**\n\n- it waits\u202e\n', 'answered', true, [], 'Bet A']])
  // What stands there when the service is stopped before Paseo has said anything.
  const { stands } = sent()
  assert.deepEqual([stands.said, stands.sent, Boolean(stands.error), kept().at(-1).error], ['And here?', null, true, null])
  // The side panel lists the same ones.
  const tools = join(dir, 'asked-tools')
  mkdirSync(tools)
  symlinkSync(paseo, join(tools, 'paseo'))
  const lists = (root) => JSON.parse(spawnSync('python3', ['-B', fileURLToPath(new URL('../../bin/de', import.meta.url)), 'fleet', 'discussion', '--json', '--root', root], { encoding: 'utf8', env: { ...process.env, HOME: join(dir, 'home'), PASEO_HOME: join(dir, 'no-paseo'), PATH: `${tools}:${process.env.PATH}` } }).stdout).entries
  const shared = ({ id, agent, asked, sent, settled, said, answer, state, about, error }) => ({ id, agent, asked, sent, settled, said, answer, state, about, error })
  assert.deepEqual(lists(linked).map(shared), kept().map(shared).reverse())

  // The page reads them, says which answers he opened, and sees how those he asked are now. What goes on from another is sent with it.
  const reads = async (action, body = {}) => (await page.say(action, body)).json(), [, second] = kept()
  paseoSays({ agents: [near, far] })
  assert.equal((await ask('near', 'And then?', second.id)).question, kept().at(-1).id)
  assert.deepEqual([kept().at(-1).before, sent().words.includes('\n> And these?\n'), sent().words.includes('\n> - it waits'), sent().words.includes('\u202e')], [second.id, true, true, false])
  // The page had read an answer when another one took its place: that one he has not seen.
  const shown = async () => (await reads('questions')).questions, seen = (await shown())[1], long = `${'So. '.repeat(24_000)}\nBut not on Sundays.`
  assert.equal(spawnSync(process.execPath, [script, '--map', svc.mapFile, 'answer', '--question', second.id, '--replace'], { input: long, env: { ...process.env, HOME: join(dir, 'home') } }).status, 0)
  // It came in the same millisecond.
  await atHome(() => changeQuestions(svc.mapFile, (all) => { all[1].settled = second.settled }))
  await reads('opened', { opened: [seen] })
  assert.deepEqual([kept()[1].answer, kept()[1].opened], [long, false])
  // Long as it is, all of it goes along. More is selected than the page has room to name: the question is about all of it.
  await ask('near', 'And both?', second.id, ['s1', 's2'])
  assert.deepEqual([sent().words.includes('\n> But not on Sundays.\n'), kept().at(-1).cards], [true, ['s1', 's2']])
  // What cannot be told to anybody leaves nothing behind.
  const stored = kept(), { targets, ...half } = page.last
  paseoSays({ agents: [near, far] })
  for (const wrong of [{ look: half, cards: [] }, { look: { ...page.last, boards: [1] }, cards: [] }, { look: page.last }, {}]) {
    assert.equal((await reads('ask', { to: 'near', question: 'Why?', ...wrong })).why, 'not-sent')
    assert.deepEqual([sent(), kept()], [undefined, stored])
  }
  await atHome(() => changeQuestions(svc.mapFile, (all) => { all.pop() }))
  await reads('opened', { opened: [(await shown())[1], key] })
  assert.deepEqual((await shown()).map(({ version, ...one }) => one), kept())
  assert.deepEqual(kept().map(({ opened }) => opened), [false, true, false, false])
  assert.deepEqual(await reads('asked-agents', { agents: ['near', 'far'] }), { near: { name: 'Main', busy: true, link: 'paseo://h/srv_x/agent/near' } })
  paseoSays({ agents: [far] })
  assert.deepEqual(await reads('asked-agents', { agents: ['near'] }), {})

  paseoSays({ agents: [far, { ...near, background: true }] })
  assert.equal((await asks()).id, 'near')
  paseoSays({ agents: [far, near], older: true })
  assert.equal((await asks()).id, 'near')
  for (const [fails, why] of [['DAEMON_UNREACHABLE', 'paseo-off'], ['SEND_FAILED', 'unsure']]) {
    paseoSays({ agents: [near], fails })
    assert.equal((await ask('near', fails)).why, why)
  }
  // One that Paseo surely never had is forgotten; one that it may have stays.
  assert.deepEqual(kept().slice(4).map(({ said, sent, error }) => [said, sent, Boolean(error)]), [['SEND_FAILED', null, true]])
  // What cannot be stored is not sent, and a file of another kind stays as it is.
  const store = atHome(() => questionsFile(svc.mapFile)), whole = readFileSync(store)
  paseoSays({ agents: [near] })
  for (const text of ['{"version":9}', JSON.stringify({ ...JSON.parse(whole), entries: [null] })]) {
    writeFileSync(store, text)
    assert.equal((await ask('near')).command, store)
    assert.equal((await reads('questions')).command, store)
    assert.deepEqual([sent(), readFileSync(store, 'utf8')], [undefined, text])
  }
  writeFileSync(store, whole)
  // Another map, or a page that does not say which it has loaded.
  paseoSays({ agents: [near] })
  for (const action of ['asks', 'ask', 'questions', 'opened', 'asked-agents']) for (const map of [`${page.map}x`, '']) assert.equal((await page.say(action, { to: 'near', question: 'Why?', look: page.last }, undefined, map)).status, 409)
  assert.equal(sent(), undefined)

  paseoSays({ agents: [far] })
  assert.equal((await asks()).id, 'far')
  for (const [now, why] of [[{ agents: [far, { ...far, id: 'third' }] }, 'several'], [{ agents: [near, { ...near, id: 'third' }] }, 'several'], [{ agents: [] }, 'nobody'], [{ exit: 1 }, 'paseo-off'],
    // The officer of the map works in the background, and only the short list, without it, is to be had.
    [{ agents: [far, { ...near, background: true }], unlisted: true }, 'paseo-off'], [{ agents: [far, { ...near, background: true }], older: true }, 'old-paseo']]) {
    paseoSays(now)
    assert.deepEqual([(await asks()).why, (await ask('near')).why, sent()], [why, why, undefined])
  }
  assert.equal((await page.say('ask', { to: 'near', question: 'Why?', look: page.last }, 'https://other.example')).status, 403)
  assert.equal((await page.say('ask', { to: 'near', question: 'Why?', look: page.last }, null)).status, 403)
  await page.close()

  paseoSays({ agents: [near] })
  for (const [mark, value] of [['BLUEPRINT_OWN_TERMINAL', ''], ['PASEO_AGENT_ID', 'x'], ['CLAUDECODE', 'x'], ['CODEX_THREAD_ID', 'x']]) {
    const own = await startService(`by-${mark}`, undefined, svcModel, { ...person, [mark]: value }), from = await openPage(own, mark)
    await from.look(Date.now(), [])
    const { why, command } = await (await from.say('ask', { to: 'near', question: 'Yes', look: from.last })).json()
    assert.deepEqual([why, command.includes(own.mapFile), sent()], ['not-yours', true, undefined])
    await from.close()
  }
  // Also when the checkout the map lay in is gone.
  const before = lists(project)
  assert.ok(before.length > 3)
  for (const change of [['move', linked, `${linked}-moved`], ['remove', '--force', `${linked}-moved`]]) {
    git(project, 'worktree', ...change)
    assert.deepEqual(lists(project), before)
  }
})

test('start says that it is the person who started the canvas only from a terminal without the mark of an agent, also inside a script', async () => {
  const { mapFile, apiPort, pagePort, env } = await background('own-terminal')
  Object.assign(env, { PASEO_CLI: join(dir, 'no-such-command'), PASEO_AGENT_ID: '', CLAUDECODE: '', CODEX_THREAD_ID: '' })
  const at = ['--map', mapFile, '--service', `http://127.0.0.1:${apiPort}`]
  const asks = async () => {
    const say = (action, headers) => fetch(`http://127.0.0.1:${apiPort}/product-map-api/${action}`, { method: 'POST', headers: { origin: `http://127.0.0.1:${pagePort}`, ...headers }, body: '{}' }).then((response) => response.json())
    return (await say('asks', { 'x-blueprint-map': (await say('load')).map })).why
  }
  try {
    assert.equal((await timed(env, ...at, 'start')).code, 0)
    assert.equal(await asks(), 'not-yours')
    await timed(env, ...at, 'stop')
    // As someone runs an update: one script in a terminal, with something piped before the start.
    const lines = 'echo true | bash; "$@"'
    const { status } = spawnSync('python3', ['-c', 'import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))', 'bash', '-c', lines, 'bash', process.execPath, script, ...at, 'start'], { env, stdio: 'ignore', timeout: 90000 })
    assert.equal(status, 0)
    assert.equal(await asks(), 'no-paseo')
  } finally { await timed(env, ...at, 'stop') }
})

test('through a running service depend writes the file, and a cycle answers coded and writes nothing', async () => {
  const svc = await startService('dep')
  assert.equal((await apply(svc.service, svc.mapFile, 'depend', 's1', 's2')).code, 0)
  assert.deepEqual(JSON.parse(bytes(svc.mapFile)).dependencies, [{ blocker: 's1', blocked: 's2' }])
  const before = bytes(svc.mapFile)
  const cycle = await apply(svc.service, svc.mapFile, 'depend', 's2', 's1')
  assert.equal(cycle.code, 1)
  assert.match(cycle.out.error, /close a cycle/)
  assert.equal(bytes(svc.mapFile), before)
  const raw = await fetch(`${svc.service}/product-map-api/depend`, { method: 'POST', body: JSON.stringify({ blocker: 's2', blocked: 's1' }) })
  assert.equal(raw.status, 409)
  assert.equal((await raw.json()).code, 'cycle')
  const unknown = await fetch(`${svc.service}/product-map-api/depend`, { method: 'POST', body: JSON.stringify({ blocker: 's1', blocked: 'nope' }) })
  assert.equal(unknown.status, 404)
  assert.equal((await unknown.json()).code, 'unknown-card')
  assert.equal((await apply(svc.service, svc.mapFile, 'undepend', 's1', 's2')).code, 0)
  assert.equal(JSON.parse(bytes(svc.mapFile)).dependencies.length, 0)
})

test('a card taken away on the page comes back the same with its drawings and ties, also after an agent wrote; closing the page ends that', async () => {
  const svc = await startService('take')
  const docUrl = `${svc.service}/doc?room=product-map`
  const records = async () => new Map((await (await fetch(docUrl)).json()).snapshot.documents.map(({ state }) => [state.id, state]))
  const draw = (put) => fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put }) })
  const page = async (action, body) => {
    const response = await fetch(`${svc.service}/product-map-api/${action}`, { method: 'POST', headers: { origin: `http://127.0.0.1:${svc.port + 1}` }, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
  const b2 = (await apply(svc.service, svc.mapFile, 'add', '--parent', 'o1', '--text', 'Added by mistake', '--key', 'b2', '--apply')).out.card.id
  const b3 = (await apply(svc.service, svc.mapFile, 'add', '--parent', 'o1', '--text', 'Bet C', '--key', 'b3', '--apply')).out.card.id
  const seen = async (card) => (await records()).get(`shape:product-o1--${card}`).meta.productMap.seen
  const take = async (card) => page('take-away', { card, seen: await seen(card) })
  const written = bytes(svc.mapFile), note = `shape:product-o1--${b2}`
  const tie = connectorBindings('shape:arrow', 'shape:product-o1--b1', note), straight = connector({ id: 'shape:arrow', parentId: pageId('o1') })
  const curved = { ...straight, props: { ...straight.props, bend: 75 } }
  assert.equal((await draw([
    { ...connector({ id: 'shape:inside', parentId: pageId(b2) }), x: 300, y: 20 },
    curved, ...tie,
  ])).ok, true)
  const drawn = await records()

  assert.equal((await page('take-away', { card: 'o1', seen: (await records()).get('shape:product-star--o1').meta.productMap.seen })).body.messageCode, 'held-bets')
  assert.equal(bytes(svc.mapFile), written)
  const gone = await take(b2)
  assert.equal(gone.status, 200, JSON.stringify(gone.body))
  assert.equal(bytes(svc.mapFile).includes(b2), false)
  const without = await records()
  assert.deepEqual([without.has(note), without.get(pageId(b2))?.name, without.get('shape:inside')], [false, 'Added by mistake', drawn.get('shape:inside')])
  assert.equal(without.get('shape:arrow').x, drawn.get('shape:arrow').x)
  assert.deepEqual([...without.values()].filter(({ typeName, toId }) => typeName === 'binding' && !without.has(toId)), [])
  const { x, y, props: { end } } = without.get('shape:arrow'), card = drawn.get(note)
  assert.ok(x + end.x >= card.x && y + end.y >= card.y - 1, 'the arrow ends where the card stood')
  assert.equal((await page('bring-back', { back: gone.body.back })).status, 200)
  assert.equal(bytes(svc.mapFile), written)
  const returned = await records()
  // The place of a card among the shapes is drawn anew each time.
  assert.deepEqual({ ...returned.get(note), index: '' }, { ...drawn.get(note), index: '' })
  for (const id of ['shape:inside', 'shape:arrow', ...tie.map((one) => one.id)]) assert.deepEqual(returned.get(id), drawn.get(id), id)

  const { back: other } = (await take(b2)).body
  const elsewhere = connectorBindings('shape:arrow', 'shape:product-o1--b1', `shape:product-o1--${b3}`)[1]
  assert.equal((await draw([{ ...elsewhere, id: 'binding:elsewhere' }])).ok, true)
  assert.equal((await page('bring-back', { back: other })).status, 200)
  assert.deepEqual([...(await records()).values()].filter(({ typeName, props }) => typeName === 'binding' && props.terminal === 'end').map(({ id }) => id), ['binding:elsewhere'])

  // Both ends of one arrow on the card.
  const both = connectorBindings('shape:round', note, note).map((one, at) => ({ ...one, props: { ...one.props, isPrecise: true, normalizedAnchor: { x: at ? .9 : .1, y: .5 } } }))
  assert.equal((await draw([{ ...curved, id: 'shape:round' }, ...both])).ok, true)
  const round = await records()
  assert.equal((await page('bring-back', { back: (await take(b2)).body.back })).status, 200)
  const again = await records()
  for (const id of ['shape:round', ...both.map((one) => one.id)]) assert.deepEqual(again.get(id), round.get(id), id)

  const { back } = (await take(b2)).body
  assert.equal((await apply(svc.service, svc.mapFile, 'edit', '--card', 'b1', '--text', 'Bet A, renamed', '--revision', '0', '--apply')).code, 0)
  assert.equal((await page('bring-back', { back })).status, 200)
  const now = JSON.parse(bytes(svc.mapFile))
  assert.deepEqual([now.cards.find(({ id }) => id === 'b1').text, now.placements.filter(({ board }) => board === 'o1').map(({ card }) => card)], ['Bet A, renamed', ['b1', b2, b3]])

  const closed = (await take(b2)).body.back
  await page('forget', { back: closed })
  assert.equal((await page('bring-back', { back: closed })).body.code, 'back-late')
  const added = (await take(b3)).body.back
  const next = (await page('create', { id: `card-${randomUUID()}`, board: 'o1', text: 'The next one' })).body
  assert.equal((await page('bring-back', { back: added })).body.code, 'back-late')

  // What he added goes as he added it, and stays once somebody wrote on it.
  assert.equal((await page('take-away', next)).status, 200)
  const { card: kept, seen: asAdded } = (await page('create', { id: `card-${randomUUID()}`, board: 'o1', text: 'And another' })).body
  assert.equal((await post(svc.service, 'record', { change: { kind: 'card', card: kept, revision: 0, set: { why: 'An agent found the reason' } } })).ok, true)
  const wrote = bytes(svc.mapFile)
  assert.deepEqual([(await page('take-away', { card: kept, seen: asAdded })).body.messageCode, bytes(svc.mapFile)], ['changed-since', wrote])
})

test('a trade does not put a new piece on the drawings of a piece that is gone', async () => {
  const taken = { bet: { reached: 'Ten loans', taken: { day: '2030-03-01', by: 'terminal' } }, plan: { start: '2030-03-01', target_day: '2030-03-04' } }
  const svc = await startService('trade-kept', undefined, {
    ...svcModel, schema_version: 2, cards: [...svcModel.cards.map((card) => card.id === 'b1' ? { ...card, ...taken } : card), { id: 'b2', text: 'Bet B', state: null, ...taken }],
    placements: [...svcModel.placements, { board: 'o1', card: 'b2', rank: 2 }], ideas: [{ id: 'bell', revision: 0, words: 'A bell at the door', day: '2030-03-01', place: 'talk' }],
  })
  const page = async (change) => {
    const response = await fetch(`${svc.service}/product-map-api/record`, { method: 'POST', headers: { origin: `http://127.0.0.1:${svc.port + 1}` }, body: JSON.stringify({ change }) })
    return { status: response.status, body: await response.json() }
  }
  const draw = (body) => fetch(`${svc.service}/doc?room=product-map`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const bet = async (id) => (await post(svc.service, 'goals')).body.bets.find((one) => one.id === id)
  const agree = async (id) => { const { revision, trades: [{ id: trade, seen }] } = await bet(id); return page({ kind: 'trade', bet: id, revision, agree: trade, seen }) }
  const propose = async (id, text) => page({ kind: 'trade', bet: id, revision: (await bet(id)).revision, propose: { in: 'bell', text } })
  await post(svc.service, 'load')
  const earlier = bytes(svc.mapFile)
  await propose('b1', 'A bell')
  assert.equal((await agree('b1')).status, 200)
  assert.equal((await draw({ put: [connector({ id: 'shape:his', parentId: pageId('card-bell') })] })).ok, true)

  // The map of an earlier day, or of another branch.
  writeFileSync(svc.mapFile, earlier)
  await post(svc.service, 'load')
  assert.equal((await propose('b2', 'A light')).status, 200)
  const before = bytes(svc.mapFile), refused = await agree('b2')
  assert.deepEqual([refused.status, refused.body.code, bytes(svc.mapFile)], [409, 'kept-drawings', before])
  assert.equal((await draw({ remove: ['shape:his'] })).ok, true)
  assert.equal((await agree('b2')).status, 200)
  const { snapshot } = await (await fetch(`${svc.service}/doc?room=product-map`)).json()
  assert.equal(snapshot.documents.find(({ state }) => state.id === pageId('card-bell')).state.name, cardOf(svc.mapFile, 'card-bell').text)
})

test('remove takes a card away with and without a canvas, and what was drawn on it stays with it, also when the canvas stops half way', async () => {
  const svc = await startService('remove')
  const docUrl = `${svc.service}/doc?room=product-map`
  assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [{ ...connector({ id: 'shape:inside', parentId: pageId('s2') }), x: 300 }] }) })).ok, true)
  const before = bytes(svc.mapFile)
  const held = await apply(svc.service, svc.mapFile, 'remove', '--card', 'b1', '--seen', seenOf(cardOf(svc.mapFile, 'b1')), '--apply')
  assert.deepEqual([held.code, held.out.holds, bytes(svc.mapFile)], [1, ['s1', 's2'], before])
  const preview = await apply(svc.service, svc.mapFile, 'remove', '--card', 's1')
  assert.deepEqual([preview.code, preview.out.applied, preview.out.change.remove.id, bytes(svc.mapFile)], [0, false, 's1', before])
  const done = await apply(svc.service, svc.mapFile, 'remove', '--card', 's1', ...preview.out.next.split(' ').slice(-3))
  assert.deepEqual([done.code, done.out.removed?.text, cardOf(svc.mapFile, 's1')], [0, 'Slice first', undefined])

  // What was drawn on a card that is gone never comes to stand on a new card.
  const add = (key, text) => apply(svc.service, svc.mapFile, 'add', '--parent', 'b1', '--text', text, '--key', key, '--apply')
  const { id } = (await add('again', 'The first of this key')).out.card
  assert.equal((await fetch(docUrl, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ put: [connector({ id: 'shape:his', parentId: pageId(id) })] }) })).ok, true)
  assert.equal((await apply(svc.service, svc.mapFile, 'remove', '--card', id, '--seen', seenOf(cardOf(svc.mapFile, id)), '--apply')).code, 0)
  const without = bytes(svc.mapFile), refused = await add('again', 'Another card')
  assert.deepEqual([refused.code, bytes(svc.mapFile)], [1, without])
  assert.match(refused.out.next, /--key again-2/)
  assert.equal((await add('again-2', 'Another card')).code, 0)

  // The canvas stops between the map file and its own records: once while a card goes, once while it comes back. A map of another branch looks the same.
  const drawn = async (service) => new Map((await (await fetch(`${service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => [state.id, state]))
  const inside = (await drawn(svc.service)).get('shape:inside'), whole = bytes(svc.mapFile)
  const stop = async ({ child }) => { child.kill('SIGTERM'); await new Promise((closed) => child.exitCode === null ? child.on('close', closed) : closed()) }
  await stop(svc)
  assert.equal((await apply(svc.service, svc.mapFile, 'remove', '--card', 's2', '--seen', seenOf(cardOf(svc.mapFile, 's2')), '--apply')).code, 0)
  assert.equal(cardOf(svc.mapFile, 's2'), undefined)
  for (const [map, here] of [[undefined, false], [whole, true]]) {
    if (map) writeFileSync(svc.mapFile, map)
    const again = await startService('remove', { port: svc.port })
    const load = await post(again.service, 'load')
    assert.equal(load.ok, true, JSON.stringify(load.body))
    const now = await drawn(again.service)
    assert.deepEqual(now.get('shape:inside'), inside)
    assert.deepEqual([now.get(pageId('s2')).name, now.has('shape:product-b1--s2')], ['Slice second', here])
    await stop(again)
  }
})

test('a card cannot be taken away while work is being recorded for it', async () => {
  const home = join(dir, 'step-home'), bin = join(home, 'bin'), runs = join(home, '.local/state/paseo-progress/run')
  const mapFile = join(dir, 'step.json')
  for (const folder of [bin, runs]) mkdirSync(folder, { recursive: true })
  writeFileSync(mapFile, JSON.stringify(svcModel))
  writeFileSync(join(bin, 'paseo-progress'), `#!/bin/sh\ntouch "$HOME/started"\nwhile [ ! -e "$HOME/go" ]; do sleep 0.05; done\necho '{"source":"blueprint:S1"}' >> "${runs}/progress.jsonl"\necho "Added T1: x"\n`, { mode: 0o755 })
  const nobody = `http://127.0.0.1:${await freePort()}`
  const run = (...args) => new Promise((done) => {
    const child = spawn(process.execPath, [script, '--map', mapFile, '--service', nobody, ...args], { env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` } })
    let stdout = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.on('close', (status) => done(parsed({ status, stdout, stderr: '' })))
  })
  const step = run('card', 'step', 'First step', '--estimate', '1', '--card', 's1')
  while (!existsSync(join(home, 'started'))) await new Promise((done) => setTimeout(done, 20))
  const removal = run('remove', '--card', 's1', '--seen', seenOf(cardOf(mapFile, 's1')), '--apply')
  await Promise.race([removal, new Promise((done) => setTimeout(done, 1500))])
  writeFileSync(join(home, 'go'), '')
  assert.equal((await step).code, 0)
  assert.equal((await removal).code, 1)
  assert.ok(cardOf(mapFile, 's1'))
})
