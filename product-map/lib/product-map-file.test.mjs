import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { mapLockPath, readProductMap, withMapLock, writeProductMap } from './product-map-file.mjs'
import { addDependency, removeDependency, validateProductMap } from './product-map.mjs'

const scratch = () => mkdtempSync(join(tmpdir(), 'pm-file-'))
const base = () => ({
  title: 'Star',
  cards: [{ id: 'outcome-a', text: 'Text a', state: null, type: 'outcome' }],
  placements: [{ board: 'star', card: 'outcome-a' }],
})
const edited = () => ({ ...base(), title: 'Edited' })

test('save through a symlink updates the target and keeps the link', () => {
  const dir = scratch()
  mkdirSync(join(dir, 'real'))
  mkdirSync(join(dir, 'links'))
  const target = join(dir, 'real', 'map.json')
  const link = join(dir, 'links', 'map.json')
  writeProductMap(target, base(), { create: true })
  symlinkSync(target, link)
  writeProductMap(link, edited())
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(readlinkSync(link), target)
  assert.equal(readProductMap(target).title, 'Edited')
  assert.deepEqual(readdirSync(join(dir, 'links')), ['map.json'])
  assert.deepEqual(readdirSync(join(dir, 'real')), ['map.json'])
})

test('save through a relative symlink chain updates the final file', () => {
  const dir = scratch()
  const target = join(dir, 'map.json')
  writeProductMap(target, base(), { create: true })
  symlinkSync('map.json', join(dir, 'hop'))
  symlinkSync('hop', join(dir, 'link'))
  writeProductMap(join(dir, 'link'), edited())
  assert.ok(lstatSync(join(dir, 'link')).isSymbolicLink())
  assert.ok(lstatSync(join(dir, 'hop')).isSymbolicLink())
  assert.equal(readProductMap(target).title, 'Edited')
})

test('save of a plain file replaces it in one step with mode 0600 and leaves no temporary file', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, base(), { create: true })
  const before = statSync(file).ino
  writeProductMap(file, edited())
  assert.ok(!lstatSync(file).isSymbolicLink())
  assert.notEqual(statSync(file).ino, before)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(readProductMap(file).title, 'Edited')
  assert.deepEqual(readdirSync(dir), ['map.json'])
})

test('create refuses an existing file and an invalid map writes nothing', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, base(), { create: true })
  assert.throws(() => writeProductMap(file, base(), { create: true }), { code: 'EEXIST' })
  const other = join(dir, 'other.json')
  assert.throws(() => writeProductMap(other, { title: 'x' }, { create: true }))
  assert.throws(() => writeProductMap(file, { title: 'x' }))
  assert.ok(!existsSync(other))
  assert.equal(readProductMap(file).title, 'Star')
  assert.deepEqual(readdirSync(dir), ['map.json'])
})

test('create through a symlink path still refuses', () => {
  const dir = scratch()
  const target = join(dir, 'map.json')
  writeFileSync(target, '{}')
  symlinkSync(target, join(dir, 'link'))
  assert.throws(() => writeProductMap(join(dir, 'link'), base(), { create: true }), { code: 'EEXIST' })
})

test('save follows ".." after a link the way the operating system does', () => {
  const dir = scratch()
  for (const d of ['links', 'actual/redirect', 'other/sub']) mkdirSync(join(dir, d), { recursive: true })
  const actual = join(dir, 'actual', 'map.json')
  const other = join(dir, 'other', 'map.json')
  writeProductMap(actual, base(), { create: true })
  writeProductMap(other, { ...base(), title: 'Other' }, { create: true })
  rmSync(join(dir, 'actual', 'redirect'), { recursive: true })
  symlinkSync('../other/sub', join(dir, 'actual', 'redirect'))
  const link = join(dir, 'links', 'map.json')
  symlinkSync('../actual/redirect/../map.json', link)
  const reads = readProductMap(link).title
  writeProductMap(link, edited())
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(reads, 'Other')
  assert.equal(readProductMap(other).title, 'Edited')
  assert.equal(readProductMap(actual).title, 'Star')
})

