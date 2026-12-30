// see docs/adr/0028-the-de-panel-may-send-answers-and-keep-words.md
import type { Sender } from './senders.ts';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { collectReply } from './replies.ts';
import { dirname } from 'node:path';
import { z } from 'zod';
import {
  answerTarget,
  boxOf,
  given,
  holdFor,
  idIn,
  inOwnWords,
  optionOf,
  sameWords,
  type AnswerTarget,
  type Given,
  type Kept as Shown,
} from '../shared/answer.ts';

// What an entry is for. An answer names its question; a follow-up names what he goes on from.
type Aim = Pick<AnswerTarget, 'key' | 'asked'>;
type Entry<Target> = Given & { target: Target };
type Wrote = Pick<Given, 'kind' | 'key' | 'asked' | 'said' | 'choice' | 'words'>;
type Sent = Exclude<Given['state'], 'held' | 'sending'>;
export type Answer = Pick<Given, 'kind' | 'from' | 'press' | 'said' | 'choice' | 'words' | 'to'> & { previous?: Given };
// `had`: the asker was sent this same answer before, option and words alike, and now it goes to another. `asker`: it went to the asker, whoever he named.
export type Deliver<Target = AnswerTarget> = (
  target: Target,
  answer: Answer,
  had: boolean,
  send?: Sender,
) => Promise<Sent | 'asker'>;

// The message was on its way when the line broke, so it may have arrived.
export class Unsure extends Error {
  asker: boolean;
  constructor(asker: boolean, cause: unknown) {
    super('Nobody knows whether it arrived', { cause });
    this.asker = asker;
  }
}

function needsDraft({ kind, from, state }: Given) {
  if (kind === 'ask') return state === 'gone' || state === 'closed';
  return from && state === 'closed';
}

const fileOf = <Row>(row: z.ZodType<Row>) =>
  z.looseObject({
    version: z.literal(1).default(1),
    given: z.array(row),
    // Every text of a box, and every option chosen beside it, in the order they came. The last one stands there, an empty
    // one says it was cleared, and none is ever removed: which of two panes wrote later cannot be known.
    drafts: z.record(z.string(), z.array(z.string())),
  });
type File<Row> = { version: 1; given: Row[]; drafts: Record<string, string[]> };

// Keeps his words exactly, holds each entry for a few seconds so that he can take it back, then sends it once.
// A step is on disk before it counts, and one is over before the next begins:
//   (new) -> held       he pressed send, and no other entry for the same question is on its way
//   held -> (gone)      he took it back, and his words stand in the box again
//   held -> sending     those seconds are over
//   held -> failed      it could not be saved, or the host stopped: nothing goes out late
//   sending -> sent, gone, closed or failed, as the delivery says
//   sending -> sent     the line broke or the host stopped meanwhile (`unsure`): it may have arrived, so it never goes
//                       out again
export class Kept<Target extends Aim, Row extends Entry<Target> = Entry<Target>> {
  private path: string | null;
  private deliver: Deliver<Target>;
  protected onFailure?: (target: Aim) => void;
  private row: z.ZodType<Row>;
  private now: () => number;
  private kept?: File<Row>;
  private unsaved = false;
  private stopped = false;
  private timers = new Set<NodeJS.Timeout>();
  // Presses he was told did not arrive.
  private shut = new Set<string>();

  constructor(path: string | null, row: z.ZodType<Row>, deliver: Deliver<Target>, now: () => number = Date.now) {
    this.path = path;
    this.deliver = deliver;
    this.row = row;
    this.now = now;
  }

  // The box he writes in for this.
  protected boxOf({ key }: Aim) {
    return key;
  }

  // A button with its own sentence can leave the box alone, including on failure and undo.
  protected usesDraft(_row: Wrote) {
    return true;
  }

