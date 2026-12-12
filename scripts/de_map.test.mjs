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

test('de check map and its legacy entry point preserve map-check results', t => {
  const { map, put, run } = scratch(t)
  const good = put('good.md', 'map: [slice-a, slice-b]')
  const unknown = put('unknown.md', 'map: [missing]')
  const block = put('block.md', 'map:\n  - slice-a')
  const malformed = put('bad.md', 'map: [slice-a')
  for (const [args, code, diagnostic] of [
    [[map, good], 0, /good\.md: ok/],
    [[map, unknown, good], 1, /cannot read Blueprint card "missing"/],
    [[map, block], 2, /nonempty flow list/],
    [[map, malformed], 2, /Flow sequence/],
    [[map + '.missing', good], 1, /Cannot read the map/],
  ]) {
    const flags = ['--map', ...args]
    const legacy = run(process.execPath, join(root, 'scripts/map_check.mjs'), ...flags)
    const result = run(de, 'check', 'map', ...flags)
    assert.equal(result.status, code, result.stderr)
    assert.match(result.stdout + result.stderr, diagnostic)
    assert.deepEqual(result, legacy)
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
  const report = (n) => `## Stage Report: verify\n\n${['a', 'b'].slice(0, n).map(c => `Walk run: agent | v1 | proof | ${c}`).join('\n')}\n`
  const task = (name, yaml, body = '') => writeFileSync(join(base.cards, name), `---\n${yaml}\n---\n\n${body}`)
  const fixture = {
    ...base,
    sync: (...flags) => base.run(de, 'map', 'sync', '--map', base.map, '--cards', base.cards, '--service', `http://127.0.0.1:${port}`, ...flags),
    state: id => JSON.parse(readFileSync(base.map, 'utf8')).cards.find(card => card.id === id).state,
    scope, report, task, dir,
  }
  return fixture
}

function fillTasks({ task, scope, report }) {
  task('t1.md', "status: build\nmap: [s-build]\npr:")
  task('t2.md', 'status: done\nmap: [s-merged-walked]\npr: pr-merge:5', scope('a', 'b') + report(2))
  task('t3.md', 'status: learn\nmap: [s-merged-unwalked]\npr: pr-merge:6', scope('a', 'b') + report(1))
  task('t4.md', 'status: done\nmap: [s-tried]\npr: pr-merge:7\ncaptain_tried: yes', scope('a') + report(1))
  task('t5.md', 'status: done\nmap: [s-two]\npr: pr-merge:8', scope('a') + report(1))
  task('t6.md', 'status: build\nmap: [s-two]')
  task('t7.md', 'status: build\nmap: [s-done, s-person, s-high, s-waiting]')
  task('t8.md', 'status: scope\nmap: [s-scope]')
}

test('sync gives each linked leaf card the state its task records say, and lists what walks are missing', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  const result = f.sync('--apply')
  console.log('de map sync --apply (exit %d)\n%s', result.status, result.stdout)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-build', 's-merged-walked', 's-merged-unwalked', 's-tried', 's-two', 's-scope'].map(f.state),
    ['in-progress', 'agent-observed', 'in-progress', 'person-observed', 'in-progress', null])
  assert.match(result.stdout, /缺走查\n  t3 -> s-merged-unwalked: walks 1\/2/)
  assert.doesNotMatch(result.stdout, /缺走查[\s\S]*t2/)
})

test('sync run twice changes nothing the second time', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  assert.equal(f.sync('--apply').status, 0)
  const written = readFileSync(f.map, 'utf8')
  const again = f.sync('--apply')
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /^nothing to change\n/)
  assert.equal(readFileSync(f.map, 'utf8'), written)
})

test('sync without --apply prints the plan and leaves the map file byte for byte as it was', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  const before = readFileSync(f.map)
  const result = f.sync()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^planned \(nothing written; add --apply\)\n  s-build: unset -> in-progress \(t1: stage build\)/)
  assert.match(result.stdout, /s-merged-walked: unset -> agent-observed/)
  assert.deepEqual(readFileSync(f.map), before)
})

