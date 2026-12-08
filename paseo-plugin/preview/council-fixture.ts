import { execFileSync } from 'node:child_process';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const workflow = (state?: string) => `---
entity-type: demo
id-style: slug
trunk: main
${state ? 'state: ' + state + '\n' : ''}stages:
  states:
    - name: frame
      initial: true
    - name: deliberate
    - name: done
      terminal: true
---
`;
const iso = (day: string, time: string) => day + 'T' + time + ':00+08:00';
const git = (path: string, args: string[], env?: NodeJS.ProcessEnv) => execFileSync('git', ['-C', path, ...args], { env: { ...process.env, ...env }, stdio: 'pipe' });
async function init(path: string) {
  await mkdir(path, { recursive: true });
  git(path, ['init', '-b', 'main']);
  git(path, ['config', 'user.name', 'Demo']);
  git(path, ['config', 'user.email', 'demo@example.test']);
  git(path, ['config', 'commit.gpgsign', 'false']);
}
async function put(path: string, file: string, contents: string) {
  const at = join(path, file);
  await mkdir(dirname(at), { recursive: true });
  await writeFile(at, contents);
}
function commit(path: string, day: string, time: string) {
  git(path, ['add', '.']);
  const stamp = iso(day, time);
  git(path, ['commit', '-m', 'Record demo snapshot'], { GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp });
}
const contents = (title: string, status: string, fields: string) => `---
title: "${title}"
status: ${status}
${fields}
---

## Question

- A. 保留原樣
- B. 改用新方案
`;
export const demoDay = '2026-02-03';
export const previousDay = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

export async function seedCouncilDemo(base: string, day = demoDay) {
  const local = join(base, 'local'), other = join(base, 'other');
  await init(local);
  await put(local, 'docs/council/README.md', workflow('records'));
  await put(local, 'docs/plan/README.md', workflow());
  await put(local, 'docs/invalid/README.md', '# Not a workflow\n');
  await put(local, 'docs/council/stale.md', contents('Stale inline copy', 'done', 'verdict: ruled'));
  await put(local, 'docs/plan/earlier.md', contents('較早的示範紀錄', 'frame', ''));
  commit(local, previousDay(day), '08:00');
  const state = join(local, 'docs/council/records');
  await init(state);
  git(state, ['branch', '-m', 'spacedock-state/council']);
  const write = (slug: string, title: string, status: string, stamp: string, fields = '') =>
    put(state, slug + '.md', contents(title, status, fields)).then(() => commit(state, day, stamp));
  const retry = '失敗時重試幾次？';
  const cache = '快取放在哪裡？';
  const logs = '日誌保留幾天？';
  await write('retry', retry, 'frame', '09:02', 'asked_by: demo-api');
  await write('retry', retry, 'done', '09:15', 'asked_by: demo-api\nverdict: ruled\nchoice: B\napplied_to: demo change');
  await write('cache', cache, 'frame', '10:28');
  await write('cache', cache, 'done', '10:30', 'verdict: ruled\nchoice: B');
  await write('cache', cache, 'deliberate', '10:31');
  await write('cache', cache, 'done', '10:42', 'verdict: his\nchoice: A');
  await write('logs', logs, 'frame', '11:02');
  await write('logs', logs, 'deliberate', '11:05');
  await writeFile(join(state, 'retry.md'), contents('Uncommitted edit', 'deliberate', ''));
  await init(other);
  await put(other, 'docs/council/README.md', workflow());
  await put(other, 'docs/council/split.md', contents('要不要分開變更？', 'frame', 'asked_by: demo-other'));
  commit(other, day, '08:20');
  await put(other, 'docs/council/split.md', contents('要不要分開變更？', 'done', 'asked_by: demo-other\nverdict: unavailable'));
  commit(other, day, '08:24');
  await mkdir(join(other, 'docs/council/_archive'));
  await rename(join(other, 'docs/council/split.md'), join(other, 'docs/council/_archive/split.md'));
  commit(other, day, '08:25');
  return { local, other, retry, cache, logs };
}

export async function seedTimelineLoad(root: string, day: string) {
  await init(root);
  const workflows = ['council', 'dev', 'learn', 'plan', 'review'];
  await Promise.all(workflows.map(async (name, index) => {
    await put(root, `docs/${name}/README.md`, workflow());
    await Promise.all(Array.from({ length: index < 3 ? 17 : 16 }, (_, n) =>
      put(root, `docs/${name}/demo-${n}.md`, contents('Synthetic load card', 'frame', ''))));
  }));
  commit(root, day, '12:00');
}

export async function seedGateDemo(root: string, day = demoDay) {
  await init(root);
  await put(root, 'docs/plan/README.md', workflow());
  const paths = ['record', 'missing', 'remove'];
  for (const slug of paths) await put(root, `docs/plan/${slug}.md`, contents(slug, 'frame', ''));
  commit(root, day, '08:00');
  const attempt = (id: string, gate: string, stage: string) => `    - id: gate:${id}
${gate ? '      stage: ' + gate + '\n' : ''}      attempts:
        - id: gate-attempt:${id}
${stage ? '          stage: ' + stage + '\n' : ''}          resolution:
            decision: approve`;
  await put(root, 'docs/plan/record.md', contents('record', 'done',
    'gates:\n  records:\n' + attempt('one', 'scope', '') + '\n' + attempt('two', 'scope', 'build')));
  await put(root, 'docs/plan/missing.md', contents('missing', 'done', 'gates:\n  records:\n' + attempt('three', '', '')));
  await rm(join(root, 'docs/plan/remove.md'));
  commit(root, day, '08:10');
}
