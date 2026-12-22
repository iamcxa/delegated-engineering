import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const de = join(root, 'bin/de')

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'de-map-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const map = join(dir, 'map with spaces.json')
  const cards = join(dir, 'cards')
  writeFileSync(map, JSON.stringify({
    schema_version: 2,
    title: 'Demo',
    cards: [
      { id: 'outcome-a', text: 'Outcome', state: null },
      { id: 'bet-a', text: 'Bet', state: null },
      { id: 'slice-b', text: 'Later slice', state: 'person-observed' },
      { id: 'slice-a', text: 'Earlier slice', state: null },
    ],
    placements: [
      { board: 'star', card: 'outcome-a' },
      { board: 'outcome-a', card: 'bet-a' },
      { board: 'bet-a', card: 'slice-b', rank: 2 },
      { board: 'bet-a', card: 'slice-a', rank: 1 },
    ],
  }))
  mkdirSync(cards)

  function put(name, yaml, newline = '\n') {
    const path = join(cards, name)
    writeFileSync(path, ['---', ...yaml.split('\n'), '---', '', 'map: [body-only]', ''].join(newline))
    return path
  }

  function run(command, ...args) {
    const result = spawnSync(command, args, { encoding: 'utf8', cwd: dir })
    if (result.error) throw result.error
    return { status: result.status, stdout: result.stdout, stderr: result.stderr }
  }

  return { map, cards, put, run, progress: id => run(de, 'progress', '--map', map, '--cards', cards, '--card', id) }
}

test('progress joins active and archived tasks under ranked slices and keeps Blueprint rollups', t => {
  const { map, cards, put, progress } = scratch(t)
  const one = put('task-one.md', "status: build\nmap: ['slice-a']\npr: 17", '\r\n')
  const two = put('task-two.md', 'status: verify\nmap: [slice-a]\npr: "https://example.com/pull/18"')
  mkdirSync(join(cards, '_archive', 'task-three'), { recursive: true })
  const three = put('_archive/task-three/index.md', 'status: done\nmap: [slice-b]')
  put('_archive/task-three/attachment.md', 'status: build\nmap: [slice-b]')
  const files = [map, one, two, three]
  const before = files.map(path => readFileSync(path, 'utf8'))

  const result = progress('bet-a')
  console.log('de progress --map <map> --cards <dir> --card bet-a (exit %d)\n%s', result.status, result.stdout)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.trimEnd().split('\n'), [
    'Bet (bet-a) [bet | acceptance: unset | status: in-progress]',
    '  Earlier slice (slice-a) [slice | acceptance: unset | status: not-started]',
    '    - task-one [stage: build | pr: 17]',
    '    - task-two [stage: verify | pr: https://example.com/pull/18]',
    '  Later slice (slice-b) [slice | acceptance: person-observed | status: done]',
    '    - task-three [stage: done | pr: none]',
  ])
  assert.match(progress('outcome-a').stdout, /^Outcome \(outcome-a\) \[outcome \| acceptance: unset \| status: in-progress\]/)
  assert.deepEqual(files.map(path => readFileSync(path, 'utf8')), before)
})

test('progress exits 1 and names an unknown requested card', t => {
  const { progress } = scratch(t)
  const result = progress('missing-root')
  console.log('de progress --map <map> --cards <dir> --card missing-root (exit %d)\n%s', result.status, result.stderr)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /missing-root/)
})

test('progress lists missing links, not valid links outside the requested subtree', t => {
  const { progress, put } = scratch(t)
  put('mixed-task.md', 'status: build\nmap: [slice-a, slice-a, missing-link, outcome-a]\npr: 17')
  put('outside-task.md', 'status: done\nmap: [outcome-a]')
  put('unlinked.md', 'status: done\npr: 18')
  const result = progress('bet-a')
  console.log('de progress --map <map> --cards <dir> --card bet-a with a dangling link (exit %d)\n%s', result.status, result.stdout)
  assert.equal(result.status, 0, result.stderr)
  const [tree, missing] = result.stdout.split('\nnot on the map\n')
  assert.equal((tree.match(/mixed-task/g) ?? []).length, 1)
  assert.equal(missing, '  - mixed-task [stage: build | pr: 17] -> missing-link\n')
  assert.doesNotMatch(result.stdout, /outside-task|unlinked|outcome-a/)
})