  // The last one for each box, as the screen may see it.
  async read(): Promise<Shown> {
    const { given: rows, drafts } = this.file;
    const last = new Map(rows.map(row => [this.boxOf(row), row]));
    const standing = Object.entries(drafts).map(([key, lines]) => [key, lines.at(-1) ?? '']);
    const written = Object.fromEntries(standing.filter(([, text]) => text));
    return { given: [...last.values()].map(row => given.parse(row)), drafts: written, now: this.now() };
  }

  protected last({ key, asked }: Aim) {
    return this.file.given.filter(row => row.key === key && row.asked === asked).at(-1);
  }

  // Whether what stood for this thing when it was called stands there still, as far on its way as it was.
  asItStood(aim: Aim) {
    const last = this.last(aim);
    const state = last?.state;
    return () => this.last(aim) === last && last?.state === state;
  }

  // Refused while another entry for the same question may arrive; the words are then kept with his drafts.
  // `again`: whether a new one may follow one that went out. `still`: whether what that was judged by still stands.
  async give(
    target: Target,
    { said, choice = null, words = null, to = null, kind, from }: Partial<Answer> & Pick<Answer, 'said'>,
    again: (last: Row) => boolean = () => false,
    { press, still = () => true, send }: { press?: string; still?: () => boolean; send?: Sender } = {},
  ) {
    // A press counts once: one that has its row already, also a failed one, comes in too late.
    const late = this.shut.has(press ?? '') || this.file.given.some(row => press && row.press === press);
    if (late) return { ...(await this.read()), refused: true };
    const row = this.rowOf(
      target,
      { said, choice, words, to, ...(kind && { kind }), ...(from && { from }) },
      'held',
      press,
    );
    const last = this.last(target);
    const going = last?.state === 'held' || last?.state === 'sending';
    const refused = going || !still() || (last?.state === 'sent' && !again(last));
    const { file } = this;
    const before = { ...file, given: [...file.given], drafts: { ...file.drafts } };
    try {
      this.step(() => {
        if (refused) return this.restore(file, row);
        if (this.usesDraft(row)) this.clearSent(file, row);
        file.given.push(row);
      });
    } catch (error) {
      this.kept = before;
      throw error;
    }
    if (!refused) {
      // The write may have taken a while, and those seconds are his.
      row.due = this.now() + holdFor;
      this.wait(row, send);
    }
    return { ...(await this.read()), refused };
  }

  // Whether a press is here. One that is not is shut out, so what he is told stays true when it comes in late.
  // `wrote`: what he sent with it. That is on disk as his draft before he is told, and one that failed since is his draft
  // again too, so it did not arrive either.
  async look(press: string, wrote?: Wrote) {
    const row = this.file.given.find(one => one.press === press);
    if (!row && !this.shut.has(press)) {
      if (wrote) this.step(file => this.restore(file, wrote));
      this.shut.add(press);
      // A retry or the later board read may come after he has set a new time.
      if (wrote) {
        const state = this.last(wrote)?.state;
        if (state !== 'held' && state !== 'sending') this.onFailure?.(wrote);
      }
    }
    return { ...(await this.read()), refused: !row || (!!wrote && row.state === 'failed') };
  }

  // One that never came stands here as failed, so that it is still told when the panel is opened anew; `look` kept his
  // words. Another answer that is on its way, or went out, is the one to tell of.
  async lose(press: string, target: Target, answer: Answer) {
    const last = this.last(target);
    if (this.file.given.some(row => row.press === press)) return;
    if (last && ['held', 'sending', 'sent'].includes(last.state)) return;
    this.step(file => {
      file.given.push(this.rowOf(target, answer, 'failed', press));
    });
  }

  // `id`: from `idIn`. Another answer may stand for the same question by now, and that one stays.
  async takeBack(id: string) {
    this.step(file => {
      const row = file.given.find(held => idIn(this.boxOf(held), held) === id && held.state === 'held');
      if (!row) return;
      file.given = file.given.filter(other => other !== row);
      this.restore(file, row);
    });
    return this.read();
  }

