import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [runtime] = process.argv.slice(2);
const directory = join(runtime, 'home', 'agents');
mkdirSync(directory);
const createdAt = new Date().toISOString();
for (const [id, title, archivedAt, parentAgentId] of [
  ['synthetic-parent', 'Preview parent agent', null, null],
  ['synthetic-active', 'Preview active agent', null, 'synthetic-parent'],
  ['synthetic-archived', 'Preview archived agent', createdAt, 'synthetic-parent'],
  ['synthetic-untitled', null, null, 'synthetic-parent'],
  ['synthetic-to-archive', 'Archive me from the client', null, 'synthetic-parent'],
]) {
  writeFileSync(join(directory, id + '.json'), JSON.stringify({
    id, title, archivedAt, createdAt, updatedAt: createdAt, cwd: join(runtime, 'workspace'),
    provider: 'codex', lastStatus: 'closed', resumeOnStartup: false, parentAgentId,
  }));
}
