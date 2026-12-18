// see docs/adr/0014-independent-de-core-with-paseo-first.md
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

// The standalone plugin targets the open hook in Paseo 0.21.5. The Fleet
// panel's older SDK is not required in the packaged server.
export type OpenRequest = {
  provider: string; agentId: string; purpose: string; reason: string;
  labels: Record<string, string>; capabilities?: { appendSystemPrompt?: boolean };
  appendSystemPrompt?: string[];
};
export type OpenHook = (event: { request: OpenRequest }) => Promise<OpenRequest | undefined>;
type Server = { addHook: (name: 'agent.open.before', hook: OpenHook) => void };
type Policy = {
  core: string; receipts: string; version: string; sha256: string;
  resolver: string; prompts: Record<string, string>;
};

const sha256 = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
const run = promisify(execFile);
const marker = '[DE entry role=';

async function resolve(policy: Policy, role: string) {
  // Run the same bytes we checked. Never execute a substituted package file.
  const source = await readFile(join(policy.core, 'resolve.py'));
  if (sha256(source) !== policy.resolver) throw Error('DE resolver digest mismatch');
  const { stdout } = await run('python3', [
    '-I', '-B', '-S', '-c', source.toString('utf8'), policy.core, policy.sha256, role,
  ], { timeout: 5000, cwd: policy.core });
  const result = JSON.parse(stdout);
  if (result.role !== role || result.version !== policy.version || result.package !== policy.sha256 ||
      typeof result.prompt !== 'string' || result.sha256 !== policy.prompts[role] ||
      sha256(result.prompt) !== result.sha256) throw Error('DE entry receipt mismatch');
  return result.prompt as string;
}

export function register(server: Server, policy: Policy) {
  // Paseo can rebuild the prompt array on each open. Keep the first assignment
  // for this plugin lifetime, including a session opened without an assignment.
  const assigned = new Map<string, string | null>();
  server.addHook('agent.open.before', async ({ request: r }) => {
    if (r.purpose === 'history') return;
    const labels = r.labels;
    const explicit = Object.hasOwn(labels, 'de-role');
    const role = explicit ? labels['de-role'] : null;
    const prior = assigned.get(r.agentId);
    const previous = r.appendSystemPrompt ?? [];
    const keep = previous.filter(text => !text.startsWith(marker));
    if (!explicit && !prior) {
      if (r.agentId) assigned.set(r.agentId, null);
      if (keep.length !== previous.length) return { ...r, appendSystemPrompt: keep };
      return;
    }
    const receipt = { agentId: r.agentId, reason: r.reason, provider: r.provider,
      version: policy.version, package: policy.sha256, role };
    const record = (result: object) => appendFile(policy.receipts,
      JSON.stringify({ at: new Date().toISOString(), ...receipt, ...result }) + '\n', { mode: 0o600 });
    try {
      if (prior !== undefined && prior !== role)
        throw Error('DE assignment changed or disappeared during this session');
      if (!r.agentId) throw Error('no agent id for a DE entry receipt');
      if (typeof role !== 'string' || !Object.hasOwn(policy.prompts, role))
        throw Error('unknown DE assignment');
      if ((Object.hasOwn(labels, 'role') && labels.role !== role) ||
          (Object.hasOwn(labels, 'stage') && (role !== 'verify' || labels.stage !== 'verify')) ||
          (Object.hasOwn(labels, 'task') && role !== 'verify') ||
          previous.some(text => text.startsWith(marker) && !text.startsWith(marker + role + ' ')))
        throw Error('conflicting role or worker assignment');
      if (r.provider !== 'codex' || r.capabilities?.appendSystemPrompt !== true)
        throw Error('requires Codex with appendSystemPrompt support');
      assigned.set(r.agentId, role);
      const prompt = await resolve(policy, role);
      await record({ status: 'prepared', sha256: sha256(prompt) });
      return { ...r, appendSystemPrompt: [...keep, prompt] };
    } catch (error) {
      // execFile's default message includes the entire resolver source.
      const cause = error as { stderr?: string; code?: string; message: string };
      const why = cause.stderr?.trim() || cause.code || cause.message;
      await record({ status: 'blocked', why }).catch(() => {});
      throw Error('DE entry blocked: ' + why +
        '. Restore the pinned package, writable receipt directory and original assignment on a supported host, then reopen.');
    }
  });
  return () => assigned.clear();
}
