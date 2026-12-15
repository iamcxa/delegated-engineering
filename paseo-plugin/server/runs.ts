import type { z } from 'zod';
import { runsPrinted, type FlowRunsResult } from '../shared/runs.ts';
import { run } from './flow.ts';

type Tool = () => Promise<{ de: string } | { why: string }>;

// One `de flow runs --json` for each project root in 30 seconds; a read takes several seconds.
export class RunsCommand {
  private tool: Tool;
  private env: NodeJS.ProcessEnv | undefined;
  private cache = new Map<string, { until: number; read: Promise<FlowRunsResult> }>();

  constructor(tool: Tool, env?: NodeJS.ProcessEnv) {
    this.tool = tool;
    this.env = env;
  }

  read(root: string): Promise<FlowRunsResult> {
    const now = Date.now();
    const cached = this.cache.get(root);
    if (cached && cached.until > now) return cached.read;
    const read = this.command(root);
    const entry = { until: Infinity, read };
    this.cache.set(root, entry);
    // A failed read is asked for again at once; a good one is kept for 30 seconds from its start.
    void read.then(result => { entry.until = result.state === 'shown' ? now + 30_000 : 0; });
    return read;
  }

  private async command(root: string): Promise<FlowRunsResult> {
    const failed = { state: 'failed' } as const;
    try {
      const tool = await this.tool();
      if (!('de' in tool)) return failed;
      const ran = await run(tool.de, ['flow', 'runs', '--json', '--root', root], root, this.env);
      if (ran.exit !== 0) return failed;
      const printed: z.infer<typeof runsPrinted> = runsPrinted.parse(JSON.parse(ran.stdout));
      return { state: 'shown', watched: printed.watched, limit: printed.stopped_minutes, runs: printed.runs, unread: printed.failed.length };
    } catch {
      return failed;
    }
  }
}