test('save through a short link to a 220-byte file name works and leaves no temporary file', () => {
  const dir = scratch()
  const target = join(dir, `${'a'.repeat(215)}.json`)
  writeProductMap(join(dir, 'seed.json'), base(), { create: true })
  renameSync(join(dir, 'seed.json'), target)
  symlinkSync(target, join(dir, 'm.json'))
  writeProductMap(join(dir, 'm.json'), edited())
  assert.equal(readProductMap(target).title, 'Edited')
  assert.deepEqual(readdirSync(dir).sort(), [`${'a'.repeat(215)}.json`, 'm.json'])
})

test('create where a link is followed by ".." finds the directory the link points to', () => {
  const dir = scratch()
  mkdirSync(join(dir, 'a'))
  mkdirSync(join(dir, 'b', 'sub', 'inner'), { recursive: true })
  symlinkSync('../b/sub', join(dir, 'a', 'hop'))
  writeProductMap(`${dir}/a/hop/../sub/inner/new.json`, base(), { create: true })
  assert.equal(readProductMap(join(dir, 'b', 'sub', 'inner', 'new.json')).title, 'Star')
  assert.deepEqual(readdirSync(join(dir, 'b', 'sub', 'inner')), ['new.json'])
})

test('create through a link and ".." works when the directory named by the text is read-only', { skip: process.getuid?.() === 0 }, () => {
  const dir = scratch()
  mkdirSync(join(dir, 'start'))
  mkdirSync(join(dir, 'actual', 'sub'), { recursive: true })
  symlinkSync('../actual/sub', join(dir, 'start', 'hop'))
  chmodSync(join(dir, 'start'), 0o555)
  try {
    writeProductMap(`${dir}/start/hop/../map.json`, base(), { create: true })
  } finally {
    chmodSync(join(dir, 'start'), 0o755)
  }
  assert.equal(readProductMap(join(dir, 'actual', 'map.json')).title, 'Star')
  assert.deepEqual(readdirSync(join(dir, 'actual')).sort(), ['map.json', 'sub'])
})

test('create whose link is redirected before the final step leaves no temporary file', () => {
  const dir = scratch()
  mkdirSync(join(dir, 'a'))
  mkdirSync(join(dir, 'b', 'sub'), { recursive: true })
  mkdirSync(join(dir, 'c'))
  symlinkSync('../b/sub', join(dir, 'a', 'hop'))
  const fs = createRequire(import.meta.url)('node:fs')
  const original = fs.linkSync
  fs.linkSync = (...args) => {
    rmSync(join(dir, 'a', 'hop'))
    symlinkSync('../c/sub', join(dir, 'a', 'hop'))
    return original(...args)
  }
  syncBuiltinESMExports()
  try {
    assert.throws(() => writeProductMap(`${dir}/a/hop/../map.json`, base(), { create: true }), { code: 'ENOENT' })
  } finally {
    fs.linkSync = original
    syncBuiltinESMExports()
  }
  assert.deepEqual(readdirSync(join(dir, 'b', 'sub')), [])
  assert.deepEqual(readdirSync(join(dir, 'b')), ['sub'])
})

test('withMapLock runs one writer at a time and takes over a lock whose holder is gone', async () => {
  const write = writeFileSync
  const file = join(mkdtempSync(join(tmpdir(), 'map-lock-')), 'map.json')
  write(file, '{}')
  const order = []
  const slow = (name) => withMapLock(file, async () => { order.push(`${name} in`); await new Promise((done) => setTimeout(done, 100)); order.push(`${name} out`) })
  await Promise.all([slow('a'), slow('b')])
  assert.deepEqual(order.map((step) => step.slice(2)), ['in', 'out', 'in', 'out'])
  for (const stale of ['999999999 gone', '']) {
    write(mapLockPath(file), stale)
    assert.equal(await withMapLock(file, async () => 'taken over'), 'taken over')
    assert.equal(existsSync(mapLockPath(file)), false)
  }
  write(mapLockPath(file), `${process.pid} other`)
  await assert.rejects(withMapLock(file, async () => 'never', { timeoutMs: 200 }), { code: 'MAP_LOCKED' })
})

