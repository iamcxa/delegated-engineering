// Builds dist/viewer.js, the standalone viewer as one script. Needs esbuild, react, react-dom and react-native-web in the folder
// named by DE_VIEW_DEPS (npm install esbuild react react-dom react-native-web there). The committed bundle records the hash of the sources it was built from.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, 'src');

export function sourceHash() {
  const hash = createHash('sha256');
  for (const name of readdirSync(src).sort()) hash.update(name).update(readFileSync(join(src, name)));
  return hash.digest('hex');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const deps = process.env.DE_VIEW_DEPS || process.env.WATCHER_PREVIEW_DEPS;
  if (!deps) { console.error('Set DE_VIEW_DEPS to a folder with esbuild, react, react-dom and react-native-web installed.'); process.exit(2); }
  const need = createRequire(join(resolve(deps), 'package.json'));
  const { build } = need('esbuild');
  const modules = join(resolve(deps), 'node_modules');
  const done = await build({ entryPoints: [join(src, 'standalone.tsx')], bundle: true, write: false, minify: true, format: 'iife', platform: 'browser', jsx: 'automatic', charset: 'utf8',
    define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none',
    alias: { 'react-native': need.resolve('react-native-web'), react: join(modules, 'react'), 'react-dom': join(modules, 'react-dom') } });
  mkdirSync(join(here, 'dist'), { recursive: true });
  writeFileSync(join(here, 'dist', 'viewer.js'), done.outputFiles[0].text);
  writeFileSync(join(here, 'dist', 'viewer.sources.sha256'), `${sourceHash()}\n`);
  console.log(`dist/viewer.js ${done.outputFiles[0].text.length} bytes`);
}
