import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./blueprint.mjs', import.meta.url))
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'blueprint-card-test-')))
after(() => rmSync(scratch, { recursive: true, force: true }))

// PASEO_PROGRESS_PLUGIN_DIR runs these cases against an installed Progress plugin instead of the stand-in.
const plugin = process.env.PASEO_PROGRESS_PLUGIN_DIR
const standIn = `
const { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { basename, join, relative } = require('node:path')
const argv = process.argv.slice(2)
const single = ['start', 'finish'].includes(argv[0])
const name = single ? argv[0] : argv.slice(0, 2).join(' ')
const args = argv.slice(single ? 1 : 2)
const flags = {}
const words = []
for (let i = 0, literal = false; i < args.length; i++) {
  if (!literal && args[i] === '--') literal = true
  else if (!literal && args[i].startsWith('--')) {
    const [key, ...value] = args[i].slice(2).split('=')
    ;(flags[key] ??= []).push(value.length ? value.join('=') : args[++i])
  } else words.push(args[i])
}
const root = realpathSync(process.cwd())
const dir = join(process.env.HOME, '.local/state/paseo-progress', basename(root) + '-' + createHash('sha1').update(root).digest('hex').slice(0, 8))
mkdirSync(dir, { recursive: true })
const file = join(dir, 'progress.jsonl')
const events = existsSync(file) ? readFileSync(file, 'utf8').split('\\n').filter(Boolean).map(JSON.parse) : []
const run = events.slice(Math.max(events.findLastIndex((e) => e.type === 'run.start'), 0))
const count = (type, prefix, pad, among = run) => prefix + String(among.filter((e) => e.type === type).length + 1).padStart(pad, '0')
const write = (event, said) => { appendFileSync(file, JSON.stringify({ v: 1, ts: new Date().toISOString(), ws: process.env.PASEO_WORKSPACE_ID, ...event }) + '\\n'); console.log(said) }
const fail = (said) => { console.log(said); process.exit(1) }
if (name === 'start') write({ type: 'run.start', title: words[0] }, 'Started run: ' + words[0])
else if (name === 'finish') write({ type: 'run.finish', outcome: words[0] }, 'Finished')
else if (name === 'ticket add') {
  const id = count('ticket.add', 'T', 2)
  write({ type: 'ticket.add', id, title: words[0], estimateMin: Number(flags.estimate[0]), source: flags.source && { path: flags.source[0] } }, 'Added ' + id + ': ' + words[0])
} else if (name === 'question ask') {
  if (!flags.recommend) fail('Missing --recommend.')
  const id = count('question.ask', 'Q', 0, events)
  const options = (flags.option ?? []).map((o) => ({ letter: o[0], label: o.slice(2).split('|')[0].trim() }))
  write({ type: 'question.ask', id, title: words[0], question: words[1], options, recommend: flags.recommend[0], ticket: flags.ticket[0] }, 'Asked ' + id + ' (' + words[0] + '). Stop.')
} else if (name === 'ticket update') write({ type: 'ticket.update', id: words[0], status: flags.status[0], note: flags.note?.[0] }, 'Updated ' + words[0])
else if (name === 'deliverable add') write({ type: 'deliverable.add', id: count('deliverable.add', 'D', 0), title: words[0], url: words[1], ticket: flags.ticket[0] }, 'Added')
else if (name === 'stuck set') write({ type: 'stuck.set', id: count('stuck.set', 'S', 0), reason: words[0], ticket: flags.ticket[0] }, 'Flagged')
else if (name === 'question answer') write({ type: 'question.answer', id: words[0], choice: words[1] }, 'Answered ' + words[0])
else if (name === 'question remove') write({ type: 'question.remove', id: words[0] }, 'Removed ' + words[0])
else if (name === 'activity add') write({ type: 'activity.add', id: count('activity.add', 'A', 0), text: words[0], ticket: flags.ticket?.[0] }, 'Logged')
else fail('Unknown command: ' + name)
`

