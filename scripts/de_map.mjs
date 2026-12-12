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

async function check(args) {
  const [flag, map, ...cards] = args
  if (flag !== '--map' || !map || !cards.length) {
    console.error('Usage: de check map --map <map-file> <task-card> [<task-card> ...]')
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

const RANK = ['not-started', 'in-progress', 'agent-observed', 'person-observed']
const SYNC_USAGE = `Usage: de map sync --map <map-file> --cards <task-card-dir> [--apply] [--service <url>]

Reads every task card in the folder (and its _archive) whose frontmatter has map: [card-id, ...] and works
out the state of each linked Blueprint leaf card from the task's records:
  stage scope                                 -> not-started
  stage build, verify or review               -> in-progress
  pr: pr-merge:N, "de check walk" reports a "Walk:" line of the scope outstanding, or there is none
                                              -> in-progress, listed under 缺走查 with walk progress
  pr: pr-merge:N, every Walk line run         -> agent-observed
  captain_tried: yes                          -> person-observed
A merged task is judged by "de check walk <task card>": agent-observed only when that command reports
every "Walk:" line of the scope run, the scope has at least one and the report has no "Walk run: none" line; otherwise it is in-progress and listed
under 缺走查 (walks 0/0 included).
A card linked by several tasks takes the least advanced of them.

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
A task whose status: is missing or not one of those stages, or a line that says Walk: in some other
shape, is listed under skipped, not dropped.

Without --apply it prints each planned change and writes nothing. With --apply it sets each through
\`blueprint edit --state\` and prints what it changed. Running it again changes nothing.
It never lowers a card that is done or person-observed. It skips and lists a parent card (its status rolls up
from its children), a card that is not on the map, and a card whose state was set by hand to something the
records do not explain (waiting, or higher than the records say).
--service gives the address of the canvas of this map, as for blueprint edit.
Exit 0 when it ran (even with nothing to change); 1 when the map cannot be read or a write failed; 2 on bad usage.`

function sectionOf(text, heading) {
  const parts = text.split(/^## (.+?)[ \t]*$/m)
  const found = []
  for (let i = 1; i < parts.length - 1; i += 2) if (heading.test(parts[i])) found.push(parts[i + 1])
  return found
}

const DE = fileURLToPath(new URL('../bin/de', import.meta.url))
const STAGES = ['scope', 'build', 'verify', 'review', 'learn', 'done']
const WALK_LINE = /^(?:[-*] )?Walk: (?:user|agent) \| ./

function taskRecord(slug, path) {
  const yaml = taskDocument(path, true)
  if (!yaml?.has('map')) return null
  const ids = mapIds(yaml)
  const text = readFileSync(path, 'utf8')
  const scopeLines = (sectionOf(text, /^Scope$/)[0] ?? '').split(/\r?\n/)
  const walks = scopeLines.filter(line => WALK_LINE.test(line.trim())).length
  const unread = []
  const stage = String(yaml.get('status') ?? '').trim()
  if (!STAGES.includes(stage)) unread.push(stage ? `status: ${stage} is not a stage it knows` : 'no status: in the frontmatter')
  for (const line of scopeLines) if (/\bWalk:/.test(line) && !WALK_LINE.test(line.trim()) && !/^(?:[-*] )?Walk: none \(/.test(line.trim())) unread.push(`scope line not read as a Walk: line: ${line.trim()}`)
  const merged = /^pr-merge:\d+$/.test(String(yaml.get('pr') ?? '').trim())
  const tried = String(yaml.get('captain_tried') ?? '').trim() === 'yes'
  let state = null
  let why = `stage ${stage || 'unset'}`
  let missingWalk = false
  let ran = 0
  if (tried) { state = 'person-observed'; why = 'captain_tried: yes' }
  else if (merged) {
    const verdict = spawnSync(DE, ['check', 'walk', path], { encoding: 'utf8' })
    if (verdict.error || verdict.status === null || verdict.status > 1) unread.push(`de check walk could not read the card (exit ${verdict.status ?? 'none'})`)
    const outstanding = verdict.status === 1 ? verdict.stdout.split('\n').filter(Boolean).length : 0
    const report = sectionOf(text, /^Stage Report: verify(?: \(.*\))?$/).at(-1) ?? ''
    const declined = /^\s*(?:[-*] )?(?:[A-Z]+: )?Walk run: none\b/m.test(report)
    const norm = value => value.split(/\s+/).filter(Boolean).join(' ')
    const owed = new Set(scopeLines.map(line => /^(?:[-*] )?Walk: (?:user|agent) \| (.+)$/.exec(line.trim())?.[1]).filter(Boolean).map(norm))
    const answered = { none: new Set(), real: new Set() }
    for (const line of report.split(/\r?\n/)) {
      const fields = /^\s*(?:[-*] )?(?:[A-Z]+: )?Walk run: (.+)$/.exec(line)?.[1].split(' | ').map(norm)
      if (fields?.length >= 3) answered[fields[0] === 'none' ? 'none' : 'real'].add(fields.at(-1))
    }
    const noneOnly = [...answered.none].filter(criterion => owed.has(criterion) && !answered.real.has(criterion)).length
    ran = Math.max(0, walks - outstanding - noneOnly)
    missingWalk = verdict.status !== 0 || walks === 0 || declined
    state = missingWalk ? 'in-progress' : 'agent-observed'
    why = `merged, walks ${ran}/${walks}`
  } else if (['build', 'verify', 'review'].includes(stage)) state = 'in-progress'
  else if (stage === 'scope') state = 'not-started'
  return { slug, ids, state, why, missingWalk, ran, walks, unread }
}

async function sync(args) {
  const { values } = parseArgs({ args, options: {
    map: { type: 'string' }, cards: { type: 'string' }, service: { type: 'string' },
    apply: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) {
    console.log(SYNC_USAGE)
    return 0
  }
  const { map, cards, apply, service } = values
  if (!map || !cards) {
    console.error('--map and --cards are required (see de map sync --help)')
    return 2
  }
  const { run } = await import('../product-map/cli/blueprint.mjs')
  const blueprint = (...rest) => run([`--map=${map}`, ...(service ? [`--service=${service}`] : []), ...rest])

  const wanted = new Map()
  const unreadable = []
  const lacking = []
  for (const [slug, path] of cardPaths(cards)) {
    let task
    try {
      task = taskRecord(slug, path)
    } catch (error) {
      unreadable.push(`  ${relative(cards, path)}: ${error.message.split('\n', 1)[0]}`)
      continue
    }
    if (!task) continue
    for (const reason of task.unread) unreadable.push(`  ${task.slug}: ${reason}`)
    if (task.missingWalk) lacking.push(`  ${task.slug} -> ${task.ids.join(', ')}: walks ${task.ran}/${task.walks}`)
    if (!task.state) continue
    for (const id of task.ids) {
      const held = wanted.get(id)
      if (!held || RANK.indexOf(task.state) < RANK.indexOf(held.state)) wanted.set(id, task)
    }
  }

  const changes = []
  const skipped = []
  const failed = []
  for (const [id, task] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    const found = await blueprint('show', `--card=${id}`)
    if (found.code) {
      if (found.out.error.startsWith('Cannot read the map ')) {
        console.error(found.out.error)
        return 1
      }
      skipped.push(`  ${id}: not on the map (${task.slug})`)
      continue
    }
    const card = found.out.card
    if (card.children) {
      skipped.push(`  ${id}: parent card, its status rolls up from its children (${task.slug})`)
      continue
    }
    const current = card.state ?? null
    if (current === 'done' || current === 'person-observed' || current === task.state) continue
    const before = RANK.indexOf(current ?? 'not-started')
    if (before < 0 || before > RANK.indexOf(task.state)) {
      skipped.push(`  ${id}: state ${current} was set by hand and the records do not explain it; they say ${task.state} (${task.slug}: ${task.why})`)
      continue
    }
    if (current === null && task.state === 'not-started') continue
    const line = `  ${id}: ${current ?? 'unset'} -> ${task.state} (${task.slug}: ${task.why})`
    if (!apply) {
      changes.push(line)
      continue
    }
    const preview = await blueprint('edit', `--card=${id}`, `--state=${task.state}`)
    const written = preview.code ? preview : await blueprint('edit', `--card=${id}`, `--state=${task.state}`,
      `--revision=${preview.out.change.edit.revision}`, '--apply')
    if (written.code) failed.push(`  ${id}: ${written.out.error}`)
    else changes.push(line)
  }

  console.log(changes.length ? `${apply ? 'changed' : 'planned (nothing written; add --apply)'}\n${changes.join('\n')}` : 'nothing to change')
  if (lacking.length) console.log(`\n缺走查\n${lacking.join('\n')}`)
  if (skipped.length) console.log(`\nskipped\n${skipped.join('\n')}`)
  if (unreadable.length) console.log(`\nskipped: cannot be read\n${unreadable.join('\n')}`)
  if (failed.length) {
    console.error(`\nnot written\n${failed.join('\n')}`)
    return 1
  }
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