test('a writer that saw a stale lock does not remove the lock another writer took over meanwhile', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'map-lock-')), 'map.json')
  writeFileSync(file, '{}')
  const lock = mapLockPath(file)
  writeFileSync(lock, '999999999 gone')
  const fs = createRequire(import.meta.url)('node:fs')
  const original = fs.readFileSync
  let raced = false
  fs.readFileSync = (path, ...rest) => {
    const held = original(path, ...rest)
    if (path === lock && !raced) {
      raced = true
      rmSync(lock)
      writeFileSync(lock, `${process.pid} other`)
    }
    return held
  }
  syncBuiltinESMExports()
  try {
    await assert.rejects(withMapLock(file, async () => 'entered', { timeoutMs: 200 }), { code: 'MAP_LOCKED' })
  } finally {
    fs.readFileSync = original
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(lock, 'utf8'), `${process.pid} other`)
})

test('a stale takeover guard is recovered, and a writer that saw it dead does not remove a live replacement', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'map-lock-')), 'map.json')
  writeFileSync(file, '{}')
  const lock = mapLockPath(file)
  const guardOf = (path) => `${lock}.takeover-${createHash('sha256').update(readFileSync(path, 'utf8')).digest('hex').slice(0, 16)}`
  writeFileSync(lock, '999999999 gone')
  writeFileSync(guardOf(lock), '999999998 gone')
  assert.equal(await withMapLock(file, async () => 'entered'), 'entered')
  assert.deepEqual(readdirSync(dirname(file)), ['map.json'])

  writeFileSync(lock, '999999999 gone')
  const guard = guardOf(lock)
  writeFileSync(guard, '999999998 gone')
  const fs = createRequire(import.meta.url)('node:fs')
  const original = fs.readFileSync
  let raced = false
  fs.readFileSync = (path, ...rest) => {
    const held = original(path, ...rest)
    if (path === guard && !raced) {
      raced = true
      rmSync(guard)
      writeFileSync(guard, `${process.pid} other`)
    }
    return held
  }
  syncBuiltinESMExports()
  try {
    await assert.rejects(withMapLock(file, async () => 'entered', { timeoutMs: 200 }), { code: 'MAP_LOCKED' })
  } finally {
    fs.readFileSync = original
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(guard, 'utf8'), `${process.pid} other`)
  assert.equal(readFileSync(lock, 'utf8'), '999999999 gone')
})

test('withMapLock locks the file a link points at, hands that path to the writer, and fits a long map name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'map-lock-'))
  const file = join(dir, `${'m'.repeat(247)}.json`)
  writeFileSync(file, '{}')
  symlinkSync(file, join(dir, 'link.json'))
  assert.equal(await withMapLock(join(dir, 'link.json'), async (target) => target), realpathSync(file))
  assert.equal(mapLockPath(join(dir, 'link.json')), mapLockPath(file))
  assert.deepEqual(readdirSync(dir).sort(), ['link.json', `${'m'.repeat(247)}.json`].sort())
})

const withCards = (dependencies) => ({
  title: 'Star',
  cards: ['a', 'b', 'c'].map((id) => ({ id, text: `Text ${id}`, state: null })),
  placements: ['a', 'b', 'c'].map((id) => ({ board: 'star', card: id })),
  ...(dependencies ? { dependencies } : {}),
})
const refuses = (map) => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  assert.throws(() => writeProductMap(file, map, { create: true }), (error) => error.code === 'invalid-map')
  assert.equal(existsSync(file), false)
}

test('a map without dependencies stays valid and gets no dependencies key; a valid pair survives a write', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, withCards(), { create: true })
  assert.equal(readProductMap(file).dependencies, undefined)
  writeProductMap(file, withCards([{ blocker: 'a', blocked: 'b' }]))
  assert.deepEqual(readProductMap(file).dependencies, [{ blocker: 'a', blocked: 'b' }])
})