const bin = join(scratch, 'bin')
const home = join(scratch, 'home')
mkdirSync(bin)
mkdirSync(home)
const command = plugin ? join(plugin, 'dist', 'server', 'cli.js') : join(scratch, 'stand-in.cjs')
if (!plugin) writeFileSync(command, standIn)
writeFileSync(join(bin, 'paseo-progress'), `#!/bin/sh\nexec "${process.execPath}" "${command}" "$@"\n`)
chmodSync(join(bin, 'paseo-progress'), 0o755)

const map = join(scratch, 'map.json')
writeFileSync(map, JSON.stringify({
  title: 'Fixture map',
  cards: ['card-a', 'card-b', 'card-c'].map((id) => ({ id, text: `Card ${id.at(-1).toUpperCase()}`, state: null })),
  placements: ['card-a', 'card-b', 'card-c'].map((card, index) => ({ board: 'star', card, rank: index + 1 })),
}))

let trees = 0
function worktree() {
  const dir = join(scratch, `tree-${trees++}`)
  mkdirSync(join(dir, '.git'), { recursive: true })
  mkdirSync(join(dir, 'sub'))
  return dir
}

// Only what the commands read, so nothing of the agent running the tests leaks in.
const env = (agent, more) => ({ HOME: home, PATH: `${bin}${delimiter}${process.env.PATH}`, ...(agent ? { PASEO_AGENT_ID: agent } : {}), ...more })
const parse = (stdout) => { try { return JSON.parse(stdout) } catch { return undefined } }
function cli(cwd, agent, args, more) {
  const result = spawnSync(process.execPath, [script, '--map', map, 'card', ...args], { cwd, env: env(agent, more), encoding: 'utf8', timeout: 20000 })
  return { code: result.status, out: parse(result.stdout), stdout: result.stdout, stderr: result.stderr }
}
const progress = (cwd, args, more) => spawnSync('paseo-progress', args, { cwd, env: env(undefined, more), encoding: 'utf8' })
const show = (cwd, agent, args = [], more) => cli(cwd, agent, ['show', '--json', ...args], more).out

const runFile = () => readdirSync(join(home, '.local/state/paseo-progress'))
function runPath(cwd) {
  const folder = runFile().find((name) => name.startsWith(`${cwd.split('/').at(-1)}-`))
  return folder && join(home, '.local/state/paseo-progress', folder, 'progress.jsonl')
}
function events(cwd) {
  const file = runPath(cwd)
  return file ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []
}

// A card ask --wait in the background, resolved with its exit code and answer.
function waiting(cwd, agent, args) {
  const child = spawn(process.execPath, [script, '--map', map, 'card', 'ask', ...args, '--wait'], { cwd, env: env(agent) })
  let stdout = ''
  child.stdout.on('data', (chunk) => { stdout += chunk })
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, out: parse(stdout) })))
  // A command that ends before it asks must fail the case, not hang it.
  const asked = Promise.race([new Promise((resolve) => child.stderr.once('data', resolve)), done])
  return { child, done, asked }
}

test('each agent binds its own card, and each card shows only its own records', () => {
  const cwd = worktree()
  assert.equal(cli(cwd, 'agent-one', ['use', 'card-a']).code, 0)
  assert.equal(cli(cwd, 'agent-two', ['use', 'CARD-B']).code, 0)
  const bindings = join(home, '.local/state/blueprint/bindings')
  assert.equal(JSON.parse(readFileSync(join(bindings, 'agent-one.json'), 'utf8')).card, 'card-a')
  assert.equal(JSON.parse(readFileSync(join(bindings, 'agent-two.json'), 'utf8')).card, 'card-b')
  const step = cli(cwd, 'agent-one', ['step', 'first of A', '--estimate', '30'])
  assert.equal(step.code, 0)
  assert.equal(step.out.card.name, 'Card A')
  assert.equal(cli(join(cwd, 'sub'), 'agent-two', ['step', '- first of B', '--estimate=5']).code, 0)
  assert.deepEqual(events(cwd).map((e) => e.source.path), ['blueprint:CARD-A', 'blueprint:CARD-B'])
  assert.deepEqual(show(cwd, 'agent-one').tickets.map((t) => t.title), ['first of A'])
  assert.deepEqual(show(cwd, 'agent-two').tickets.map((t) => t.title), ['- first of B'])
})

