import type { PluginPaseoApi } from '@getpaseo/plugin/client';
import { absolutePath, stopPatch } from './stop-patch.ts';

type Handle = ReturnType<PluginPaseoApi['agents']['ref']>;
type Agent = NonNullable<Awaited<ReturnType<Handle['refresh']>>>['agent'];
type Request = Agent['pendingPermissions'][number];
export type StopAction = 'allow' | 'deny' | 'retry';

export const retryText = '請再試一次。';
export const pressGap = 600;

export type StopText = {
  id: string;
  kind: 'shell' | 'file' | 'tool' | 'error' | 'chat';
  mark: string;
  name?: string;
  tool?: string;
  path?: string;
  files?: string[];
  at?: string;
  text: string;
  diff?: boolean;
};

function mark(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

const string = (value: unknown) => (typeof value === 'string' ? value : undefined);

type RequestText = Pick<StopText, 'kind' | 'path' | 'files' | 'tool' | 'text' | 'diff'>;

function shellText(request: Request, cwd: string): RequestText | undefined {
  const { detail, input = {} } = request;
  const shell = detail?.type === 'shell' ? detail : undefined;
  const command = string(input.command) ?? string(input.cmd) ?? shell?.command;
  if (command === undefined) return;
  const path = string(input.workdir) ?? string(input.cwd) ?? shell?.cwd ?? cwd;
  const options = Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) =>
        !(
          (request.provider === 'claude' && request.name === 'Bash' && key === 'description') ||
          (['command', 'cmd'].includes(key) && value === command) ||
          (['workdir', 'cwd'].includes(key) && value === path)
        ),
    ),
  );
  const text = Object.keys(options).length ? command + '\n\n' + JSON.stringify(options, null, 2) : command;
  return { kind: 'shell', path, text };
}

function fileText({ detail, input = {} }: Request, cwd: string): RequestText | undefined {
  const path = string(input.file_path) ?? string(input.path);
  const patch = string(input.patch) ?? string(input.patchText);
  if (patch !== undefined) return patchText(patch, path ?? cwd, cwd);
  if (detail?.type === 'edit' || detail?.type === 'write') return fileDetail(detail, input, cwd);
  if (path) return { kind: 'file', path, text: JSON.stringify(input, null, 2) };
}

function patchText(patch: string, path: string, cwd: string): RequestText {
  const parsed = stopPatch(patch, path, cwd);
  return parsed
    ? { kind: 'file', ...parsed, diff: true }
    : { kind: 'file', path: absolutePath(path, cwd), text: patch };
}

type FileDetail = Extract<Request['detail'], { type: 'edit' | 'write' }>;

function fileDetail(detail: FileDetail, input: Request['input'] = {}, cwd: string): RequestText {
  const diff = detail.type === 'edit' ? detail.unifiedDiff : undefined;
  const before = detail.type === 'edit' ? detail.oldString : undefined;
  const after = detail.type === 'edit' ? detail.newString : detail.content;
  const view =
    diff !== undefined
      ? patchText(diff, detail.filePath, cwd)
      : {
          kind: 'file' as const,
          path: detail.filePath,
          diff: true,
          text: [diffLines(before, '-'), diffLines(after, '+')].filter(Boolean).join('\n'),
        };
  const covered = new Map([
    ...['file_path', 'filePath', 'path'].map(key => [key, detail.filePath] as const),
    ...['old_string', 'oldString'].map(key => [key, before] as const),
    ...['new_string', 'newString', 'content'].map(key => [key, after] as const),
  ]);
  const extra = Object.fromEntries(Object.entries(input).filter(([key, value]) => covered.get(key) !== value));
  return {
    ...view,
    text: Object.keys(extra).length ? view.text + '\n\n' + JSON.stringify(extra, null, 2) : view.text,
  };
}

const presentations = new Map<string, 'shell' | 'file'>([
  ['claude:Bash', 'shell'],
  ['claude:Edit', 'file'],
  ['claude:MultiEdit', 'file'],
  ['claude:Write', 'file'],
  ['codex:CodexBash', 'shell'],
  ['codex:CodexFileChange', 'file'],
]);

function toolText(request: Request, cwd: string): RequestText {
  const { name, provider } = request;
  const presentation = 'mcp' in request && request.mcp ? undefined : presentations.get(`${provider}:${name}`);
  const known =
    presentation === 'shell' ? shellText(request, cwd) : presentation === 'file' ? fileText(request, cwd) : undefined;
  return (
    known ?? {
      kind: 'tool',
      tool: name,
      text: JSON.stringify(request.input ?? request.detail ?? {}, null, 2),
    }
  );
}

function diffLines(text: string | undefined, prefix: string) {
  return text
    ?.split('\n')
    .map(line => prefix + line)
    .join('\n');
}

export function stopTexts(agent: Agent, why: 'permission' | 'error'): StopText[] {
  if (agent.archivedAt) return [];
  if (why === 'error') {
    const text = agent.lastError;
    return agent.status === 'error' && !agent.pendingPermissions.length && text
      ? [{ id: 'error', kind: 'error', at: agent.updatedAt, text, mark: mark([agent.updatedAt, text]) }]
      : [];
  }
  return agent.pendingPermissions.map(request => ({
    ...(request.kind === 'tool' && !request.actions?.length
      ? toolText(request, agent.cwd)
      : { kind: 'chat' as const, tool: request.name, text: '' }),
    id: request.id,
    name: request.description?.trim() || request.title?.trim() || request.name,
    mark: mark([agent.cwd, request]),
  }));
}

export const hiddenLines = (text: StopText) =>
  text.text.split('\n').length > 14 ? text.text.split('\n').length - 12 : 0;

export function pressAllowed(text: StopText, action: StopAction, whole: boolean, now: number, lastPress: number) {
  if (now - lastPress < pressGap || text.kind === 'chat') return false;
  if (text.kind === 'error') return action === 'retry';
  return action === 'deny' || (action === 'allow' && (whole || !hiddenLines(text)));
}

export type StopResult =
  { state: 'unread' | 'gone' | 'sent' | 'failed' | 'canceled' } | { state: 'changed'; text: StopText };

export async function readStop(agent: Handle, why: 'permission' | 'error') {
  try {
    const live = await agent.refresh();
    return live ? stopTexts(live.agent, why) : null;
  } catch {
    return null;
  }
}

// see docs/adr/0045-watch-acts-on-the-captains-press.md
export async function sendStop(
  agent: Handle,
  text: StopText,
  action: StopAction,
  active: () => boolean,
): Promise<StopResult> {
  const current = await readStop(agent, text.kind === 'error' ? 'error' : 'permission');
  if (!active()) return { state: 'canceled' };
  if (!current) return { state: 'unread' };
  const sameId = current.find(row => row.id === text.id);
  if (!sameId) return { state: 'gone' };
  if (sameId.mark !== text.mark) return { state: 'changed', text: sameId };
  try {
    if (action === 'retry') await agent.send(retryText);
    else await agent.respondToPermission({ requestId: text.id, response: { behavior: action } });
    return { state: 'sent' };
  } catch {
    return { state: 'failed' };
  }
}

export function visibleMarks(text: string) {
  return text.replace(/[\p{Cf}\p{Z}\p{Cc}\p{Variation_Selector}]/gu, char =>
    char === ' ' || char === '\n'
      ? char
      : char === '\t'
        ? '⇥'
        : `[U+${char.codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0')}]`,
  );
}