test('de check blueprint and the old de check map preserve map-check results', t => {
  const { map, put, run } = scratch(t)
  const good = put('good.md', 'map: [slice-a, slice-b]')
  const unknown = put('unknown.md', 'map: [missing]')
  const block = put('block.md', 'map:\n  - slice-a')
  const malformed = put('bad.md', 'map: [slice-a')
  for (const [args, code] of [
    [[map, good], 0],
    [[map, unknown, good], 1],
    [[map, block], 2],
    [[map, malformed], 2],
    [[map + '.missing', good], 1],
  ]) {
    const flags = ['--map', ...args]
    const legacy = run(process.execPath, join(root, 'scripts/map_check.mjs'), ...flags)
    const result = run(de, 'check', 'blueprint', ...flags)
    assert.equal(result.status, code, result.stderr)
    assert.deepEqual(result, legacy)
    const old = run(de, 'check', 'map', ...flags)
    assert.equal(old.status, code)
    assert.equal(old.stdout, result.stdout)
    const [notice, ...rest] = old.stderr.split('\n')
    assert.ok(notice.includes('check blueprint'))
    assert.equal(rest.join('\n'), result.stderr)
    assert.equal(result.stdout.includes('good.md: ok'), args.includes(good) && !args[0].endsWith('.missing'))
  }
})