test('a write with no card is refused with exit 2 and writes nothing; --card needs no binding', () => {
  const cwd = worktree()
  for (const agent of ['unbound', undefined]) {
    const refused = cli(cwd, agent, ['step', 'no binding', '--estimate', '5'])
    assert.equal(refused.code, 2)
    assert.match(refused.out.next, /card use CARD_ID$/)
  }
  assert.equal(cli(cwd, undefined, ['use', 'card-a']).code, 2)
  assert.equal(cli(cwd, '../escape', ['use', 'card-a']).code, 2)
  assert.equal(cli(cwd, 'unbound', ['step', 'x', '--estimate', '5', '--card', 'nope']).code, 2)
  assert.deepEqual(events(cwd), [])
  assert.equal(cli(cwd, 'unbound', ['step', 'with card', '--estimate', '5', '--card', 'card-c']).code, 0)
  assert.equal(events(cwd)[0].source.path, 'blueprint:CARD-C')
})

test('unbind keeps the binding until it is confirmed', () => {
  const cwd = worktree()
  const binding = join(home, '.local/state/blueprint/bindings/agent-unbind.json')
  cli(cwd, 'agent-unbind', ['use', 'card-a'])
  const asked = cli(cwd, 'agent-unbind', ['unbind'])
  assert.equal(asked.code, 2)
  assert.ok(existsSync(binding))
  const confirmed = spawnSync('sh', ['-c', asked.out.next], { cwd, env: env('agent-unbind'), encoding: 'utf8' })
  assert.equal(parse(confirmed.stdout).unbound, true)
  assert.ok(!existsSync(binding))
  assert.equal(cli(cwd, 'agent-unbind', ['unbind', '--yes']).out.unbound, false)
})

test('card ask needs a ticket of the card in the current run, and puts the question on it', () => {
  const cwd = worktree()
  const ask = () => cli(cwd, 'agent-ask', ['ask', 'choose', 'Which?', '--option', 'A=yes | go', '--option=B=no', '--recommend', 'A', '--card', 'card-a'])
  const none = ask()
  assert.equal(none.code, 2)
  assert.match(none.out.next, /card step .* --card card-a$/)
  cli(cwd, 'agent-ask', ['step', 'other card', '--estimate', '5', '--card', 'card-b'])
  assert.equal(ask().code, 2)
  const step = cli(cwd, 'agent-ask', ['step', 'mine', '--estimate', '5', '--card', 'card-a'])
  const asked = ask()
  assert.equal(asked.code, 0)
  assert.equal(events(cwd).findLast((e) => e.type === 'question.ask').ticket, step.out.ticket)
  assert.deepEqual(show(cwd, 'agent-ask', ['--card', 'card-a']).questions.map((q) => [q.id, q.answer]), [[asked.out.question, null]])
  assert.deepEqual(show(cwd, 'agent-ask', ['--card', 'card-b']).questions, [])
  progress(cwd, ['start', 'next run'])
  assert.equal(ask().code, 2)
  assert.deepEqual(show(cwd, 'agent-ask', ['--card', 'card-a']).tickets, [])
})

test('--wait ends with the answer another process records, and card show holds it', async () => {
  const cwd = worktree()
  cli(cwd, 'agent-wait', ['use', 'card-a'])
  cli(cwd, 'agent-wait', ['step', 'mine', '--estimate', '5'])
  const wait = waiting(cwd, 'agent-wait', ['choose', 'Which?', '--option', 'A=yes', '--option', 'B=no', '--recommend', 'A'])
  await wait.asked
  const id = events(cwd).findLast((e) => e.type === 'question.ask').id
  assert.equal(progress(cwd, ['question', 'answer', id, 'B']).status, 0)
  const { code, out } = await wait.done
  assert.equal(code, 0)
  assert.equal(out.answer.choice, 'B')
  assert.equal(out.answer.label, 'no')
  assert.equal(show(cwd, 'agent-wait').questions[0].answer.choice, 'B')
})

