import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { cpSync, existsSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const src = join(here, 'src');
// see docs/adr/0018-one-workflow-core-hosts-own-storage.md
const packaged = resolve(here, '../paseo-plugin/shared/workflow-core');
const stamp = packaged + '.sha256';
const dist = join(here, 'dist');
const bundleStamp = join(dist, 'viewer.sources.sha256');

function digest(dir) {
  const hash = createHash('sha256');
  for (const name of readdirSync(dir).sort()) {
    const bytes = readFileSync(join(dir, name));
    hash.update(JSON.stringify([name, bytes.length])).update(bytes);
  }
  return hash.digest('hex');
}

export function sourceHash() {
  return createHash('sha256').update(digest(src)).update(digest(join(here, 'browser'))).update(digest(join(here,'editor'))).update(digest(join(here,'writer'))).digest('hex');
}

function recorded(path) {
  return existsSync(path) && readFileSync(path, 'utf8').trim();
}

function current() {
  return recorded(stamp) === digest(src) && existsSync(packaged) && digest(packaged) === digest(src)
    && existsSync(join(packaged,'..','skill-metadata.mjs')) && existsSync(join(dist,'editor.mjs')) && existsSync(join(packaged,'..','editor.mjs')) && readFileSync(join(dist,'editor.mjs')).equals(readFileSync(join(packaged,'..','editor.mjs'))) && existsSync(join(dist, 'viewer.js')) && recorded(bundleStamp) === sourceHash();
}

async function build() {
  const deps = process.env.DE_VIEW_DEPS || process.env.WATCHER_PREVIEW_DEPS;
  if (deps) {
    const need = createRequire(join(resolve(deps), 'package.json'));
    const modules = join(resolve(deps), 'node_modules');
    await need('esbuild').build({
      entryPoints: [join(here, 'browser/standalone.tsx')], outfile: join(dist, 'viewer.js'),
      bundle: true, minify: true, format: 'iife', platform: 'browser', loader:{'.css':'text'}, jsx: 'automatic', charset: 'utf8',
      define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none',
      alias: { 'react-native': need.resolve('react-native-web'), react: join(modules, 'react'), 'react-dom': join(modules, 'react-dom') },
    });
    for (const [entry, output] of [['editor/screen.mjs','editor.mjs'],['writer/actions.mjs','writer.mjs']]) {
      await need('esbuild').build({entryPoints:[join(here,entry)],outfile:join(dist,output),bundle:true,
        platform:'browser',format:'esm',charset:'utf8',loader:{'.css':'text'}});
    }
    await need('esbuild').build({entryPoints:[join(here,'editor/skill-metadata.mjs')],outfile:join(packaged,'..','skill-metadata.mjs'),
      bundle:true,minify:true,platform:'browser',format:'esm',legalComments:'eof'});
    cpSync(join(dist,'editor.mjs'),join(packaged,'..','editor.mjs'));
    writeFileSync(bundleStamp, sourceHash() + '\n');
  }
  rmSync(packaged, { recursive: true, force: true });
  cpSync(src, packaged, { recursive: true });
  writeFileSync(stamp, digest(src) + '\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  if (!process.argv.includes('--check')) await build();
  if (!current()) {
    console.error('Stale workflow core. Run DE_VIEW_DEPS=<browser dependencies folder> node workflow-core/build.mjs.');
    process.exitCode = 1;
  }
}