  private clearSent(file: File<Row>, row: Row) {
    const box = this.boxOf(row);
    const clear = (key: string, sent: string | null) => {
      if (!row.from || file.drafts[key]?.at(-1) === sent) this.put(file, key, '');
    };
    clear(box, row.choice === null ? row.said : row.words);
    if (row.kind !== 'ask') clear(optionOf(box), row.choice ?? inOwnWords);
  }

  async draft(box: string, text: string) {
    this.step(file => this.put(file, box, text));
    return this.read();
  }

  stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    if (this.unsaved) this.write();
  }

  // A file that cannot be read now is left alone, and every step fails until it can.
  protected get file(): File<Row> {
    this.kept ??= this.load();
    return this.kept;
  }

  // It counts even when the disk refuses it, and the next step or the end writes it.
  protected step(change: (file: File<Row>) => void) {
    if (this.stopped) throw new Error('The panel has stopped');
    change(this.file);
    this.unsaved = true;
    this.write();
  }

  private rowOf(target: Target, answer: Answer, state: Given['state'], press?: string) {
    const { key, asked } = target;
    const now = this.now();
    const due = state === 'held' ? now + holdFor : now;
    return { key, asked, ...answer, at: new Date(now).toISOString(), due, state, press, target } as Row;
  }

  private put(file: File<Row>, box: string, text: string) {
    const lines = file.drafts[box] ?? [];
    if (text !== (lines.at(-1) ?? '')) file.drafts[box] = [...lines, text];
  }

  // Puts his words back into the box, and the option he chose; where other words stand by now, his are kept under them.
  // An option's text is the agent's, so it never comes back as words of his own.
  protected restore(file: File<Row>, row: Wrote) {
    if (!this.usesDraft(row)) return;
    const box = this.boxOf(row);
    for (const [name, own] of [
      [box, (row.choice === null ? row.said : row.words) ?? ''],
      [optionOf(box), row.choice ?? ''],
    ]) {
      const lines = file.drafts[name] ?? [];
      if (!lines.at(-1)) this.put(file, name, own);
      else if (own && !lines.includes(own)) file.drafts[name] = [...lines.slice(0, -1), own, ...lines.slice(-1)];
    }
  }

  // What went nowhere stands again as he left it.
  protected lost(file: File<Row>, row: Row) {
    this.onFailure?.(row.target);
    this.restore(file, row);
  }

  private wait(row: Row, send?: Sender) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.send(row, send).catch(error => console.error('An answer could not be saved', error));
    }, holdFor);
    timer.unref();
    this.timers.add(timer);
  }

  private async send(row: Row, send?: Sender) {
    const { given } = this.file;
    if (!given.includes(row)) return;
    const parts = ['key', 'asked', 'said', 'choice', 'words'] as const;
    // The same words to the asker itself may be the same question once more.
    const had =
      !row.from &&
      row.kind !== 'ask' &&
      (row.to !== null || row.choice !== null) &&
      given.find(
        other =>
          other.kind !== 'ask' && other.state === 'sent' && !other.to && parts.every(part => other[part] === row[part]),
      );
    let end: Sent | 'asker' = 'failed';
    let unsure: true | undefined;
    try {
      this.step(() => {
        row.state = 'sending';
      });
      end = await this.deliver(row.target, row, !!had, send);
    } catch (error) {
      console.error('An answer was not sent', error);
      if (error instanceof Unsure) {
        end = error.asker ? 'asker' : 'sent';
        unsure = true;
      }
    }
    this.step(file => {
      row.state = end === 'asker' ? 'sent' : end;
      row.due = this.now();
      if (end === 'asker') Object.assign(row, { to: null, unsure: unsure ?? (had ? had.unsure : undefined) });
      else if (unsure) row.unsure = unsure;
      if (end === 'failed') this.lost(file, row);
      if (needsDraft(row)) this.restore(file, row);
    });
  }

  private load(): File<Row> {
    if (!this.path) return { version: 1, given: [], drafts: {} };
    let bytes: Uint8Array = Buffer.from('{"given":[],"drafts":{}}');
    try {
      bytes = readFileSync(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    let file: File<Row>;
    try {
      file = fileOf(this.row).parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    } catch {
      // It holds his words, also when this version cannot read them.
      renameSync(this.path, `${this.path}.unreadable-${this.now()}`);
      return this.load();
    }
    for (const row of file.given) {
      if (row.state === 'sending') Object.assign(row, { state: 'sent', unsure: true });
      if (row.state !== 'held') continue;
      row.state = 'failed';
      this.lost(file, row);
      this.unsaved = true;
    }
    return file;
  }

  private write() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(`${this.path}.new`, JSON.stringify(this.file), { mode: 0o600, flush: true });
    renameSync(`${this.path}.new`, this.path);
    this.unsaved = false;
  }
}