test('--wait ends without an answer when a new run leaves the question behind', async () => {
  const cwd = worktree()
  cli(cwd, 'agent-reuse', ['use', 'card-a'])
  cli(cwd, 'agent-reuse', ['step', 'mine', '--estimate', '5'])
  const wait = waiting(cwd, 'agent-reuse', ['choose', 'Which?', '--recommend', 'yes'])
  await wait.asked
  progress(cwd, ['start', 'next run'])
  const { code, out } = await wait.done
  assert.equal(code, 2)
  assert.equal(out.answer, undefined)
})

test('--wait exits 3 with the next command when nobody answers', () => {
  const cwd = worktree()
  cli(cwd, 'agent-time', ['step', 'mine', '--estimate', '5', '--card', 'card-a'])
  const late = cli(cwd, 'agent-time', ['ask', 'choose', 'Which?', '--recommend', 'yes', '--card', 'card-a', '--wait', '--timeout', '1'])
  assert.equal(late.code, 3)
  assert.match(late.out.next, /card show --card card-a$/)
})

test('a workspace reads its own run, not another workspace\'s', () => {
  const cwd = worktree()
  const one = { PASEO_WORKSPACE_ID: 'wks_1111111111111111' }
  const two = { PASEO_WORKSPACE_ID: 'wks_2222222222222222' }
  cli(cwd, 'agent-ws', ['step', 'in one', '--estimate', '5', '--card', 'card-a'], one)
  cli(cwd, 'agent-ws', ['step', 'in two', '--estimate', '5', '--card', 'card-a'], two)
  assert.deepEqual(show(cwd, 'agent-ws', ['--card', 'card-a'], one).tickets.map((t) => t.title), ['in one'])
  assert.deepEqual(show(cwd, 'agent-ws', ['--card', 'card-a'], two).tickets.map((t) => t.title), ['in two'])
})

test('card show carries the activity, deliverables and stuck items of the card\'s tickets only', () => {
  const cwd = worktree()
  const step = (title, card) => cli(cwd, 'agent-all', ['step', title, '--estimate', '1', '--card', card]).out.ticket
  const [blocked, late, other] = [step('blocked one', 'card-a'), step('late one', 'card-a'), step('other', 'card-b')]
  for (const args of [
    ['ticket', 'update', blocked, '--status=blocked', '--note=no key'],
    ['ticket', 'update', late, '--status=working'],
    ['activity', 'add', `--ticket=${blocked}`, '--', 'looked into it'],
    ['activity', 'add', `--ticket=${other}`, '--', 'elsewhere'],
    ['deliverable', 'add', `--ticket=${late}`, '--', 'report', 'https://example.com/report'],
    ['stuck', 'set', `--ticket=${blocked}`, '--', 'waiting for access'],
  ]) assert.equal(progress(cwd, args).status, 0)
  // Every line an hour old, so the working ticket is past its one-minute estimate.
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  writeFileSync(runPath(cwd), events(cwd).map((event) => `${JSON.stringify({ ...event, ts: hourAgo })}\n`).join(''))
  const a = show(cwd, 'agent-all', ['--card', 'card-a'])
  assert.deepEqual(a.tickets.map((t) => [t.id, t.status]), [[blocked, 'blocked'], [late, 'working']])
  assert.deepEqual(a.activity.map((item) => item.ticket), [blocked])
  assert.deepEqual(a.deliverables.map((item) => [item.ticket, item.url]), [[late, 'https://example.com/report']])
  assert.deepEqual(a.stuck.map((item) => [item.kind, item.ticket]), [['blocked', blocked], ['overdue', late], ['flagged', blocked]])
  const b = show(cwd, 'agent-all', ['--card', 'card-b'])
  assert.deepEqual([b.activity.map((item) => item.ticket), b.deliverables, b.stuck], [[other], [], []])
  const text = cli(cwd, 'agent-all', ['show', '--card', 'card-a'])
  assert.equal(text.code, 0)
  assert.equal(text.out, undefined)
})

