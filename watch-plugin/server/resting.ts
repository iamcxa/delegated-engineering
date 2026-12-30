// see docs/adr/0034-the-de-panel-asks-him-again-later.md
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { boxOf, holdFor } from '../shared/answer.ts';
import { isSettled, reminder, type AllRests, type RestRow } from '../shared/resting.ts';
import { alone } from './alone.ts';

const file = z.strictObject({ version: z.literal(1), rows: z.array(reminder) });
type Row = z.infer<typeof reminder>;
type Named = Pick<Row, 'key' | 'asked'>;

// The deadline itself says when a question came back. Only the five seconds and what undo restores live in memory.
export class Resting {
  private path: string;
  private now: () => number;
  private held = new Map<string, { until: number; due: number; before?: Row }>();

  constructor(path: string, now: () => number = Date.now) {
    this.path = path;
    this.now = now;
  }

  all(): AllRests {
    const now = this.now();
    try {
      const rows = this.read(false).map(row => {
        const name = boxOf(row);
        const held = this.held.get(name);
        if (held && held.until === row.until && held.due > now) return { ...row, due: held.due };
        this.held.delete(name);
        return row;
      });
      return { rows, now };
    } catch {
      // A damaged or unreadable file hides nothing. Only a writer can safely set it aside.
      return { rows: [], now };
    }
  }

  put({ key, asked }: Named, until: number) {
    const row = reminder.parse({ key, asked, until });
    const name = boxOf(row);
    this.change(rows => {
      const before = rows.get(name);
      if (until <= this.now() || (before && before.until > this.now())) throw new Error('This time cannot be chosen');
      rows.set(name, row);
      return () => this.held.set(name, { until, due: this.now() + holdFor, before });
    });
    return this.all();
  }

  // A late undo must not remove a newer choice. Asking now has no countdown.
  end(row: RestRow) {
    const name = boxOf(row);
    this.change(rows => {
      if (rows.get(name)?.until !== row.until) return;
      const held = this.held.get(name);
      if (row.due !== undefined && (!held || held.due !== row.due || row.due <= this.now())) return;
      if (row.due !== undefined && held?.before) rows.set(name, held.before);
      else rows.delete(name);
      return () => this.held.delete(name);
    });
    return this.all();
  }

  answered(of: Named) {
    this.remove(row => boxOf(row) === boxOf(of));
  }

  settle(boards: Parameters<typeof isSettled>[0]) {
    this.remove(row => isSettled(boards, row));
  }

  private remove(matches: (row: Row) => boolean) {
    if (!this.all().rows.some(matches)) return;
    try {
      this.change(rows => {
        const gone = [...rows.values()].filter(matches).map(boxOf);
        for (const name of gone) rows.delete(name);
        return () => {
          for (const name of gone) this.held.delete(name);
        };
      });
    } catch {
      // Neither a board read nor an answer depends on this file.
      console.error('Could not clear a reminder');
    }
  }

  private change(edit: (rows: Map<string, Row>) => (() => void) | undefined) {
    const done = alone(this.path, () => {
      const rows = new Map(this.read(true).map(row => [boxOf(row), row]));
      const after = edit(rows);
      if (after) {
        const temp = `${this.path}.new-${randomUUID()}`;
        writeFileSync(temp, JSON.stringify({ version: 1, rows: [...rows.values()] }), {
          flag: 'wx',
          mode: 0o600,
          flush: true,
        });
        renameSync(temp, this.path);
        after();
      }
      return true;
    });
    if (!done) throw new Error('Another pane is saving a reminder');
  }

  private read(writing: boolean): Row[] {
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const { rows } = file.parse(JSON.parse(text));
      if (new Set(rows.map(boxOf)).size !== rows.length) throw new Error('Duplicate reminder');
      return rows;
    } catch {
      if (writing) renameSync(this.path, `${this.path}.unreadable-${randomUUID()}`);
      return [];
    }
  }
}
