import { open, readFile, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { skillMetadata } from '../shared/skill-metadata.mjs';

type Source = 'project' | 'plugin' | 'user';
type Skill = { name: string; description: string; source: Source };
type Roots = { home: string; config: string; codexHome?: string };
const priority: Record<Source, number> = { project: 0, plugin: 1, user: 2 };
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

async function header(file: string) {
  const stream = await open(file, 'r');
  try {
    const lines: string[] = [];
    for await (const line of stream.readLines()) {
      if (lines.length === 0 && !/^\uFEFF?---[ \t]*$/.test(line)) return null;
      lines.push(line);
      if (lines.length > 1 && /^---[ \t]*$/.test(line)) return skillMetadata(lines.join('\n'));
    }
    return null;
  } finally {
    await stream.close();
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export async function skillCatalog(
  project: string,
  roots: Roots = {
    home: homedir(),
    config: process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
    codexHome: process.env.CODEX_HOME || join(homedir(), '.codex'),
  },
) {
  const skills = new Map<string, Skill>();
  let complete = true;
  const uncertainNames = new Set<string>();
  const files: { file: string; source: Source; plugin?: string }[] = [];
  const add = (file: string, source: Source, plugin?: string) => files.push({ file, source, plugin });
  async function readSkill(entry: (typeof files)[number]): Promise<Skill | null> {
    const { file, source, plugin } = entry;
    const qualified = (name: string) => (plugin ? plugin + ':' + name : name);
    try {
      const fields = await header(file);
      if (fields) return { name: qualified(fields.name), description: fields.description, source };
    } catch (error) {
      if (missing(error)) return null;
    }
    uncertainNames.add(qualified(basename(dirname(file))));
    return null;
  }
  async function scan(dir: string, source: Source, plugin?: string, optional = true) {
    try {
      const items = await readdir(dir, { withFileTypes: true });
      if (items.some(item => item.name === 'SKILL.md') && plugin) {
        add(join(dir, 'SKILL.md'), source, plugin);
        return;
      }
      for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
        if (item.isDirectory() || item.isSymbolicLink()) add(join(dir, item.name, 'SKILL.md'), source, plugin);
      }
    } catch (error) {
      if (!optional || !missing(error)) complete = false;
    }
  }
  for (const dir of [join(project, '.claude/skills'), join(project, '.agents/skills')]) await scan(dir, 'project');
  for (const dir of new Set([
    join(roots.config, 'skills'),
    join(roots.home, '.claude/skills'),
    join(roots.home, '.agents/skills'),
    join(roots.codexHome ?? join(roots.home, '.codex'), 'skills'),
  ]))
    await scan(dir, 'user');

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  async function pluginSkills(name: string, location: string) {
    try {
      if (!(await stat(location)).isDirectory()) {
        complete = false;
        return;
      }
      const paths = new Set(['skills']);
      try {
        const manifest = JSON.parse(await readFile(join(location, '.claude-plugin/plugin.json'), 'utf8'));
        const extra = manifest.skills;
        if (extra !== undefined) {
          const entries = Array.isArray(extra) ? extra : [extra];
          for (const path of entries) {
            if (typeof path !== 'string' || !path || isAbsolute(path)) {
              complete = false;
              continue;
            }
            const dir = resolve(location, path),
              root = resolve(location);
            if (dir !== root && !dir.startsWith(root + sep)) {
              complete = false;
              continue;
            }
            paths.add(path);
          }
        }
      } catch (error) {
        if (!missing(error)) complete = false;
      }
      for (const path of paths) {
        if (basename(path) === 'SKILL.md') add(join(location, path), 'plugin', name);
        else await scan(join(location, path), 'plugin', name, resolve(location, path) === resolve(location, 'skills'));
      }
    } catch {
      complete = false;
    }
  }
  try {
    const registry = JSON.parse(await readFile(join(roots.config, 'plugins/installed_plugins.json'), 'utf8'));
    if (
      registry.version !== 2 ||
      !registry.plugins ||
      typeof registry.plugins !== 'object' ||
      Array.isArray(registry.plugins)
    )
      throw Error();
    const root = await realpath(project);
    const enabled: Record<string, boolean> = {};
    for (const file of [
      join(roots.config, 'settings.json'),
      join(root, '.claude/settings.json'),
      join(root, '.claude/settings.local.json'),
    ]) {
      try {
        Object.assign(enabled, JSON.parse(await readFile(file, 'utf8')).enabledPlugins);
      } catch (error) {
        if (!missing(error)) complete = false;
      }
    }
    for (const [id, installs] of Object.entries(registry.plugins)) {
      if (enabled[id] === false) continue;
      if (!Array.isArray(installs)) {
        complete = false;
        continue;
      }
      const plugin = id.split('@')[0];
      const applicable = [];
      for (const entry of installs) {
        if (!entry || typeof entry !== 'object') {
          complete = false;
          continue;
        }
        if (entry.scope === 'project' || entry.scope === 'local') {
          if (typeof entry.projectPath !== 'string') {
            complete = false;
            continue;
          }
          if ((await realpath(entry.projectPath).catch(() => resolve(entry.projectPath))) !== root) continue;
        } else if (!['user', 'managed'].includes(entry.scope)) {
          complete = false;
          continue;
        }
        if (typeof entry.installPath !== 'string' || !isAbsolute(entry.installPath)) {
          complete = false;
          continue;
        }
        applicable.push(entry);
      }
      // A project-specific install overrides the user install of the same plugin.
      const entry =
        applicable.find(e => e.scope === 'local') ?? applicable.find(e => e.scope === 'project') ?? applicable[0];
      if (entry) await pluginSkills(plugin, entry.installPath);
    }
  } catch {
    complete = false;
  }
  // Read at most twelve headers at once, preserving discovery order for ties.
  const found: (Skill | null)[] = new Array(files.length);
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const i = next++;
      found[i] = await readSkill(files[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(12, files.length) }, worker));
  for (const skill of found) {
    if (!skill) continue;
    const previous = skills.get(skill.name);
    if (!previous || priority[skill.source] < priority[previous.source]) skills.set(skill.name, skill);
  }
  return {
    skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)),
    complete,
    uncertainNames: [...uncertainNames].sort(),
  };
}
