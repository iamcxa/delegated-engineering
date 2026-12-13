import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const check = fileURLToPath(new URL('./de_map.mjs', import.meta.url))
const args = process.argv.slice(2)
if (args[0] !== '--map' || !args[1] || args.length < 3) {
  console.error('Usage: node scripts/map_check.mjs --map <map-file> <task-card> [<task-card> ...]')
  process.exitCode = 2
} else {
  const result = spawnSync(process.execPath, [check, 'check', ...args], { stdio: 'inherit' })
  if (result.error) console.error(result.error.message)
  process.exitCode = result.status ?? 2
}