test('--wait ends without an answer when the question is withdrawn', async () => {
  const cwd = worktree()
  cli(cwd, 'agent-gone', ['use', 'card-a'])
  cli(cwd, 'agent-gone', ['step', 'mine', '--estimate', '5'])
  const wait = waiting(cwd, 'agent-gone', ['choose', 'Which?', '--recommend', 'yes'])
  await wait.asked
  assert.equal(progress(cwd, ['question', 'remove', 'Q1']).status, 0)
  const { code, out } = await wait.done
  assert.equal(code, 2)
  assert.equal(out.answer, undefined)
})

test('a subagent checkout under .claude/worktrees records into its agent\'s worktree', () => {
  const cwd = worktree()
  const checkout = join(cwd, '.claude/worktrees/sub-agent')
  mkdirSync(join(checkout, '.git'), { recursive: true })
  assert.equal(cli(checkout, 'agent-sub', ['step', 'from the checkout', '--estimate', '5', '--card', 'card-a'], { PASEO_AGENT_CWD: cwd }).code, 0)
  assert.deepEqual(show(cwd, 'agent-sub', ['--card', 'card-a']).tickets.map((t) => t.title), ['from the checkout'])
})

test('a ticket whose source is a file named like the card is not the card\'s', () => {
  const cwd = worktree()
  assert.equal(progress(cwd, ['ticket', 'add', '--estimate=5', '--source=notes/blueprint:CARD-A', '--', 'a note file']).status, 0)
  assert.deepEqual(show(cwd, 'agent-note', ['--card', 'card-a']).tickets, [])
  assert.equal(cli(cwd, 'agent-note', ['ask', 'choose', 'Which?', '--recommend', 'yes', '--card', 'card-a']).code, 2)
})

// A PATH whose paseo-progress runs shell lines around "question ask", as another process could between Blueprint's steps.
function interleaved(before, then = '') {
  const dir = mkdtempSync(join(scratch, 'interleaved-'))
  const real = `"${join(bin, 'paseo-progress')}"`
  const around = (lines) => lines.map((args) => `  ${real} ${args} >/dev/null`).join('\n')
  writeFileSync(join(dir, 'paseo-progress'), `#!/bin/sh\nset -e\nif [ "$1 $2" != "question ask" ]; then exec ${real} "$@"; fi\n${around(before)}\n${real} "$@"\n${around([].concat(then || []))}\n`)
  chmodSync(join(dir, 'paseo-progress'), 0o755)
  return { PATH: `${dir}${delimiter}${bin}${delimiter}${process.env.PATH}` }
}
const askA = (cwd, more) => cli(cwd, 'agent-roll', ['ask', 'choose', 'Which?', '--recommend', 'yes', '--card', 'card-a'], more)

const rollOver = (source) => ["start 'next run'", `ticket add --estimate=5 ${source} -- other`]

test('a question that a new run puts on another card stays there with its answer, exit 2 names it', () => {
  const cwd = worktree()
  cli(cwd, 'agent-roll', ['step', 'old', '--estimate', '5', '--card', 'card-a'])
  const asked = askA(cwd, interleaved(rollOver('--source=blueprint:CARD-B'), 'question answer Q1 yes'))
  assert.equal(asked.code, 2)
  assert.equal(asked.out.question, 'Q1')
  assert.deepEqual(asked.out.landed, { card: { id: 'card-b', name: 'Card B' }, ticket: 'T01' })
  assert.equal(asked.out.answer.choice, 'yes')
  assert.deepEqual(show(cwd, 'agent-roll', ['--card', 'card-b']).questions.map((q) => [q.id, q.answer.choice]), [['Q1', 'yes']])
  assert.ok(!events(cwd).some((e) => e.type === 'question.remove'))
})

