import { readFileSync } from 'node:fs';

try {
  const [major, minor, patch] = process.versions.node.split('.').map(Number);
  if (major < 20 || (major === 20 && (minor < 19 || (minor === 19 && patch < 6))))
    throw Error('writing workflow pages needs Node.js 20.19.6 or later');
  const { batch } = await import('./actions.mjs');
  const request = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(batch(request)));
} catch (error) {
  console.error(String(error.message).replace(/\s+/g, ' '));
  process.exitCode = 2;
}