const answer = given
  .extend({ target: answerTarget.loose(), from: given.shape.from.unwrap().loose().optional() })
  .loose();
export class Answers extends Kept<AnswerTarget> {
  // Sending or failing makes the question leave its rest. Taking the answer back only restores the draft.
  constructor(path: string, deliver: Deliver, now?: () => number, endRest?: (target: Aim) => void) {
    const send: Deliver = (target, row, had, sender) => {
      endRest?.(target);
      if (!row.from) return deliver(target, row, had, sender);
      const previous = this.file.given
        .filter(sent => sent.state === 'sent' && sent.at === row.from?.at && boxOf(sent) === boxOf(target))
        .at(-1);
      return deliver(target, { ...row, previous }, had, sender);
    };
    super(path, answer, send, now);
    this.pane = dirname(path);
    this.onFailure = endRest;
  }

  private pane: string;
  private linked(row: Entry<AnswerTarget>) {
    const { project, agent, drop } = row.target;
    if (project && agent && drop && row.press)
      return collectReply(this.pane, { press: row.press, state: row.state, target: { project, agent, drop } });
  }

  override async read(): Promise<Shown> {
    const kept = await super.read();
    const history = this.file.given.map(row => {
      const shown = given.parse(row);
      delete shown.linked;
      const reply = this.linked(row);
      if (reply) shown.linked = reply;
      return shown;
    });
    const latest = new Map(history.map(row => [boxOf(row), row]));
    return { ...kept, given: [...latest.values()], history: history.filter(row => row.state === 'sent') };
  }

  protected boxOf(aim: Aim) {
    return boxOf(aim);
  }

  // Words without an option may follow each other, but the same ones are refused for as long as nobody knows whether they
  // arrived once already, whatever he sent since.
  async give(
    ...[target, answer, again, { press, send, still = () => true } = {}]: Parameters<Kept<AnswerTarget>['give']>
  ) {
    const { said, choice = null } = answer;
    const isUnknown = (row: Entry<AnswerTarget>) =>
      row.unsure &&
      (row.kind === 'ask') === (answer.kind === 'ask') &&
      row.key === target.key &&
      row.asked === target.asked &&
      row.choice === null;
    const known = () => choice !== null || !this.file.given.some(row => isUnknown(row) && sameWords(row.said, said));
    const sentHere = (row: Entry<AnswerTarget>) => row.state === 'sent' && boxOf(row) === boxOf(target);
    const matches = (row: Entry<AnswerTarget>) =>
      !row.unsure &&
      row.kind === answer.kind &&
      row.from?.at === answer.from?.at &&
      row.choice === choice &&
      sameWords(row.said, said) &&
      sameWords(row.words, answer.words ?? null) &&
      !this.linked(row);
    const repeated = () => {
      if (answer.kind === 'ask') return this.file.given.some(row => sentHere(row) && matches(row));
      if (!answer.from) return false;
      const last = this.file.given.filter(row => row.from && sentHere(row)).at(-1);
      return !!last && matches(last);
    };
    return super.give(target, answer, again, { press, send, still: () => still() && known() && !repeated() });
  }
}
