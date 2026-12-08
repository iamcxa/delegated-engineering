import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { liveCatalog } from '../client/events.ts';

const hosts = [{ serverId: 'srv-1', label: 'laptop', status: 'online' }];
const group = (id: string, title?: string, parent: string | null = null) => ({ key: JSON.stringify(['srv-1', id, parent]), title, items: [{ id, hostId: 'srv-1' }] });

test('corr-1: an agent named only as a schedule target gets its Paseo title, or its full id when untitled', () => {
  const titled = 'synthetic-titled';
  const untitled = 'synthetic-untitled';
  const absent = 'synthetic-absent';
  const catalog = liveCatalog([{ host: 'srv-1', id: titled }, { host: 'srv-1', id: untitled }, { host: 'srv-1', id: absent }, { host: 'srv-1', id: titled }], 'srv-1', hosts,
    [group(titled, 'Nightly coordinator', 'parent-1'), group(untitled, '  ')]);
  assert.deepEqual(catalog, [
    { host: 'srv-1', id: titled, title: { en: 'Nightly coordinator', 'zh-Hant': 'Nightly coordinator' }, labels: { 'paseo.parent-agent-id': 'parent-1' } },
    { host: 'srv-1', id: untitled, title: { en: untitled, 'zh-Hant': untitled }, labels: {} },
  ]);
});

test('corr-1: the panel feeds schedule agent targets into the live catalog', async () => {
  const panel = await readFile(new URL('../client/panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /<LiveAgentNames [^>]*targets=\{scheduleTargets\}/);
  assert.match(panel, /item\.target\.type === 'agent' \? \[\{ host: host\.id, id: item\.target\.agentId \}\]/);
});
