import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const require = createRequire(new URL('../product-map/package.json', import.meta.url))

function taskDocument(path, optional = false) {
  const text = readFileSync(path, 'utf8')
  const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text)
  if (frontmatter?.index !== 0) {
    if (optional && !/^---[ \t]*(?:\r?\n|$)/.test(text)) return null
    throw new Error('missing opening YAML frontmatter')
  }
  const yaml = require('yaml').parseDocument(frontmatter[1])
  if (yaml.errors.length) throw yaml.errors[0]
  return yaml
}

function mapIds(yaml) {
  const { isScalar, isSeq } = require('yaml')
  const ids = yaml.get('map', true)
  if (!isSeq(ids) || !ids.flow || !ids.items.length ||
      !ids.items.every(id => isScalar(id) && typeof id.value === 'string' && id.value.trim())) {
    throw new Error('map: must be a nonempty flow list of card IDs, for example map: [card-id]')
  }
  return ids.items.map(({ value }) => value)
}

async function show(map, id) {
  const { run } = await import('../product-map/cli/blueprint.mjs')
  return run([`--map=${map}`, 'show', `--card=${id}`])
}

const CHECK_USAGE = 'Usage: de check blueprint --map <map-file> <task-card> [<task-card> ...]'

async function check(args) {
  if (args[0] === '--help' || args[0] === '-h') {
    console.log(CHECK_USAGE)
    return 0
  }
  const [flag, map, ...cards] = args
  if (flag !== '--map' || !map || !cards.length) {
    console.error(CHECK_USAGE)
    return 2
  }

  let code = 0
  for (const card of cards) {
    try {
      let readable = true
      for (const id of mapIds(taskDocument(card))) {
        const found = await show(map, id)
        if (found.code !== 0) {
          if (found.out.error.startsWith('Cannot read the map ')) {
            console.error(found.out.error)
            return Math.max(code, 1)
          }
          console.error(`${card}: cannot read Blueprint card ${JSON.stringify(id)}`)
          console.error(found.out.error)
          readable = false
          code = Math.max(code, 1)
        }
      }
      if (readable) console.log(`${card}: ok`)
    } catch (error) {
      console.error(`${card}: ${error.message}`)
      code = 2
    }
  }
  return code
}

function* cardPaths(dir, active = true) {
  const entries = readdirSync(dir, { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name)
    if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md') {
      yield [entry.name.slice(0, -3), path]
    } else if (entry.isDirectory() && entry.name === '_archive' && active) {
      yield* cardPaths(path, false)
    } else if (entry.isDirectory() && !entry.name.startsWith('.') && !entry.name.startsWith('_')) {
      if (readdirSync(path, { withFileTypes: true }).some(file => file.name === 'index.md' && file.isFile())) {
        yield [entry.name, join(path, 'index.md')]
      }
    }
  }
}

