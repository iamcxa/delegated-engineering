import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { withMapLock } from './product-map-file.mjs'

// see docs/adr/0032-a-board-question-is-kept-on-this-computer.md
const VERSION = 1

export function questionsFile(map) {
  return join(homedir(), '.local', 'state', 'blueprint', 'questions', `${createHash('sha256').update(realpathSync(map)).digest('hex').slice(0, 16)}.json`)
}

export function readQuestions(map) {
  const file = questionsFile(map)
  let text
  try { text = readFileSync(file, 'utf8') } catch (error) { if (error.code === 'ENOENT') return []; throw error }
  let kept
  try { kept = JSON.parse(text) } catch {}
  if (kept?.version !== VERSION || !Array.isArray(kept.entries)) throw Object.assign(new Error(`${file} is not a list of questions of version ${VERSION}.`), { code: 'NOT_QUESTIONS' })
  return kept.entries
}

// Two programs write here: the service a question and whether its answer was opened, the command an answer. Each reads what is there only once it holds the lock.
export async function changeQuestions(map, change) {
  const named = questionsFile(map), folder = dirname(named)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // One name for the file, also before it exists: the lock goes by it.
  const file = join(realpathSync(folder), basename(named))
  return withMapLock(file, async () => {
    const entries = readQuestions(map), result = change(entries), next = join(folder, `.${randomUUID()}.next`)
    try {
      writeFileSync(next, `${JSON.stringify({ version: VERSION, map: realpathSync(map), entries }, null, 1)}\n`, { flag: 'wx', mode: 0o600, flush: true })
      renameSync(next, file)
    } finally { rmSync(next, { force: true }) }
    return result
  })
}
