import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'

// The same base as scripts/de_map.mjs, so this probe and the subcommands resolve the same packages.
const require = createRequire(new URL('../product-map/package.json', import.meta.url))

for (const pkg of ['yaml', '@tldraw/tlschema']) {
  let file
  try { file = require.resolve(pkg) } catch { process.exit(1) }
  if (!existsSync(file)) process.exit(1)
}
