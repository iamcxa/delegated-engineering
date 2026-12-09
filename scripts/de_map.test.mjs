import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
