import { createHash, randomUUID } from 'node:crypto'
import { constants, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { withMapLock } from './product-map-file.mjs'

// see docs/adr/0032-a-board-question-is-kept-on-this-computer.md
const VERSION = 1

export function questionsFile(map) {
  return join(homedir(), '.local', 'state', 'blueprint', 'questions', `${createHash('sha256').update(realpathSync(map)).digest('hex').slice(0, 16)}.json`)
}

const unusable = (why) => Object.assign(new Error(why), { code: 'NOT_QUESTIONS' })
const text = (value) => typeof value === 'string', time = (value) => text(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value, or = (is) => (value) => value === null || is(value)
const PARTS = {
  id: text, agent: text, asked: time, sent: or(time), settled: or(time), said: text, answer: or(text), state: (value) => ['asking', 'answered'].includes(value), via: text, about: or(text), before: or(text), error: or(text),
  cards: (value) => Array.isArray(value) && value.every(text), board: text, opened: (value) => typeof value === 'boolean',
}

// A link here could give away what he wrote, or what stands elsewhere.
function requireOwn(path) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw unusable(`${path} is a symbolic link, and questions are kept only in a file and a folder of their own.`)
}

export const readQuestions = (map) => read(map).entries

function read(map) {
  const file = questionsFile(map)
  requireOwn(dirname(file))
  requireOwn(file)
  let kept, said
  try { said = readFileSync(file, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW }) } catch (error) { if (error.code === 'ENOENT') return { entries: [] }; throw error }
  try { kept = JSON.parse(said) } catch {}
  if (kept?.version !== VERSION || kept.map !== realpathSync(map) || !Array.isArray(kept.entries)) throw unusable(`${file} is not a list of questions of version ${VERSION} for this map.`)
  const damaged = kept.entries.findIndex((one) => !Object.entries(PARTS).every(([part, is]) => is(one?.[part])))
  if (damaged >= 0) throw unusable(`${file} is damaged: its entry ${damaged + 1} is not a question.`)
  return kept
}

// Two programs write here: the service a question and whether its answer was opened, the command an answer. Each reads what is there only once it holds the lock. The service also says in which repositories the map lies, for the time when its checkout is moved or gone; when it finds none, Git may only have failed, and what is known stays.
export async function changeQuestions(map, change, lies) {
  const named = questionsFile(map), folder = dirname(named)
  // Before the lock too, which would be laid beside what a link points to.
  requireOwn(folder)
  requireOwn(named)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // One name for the file, also before it exists: the lock goes by it.
  const file = join(realpathSync(folder), basename(named))
  return withMapLock(file, async () => {
    const { entries, repositories } = read(map), result = change(entries), next = join(folder, `.${randomUUID()}.next`)
    try {
      writeFileSync(next, `${JSON.stringify({ version: VERSION, map: realpathSync(map), repositories: lies?.length ? lies : repositories, entries }, null, 1)}\n`, { flag: 'wx', mode: 0o600, flush: true })
      renameSync(next, file)
    } finally { rmSync(next, { force: true }) }
    return result
  })
}
