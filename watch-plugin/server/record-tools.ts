// Tool metadata, argument mapping and instructions adapted from @stevecastaneda/paseo-progress 1.24.1.
// See ../PROGRESS-LICENSE for the MIT notice. The installed Progress command owns every write.
import type {
  AgentToolContext,
  AgentToolDefinition,
  AgentToolResult,
  PluginServerContext,
} from '@getpaseo/plugin/server';
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';

const ticketStatusSchema = z.enum(['not_started', 'working', 'blocked', 'done', 'skipped']);
const DELIVERABLE_KINDS = ['file', 'folder', 'report', 'screenshot', 'link'] as const;
const LOCAL_DELIVERABLE_NOTE =
  "Registering a local file records only its path and metadata in the user's local Progress history. It does not upload or publish the file or send its contents to an external service.";
const PROGRESS_PROMPT = [
  'The user follows your work on the Progress panel in Paseo; it is how they can tell what you are doing.',
  'When a job takes more than about five steps or 30 minutes, or makes files for them to look at, keep it there with the progress_* tools:',
  'progress_start when the job begins, progress_ticker on each new step,',
  'progress_deliverable_add as each file is made, and progress_finish with a one-line outcome at the end.',
  LOCAL_DELIVERABLE_NOTE,
  "Skip Progress for answers, lookups and small edits. If you were started for part of a larger job, follow that job's instructions on who keeps the panel.",
].join(' ');

type Tool = Omit<AgentToolDefinition, 'name'>;

function agentTool<Input extends z.ZodType>(
  tool: Omit<Tool, 'input' | 'execute'> & {
    input: Input;
    execute(input: z.output<Input>, context: AgentToolContext): Promise<AgentToolResult>;
  },
): Tool {
  return { ...tool, execute: (input, context) => tool.execute(input as z.output<Input>, context) };
}

type Flags = Record<string, string | number | string[] | undefined>;

// Flags go as --name=value so a value starting with "-" stays a value, and the
// positionals follow "--" so a title starting with "-" isn't read as a flag.
function commandArgs(command: string, positionals: string[], flags: Flags = {}): string[] {
  const options = Object.entries(flags).flatMap(([name, value]) =>
    value === undefined ? [] : [value].flat().map(entry => `--${name}=${entry}`),
  );
  return [...command.split(' '), ...options, '--', ...positionals];
}

const ANSWER_NOTE =
  "When the user replies, record it with progress_question_answer: id is this question's reference, choice is the option letter or their own short answer, and words is what they said.";

function withNote(tool: Tool, note: string): Tool {
  return {
    ...tool,
    async execute(input, context) {
      const result = await tool.execute(input, context);
      return result.isError ? result : { ...result, text: `${result.text}\n${note}` };
    },
  };
}

const ticketId = (what: string) => z.string().describe(`${what}, like T03`);
const ticketSource = z.string().describe('Spec file path or http(s) link where the ticket is written up');

