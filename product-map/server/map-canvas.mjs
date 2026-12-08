// Starts a map's canvas service and its page as one process, with the page address the service accepts writes from.
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apiPort = process.env.JOURNEY_API_PORT || '5858'
const pagePort = process.env.JOURNEY_CANVAS_PORT || '3737'
const page = `http://127.0.0.1:${pagePort}`
const env = { ...process.env, JOURNEY_API_PORT: apiPort, JOURNEY_CANVAS_PORT: pagePort, JOURNEY_ORIGIN: page, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' }
if (!env.PRODUCT_MAP_FILE) {
  console.error('PRODUCT_MAP_FILE is not set; start this through the command the start command prints.')
  process.exit(1)
}

const children = [
  spawn(process.execPath, ['--import', 'tsx', 'server/canvas-server.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] }),
  spawn(join(root, 'node_modules', '.bin', 'vite'), ['dev'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] }),
]
let stopping = false
const stop = (code) => {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill('SIGTERM')
  Promise.all(children.map((child) => child.exitCode !== null || child.signalCode !== null ? null : new Promise((done) => child.once('exit', done)))).then(() => process.exit(code))
}
for (const [child, name] of children.map((child, i) => [child, i ? 'page' : 'service'])) {
  child.once('exit', (code) => {
    if (stopping) return
    console.error(`The canvas ${name} stopped (exit ${code}), so the canvas was stopped. If a port is taken, put JOURNEY_API_PORT=<port> or JOURNEY_CANVAS_PORT=<port> before the command.`)
    stop(1)
  })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop(0))

const answers = async (url, init) => { try { return (await fetch(url, init)).ok } catch { return false } }
for (let waited = 0; !(await answers(`http://127.0.0.1:${apiPort}/product-map-api/identity`, { method: 'POST' }) && await answers(`${page}/`)); waited += 250) {
  if (stopping) await new Promise(() => {})
  if (waited > 60000) {
    console.error('The canvas did not answer within 60 seconds, so it was stopped.')
    stop(1)
    await new Promise(() => {})
  }
  await new Promise((done) => setTimeout(done, 250))
}
console.log(`The canvas for ${env.PRODUCT_MAP_FILE} is open at ${page}/ ; leave this running, and stop it with Ctrl+C.`)
