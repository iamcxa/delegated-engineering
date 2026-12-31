import { createPaseoClient } from '@getpaseo/client';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const sdk = createPaseoClient({
  url: 'ws://127.0.0.1:48681/ws', reconnect: { enabled: false }, connectTimeoutMs: 5000,
});
try {
  await sdk.connect();
  for (const [file, title] of [['frame', '外框檢查'], ['finish', '尺寸確認']]) {
    const { workspaceId } = JSON.parse(await readFile('.scratch/' + file + '.json', 'utf8'));
    const agent = await sdk.workspaces.ref(workspaceId).agents.create({
      config: { provider: 'fleet-fixtures/demo' }, title, prompt: 'Run a synthetic preview case.',
      ...(file === 'finish' ? { labels: { 'paseo.parent-agent-id': randomUUID() } } : {}),
    });
    console.log(JSON.stringify({ file, agentId: agent.id, workspaceId }));
  }
} finally {
  await sdk.close();
}
