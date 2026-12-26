import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { skillCatalog } from '../server/skill-catalog.ts';

test('catalog reads the shown project, active config and only registered plugin versions', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'skill-catalog-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const project = join(scratch, 'project'),
    home = join(scratch, 'home'),
    config = join(scratch, 'config');
  const file = async (path: string, text: string) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  };
  const skill = (dir: string, name: string, scope: string) =>
    file(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${scope}\n---\nPrivate body.`);
  const old = join(config, 'plugins/cache/market/test/1'),
    live = join(config, 'plugins/cache/market/test/2');
  await skill(join(project, '.agents/skills/primary'), 'overlap', 'Project description');
  await skill(join(home, '.claude/skills/primary'), 'overlap', 'User description');
  await skill(join(home, '.agents/skills/example'), 'test:installed', 'Another user description');
  await skill(join(config, 'skills/personal'), 'sample-personal', 'Active config');
  await file(join(project, '.claude/skills/broken/SKILL.md'), '---\nname: [broken\n---');
  await skill(join(old, 'skills/old'), 'obsolete', 'Old version');
  await skill(join(live, 'custom/skills/current'), 'installed', 'Selected version');
  await file(join(live, '.claude-plugin/plugin.json'), JSON.stringify({ skills: ['./custom/skills/'] }));
  const registry = join(config, 'plugins/installed_plugins.json');
  await file(join(live, 'custom/skills/uncertain/SKILL.md'), 'unparseable');
  await skill(join(home, '.codex/skills/demo'), 'sample-codex', 'Codex home');
  await file(
    registry,
    JSON.stringify({
      version: 2,
      plugins: {
        'test@market': [{ scope: 'user', installPath: live }],
        'elsewhere@market': [{ scope: 'project', projectPath: join(scratch, 'other'), installPath: old }],
      },
    }),
  );
  const catalog = await skillCatalog(project, { home, config });
  assert.deepEqual(catalog, {
    complete: true,
    uncertainNames: ['broken', 'test:uncertain'],
    skills: [
      { name: 'overlap', source: 'project', description: 'Project description' },
      { name: 'sample-codex', source: 'user', description: 'Codex home' },
      { name: 'sample-personal', source: 'user', description: 'Active config' },
      { name: 'test:installed', source: 'plugin', description: 'Selected version' },
    ],
  });
  await file(registry, 'broken registry');
  const partial = await skillCatalog(project, { home, config });
  assert.equal(partial.complete, false);
  assert.ok(partial.skills.find(s => s.name === 'overlap'));
});

for (const disabled of [false, true])
  test(disabled ? 'disabled plugins do not supply skills' : 'plugin skills can start at the plugin root', async t => {
    const home = await mkdtemp(join(tmpdir(), 'skill-config-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    const project = join(home, 'project'),
      config = join(home, 'config'),
      plugin = join(config, 'plugins/sample');
    await mkdir(project);
    await mkdir(join(plugin, '.claude-plugin'), { recursive: true });
    const folder = join(plugin, disabled ? 'skills/demo' : 'demo');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'SKILL.md'), '---\nname: demo\ndescription: Example\n---\n');
    await writeFile(
      join(plugin, '.claude-plugin/plugin.json'),
      JSON.stringify({ skills: disabled ? './skills' : './' }),
    );
    await writeFile(
      join(config, 'plugins/installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          'sample@market': [{ scope: 'user', installPath: plugin }],
        },
      }),
    );
    await writeFile(join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { 'sample@market': !disabled } }));
    const catalog = await skillCatalog(project, { home, config });
    assert.equal(catalog.complete, true);
    assert.deepEqual(
      catalog.skills.map(skill => skill.name),
      disabled ? [] : ['sample:demo'],
    );
  });