test('a question that lands on a ticket of no card stays there, exit 2', () => {
  const cwd = worktree()
  cli(cwd, 'agent-roll', ['step', 'old', '--estimate', '5', '--card', 'card-a'])
  const asked = askA(cwd, interleaved(rollOver('')))
  assert.equal(asked.code, 2)
  assert.deepEqual(asked.out.landed, { card: null, ticket: 'T01' })
  assert.equal(events(cwd).at(-1).type, 'question.ask')
})

test('a question that reached its card is kept when a new run starts right after', () => {
  const cwd = worktree()
  cli(cwd, 'agent-roll', ['step', 'old', '--estimate', '5', '--card', 'card-a'])
  const asked = askA(cwd, interleaved([], "start 'next run'"))
  assert.equal(asked.code, 0)
  assert.ok(!events(cwd).some((e) => e.type === 'question.remove'))
})

test('--wait takes an answer recorded just before a new run started', async () => {
  const cwd = worktree()
  cli(cwd, 'agent-then', ['use', 'card-a'])
  cli(cwd, 'agent-then', ['step', 'mine', '--estimate', '5'])
  const wait = waiting(cwd, 'agent-then', ['choose', 'Which?', '--recommend', 'yes'])
  await wait.asked
  wait.child.kill('SIGSTOP')
  progress(cwd, ['question', 'answer', 'Q1', 'yes'])
  progress(cwd, ['start', 'next run'])
  wait.child.kill('SIGCONT')
  const { code, out } = await wait.done
  assert.equal(code, 0)
  assert.equal(out.answer.choice, 'yes')
})

test('a workspace does not see a folder run that another workspace carried on or that finished without it', () => {
  const one = { PASEO_WORKSPACE_ID: 'wks_1111111111111111' }
  const two = { PASEO_WORKSPACE_ID: 'wks_2222222222222222' }
  const folderStep = (cwd) => cli(cwd, 'agent-view', ['step', 'folder ticket', '--estimate', '5', '--card', 'card-a']).out.ticket
  const seen = (cwd) => show(cwd, 'agent-view', ['--card', 'card-a'], two).tickets.map((t) => t.title)

  const carried = worktree()
  folderStep(carried)
  assert.deepEqual(seen(carried), ['folder ticket'])
  cli(carried, 'agent-view', ['step', 'carried on', '--estimate', '5', '--card', 'card-a'], one)
  assert.deepEqual(seen(carried), [])

  const finished = worktree()
  progress(finished, ['start', 'folder run'])
  progress(finished, ['start', 'other workspace'], one)
  const ticket = folderStep(finished)
  assert.deepEqual(seen(finished), ['folder ticket'])
  progress(finished, ['ticket', 'update', ticket, '--status=done'])
  assert.equal(progress(finished, ['finish', 'all done']).status, 0)
  assert.deepEqual(seen(finished), [])
})

test('a --timeout that never ends is refused before anything is asked', () => {
  const cwd = worktree()
  cli(cwd, 'agent-inf', ['step', 'mine', '--estimate', '5', '--card', 'card-a'])
  const asked = cli(cwd, 'agent-inf', ['ask', 'choose', 'Which?', '--recommend', 'yes', '--card', 'card-a', '--wait', '--timeout', 'Infinity'])
  assert.equal(asked.code, 2)
  assert.ok(!events(cwd).some((e) => e.type === 'question.ask'))
})

// Ids under concurrent writes are Progress's lock, which the stand-in does not have.
test('20 card steps at once give 20 tickets with their own ids', { skip: !plugin && 'needs PASEO_PROGRESS_PLUGIN_DIR' }, async () => {
  const cwd = worktree()
  const codes = await Promise.all(Array.from({ length: 20 }, (_, index) => new Promise((resolve) => {
    const child = spawn(process.execPath, [script, '--map', map, 'card', 'step', `n${index}`, '--estimate', '5', '--card', 'card-a'], { cwd, env: env('agent-many'), stdio: 'ignore' })
    child.on('close', resolve)
  })))
  assert.deepEqual(codes, Array(20).fill(0))
  assert.equal(new Set(show(cwd, 'agent-many', ['--card', 'card-a']).tickets.map((t) => t.id)).size, 20)
})