test('standalone map check uses the running Node even without executables on PATH', t => {
  const { map, cards, put } = scratch(t)
  const good = put('good.md', 'map: [slice-a]')
  const result = spawnSync(process.execPath, [join(root, 'scripts/map_check.mjs'), '--map', map, good], {
    encoding: 'utf8', cwd: cards, env: { ...process.env, PATH: cards },
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, `${good}: ok\n`)
  assert.equal(result.stderr, '')
})

test('progress reports unreadable card links and still prints valid tasks', t => {
  const { progress, put } = scratch(t)
  put('a-block.md', 'status: build\nmap:\n  - slice-a')
  put('b-malformed.md', 'status: build\nmap: [slice-a')
  put('z-valid.md', 'status: verify\nmap: [slice-a]')
  const result = progress('bet-a')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  const [tree, unreadable] = result.stdout.split('\ncards whose map: cannot be read\n')
  assert.match(tree, /Bet \(bet-a\)/)
  assert.match(tree, /- z-valid \[stage: verify/)
  assert.doesNotMatch(tree, /a-block|b-malformed/)
  assert.match(unreadable, /a-block\.md: map: must be a nonempty flow list/)
  assert.match(unreadable, /b-malformed\.md: Flow sequence/)
})

const INTERLEAVE = `
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { syncBuiltinESMExports } = require('node:module')
const read = fs.readFileSync
let reads = 0
fs.readFileSync = function (path, ...args) {
  const result = read.call(this, path, ...args)
  if (path === process.env.TEST_MAP && ++reads === 1) {
    const env = { ...process.env }
    delete env.NODE_OPTIONS
    const edit = ['--map=' + process.env.TEST_MAP, '--service=' + process.env.TEST_SERVICE, 'edit', '--card=' + process.env.TEST_CARD, '--state=' + process.env.TEST_STATE]
    const preview = JSON.parse(execFileSync(process.execPath, [process.env.TEST_BLUEPRINT, ...edit], { env, encoding: 'utf8' }))
    execFileSync(process.execPath, [process.env.TEST_BLUEPRINT, ...edit, '--revision=' + preview.change.edit.revision, '--apply'], { env, encoding: 'utf8' })
  }
  return result
}
syncBuiltinESMExports()
`

const SYNC_CARDS = ['s-nowalk', 's-nowalk-run', 's-badstage', 's-badwalk', 's-build', 's-merged-walked', 's-merged-unwalked', 's-tried', 's-two', 's-done', 's-person', 's-waiting', 's-high', 's-scope', 's-idle']

async function syncScratch(t, states = {}) {
  const base = scratch(t)
  const dir = join(base.cards, '..')
  const cards = [
    { id: 'outcome-a', text: 'Outcome', state: null },
    { id: 'bet-a', text: 'Bet', state: null },
    ...SYNC_CARDS.map(id => ({ id, text: id, state: states[id] ?? null })),
  ]
  writeFileSync(base.map, JSON.stringify({
    schema_version: 2, title: 'Demo', cards,
    placements: [
      { board: 'star', card: 'outcome-a' }, { board: 'outcome-a', card: 'bet-a' },
      ...SYNC_CARDS.map(card => ({ board: 'bet-a', card })),
    ],
  }))
  const port = await new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
  const scope = (...walks) => `## Scope\n\n${walks.map(w => `Walk: agent | ${w}`).join('\n')}\n`
  const report = (n) => `## Stage Report: verify\n\nVerdict: PASSED\n${['a', 'b'].slice(0, n).map(c => `Walk run: agent | v1 | proof | ${c}`).join('\n')}\n`
  const task = (name, yaml, body = '') => writeFileSync(join(base.cards, name), `---\n${yaml}\n---\n\n${body}`)
  const fixture = {
    ...base,
    sync: (...flags) => base.run(de, 'blueprint', 'sync', '--map', base.map, '--cards', base.cards, '--service', `http://127.0.0.1:${port}`, ...flags),
    syncWithEditBetween: (state, id) => {
      const hook = join(dir, 'interleave.cjs')
      writeFileSync(hook, INTERLEAVE)
      const env = { ...process.env, NODE_OPTIONS: `--require=${hook}`, TEST_BLUEPRINT: join(root, 'product-map/cli/blueprint.mjs'), TEST_MAP: base.map, TEST_SERVICE: `http://127.0.0.1:${port}`, TEST_CARD: id, TEST_STATE: state }
      const result = spawnSync(de, ['blueprint', 'sync', '--map', base.map, '--cards', base.cards, '--service', `http://127.0.0.1:${port}`, '--apply'], { encoding: 'utf8', cwd: dir, env })
      if (result.error) throw result.error
      return { status: result.status, stdout: result.stdout, stderr: result.stderr }
    },
    state: id => JSON.parse(readFileSync(base.map, 'utf8')).cards.find(card => card.id === id).state,
    scope, report, task, dir, service: `http://127.0.0.1:${port}`,
  }
  return fixture
}

function sections(stdout) {
  const parsed = {}
  let rows
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    if (!line.startsWith(' ')) {
      const key = line.split(/[:\s]/)[0]
      rows = parsed[key] ??= []
    } else {
      const progress = /walks (\d+)\/(\d+)/.exec(line)
      rows.push({ id: line.trim().split(/[:\s]/)[0], ran: progress && Number(progress[1]), walks: progress && Number(progress[2]) })
    }
  }
  return parsed
}
const ids = rows => [...new Set((rows ?? []).map(row => row.id))].sort()

function fillTasks({ task, scope, report }) {
  task('t1.md', "status: build\nmap: [s-build]\npr:")
  task('t2.md', 'status: done\nmap: [s-merged-walked]\npr: pr-merge:5', scope('a', 'b') + report(2))
  task('t3.md', 'status: learn\nmap: [s-merged-unwalked]\npr: pr-merge:6', scope('a', 'b') + report(1))
  task('t4.md', 'status: done\nmap: [s-tried]\npr: pr-merge:7\ncaptain_tried: yes', '## Scope\nWalk: user | a\n' + report(1).replace('Walk run: agent', 'Walk run: user'))
  task('t5.md', 'status: done\nmap: [s-two]\npr: pr-merge:8', scope('a') + report(1))
  task('t6.md', 'status: build\nmap: [s-two]')
  task('t7.md', 'status: build\nmap: [s-done, s-person, s-high, s-waiting]')
  task('t8.md', 'status: scope\nmap: [s-scope]')
}

test('sync gives each linked leaf card the state its task records say, and lists what walks are missing', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  const result = f.sync('--apply')
  console.log('de blueprint sync --apply (exit %d)\n%s', result.status, result.stdout)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-build', 's-merged-walked', 's-merged-unwalked', 's-tried', 's-two', 's-scope'].map(f.state),
    ['in-progress', 'evidence-observed', 'in-progress', 'person-observed', 'in-progress', null])
  assert.deepEqual(sections(result.stdout)['缺走查'], [{ id: 't3', ran: 1, walks: 2 }])
})