test('sync takes the least advanced state of the tasks that share a card', async t => {
  const f = await syncScratch(t)
  fillTasks(f)
  f.sync('--apply')
  assert.equal(f.state('s-two'), 'in-progress')
  f.task('t6.md', 'status: done\nmap: [s-two]\npr: pr-merge:9', f.scope('a') + f.report(1))
  assert.equal(f.sync('--apply').status, 0)
  assert.equal(f.state('s-two'), 'agent-observed')
})

test('sync never lowers done or person-observed, and lists a parent, a missing card and an unexplained hand-set state', async t => {
  const f = await syncScratch(t, { 's-done': 'done', 's-person': 'person-observed', 's-waiting': 'waiting', 's-high': 'agent-observed' })
  fillTasks(f)
  f.task('t9.md', 'status: build\nmap: [bet-a, no-such-card]')
  const before = readFileSync(f.map, 'utf8')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-done', 's-person', 's-waiting', 's-high'].map(f.state), ['done', 'person-observed', 'waiting', 'agent-observed'])
  const skipped = result.stdout.split('\nskipped\n')[1]
  assert.match(skipped, /bet-a: parent card/)
  assert.match(skipped, /no-such-card: not on the map/)
  assert.match(skipped, /s-waiting: state waiting was set by hand/)
  assert.match(skipped, /s-high: state agent-observed was set by hand/)
  assert.doesNotMatch(skipped, /s-done|s-person/)
  assert.notEqual(readFileSync(f.map, 'utf8'), before)
})

test('sync --help exits 0 and a missing flag exits 2', async t => {
  const f = await syncScratch(t)
  const help = f.run(de, 'map', 'sync', '--help')
  assert.equal(help.status, 0)
  const bad = f.run(de, 'map', 'sync', '--map', f.map)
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
  const lacking = result.stdout.split('缺走查\n')[1]
  assert.match(lacking, /^ {2}older -> s-nowalk: /m)
  assert.match(lacking, /^ {2}unwalked -> s-nowalk-run: /m)
})

test('sync lists a task whose stage or walk lines it cannot read instead of dropping it', async t => {
  const f = await syncScratch(t)
  f.task('wrong-key.md', 'stage: build\nmap: [s-badstage]')
  f.task('bold-walk.md', 'status: done\nmap: [s-badwalk]\npr: pr-merge:5', '## Scope\n\n**Walk:** agent | a\n\n## Stage Report: verify\n\n**Walk run:** agent | v1 | proof | a\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^ {2}wrong-key: /m)
  assert.match(result.stdout, /^ {2}bold-walk: /m)
  assert.equal(f.state('s-badstage'), null)
})

test('sync does not count a none run, a run of another criterion, or a repeated run as a walk', async t => {
  const f = await syncScratch(t)
  const merged = 'status: done\npr: pr-merge:9\nmap: '
  f.task('none-run.md', merged + '[s-nowalk]', f.scope('preview') + '## Stage Report: verify\n\nWalk run: none | no walk was made | preview\n')
  f.task('other.md', merged + '[s-nowalk-run]', f.scope('preview', 'apply') + '## Stage Report: verify\n\nWalk run: agent | v2 | proof | preview\nWalk run: agent | v2 | proof | preview\n')
  f.task('real.md', merged + '[s-badwalk]', f.scope('preview', 'apply') + '## Stage Report: verify\n\nWalk run: user | v2 | proof | preview\nWalk run: agent | v2 | proof | apply\n')
  const result = f.sync('--apply')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(['s-nowalk', 's-nowalk-run', 's-badwalk'].map(f.state), ['in-progress', 'in-progress', 'agent-observed'])
  const lacking = result.stdout.split('缺走查\n')[1]
  assert.match(lacking, /^ {2}none-run -> s-nowalk: /m)
  assert.match(lacking, /^ {2}other -> s-nowalk-run: /m)
  assert.doesNotMatch(lacking, /^ {2}real -> /m)
})
