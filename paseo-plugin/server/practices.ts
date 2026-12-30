// see docs/adr/0033-project-practices-in-bridge.md
import { z } from 'zod';
import { given, idIn } from '../shared/answer.ts';
import { practices, type PracticeRequest, type PracticeResult } from '../shared/practices.ts';
import { Kept } from './answers.ts';
import { run, type FlowTool } from './flow.ts';

const target = z.object({ key: z.string(), asked: z.string(), rev: z.number() });
type Target = z.infer<typeof target>;
const change = given.extend({ target });
type Command = (args: string[], input?: string) => Promise<{ exit: number; stdout: string }>;
export function practiceCommand(flow: FlowTool, root: string): Command {
  return async (args, input) => {
    const tool = await flow.tool();
    if (!('de' in tool)) throw new Error('DE unavailable');
    return run(tool.de, ['practice', ...args], root, undefined, input);
  };
}

async function list(command: Command) {
  const listed = await command(['list', '--json']);
  if (listed.exit !== 0) throw new Error('Cannot read practices');
  return practices.parse(JSON.parse(listed.stdout));
}

// Only a pending press needs the host. Keeping a file here would duplicate private wording after the project is gone.
export class Practices extends Kept<Target, z.infer<typeof change>> {
  private command: Command;
  private retries = new Set<string>();
  private translating?: Promise<void>;
  private closed = false;
  constructor(command: Command) {
    super(null, change, async ({ key, rev }, { said, words }) => {
      const args = [said, key, '--if-rev', String(rev)];
      if (said === 'rewrite') args.push('--stdin');
      const input = words?.replace(/[\r\n]+$/, '');
      const result = await command(args, input);
      if (result.exit === 0) return 'sent';
      if (said === 'rewrite') {
        const row = (await list(command)).find(r => r.id === key);
        if (row?.versions.at(-1)?.zh === input) return 'sent';
      }
      return 'failed';
    });
    this.command = command;
  }
  protected restore() {}

  stop() {
    this.closed = true;
    super.stop();
  }

  private async apply(request: PracticeRequest) {
    switch (request.action) {
      case 'read':
      case 'open':
        return false;
      case 'translate': {
        if (this.retries.has(request.id)) return true;
        this.retries.add(request.id);
        try {
          return (await this.command(['translate', request.id])).exit !== 0;
        } finally {
          this.retries.delete(request.id);
        }
      }
      case 'seen':
        return (await this.command(['seen', ...request.ids])).exit !== 0;
      case 'look':
        return (await this.look(request.press)).refused;
      case 'cancel': {
        const held = this.file.given.find(row => row.press === request.press && row.state === 'held');
        if (!held) return true;
        await this.takeBack(idIn(held.key, held));
        return false;
      }
      default: {
        const { id, rev, action, press, words } = request;
        if ((action === 'rewrite') !== !!words) return true;
        return (await this.give({ key: id, asked: '', rev }, { said: action, words }, () => true, { press })).refused;
      }
    }
  }

  async handle(request: PracticeRequest): Promise<PracticeResult> {
    // leftBy subtracts the time spent waiting for the command from this clock.
    const now = Date.now();
    const refused = await this.apply(request);
    const { given: changes } = await this.read();
    const rows = await list(this.command);
    if (request.action === 'open' && !this.translating) {
      const todo = rows.filter(r => {
        const v = r.versions.at(-1);
        return v?.en && !v.zh && v.translation !== 'failed';
      });
      this.translating = this.backfill(todo).finally(() => {
        this.translating = undefined;
      });
    }
    return { rows, changes, now, refused };
  }

  private async backfill(todo: { id: string }[]) {
    for (const { id } of todo) {
      if (this.closed) break;
      await this.command(['translate', id, '--missing']).catch(() => undefined);
    }
  }
}