test('sync run twice changes nothing the second time', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  assert.equal(f.sync('--apply').status, 0)
  const written = readFileSync(f.map, 'utf8')
  const again = f.sync('--apply')
  assert.equal(again.status, 0, again.stderr)
  assert.equal(readFileSync(f.map, 'utf8'), written)
})

test('sync without --apply prints the plan and leaves the map file byte for byte as it was', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  const before = readFileSync(f.map)
  const result = f.sync()
  assert.equal(result.status, 0, result.stderr)
  const planned = ids(sections(result.stdout).planned)
  assert.ok(planned.includes('s-build'))
  assert.ok(planned.includes('s-merged-walked'))
  assert.equal(sections(result.stdout).changed, undefined)
  assert.deepEqual(readFileSync(f.map), before)
})

test('sync takes the least advanced state of the tasks that share a card', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  f.sync('--apply')
  assert.equal(f.state('s-two'), 'in-progress')
  f.task('t6.md', 'status: done\nmap: [s-two]\npr: pr-merge:9', f.scope('a') + f.report(1))
  assert.equal(f.sync('--apply').status, 0)
  assert.equal(f.state('s-two'), 'evidence-observed')
})

test('sync never lowers done or person-observed, and lists a parent, a missing card and an unexplained hand-set state', async t => {
  const f = await syncScratch(t, { 's-done': 'done', 's-person': 'person-observed', 's-waiting': 'waiting', 's-high': 'agent-observed' })
  fillTasks(f)
  f.task('t9.md', 'status: build\nmap: [bet-a, no-such-card]')
  const before = readFileSync(f.map, 'utf8')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-done', 's-person', 's-waiting', 's-high'].map(f.state), ['done', 'person-observed', 'waiting', 'agent-observed'])
  assert.deepEqual(ids(sections(result.stdout).skipped), ['bet-a', 'no-such-card', 's-high', 's-waiting'])
  assert.notEqual(readFileSync(f.map, 'utf8'), before)
})

test('sync prints a runnable next command for an unknown card on a selected task', async t => {
  const f = await syncScratch(t)
  const missing = 'no-such-card'
  f.task('selected.md', `status: build\nmap: [${missing}]`)
  const before = readFileSync(f.map, 'utf8')
  const refused = f.sync('--task', 'selected', '--apply')
  assert.equal(refused.status, 1)
  const next = refused.stderr.split('\n').map(line => line.trim()).find(line => line.startsWith('node '))
  assert.ok(next)
  const ran = f.run('sh', '-c', next)
  assert.equal(ran.status, 0, ran.stderr)
  const found = JSON.parse(ran.stdout)
  assert.equal(found.text, missing)
  assert.deepEqual(found.matches, [])
  assert.equal(readFileSync(f.map, 'utf8'), before)
})

test('sync --help exits 0 and a missing flag exits 2', async t => {
  const f = await syncScratch(t)
  const help = f.run(de, 'blueprint', 'sync', '--help')
  assert.equal(help.status, 0)
  const bad = f.run(de, 'blueprint', 'sync', '--map', f.map)
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /--cards/)
})

test('sync lists a merged task with no Walk run line as missing a walk, whatever its Walk line count', async t => {
  const f = await syncScratch(t)
  f.task('older.md', 'status: done\nmap: [s-nowalk]\npr: pr-merge:3', 'Just a scope with no walk lines.\n')
  f.task('unwalked.md', 'status: done\nmap: [s-nowalk-run]\npr: pr-merge:4', f.scope('a') + '## Stage Report: verify\n\nnothing run\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-nowalk-run'].map(f.state), ['in-progress', 'in-progress'])
  assert.deepEqual(ids(sections(result.stdout)['缺走查']), ['older', 'unwalked'])
})

