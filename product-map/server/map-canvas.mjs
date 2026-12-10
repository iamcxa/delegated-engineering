// Starts a map's canvas service and its page as one process, with the page address the service accepts writes from.
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = (name, fallback) => {
  const value = process.env[name] || fallback
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    console.error(`${name}=${value} is not a port from 1 to 65535.`)
    process.exit(1)
  }
  return String(Number(value))
}
const apiPort = port('JOURNEY_API_PORT', '5858')
const pagePort = port('JOURNEY_CANVAS_PORT', '3737')
const page = `http://127.0.0.1:${pagePort}`
const env = { ...process.env, JOURNEY_API_PORT: apiPort, JOURNEY_CANVAS_PORT: pagePort, JOURNEY_ORIGIN: page, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' }
if (!env.PRODUCT_MAP_FILE) {
  console.error('PRODUCT_MAP_FILE is not set; start this through the command the start command prints.')
  process.exit(1)
}
let expected
try { expected = realpathSync(env.PRODUCT_MAP_FILE) } catch (error) {
  console.error(`The map file ${env.PRODUCT_MAP_FILE} cannot be opened (${error.message}); nothing was started.`)
  process.exit(1)
}

const children = [
  ['service', spawn(process.execPath, ['--import', 'tsx', 'server/canvas-server.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] })],
  ['page', spawn(join(root, 'node_modules', '.bin', 'vite'), ['dev'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] })],
]
// Each child prints its own address once it listens; only that, not any listener on the port, counts as the child being up.
const listening = { service: `127.0.0.1:${apiPort}`, page: `127.0.0.1:${pagePort}/` }
const up = new Set()
for (const [name, child] of children) {
  let seen = ''
  child.stdout?.on('data', (chunk) => {
    if (up.has(name)) return
    seen = (seen + chunk).slice(-4096)
    if (stripVTControlCharacters(seen).includes(listening[name])) up.add(name)
  })
}
const running = (child) => child.pid !== undefined && child.exitCode === null && child.signalCode === null
const gone = (child) => running(child) ? new Promise((done) => child.once('exit', done)) : Promise.resolve()
let stopping
const stop = (code) => {
  stopping ??= (async () => {
    for (const [, child] of children) if (running(child)) child.kill('SIGTERM')
    const settled = Promise.all(children.map(([, child]) => gone(child)))
    // A child that ignores SIGTERM for 5 seconds is killed, so the launcher never exits with a child still listening.
    const late = setTimeout(() => { for (const [, child] of children) if (running(child)) child.kill('SIGKILL') }, 5000)
    await settled
    clearTimeout(late)
    process.exit(code)
  })()
  return stopping
}
for (const [name, child] of children) {
  const failed = (why) => {
    if (stopping) return
    console.error(`The canvas ${name} ${why}, so the canvas was stopped. If a port is taken, put JOURNEY_API_PORT=<port> or JOURNEY_CANVAS_PORT=<port> before the command.`)
    stop(1)
  }
  child.once('error', (error) => failed(`could not start (${error.message})`))
  child.once('exit', (code, signal) => failed(`stopped (${signal ?? `exit ${code}`})`))
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0))

const identity = async (base) => {
  try {
    const response = await fetch(`${base}/product-map-api/identity`, { method: 'POST', signal: AbortSignal.timeout(2000) })
    return response.ok ? (await response.json()).file : undefined
  } catch { return undefined }
}
const mine = async (base) => { const file = await identity(base); try { return file !== undefined && realpathSync(file) === expected } catch { return false } }
const deadline = Date.now() + 60000
while (!(up.size === 2 && await mine(`http://127.0.0.1:${apiPort}`) && await mine(page) && Date.now() <= deadline)) {
  if (stopping) await stopping
  if (Date.now() > deadline) {
    console.error('The canvas did not answer within 60 seconds, so it was stopped.')
    await stop(1)
  }
  await new Promise((done) => setTimeout(done, 250))
}
console.log(`The canvas for ${env.PRODUCT_MAP_FILE} is open at ${page}/ ; leave this running, and stop it with Ctrl+C.`)
