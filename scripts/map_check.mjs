import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../product-map/package.json', import.meta.url))
const blueprint = fileURLToPath(new URL('../product-map/cli/blueprint.mjs', import.meta.url))

function check() {
  const [flag, map, ...cards] = process.argv.slice(2)
  if (flag !== '--map' || !map || !cards.length) {
    console.error('Usage: node scripts/map_check.mjs --map <map-file> <task-card> [<task-card> ...]')
    return 2
  }

  const { isScalar, isSeq, parseDocument } = require('yaml')
  let code = 0
  for (const card of cards) {
    try {
      const text = readFileSync(card, 'utf8')
      const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text)
      if (frontmatter?.index !== 0) throw new Error('missing opening YAML frontmatter')
      const yaml = parseDocument(frontmatter[1])
      if (yaml.errors.length) throw yaml.errors[0]
      const ids = yaml.get('map', true)
      if (!isSeq(ids) || !ids.flow || !ids.items.length ||
          !ids.items.every(id => isScalar(id) && typeof id.value === 'string' && id.value.trim())) {
        throw new Error('map: must be a nonempty flow list of card IDs, for example map: [card-id]')
      }

      let readable = true
      for (const { value: id } of ids.items) {
        const found = spawnSync(process.execPath, [blueprint, `--map=${map}`, 'show', `--card=${id}`], { encoding: 'utf8' })
        if (found.status !== 0) {
          let refusal
          try { refusal = JSON.parse(found.stdout)?.error } catch {}
          if (typeof refusal === 'string' && refusal.startsWith('Cannot read the map ')) {
            console.error(refusal)
            return Math.max(code, 1)
          }
          console.error(`${card}: cannot read Blueprint card ${JSON.stringify(id)}`)
          if (typeof refusal === 'string') console.error(refusal)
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

process.exitCode = check()