test('sync lists a task whose stage or walk lines it cannot read instead of dropping it', async t => {
  const f = await syncScratch(t)
  f.task('wrong-key.md', 'stage: build\nmap: [s-badstage]')
  f.task('bold-walk.md', 'status: done\nmap: [s-badwalk]\npr: pr-merge:5', '## Scope\n\n**Walk:** agent | a\n\n## Stage Report: verify\n\n**Walk run:** agent | v1 | proof | a\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(ids(sections(result.stdout).skipped), ['bold-walk', 'wrong-key'])
  assert.equal(f.state('s-badstage'), null)
})

test('sync does not count a none run, a run of another criterion, or a repeated run as a walk', async t => {
  const f = await syncScratch(t)
  const merged = 'status: done\npr: pr-merge:9\nmap: '
  f.task('none-run.md', merged + '[s-nowalk]', f.scope('preview') + '## Stage Report: verify\n\nWalk run: none | no walk was made | preview\n')
  f.task('other.md', merged + '[s-nowalk-run]', f.scope('preview', 'apply') + '## Stage Report: verify\n\nWalk run: agent | v2 | proof | preview\nWalk run: agent | v2 | proof | preview\n')
  f.task('real.md', merged + '[s-badwalk]', f.scope('preview', 'apply') + '## Stage Report: verify\n\nVerdict: PASSED\nWalk run: agent | v2 | proof | preview\nWalk run: agent | v2 | proof | apply\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk'].map(f.state), ['in-progress', 'in-progress', 'evidence-observed'])
  assert.deepEqual(ids(sections(result.stdout)['缺走查']), ['none-run', 'other'])
})

test('sync counts a Walk run line exactly as de check walk does, so a blank version or evidence is no walk', async t => {
  const f = await syncScratch(t)
  const merged = 'status: done\npr: pr-merge:9\nmap: '
  const verify = lines => '## Stage Report: verify\n\n' + lines + '\n'
  f.task('blank.md', merged + '[s-nowalk]', f.scope('preview') + verify('Walk run: agent |   |   | preview'))
  f.task('half.md', merged + '[s-nowalk-run]', f.scope('preview') + verify('Walk run: agent | v2 |   | preview'))
  f.task('full.md', merged + '[s-badwalk]', f.scope('preview') + verify('Verdict: PASSED\nWalk run: agent | v2 | proof | preview'))
  const checked = ['blank', 'half', 'full'].map(name => f.run(de, 'check', 'walk', join(f.cards, name + '.md')).status)
  assert.deepEqual(checked, [1, 1, 0])
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk'].map(f.state), ['in-progress', 'in-progress', 'evidence-observed'])
  assert.deepEqual(ids(sections(result.stdout)['缺走查']), ['blank', 'half'])
})

test('sync takes de check walk as the verdict when the reader of a run differs from the reader of its Walk line', async t => {
  const f = await syncScratch(t)
  f.task('reader.md', 'status: done\npr: pr-merge:9\nmap: [s-nowalk]', f.scope('preview') + '## Stage Report: verify\n\nWalk run: user | v2 | proof | preview\n')
  assert.equal(f.run(de, 'check', 'walk', join(f.cards, 'reader.md')).status, 1)
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(f.state('s-nowalk'), 'in-progress')
  assert.deepEqual(ids(sections(result.stdout)['缺走查']), ['reader'])
})

