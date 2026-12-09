import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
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

const [mode, ...args] = process.argv.slice(2)
try {
  process.exitCode = await (mode === 'check' ? check : progress)(args)
} catch (error) {
  console.error(error.message)
  process.exitCode = mode === 'check' ? 2 : 1
}
