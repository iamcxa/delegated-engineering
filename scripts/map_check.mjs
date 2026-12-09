import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const de = fileURLToPath(new URL('../bin/de', import.meta.url))
const args = process.argv.slice(2)
if (args[0] !== '--map' || !args[1] || args.length < 3) {
  console.error('Usage: node scripts/map_check.mjs --map <map-file> <task-card> [<task-card> ...]')
  process.exitCode = 2
} else {
  const result = spawnSync(de, ['check', 'map', ...args], { stdio: 'inherit' })
  if (result.error) console.error(result.error.message)
  process.exitCode = result.status ?? 2
}