test('sync counts a criterion answered only by a none run as not walked in the walk progress', async t => {
  const f = await syncScratch(t)
  f.task('declined.md', 'status: done\npr: pr-merge:9\nmap: [s-nowalk]', f.scope('preview') + '## Stage Report: verify\n\nWalk run: none | no walk was made | preview\n')
  f.task('mixed.md', 'status: done\npr: pr-merge:9\nmap: [s-nowalk-run]', f.scope('preview', 'apply') + '## Stage Report: verify\n\nWalk run: agent | v2 | proof | preview\nWalk run: none | no walk was made | apply\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(sections(result.stdout)['缺走查'], [{ id: 'declined', ran: 0, walks: 1 }, { id: 'mixed', ran: 1, walks: 2 }])
})

test('sync progress is the count of criteria de check walk lists as walked', async t => {
  const f = await syncScratch(t)
  const merged = 'status: done\npr: pr-merge:9\nmap: '
  const verify = lines => '## Stage Report: verify\n\n' + lines + '\n'
  f.task('wrong-reader.md', merged + '[s-nowalk]', f.scope('preview') + verify('Walk run: none | no walk was made | preview\nWalk run: user | v2 | proof | preview'))
  f.task('blank-decline.md', merged + '[s-nowalk-run]', f.scope('preview', 'apply') + verify('Walk run: none |   | preview\nWalk run: agent | v2 | proof | apply'))
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-nowalk-run'].map(f.state), ['in-progress', 'in-progress'])
  assert.deepEqual(sections(result.stdout)['缺走查'], [{ id: 'blank-decline', ran: 1, walks: 2 }, { id: 'wrong-reader', ran: 0, walks: 1 }])
})

test('sync decides from the snapshot its write uses, so another edit between its reads is not overwritten', async t => {
  for (const other of ['done', 'person-observed', 'in-progress']) {
    const f = await syncScratch(t)
    f.task('build.md', 'status: build\nmap: [s-build]')
    const result = f.syncWithEditBetween(other, 's-build')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(f.state('s-build'), other)
  }
})

test('sync distinguishes verification evidence from the person trying it', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const passed = '## Stage Report: verify\nVerdict: PASSED\n'
  f.task('internal.md', merged + '[s-nowalk]', '## Scope\nWalk: none (internal)\n' + passed)
  f.task('agent.md', merged + '[s-merged-walked]', f.scope('a') + f.report(1))
  f.task('old.md', merged + '[s-nowalk-run]', '## Scope\nNo walk recorded.\n' + passed)
  f.task('quoted.md', merged + '[s-badwalk]', '## Scope\nWalk: none (internal)\n## Stage Report: verify\n```\nVerdict: PASSED\n```\n')
  f.task('user.md', merged + '[s-tried]', '## Scope\nWalk: user | a\n' + passed + 'Walk run: user | v1 | proof | a\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-merged-walked', 's-nowalk-run', 's-badwalk', 's-tried'].map(f.state),
    ['evidence-observed', 'evidence-observed', 'in-progress', 'in-progress', 'agent-observed'])
})

test('sync requires the current verify verdict before either type of observation', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const agent = f.scope('a') + '## Stage Report: verify\nWalk run: agent | v1 | proof | a\n'
  f.task('old-agent.md', merged + '[s-nowalk]', agent + 'Verify passed on the head.\n')
  f.task('old-user.md', merged + '[s-nowalk-run]', '## Scope\nWalk: user | a\n## Stage Report: verify\nPASSED at 1234567\nWalk run: user | v1 | proof | a\n')
  f.task('rejected.md', merged + '[s-badwalk]', agent + 'Verdict: REJECTED\n')
  f.task('current.md', merged + '[s-merged-walked]', agent + 'Verdict: PASSED at 1234567\n')
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk', 's-merged-walked'].map(f.state),
    ['in-progress', 'in-progress', 'in-progress', 'evidence-observed'])
})

test('sync a selected task respects shared links and leaves unrelated slices alone', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const passed = '## Stage Report: verify\nVerdict: PASSED\n'
  f.task('selected.md', merged + '[s-two, s-nowalk]', '## Scope\nWalk: none (internal)\n' + passed)
  f.task('shared.md', 'status: build\nmap: [s-two]')
  f.task('unrelated.md', merged + '[s-nowalk-run]', '## Scope\nWalk: none (internal)\n' + passed)
  assert.equal(f.sync('--task', 'selected', '--apply').status, 0)
  assert.deepEqual(['s-two', 's-nowalk', 's-nowalk-run'].map(f.state), ['in-progress', 'evidence-observed', null])
})

test('a recorded owner try remains the strongest evidence on older merged tasks', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\ncaptain_tried: yes\nmap: '
  f.task('missing.md', merged + '[s-nowalk]', '## Scope\nWalk: user | a\n## Stage Report: verify\nVerdict: PASSED\n')
  f.task('rejected.md', merged + '[s-nowalk-run]', '## Scope\nWalk: user | a\n## Stage Report: verify\nVerdict: REJECTED\nWalk run: user | v1 | proof | a\n')
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-nowalk-run'].map(f.state), ['person-observed', 'person-observed'])
})


