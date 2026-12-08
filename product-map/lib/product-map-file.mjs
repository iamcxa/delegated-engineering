import { randomUUID } from 'node:crypto'
import { readFileSync, linkSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { convertLegacyModelInMemory, importBoard, schemaDocumentation, schemaVersion, validateProductMap, withHierarchy } from './product-map.mjs'

export function readProductMap(file) {
  const model = JSON.parse(readFileSync(file, 'utf8'))
  validateProductMap(model, { allowBroken: true })
  convertLegacyModelInMemory(model)
  return model
}

function realTarget(file) {
  try { return realpathSync.native(file) } catch (error) { if (error.code === 'ENOENT') return file; throw error }
}

export function writeProductMap(file, model, { create = false } = {}) {
  const hasAllDocs = model.schema && typeof model.schema === 'object' && !Array.isArray(model.schema) &&
    Object.entries(schemaDocumentation).every(([k, v]) => model.schema[k] === v)
  const schema = hasAllDocs
    ? model.schema
    : {
        ...(model.schema && typeof model.schema === 'object' && !Array.isArray(model.schema) ? model.schema : {}),
        ...schemaDocumentation,
      }
  const versioned = { ...withHierarchy(model), schema_version: schemaVersion, schema }
  validateProductMap(versioned)
  const target = create ? file : realTarget(file)
  const temporary = create ? `${file}.${randomUUID()}.next` : join(dirname(target), `.pm-${randomUUID()}.next`)
  let written = temporary
  try {
    writeFileSync(temporary, JSON.stringify(versioned, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true })
    try { written = realpathSync.native(temporary) } catch {}
    if (create) linkSync(temporary, file)
    else renameSync(temporary, target)
  } finally {
    try { unlinkSync(written) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, input, output] = process.argv.slice(2)
  try {
    if (command === 'import' && input && output) {
      writeProductMap(output, importBoard(JSON.parse(readFileSync(input, 'utf8'))), { create: true })
    } else if (command === 'check' && input && !output) {
      readProductMap(input)
    } else {
      throw new Error('Usage: node lib/product-map-file.mjs import BOARD_JSON NEW_PRODUCT_MAP_JSON | check PRODUCT_MAP_JSON')
    }
  } catch (error) {
    console.error(error.code === 'EEXIST' ? 'Product map already exists. Choose a new filename.' : error.message)
    process.exitCode = 1
  }
}