function definitions(entry: string, timeout: number): AgentToolDefinition[] {
  const run = (args: string[], context: AgentToolContext) => invoke(entry, args, context, timeout);
  function commandTool<Input extends z.ZodType>(
    title: string,
    description: string,
    input: Input,
    args: (input: z.output<Input>) => string[],
  ) {
    return agentTool({
      title: `Progress: ${title}`,
      description,
      input,
      execute: (value, context) => run(args(value), context),
    });
  }
  const tools = {
    progress_show: commandTool(
      'Show',
      'Progress dashboard for this worktree in Paseo. Print the dashboard as text: what the user sees in the Progress panel.',
      z.object({}),
      () => ['show'],
    ),
    progress_start: commandTool(
      'Start run',
      'Progress dashboard for this worktree in Paseo. Start a new run. Earlier runs stay in the file but leave the dashboard.',
      z.object({
        title: z.string(),
        subtitle: z.string().optional(),
        itemLabel: z.string().optional().describe('What to call each item instead of "Ticket", like Step'),
      }),
      ({ title, subtitle, itemLabel }) => commandArgs('start', [title], { subtitle, 'item-label': itemLabel }),
    ),
    progress_ticket_add: commandTool(
      'Add ticket',
      "Progress dashboard for this worktree in Paseo. Add a ticket. Prints its id (T01, T02, ...). stage names the step in progress when it starts as working, like Build. waitsFor names a ticket it can't start before; that is the order of work, not a blocker. source is where the ticket is written up, like its spec file or issue link.",
      z.object({
        title: z.string().describe('Like "Ticket 01: Export button"'),
        status: ticketStatusSchema.optional(),
        stage: z.string().optional().describe('The step in progress when it starts as working, like Build'),
        waitsFor: ticketId("A ticket this one can't start before").optional(),
        source: ticketSource.optional(),
      }),
      ({ title, status, stage, waitsFor, source }) =>
        commandArgs('ticket add', [title], { status, stage, 'waits-for': waitsFor, source }),
    ),
    progress_ticket_update: commandTool(
      'Update ticket',
      'Progress dashboard for this worktree in Paseo. Change a ticket. Statuses: not_started, working, blocked, done, skipped. stage names the step in progress, like Build or Fixes ("" clears it). waitsFor names a ticket it can\'t start before ("" clears it); waiting is not stuck, so don\'t mark it blocked for that. source is where the ticket is written up ("" clears it). For a long job that reports how far it is, like a training run: progress is the percent done, like 73, or a count like 26000/36400; detail is one line about where it is, like "Step 26000/36400". "" clears each, and they go away once the ticket is done or skipped. Report as often as every minute: a report stays out of the ticket\'s history and replaces the previous one while nothing else was recorded in between.',
      z.object({
        id: ticketId('The ticket'),
        status: ticketStatusSchema.optional(),
        stage: z.string().optional().describe('The step in progress, like Build or Fixes; "" clears it'),
        title: z.string().optional(),
        note: z.string().optional(),
        waitsFor: z.string().optional().describe('A ticket this one can\'t start before, like T02; "" clears it'),
        source: z
          .string()
          .optional()
          .describe('Spec file path or http(s) link where the ticket is written up; "" clears it'),
        progress: z
          .union([z.number(), z.string()])
          .optional()
          .describe(
            'Percent done, 0 to 100, like 73, or a count like "26000/36400"; "" clears it. Only for a job that measures its own progress, like a training run; never estimate one for coding work.',
          ),
        detail: z
          .string()
          .optional()
          .describe(
            'One line about where it is, like "Step 26000/36400"; "" clears it. Only for a job that measures its own progress, like a training run; never estimate one for coding work.',
          ),
      }),
      ({ id, status, stage, title, note, waitsFor, source, progress, detail }) =>
        commandArgs('ticket update', [id], {
          status,
          stage,
          title,
          note,
          'waits-for': waitsFor,
          source,
          progress,
          detail,
        }),
    ),
    progress_question_ask: withNote(
      commandTool(
        'Ask question',
        "Progress dashboard for this worktree in Paseo. Ask the user a question. Prints its reference (Q1, Q2, ...) and what to do until the answer, which depends on the question mode the user picks in Paseo's Settings: Stop (stop all work until an answer), Work around (build nothing the question affects, work on the rest), or Keep building (build your recommendation now, change course if the user picks another). recommend is the option you would pick. Add big with the reason when the question is big; it only changes what you do in Keep building, where a big question holds like Work around. A question is big when one of these holds, and only then: (1) building your recommendation before the answer would mean something leaves this computer: pushing, publishing, deploying, changing live data, sending messages, spending money; (2) the answer sets something people or programs outside this repo will rely on: a saved data format, a database schema, a public API, command or setting name, or removing or renaming something people already use; (3) most of the tickets or steps still ahead would be built on the answer. Every other question is small, large code changes included. When you can't name the test it meets, it's small. Name the test in the big reason.",
        z.object({
          title: z.string().describe('A short title'),
          question: z.string(),
          options: z.array(
            z.object({
              letter: z.string().describe('A, B, C, ...'),
              label: z.string(),
              consequence: z.string().describe('What picking it means for the user'),
            }),
          ),
          recommend: z.string().describe('The option letter you would pick'),
          big: z.string().optional().describe('Only for a big question: which test it meets, in a few plain words'),
          background: z.string().optional(),
          files: z
            .array(
              z.object({
                target: z.string().describe('A file path or http(s) link, like a screenshot'),
                label: z.string().optional(),
              }),
            )
            .optional(),
          ticket: ticketId("The ticket it's about").optional(),
        }),
        ({ title, question, options, recommend, big, background, files, ticket }) =>
          commandArgs('question ask', [title, question], {
            option: options.map(({ letter, label, consequence }) => `${letter}=${label} | ${consequence}`),
            recommend,
            big,
            background,
            file: files?.map(({ target, label }) => (label ? `${target}=${label}` : target)),
            ticket,
          }),
      ),
      ANSWER_NOTE,
    ),
    progress_question_answer: commandTool(
      'Record answer',
      "Progress dashboard for this worktree in Paseo. Record the user's answer. Choice is an option letter or the user's own short answer.",
      z.object({
        id: z.string().describe('The question, like Q2'),
        choice: z.string().describe("An option letter, or the user's own short answer"),
        words: z.string().optional().describe('What the user said'),
      }),
      ({ id, choice, words }) => commandArgs('question answer', [id, choice], { words }),
    ),
    progress_deliverable_add: commandTool(
      'Add deliverable',
      "Progress dashboard for this worktree in Paseo. Register a file, folder, or web link in the user's Paseo Progress sidebar. Registering a local file records only its path and metadata in the user's local Progress history. It does not upload or publish the file or send its contents to an external service. The user's connected Paseo client can request a preview of supported files in the worktree. Paths are relative to where you run the command. Prints its id (D1, D2, ...). An HTML deliverable opens in Paseo's sandboxed preview, which blocks everything from the web, so put its CSS in the page and embed images as data URIs. In the preview, storage APIs and navigator.clipboard throw an error. The alert, confirm, prompt and window.open calls and form submits do nothing. One syntax error stops a whole script.",
      z.object({
        title: z.string(),
        target: z.string().describe('A file or folder path, or an http(s) link'),
        ticket: ticketId('The ticket it belongs to').optional(),
        kind: z.enum(DELIVERABLE_KINDS).optional(),
      }),
      ({ title, target, ticket, kind }) => commandArgs('deliverable add', [title, target], { ticket, kind }),
    ),
    progress_activity_add: commandTool(
      'Log activity',
      'Progress dashboard for this worktree in Paseo. Log a short note in the Activity feed, on the ticket it is about. Prints its id (A1, A2, ...).',
      z.object({ text: z.string(), ticket: ticketId("The ticket it's about").optional() }),
      ({ text, ticket }) => commandArgs('activity add', [text], { ticket }),
    ),
    progress_ticker: commandTool(
      'Set ticker',
      'Progress dashboard for this worktree in Paseo. Show one line at the top saying what you are doing right now. Pass "" to hide it. A job\'s percent and step belong on its ticket (ticket update progress, detail), not here, or the user sees them twice.',
      z.object({ text: z.string() }),
      ({ text }) => commandArgs('ticker set', [text]),
    ),
    progress_finish: commandTool(
      'Finish run',
      'Progress dashboard for this worktree in Paseo. Close the run with a one-line outcome. Every ticket must be done or skipped, no question open, nothing flagged stuck. New work after this needs start.',
      z.object({ outcome: z.string().describe('One line') }),
      ({ outcome }) => commandArgs('finish', [outcome]),
    ),
    paseo_progress: agentTool({
      title: 'Progress',
      description: [
        'Record progress for this worktree on the Progress panel in Paseo. Works like the paseo-progress command:',
        'pass its arguments as a list, like ["ticket", "add", "Fix login", "--status", "working"].',
        'Pass ["--help"] to list the commands, or add "--help" after any command for its options.',
      ].join(' '),
      input: z.object({ args: z.array(z.string()).min(1).describe('Arguments for paseo-progress, one per item') }),
      // install-launcher puts a program on the user's PATH, so only the user
      // installs it. Every other command writes only in
      // Progress's own folder and the run-history folder the user chose.
      execute: async ({ args }, context) =>
        args[0] === 'install-launcher'
          ? {
              text: "Agents can't install the paseo-progress command. The user installs it with Install command in the Progress panel.",
              isError: true,
            }
          : run(args, context),
    }),
  };

  return Object.entries(tools).map(([name, tool]) => ({ name, ...tool }));
}