test('shared slices lower evidence-only completion when another task waits or is still building', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const internal = '## Scope\nWalk: none (internal)\n## Stage Report: verify\nVerdict: PASSED\n'
  const user = '## Scope\nWalk: user | a\n## Stage Report: verify\nVerdict: PASSED\nWalk run: user | v1 | proof | a\n'
  f.task('internal-first.md', merged + '[s-nowalk, s-two]', internal)
  f.task('user-first.md', merged + '[s-tried]', user)
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-two', 's-tried'].map(f.state), ['evidence-observed', 'evidence-observed', 'agent-observed'])
  f.task('later-user.md', merged + '[s-nowalk]', user)
  f.task('later-internal.md', merged + '[s-tried]', internal)
  f.task('building.md', 'status: build\nmap: [s-two]')
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-two', 's-tried'].map(f.state), ['agent-observed', 'in-progress', 'agent-observed'])
})

test('standalone verdict takes precedence and older inline verdicts must unambiguously pass', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const scope = '## Scope\nWalk: none (internal)\n## Stage Report: verify\n'
  f.task('inline.md', merged + '[s-nowalk]', scope + '- DONE: Checked the head; Verdict: PASSED, evidence kept.\n')
  f.task('both.md', merged + '[s-nowalk-run]', scope + '- DONE: Verdict: PASSED or REJECTED on its own line\n')
  f.task('mixed.md', merged + '[s-idle]', scope + '- DONE: Verdict: PASSED or REJECTED\n- DONE: Verdict: PASSED\n')
  f.task('rejected.md', merged + '[s-badwalk]', scope + 'Verdict: REJECTED\n- DONE: Verdict: PASSED\n')
  f.task('passed.md', merged + '[s-tried]', scope + 'Verdict: PASSED\n- DONE: Verdict: REJECTED\n')
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk', 's-tried', 's-idle'].map(f.state), ['evidence-observed', 'in-progress', 'in-progress', 'evidence-observed', 'evidence-observed'])
})

test('unmerged tasks and malformed walk declarations sync in progress while prose does not block', async t => {
  const f = await syncScratch(t)
  const merged = 'status: learn\npr: pr-merge:9\nmap: '
  const verify = '## Stage Report: verify\nVerdict: PASSED\nWalk run: user | v1 | proof | a\n'
  f.task('pending.md', 'status: learn\npr: pr:1\nmap: [s-nowalk]', '## Scope\nWalk: none (internal)\n' + verify)
  f.task('malformed.md', merged + '[s-nowalk-run]', '## Scope\nWalk: user.\n' + verify)
  f.task('prose.md', merged + '[s-badwalk]', '## Scope\nWalk: user |   a\nContract: a `Walk: user` line waits.\n' + verify)
  f.task('empty-reason.md', merged + '[s-idle]', '## Scope\nWalk: none ( )\n' + verify)
  for (const slug of ['pending', 'malformed', 'prose', 'empty-reason']) assert.equal(f.sync('--task', slug, '--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk', 's-idle'].map(f.state), ['in-progress', 'in-progress', 'agent-observed', 'in-progress'])
  const result = f.sync('--task', 'prose', '--apply', '--close-summary')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), [{ id: 's-badwalk', text: 's-badwalk' }])
})

test('archived rejected tasks do not affect linked slices', async t => {
  const f = await syncScratch(t, { 's-idle': 'agent-observed' })
  mkdirSync(join(f.cards, '_archive'))
  f.task('_archive/dropped.md', 'status: done\nverdict: rejected\nmap: [s-nowalk, s-idle]')
  f.task('finished.md', 'status: done\npr: pr-merge:9\nmap: [s-nowalk]', '## Scope\nWalk: none (internal)\n## Stage Report: verify\nVerdict: PASSED\n')
  assert.equal(f.sync('--apply').status, 0)
  assert.deepEqual(['s-nowalk', 's-idle'].map(f.state), ['evidence-observed', 'agent-observed'])
})