test('a write refuses an unknown card, a self link, a duplicate pair and a directed cycle in dependencies', () => {
  assert.throws(() => validateProductMap(withCards([{ blocker: 'a', blocked: 'missing' }])), /does not exist: missing/)
  refuses(withCards([{ blocker: 'a', blocked: 'a' }]))
  refuses(withCards([{ blocker: 'a', blocked: 'b' }, { blocker: 'a', blocked: 'b' }]))
  refuses(withCards([{ blocker: 'a', blocked: 'b' }, { blocker: 'b', blocked: 'c' }, { blocker: 'c', blocked: 'a' }]))
  refuses({ ...withCards(), dependencies: 'a' })
})

test('writing a map whose card was removed drops the pairs of that card', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, withCards([{ blocker: 'a', blocked: 'b' }, { blocker: 'b', blocked: 'c' }]), { create: true })
  const model = readProductMap(file)
  model.cards = model.cards.filter((card) => card.id !== 'b')
  model.placements = model.placements.filter((edge) => edge.card !== 'b')
  writeProductMap(file, model)
  assert.deepEqual(readProductMap(file).dependencies, [])
})

test('addDependency and removeDependency refuse with coded errors and name the cards of a cycle', () => {
  const model = withCards([{ blocker: 'a', blocked: 'b' }, { blocker: 'b', blocked: 'c' }])
  const code = (fn) => { try { fn(); return undefined } catch (error) { return error } }
  assert.equal(code(() => addDependency(model, 'c', 'a')).code, 'cycle')
  assert.match(code(() => addDependency(model, 'c', 'a')).message, /Text a \(a\) -> Text b \(b\) -> Text c \(c\) -> Text a \(a\)/)
  assert.equal(code(() => addDependency(model, 'a', 'zzz')).code, 'unknown-card')
  assert.equal(code(() => addDependency(model, 'a', 'a')).code, 'invalid-dependency')
  assert.equal(code(() => addDependency(model, 'a', 'b')).code, 'invalid-dependency')
  assert.equal(code(() => removeDependency(model, 'a', 'c')).code, 'unknown-card')
  assert.equal(model.dependencies.length, 2)
  addDependency(model, 'a', 'c')
  removeDependency(model, 'a', 'c')
  assert.equal(model.dependencies.length, 2)
})

test('a write refuses a malformed dependency pair and leaves the file unchanged, while a removed card still drops its pairs', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, withCards([{ blocker: 'a', blocked: 'b' }]), { create: true })
  const before = readFileSync(file)
  for (const bad of [null, { blocker: 'a' }, { blocked: 'b' }, 'a', { blocker: 'a', blocked: 7 }]) {
    assert.throws(() => writeProductMap(file, withCards([{ blocker: 'a', blocked: 'b' }, bad])), (error) => error.code === 'invalid-map')
    assert.deepEqual(readFileSync(file), before)
  }
  const model = readProductMap(file)
  model.cards = model.cards.filter((card) => card.id !== 'b')
  model.placements = model.placements.filter((edge) => edge.card !== 'b')
  writeProductMap(file, model)
  assert.deepEqual(readProductMap(file).dependencies, [])
})

test('a write of a map with no cards list or a null card is refused as invalid-map and leaves the file unchanged', () => {
  const dir = scratch()
  const file = join(dir, 'map.json')
  writeProductMap(file, withCards([{ blocker: 'a', blocked: 'b' }]), { create: true })
  const before = readFileSync(file)
  const dependencies = [{ blocker: 'a', blocked: 'b' }]
  const noCards = { title: 'Star', placements: [], dependencies }
  const nullCard = { ...withCards(dependencies), cards: [...withCards().cards, null] }
  for (const bad of [noCards, nullCard]) {
    assert.throws(() => writeProductMap(file, bad), (error) => error.code === 'invalid-map')
    assert.deepEqual(readFileSync(file), before)
  }
})