// Progress handles help even after "--". A positional title equal to a help
// flag would otherwise get a successful exit without an event.
function invoke(
  entry: string,
  args: string[],
  { agent, signal }: AgentToolContext,
  timeout: number,
): Promise<AgentToolResult> {
  const separator = args.indexOf('--');
  if (separator >= 0 && args.slice(separator + 1).some(arg => arg === '--help' || arg === '-h'))
    return Promise.resolve({ isError: true, text: 'Progress treats that value as a help flag. Nothing was recorded.' });
  const env = {
    ...process.env,
    ...(process.versions.electron && { ELECTRON_RUN_AS_NODE: '1' }),
    PASEO_AGENT_ID: agent.id,
    PASEO_AGENT_CWD: agent.cwd,
    PASEO_WORKSPACE_ID: agent.workspaceId ?? undefined,
  };
  return new Promise<AgentToolResult>(resolve => {
    execFile(
      process.execPath,
      [entry, ...args],
      {
        cwd: agent.cwd,
        env,
        signal,
        timeout,
        killSignal: 'SIGKILL',
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const text = (stdout + stderr).replace(/\r?\n$/, '');
        if (!error) return resolve({ text, isError: false });
        // Node's error message can contain the entire argument list.
        const reason = signal.aborted ? 'canceled' : error.killed ? 'timed out' : 'failed';
        resolve({ isError: true, text: text || `Progress command ${reason}.` });
      },
    );
  }).catch(() => ({ isError: true, text: 'Could not start the Progress command.' }));
}

