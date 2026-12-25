// Every machine check of this folder. Code that main already has may stay as it is: a finding counts
// only when the merge base with origin/main does not have it, or has it smaller.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const biggestOutput = 1e9;
const tool = name => join(here, 'node_modules/.bin', name);
const git = (...args) => execFileSync('git', args, { cwd: here, encoding: 'utf8', maxBuffer: biggestOutput });
const source = /\.(ts|tsx|js|mjs)$/;
const work = mkdtempSync(join(tmpdir(), 'plugin-check-'));

function mergeBase() {
  const found = spawnSync('git', ['merge-base', 'origin/main', 'HEAD'], { cwd: here, encoding: 'utf8' });
  if (found.status === 0) return found.stdout.trim();
  throw new Error('No merge base with origin/main. Fetch it with its history: git fetch --unshallow origin main');
}

function unpack(base) {
  const tree = join(work, 'base');
  mkdirSync(tree);
  execFileSync('tar', ['-x', '-C', tree], {
    input: execFileSync('git', ['archive', base], { cwd: here, maxBuffer: biggestOutput }),
  });
  return tree;
}

function copyCurrent() {
  const tree = join(work, 'head');
  const names = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean);
  for (const name of new Set(names)) {
    if (!existsSync(join(here, name))) continue;
    mkdirSync(dirname(join(tree, name)), { recursive: true });
    cpSync(join(here, name), join(tree, name));
  }
  return tree;
}

function biome(tree, ...args) {
  const ran = spawnSync(tool('biome'), args, { cwd: tree, encoding: 'utf8', maxBuffer: biggestOutput });
  if (ran.error) throw ran.error;
  return ran;
}

function lintFindings(tree) {
  const ran = biome(tree, 'lint', '--reporter=json', '--max-diagnostics=none');
  if (!ran.stdout.trim()) throw new Error(`biome lint gave no report: ${ran.stderr}`);
  return JSON.parse(ran.stdout)
    .diagnostics.filter(item => item.severity !== 'info')
    .map(item => {
      const { path, start, end } = item.location;
      const line = source.test(path) ? (readFileSync(join(tree, path), 'utf8').split('\n')[start.line - 1] ?? '') : '';
      const score = /^Excessive complexity of (\d+)/.exec(item.message);
      const name = line.slice(start.column - 1, end.column - 1);
      // A function keeps its name while its first line changes, so complexity follows the name.
      const place = score && /^\w+$/.test(name) ? name : line.trim();
      return {
        key: [path, item.category, score ? '' : item.message, place].join('\n'),
        size: Number(score?.[1] ?? 0),
        text: `${path}:${start.line} ${item.category.replace('lint/', '')}: ${item.message}`,
      };
    });
}

function formatFindings(tree) {
  const formatted = `${tree}-formatted`;
  cpSync(tree, formatted, { recursive: true });
  const ran = biome(formatted, 'format', '--write');
  if (ran.status !== 0) throw new Error(`biome format failed: ${ran.stderr}`);
  const args = ['diff', '--no-index', '--no-color', '--no-ext-diff', '-U0', tree, formatted];
  const diff = spawnSync('git', args, { cwd: work, encoding: 'utf8', maxBuffer: biggestOutput });
  if (diff.status > 1) throw new Error(diff.stderr);
  const findings = [];
  let path = '';
  for (const part of diff.stdout.split(/^(?=diff --git |@@ )/m)) {
    if (!part.startsWith('@@ ')) {
      path = (/^--- a(.*)$/m.exec(part)?.[1] ?? '').slice(tree.length + 1);
      continue;
    }
    const [head, ...lines] = part.trimEnd().split('\n');
    const text = [`${path}:${/-(\d+)/.exec(head)[1]} write it like this:`, ...lines.map(line => `    ${line}`)];
    findings.push({ key: [path, ...lines].join('\n'), size: 0, text: text.join('\n') });
  }
  return findings;
}

function added(before, after) {
  const known = new Map();
  for (const item of before.toSorted((a, b) => b.size - a.size)) {
    known.set(item.key, [...(known.get(item.key) ?? []), item.size]);
  }
  return after
    .toSorted((a, b) => b.size - a.size)
    .filter(item => {
      const sizes = known.get(item.key) ?? [];
      if (!(sizes[0] >= item.size)) return true;
      sizes.shift();
      return false;
    })
    .map(item => item.text);
}

const command = (name, args) => {
  const ran = spawnSync(name, args, { cwd: here, encoding: 'utf8', maxBuffer: biggestOutput });
  if (ran.error) throw ran.error;
  return ran.status === 0 ? [] : [`${ran.stdout}${ran.stderr}`.trim()];
};

function run(name, check) {
  const started = performance.now();
  const findings = check();
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${findings.length ? 'FAIL' : 'ok  '} ${name} (${seconds}s)`);
  for (const finding of findings) console.log(finding);
  return findings.length === 0;
}

try {
  const base = mergeBase();
  const before = unpack(base);
  const after = copyCurrent();
  cpSync(join(after, 'biome.json'), join(before, 'biome.json'));
  const shipped = ['client', 'server', 'shared', 'index.client.tsx', 'index.server.ts'];
  const fast = [
    run('format', () => added(formatFindings(before), formatFindings(after))),
    run('lint, import rules, complexity', () => added(lintFindings(before), lintFindings(after))),
    run('duplication', () =>
      command(tool('jscpd'), [...shipped, '--baseline-from-ref', base, '--new-only', '--fail-on-new-clones']),
    ),
    run('types', () => command(tool('tsc'), ['--noEmit'])),
  ];
  if (fast.includes(false)) process.exitCode = 1;
  else process.exitCode = spawnSync('npm', ['test'], { cwd: here, stdio: 'inherit' }).status ?? 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