async function progress(args) {
  const { values } = parseArgs({ args, options: {
    map: { type: 'string' }, cards: { type: 'string' }, card: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    console.log('Usage: de progress --map <map-file> --cards <task-card-dir> --card <card-id>')
    return 0
  }

  const { map, cards, card: id } = values
  if (!map || !cards || !id) throw new Error('--map, --cards and --card are required (see de progress --help)')

  const root = await show(map, id)
  if (root.code) throw new Error(root.out.error)

  const subtree = new Map([[id, root.out]])
  async function collect(node) {
    for (const child of node.children) {
      if (subtree.has(child.id)) continue
      const found = child.children ? await show(map, child.id) : { out: { card: child, children: [] } }
      if (found.code) throw new Error(found.out.error)
      subtree.set(child.id, found.out)
      await collect(found.out)
    }
  }
  await collect(root.out)

  const tasksByCard = new Map()
  const present = new Map()
  const missing = []
  const unreadable = []
  for (const [slug, path] of cardPaths(cards)) {
    let yaml
    let ids
    try {
      yaml = taskDocument(path, true)
      if (!yaml?.has('map')) continue
      ids = new Set(mapIds(yaml))
    } catch (error) {
      unreadable.push(`  - ${relative(cards, path)}: ${error.message.split('\n', 1)[0]}`)
      continue
    }
    const task = `- ${slug} [stage: ${yaml.get('status') ?? 'unset'} | pr: ${yaml.get('pr') || 'none'}]`
    const dangling = []
    for (const linked of ids) {
      if (subtree.has(linked)) {
        if (!tasksByCard.has(linked)) tasksByCard.set(linked, [])
        tasksByCard.get(linked).push(task)
      } else {
        if (!present.has(linked)) {
          const found = await show(map, linked)
          if (found.code && found.out.error !== `No card with id ${linked}.`) throw new Error(found.out.error)
          present.set(linked, found.code === 0)
        }
        if (!present.get(linked)) dangling.push(linked)
      }
    }
    if (dangling.length) missing.push(`  ${task} -> ${dangling.join(', ')}`)
  }

  function print(node, indent = '') {
    const { id, text, level, state, status } = node.card
    console.log(`${indent}${text.replace(/\s+/g, ' ')} (${id}) [${level} | acceptance: ${state ?? 'unset'} | status: ${status}]`)
    for (const task of tasksByCard.get(id) ?? []) console.log(`${indent}  ${task}`)
    for (const child of node.children) print(subtree.get(child.id), indent + '  ')
  }
  print(root.out)
  if (missing.length) console.log(`\nnot on the map\n${missing.join('\n')}`)
  if (unreadable.length) console.log(`\ncards whose map: cannot be read\n${unreadable.join('\n')}`)
  return 0
}

const RANK = ['not-started', 'in-progress', 'agent-observed', 'evidence-observed', 'person-observed']
const SYNC_USAGE = `Usage: de blueprint sync --map <map-file> --cards <task-card-dir> [--task <slug>] [--apply] [--service <url>]

Reads every task card in the folder (and its _archive) whose frontmatter has map: [card-id, ...] and works
out the state of each linked Blueprint leaf card from the task's records. Archived tasks with verdict: rejected
are excluded; a slice linked only to dropped tasks keeps its state:
  stage scope                                 -> not-started
  unmerged stage build, verify, review, learn or done -> in-progress
  pr: pr-merge:N, a "Walk:" criterion is not walked, or the scope has none
                                              -> in-progress, listed under 缺走查 with walk progress
  merged, verify passed, every Walk line run, at least one user walk -> agent-observed
  merged, verify passed, only agent walks run or explicit Walk: none -> evidence-observed
  captain_tried: yes                          -> person-observed
A merged task is judged by "de check walk --json <task card>", the one walk rule: each owed "Walk:" criterion
comes back walked, declined or outstanding. Every owed criterion must be walked and the latest verify report
 must say Verdict: PASSED on its own line, or have an unambiguous - DONE: verdict when no standalone line exists. Missing walks are listed under 缺走查 with walked/owed (0/0 included). Declined is not walked.
A card linked by several tasks takes the least advanced of them. --task restricts writes to the selected task’s links.

What it reads from each task card (the frontmatter is the YAML block between the first two --- lines):
  map: [card-id, ...]    flow list of Blueprint card IDs; a card without map: is ignored
  status: build          the stage: scope, build, verify, review, learn or done (not "stage:")
  pr: pr-merge:12        merged when it reads pr-merge:<number>
  captain_tried: yes     the Captain tried it
  Walk lines, each alone on a line, in the "## Scope" section (a leading "- " or "* " is allowed):
    Walk: agent | an agent can preview and apply the changes
    Walk: user | the Captain sees the 完成 state on the map
  Walk run lines, in the last "## Stage Report: verify" section (an optional "- DONE: " style prefix is allowed):
    Walk run: agent | v1.2 | the second run printed nothing to change | an agent can preview and apply the changes
A task whose status: is missing or unknown is listed under skipped. A malformed line starting as a Walk:
declaration is listed with its text and leaves the task in-progress.

Without --apply it prints each planned change and writes nothing. With --apply it sets each through
\`blueprint edit --state\` and prints what it changed. Running it again changes nothing.
It preserves done and person-observed. Evidence-observed may be lowered to the recorded state. It skips
and lists a parent card (its status rolls up from its children), a card that is not on the map, and any other
card whose hand-set state is waiting or higher than the records say.
--service gives the address of the canvas of this map, as for blueprint edit.
Exit 0 when it ran (even with nothing to change); 1 when the map cannot be read or a write failed; 2 on bad usage.`

function sectionOf(text, heading) {
  let fence = null
  const prose = text.split(/\r?\n/).filter(line => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null
      return false
    }
    if (mark) { fence = mark[1]; return false }
    return !line.trimStart().startsWith('>')
  }).join('\n')
  const parts = prose.split(/^## (.+?)[ \t]*$/m)
  const found = []
  for (let i = 1; i < parts.length - 1; i += 2) if (heading.test(parts[i])) found.push(parts[i + 1])
  return found
}

const DE = fileURLToPath(new URL('../bin/de', import.meta.url))
const STAGES = ['scope', 'build', 'verify', 'review', 'learn', 'done']
const WALK_LINE = /^(?:[-*] )?Walk: (?:user|agent) \| \s*\S/
const WALK_START = /^(?:[-*] )?(?:\*\*)?Walk:/
const WALK_NONE = /^(?:[-*] )?Walk: none \(\s*\S.*\)$/

function taskRecord(slug, path) {
  const yaml = taskDocument(path, true)
  if (!yaml?.has('map')) return null
  if (path.split(/[\\/]/).includes('_archive') && String(yaml.get('verdict') ?? '').trim().toLowerCase() === 'rejected') return null
  const ids = mapIds(yaml)
  const text = readFileSync(path, 'utf8')
  const scopeLines = (sectionOf(text, /^Scope$/)[0] ?? '').split(/\r?\n/)
  const unread = []
  const stage = String(yaml.get('status') ?? '').trim()
  if (!STAGES.includes(stage)) unread.push(stage ? `status: ${stage} is not a stage it knows` : 'no status: in the frontmatter')
  for (const line of scopeLines) if (WALK_START.test(line.trim()) && !WALK_LINE.test(line.trim()) && !WALK_NONE.test(line.trim())) unread.push(`scope line not read as a Walk: line: ${line.trim()}`)
  const explicitNone = scopeLines.some(line => WALK_NONE.test(line.trim()))
  // see docs/adr/0019-what-a-person-can-meet-is-done-only-after-they-try-it.md
  const verify = sectionOf(text, /^Stage Report: verify(?: \(.*\))?$/).at(-1) ?? ''
  const ownVerdicts = verify.split('\n').filter(line => /^Verdict:/.test(line))
  const verdicts = ownVerdicts.length ? ownVerdicts : verify.split('\n').filter(line => /^- DONE:.*\bVerdict:/.test(line) && !(/\bPASSED\b/.test(line) && /\bREJECTED\b/.test(line)))
  const passed = verdicts.length > 0 && verdicts.every(line => /\bVerdict: PASSED\b/.test(line) && !/\bREJECTED\b/.test(line))
  const merged = /^pr-merge:\d+$/.test(String(yaml.get('pr') ?? '').trim())
  const tried = String(yaml.get('captain_tried') ?? '').trim() === 'yes'
  let state = null
  let why = `stage ${stage || 'unset'}`
  let missingWalk = false
  let ran = 0
  let walks = 0
  if (tried) { state = 'person-observed'; why = 'captain_tried: yes' }
  else if (merged) {
    const listing = spawnSync(DE, ['check', 'walk', '--json', path], { encoding: 'utf8' })
    let rows = []
    try {
      if (listing.status !== 0) throw new Error(`exit ${listing.status ?? 'none'}`)
      rows = JSON.parse(listing.stdout)
    } catch (error) {
      unread.push(`de check walk --json could not read the card (${error.message})`)
    }
    walks = rows.length
    ran = rows.filter(row => row.status === 'walked').length
    missingWalk = ran < walks || (!explicitNone && walks === 0)
    state = 'in-progress'
    why = `merged, walks ${ran}/${walks}${passed ? '' : ', missing current verify pass'}`
    if (!unread.length && passed && !missingWalk) {
      if (rows.some(row => row.reader === 'user')) {
        state = 'agent-observed'
      } else {
        state = 'evidence-observed'
        why = 'merged, verify passed (evidence)'
      }
    }
  } else if (['build', 'verify', 'review', 'learn', 'done'].includes(stage)) state = 'in-progress'
  else if (stage === 'scope') state = 'not-started'
  return { slug, ids, state, why, missingWalk, ran, walks, unread }
}

async function sync(args) {
  const { values } = parseArgs({ args, options: {
    map: { type: 'string' }, cards: { type: 'string' }, service: { type: 'string' },
    task: { type: 'string' }, 'close-summary': { type: 'boolean' }, apply: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    console.log(SYNC_USAGE)
    return 0
  }
  const { map, cards, apply, service, task: only } = values
  const closeSummary = values['close-summary']
  const log = closeSummary ? console.error : console.log
  if (closeSummary && (!apply || !only)) throw new Error("--close-summary requires --apply and --task")
  if (!map || !cards) {
    console.error('--map and --cards are required (see de blueprint sync --help)')
    return 2
  }
  const { run } = await import('../product-map/cli/blueprint.mjs')
  const script = fileURLToPath(new URL('../product-map/cli/blueprint.mjs', import.meta.url))
  const blueprint = (...rest) => run([`--map=${map}`, ...(service ? [`--service=${service}`] : []), ...rest], { script })

  const wanted = new Map()
  const unreadable = []
  const lacking = []
  let selected
  for (const [slug, path] of cardPaths(cards)) {
    let task
    try {
      task = taskRecord(slug, path)
    } catch (error) {
      if (slug === only) throw error
      unreadable.push(`  ${relative(cards, path)}: ${error.message.split('\n', 1)[0]}`)
      continue
    }
    if (!task) continue
    if (slug === only) selected = task
    for (const reason of task.unread) unreadable.push(`  ${task.slug}: ${reason}`)
    if (task.missingWalk) lacking.push(`  ${task.slug} -> ${task.ids.join(', ')}: walks ${task.ran}/${task.walks}`)
    if (!task.state) continue
    for (const id of task.ids) {
      const held = wanted.get(id)
      if (!held || RANK.indexOf(task.state) < RANK.indexOf(held.state)) wanted.set(id, task)
    }
  }

  if (only && (!selected || !selected.state)) throw new Error(`Cannot read map records for ${only}`)
  const changes = []
  const skipped = []
  const failed = []
  const waiting = []
  for (const [id, task] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    if (only && !selected.ids.includes(id)) continue
    const found = await blueprint('show', `--card=${id}`)
    if (found.code) {
      if (found.out.error.startsWith('Cannot read the map ')) {
        console.error(found.out.error)
        if (found.out.next) console.error(found.out.next)
        return 1
      }
      if (only) failed.push(`  ${id}: ${found.out.error}${found.out.next ? `\n  ${found.out.next}` : ''}`)
      else skipped.push(`  ${id}: not on the map (${task.slug})`)
      continue
    }
    const card = found.out.card
    if (card.children) {
      if (only) failed.push(`  ${id}: parent card`)
      skipped.push(`  ${id}: parent card, its status rolls up from its children (${task.slug})`)
      continue
    }
    const judge = current => {
      if (current === 'done' || current === 'person-observed' || current === task.state) return null
      const before = RANK.indexOf(current ?? 'not-started')
      if (before < 0 || (current !== 'evidence-observed' && before > RANK.indexOf(task.state))) {
        skipped.push(`  ${id}: state ${current} was set by hand and the records do not explain it; they say ${task.state} (${task.slug}: ${task.why})`)
        return null
      }
      if (current === null && task.state === 'not-started') return null
      return `  ${id}: ${current ?? 'unset'} -> ${task.state} (${task.slug}: ${task.why})`
    }
    if (!apply) {
      const line = judge(card.state ?? null)
      if (line) changes.push(line)
      continue
    }
    const preview = await blueprint('edit', `--card=${id}`, `--state=${task.state}`)
    if (preview.code) {
      failed.push(`  ${id}: ${preview.out.error}${preview.out.next ? `\n  ${preview.out.next}` : ''}`)
      continue
    }
    if (preview.out.unchanged) {
      if (task.state === 'agent-observed') waiting.push({ id, text: card.text.replace(/\s+/g, ' ') })
      continue
    }
    const { revision, state } = preview.out.change.edit
    const line = judge(state.from)
    if (!line) continue
    const written = await blueprint('edit', `--card=${id}`, `--state=${task.state}`, `--revision=${revision}`, '--apply')
    if (written.code) failed.push(`  ${id}: ${written.out.error}${written.out.next ? `\n  ${written.out.next}` : ''}`)
    else {
      changes.push(line)
      if (task.state === 'agent-observed') waiting.push({ id, text: card.text.replace(/\s+/g, ' ') })
    }
  }

  log(changes.length ? `${apply ? 'changed' : 'planned (nothing written; add --apply)'}\n${changes.join('\n')}` : 'nothing to change')
  if (lacking.length) log(`\n缺走查\n${lacking.join('\n')}`)
  if (skipped.length) log(`\nskipped\n${skipped.join('\n')}`)
  if (unreadable.length) log(`\nskipped: cannot be read\n${unreadable.join('\n')}`)
  if (failed.length) {
    console.error(`\nnot written\n${failed.join('\n')}`)
    return 1
  }
  if (closeSummary) console.log(JSON.stringify(waiting))
  return 0
}

const [mode, ...args] = process.argv.slice(2)
const modes = { check, progress, sync }
try {
  process.exitCode = await (modes[mode] ?? progress)(args)
} catch (error) {
  console.error(error.message)
  process.exitCode = mode === 'check' ? 2 : 1
}
