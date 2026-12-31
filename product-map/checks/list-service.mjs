// The Blueprint service on a generated map (335 cards unless one is given) in a new run directory, shared by the list's browser checks.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium } from 'playwright'
import { room } from '../lib/product-map.mjs'
import { writeProductMap } from '../lib/product-map-file.mjs'
import { listFixture } from './list-fixture.mjs'

async function freePort() {
  const server = createServer()
  await new Promise((accept, reject) => server.once('error', reject).listen(0, '127.0.0.1', accept))
  const { port } = server.address()
  await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()))
  return port
}
async function ready(url, child) {
  for (let n = 0; n < 150; n++) {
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
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); assert(ok, name) }
const until = async (name, test, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await test()) return; await pause(100) }
  throw new Error(`Timed out: ${name}`)
}
export async function listService(runDir, model = listFixture()) {
  const runtime = resolve(runDir)
  await mkdir(runtime)
  const canonicalFile = resolve(runtime, 'product-map.json')
  writeProductMap(canonicalFile, model, { create: true })
  const stored = () => Object.fromEntries(JSON.parse(readFileSync(canonicalFile, 'utf8')).cards.map(card => [card.id, card]))
  const stateOf = id => stored()[id].state
  const parents = new Set(model.placements.map(p => p.board))
  const bottom = model.cards.filter(card => !parents.has(card.id))
  const waitingIds = () => bottom.filter(card => ['agent-observed', 'waiting'].includes(stateOf(card.id))).map(card => card.id)

  const apiPort = await freePort()
  let webPort = await freePort()
  while (webPort === apiPort) webPort = await freePort()
  const banned = [3737, 3747, 5858, 5960]
  assert(!banned.includes(apiPort) && !banned.includes(webPort))
  const origin = `http://127.0.0.1:${webPort}`
  const api = `http://127.0.0.1:${apiPort}`
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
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
  let browser
  const start = async () => {
    const server = launch('api', ['--import', 'tsx', 'server/canvas-server.ts'])
    const vite = launch('web', ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--strictPort'])
    await Promise.all([ready(`${api}/doc?room=${room}`, server), ready(origin, vite)])
    browser = await chromium.launch({ executablePath: process.env.PRODUCT_MAP_CHROMIUM || undefined, args: ['--disable-background-networking'] })
    return browser
  }
  const stop = async () => {
    await browser?.close()
    for (const child of children.reverse()) await close(child)
  }
  return { model, origin, api, stored, stateOf, parents, bottom, waitingIds, start, stop, check, until }
}
