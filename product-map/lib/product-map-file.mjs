import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, linkSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { keepAgreed } from './goals.mjs'
import { convertLegacyModelInMemory, importBoard, schemaDocumentation, schemaVersion, validateProductMap, withHierarchy } from './product-map.mjs'

// The map file a request is meant for, sent by the command with every request, so that a canvas of another map refuses it instead of writing.
export const MAP_HEADER = 'x-blueprint-map'
export const mapName = (file) => { try { return encodeURIComponent(realpathSync(file)) } catch { return encodeURIComponent(resolve(file)) } }

export function mapHome(file) {
  return join(homedir(), '.cache', 'starmap', createHash('sha256').update(realpathSync(file)).digest('hex').slice(0, 16))
}

// Every room store a canvas for this map has used, one JSON string per line, so a CLI started anywhere can count its pages.
export function recordedRoomDirs(file) {
  let text
  try { text = readFileSync(join(mapHome(file), 'rooms-dirs'), 'utf8') } catch (error) { if (error.code === 'ENOENT') return []; throw error }
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

export function recordRoomDir(file, rooms) {
  const dir = resolve(rooms)
  if (recordedRoomDirs(file).includes(dir)) return
  mkdirSync(mapHome(file), { recursive: true })
  appendFileSync(join(mapHome(file), 'rooms-dirs'), `${JSON.stringify(dir)}\n`)
}

export function readProductMap(file) {
  const model = JSON.parse(readFileSync(file, 'utf8'))
  validateProductMap(model, { allowBroken: true })
  convertLegacyModelInMemory(model)
  return model
}

function realTarget(file) {
  try { return realpathSync.native(file) } catch (error) { if (error.code === 'ENOENT') return file; throw error }
}

export function writeProductMap(file, model, { create = false, by } = {}) {
  const hasAllDocs = model.schema && typeof model.schema === 'object' && !Array.isArray(model.schema) &&
    Object.entries(schemaDocumentation).every(([k, v]) => model.schema[k] === v)
  const schema = hasAllDocs
    ? model.schema
    : {
        ...(model.schema && typeof model.schema === 'object' && !Array.isArray(model.schema) ? model.schema : {}),
        ...schemaDocumentation,
      }
  const versioned = { ...withHierarchy(model), schema_version: schemaVersion, schema }
  validateProductMap(versioned)
  if (!create && existsSync(file)) keepAgreed(JSON.parse(readFileSync(file, 'utf8')), versioned, by)
  const target = create ? file : realTarget(file)
  const temporary = create ? `${file}.${randomUUID()}.next` : join(dirname(target), `.pm-${randomUUID()}.next`)
  let written = temporary
  try {
    writeFileSync(temporary, JSON.stringify(versioned, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true })
    try { written = realpathSync.native(temporary) } catch {}
    if (create) linkSync(temporary, file)
    else renameSync(temporary, target)
  } finally {
    try { unlinkSync(written) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

export function mapLockPath(file) {
  const target = realTarget(file)
  return join(dirname(target), `.pm-lock-${createHash('sha256').update(target).digest('hex').slice(0, 16)}`)
}

function holderOf(path) {
  try { return readFileSync(path, 'utf8') } catch (error) { if (error.code === 'ENOENT') return undefined; throw error }
}

function alive(holder) {
  const pid = Number(holder.split(' ')[0])
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code !== 'ESRCH' }
}

function publish(path, token) {
  const staged = `${path}.${randomUUID()}`
  writeFileSync(staged, token, { flag: 'wx', mode: 0o600 })
  try { linkSync(staged, path); return true } catch (error) { if (error.code === 'EEXIST') return false; throw error } finally { unlinkSync(staged) }
}

function release(path, token) {
  if (holderOf(path) === token) unlinkSync(path)
}

function removeStale(lock, path, token) {
  const stale = holderOf(path)
  if (stale === undefined || alive(stale)) return
  const guard = `${lock}.takeover-${createHash('sha256').update(stale).digest('hex').slice(0, 16)}`
  if (!publish(guard, token)) return removeStale(lock, guard, token)
  try { if (holderOf(path) === stale) unlinkSync(path) } finally { release(guard, token) }
}

export async function withMapLock(file, fn, { timeoutMs = 10000 } = {}) {
  const target = realTarget(file)
  const lock = mapLockPath(target)
  const token = `${process.pid} ${randomUUID()}`
  const deadline = Date.now() + timeoutMs
  while (!publish(lock, token)) {
    removeStale(lock, lock, token)
    if (Date.now() > deadline) throw Object.assign(new Error(`Another writer holds the lock on ${target}.`), { code: 'MAP_LOCKED' })
    await new Promise((done) => setTimeout(done, 50))
  }
  try { return await fn(target) } finally { release(lock, token) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, input, output] = process.argv.slice(2)
  try {
    if (command === 'import' && input && output) {
      writeProductMap(output, importBoard(JSON.parse(readFileSync(input, 'utf8'))), { create: true })
    } else if (command === 'check' && input && !output) {
      readProductMap(input)
    } else {
      throw new Error('Usage: node lib/product-map-file.mjs import BOARD_JSON NEW_PRODUCT_MAP_JSON | check PRODUCT_MAP_JSON')
    }
  } catch (error) {
    console.error(error.code === 'EEXIST' ? 'A Blueprint map already exists there. Choose a new filename.' : error.message)
    process.exitCode = 1
  }
}
