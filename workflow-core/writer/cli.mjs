import { readFileSync } from 'node:fs';

try {
  const [major, minor, patch] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && (minor < 19 || (minor === 19 && patch < 6))))
    throw Object.assign(Error('writing workflow pages needs Node.js 20.19.6 or later'), { kind: 'node' });
  const { batch } = await import('./actions.mjs');
  const request = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(batch(request)));
} catch (error) {
  console.error(process.argv.includes('--json-errors') ? JSON.stringify({ kind: error.kind ?? 'other', index: error.index, message: error.message }) : String(error.message).replace(/\s+/g, ' '));
  process.exitCode = 2;
}