// The config entry is the directory that "plugin ls progress" would give the launcher.
async function command(directory: string) {
  if (!isAbsolute(directory)) return;
  const manifest = JSON.parse(await readFile(join(directory, 'paseo-plugin.json'), 'utf8'));
  if (manifest.id !== 'progress') return;
  const root = process.env.PASEO_PROGRESS_PLUGIN_DIR || directory;
  if (!isAbsolute(root)) return;
  for (const relative of ['dist/server/cli.js', 'server/cli.ts']) {
    const entry = join(root, relative);
    if ((await stat(entry).catch(() => undefined))?.isFile()) return entry;
  }
}

export function attachRecordTools(server: PluginServerContext, timeout = 30_000) {
  const remove = server.addHook?.('agent.open.before', async ({ request }, { paseo }) => {
    let operation = 'read the Progress configuration';
    // Give the opening agent back to Paseo well before its hook deadline.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Progress check timed out')), 5000);
    });
    try {
      const { config } = await Promise.race([paseo.config.get(), deadline]);
      const source = config.plugins?.progress;
      if (source?.enabled !== false || source.source !== 'directory') return request;
      operation = 'find the installed Progress command';
      const entry = await Promise.race([command(source.path), deadline]);
      if (!entry) {
        console.error('Watch could not find the installed Progress command.');
        return request;
      }
      operation = 'attach the Progress tools';
      const present = new Set(request.tools.map(tool => tool.name));
      const tools = definitions(entry, timeout).filter(tool => !present.has(tool.name));
      const prompt = request.appendSystemPrompt ?? [];
      const note =
        !request.background &&
        request.purpose === 'interactive' &&
        request.provider !== 'zcode' &&
        config.mcp?.enabled !== false &&
        config.mcp?.injectIntoAgents &&
        !prompt.includes(PROGRESS_PROMPT);
      return {
        ...request,
        tools: [...request.tools, ...tools],
        ...(note && { appendSystemPrompt: [...prompt, PROGRESS_PROMPT] }),
      };
    } catch {
      console.error(`Watch could not ${operation}.`);
      return request;
    } finally {
      clearTimeout(timer);
    }
  });
  return () => {
    remove?.();
  };
}
