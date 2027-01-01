import { ownership } from '../../shared/ownership.ts';
import type { Registered, Step, Work } from '../../shared/work.ts';
import type { Unit } from './model.ts';
import { isOver, signersOf } from '../../shared/signers.ts';

export function hasRegister(work: Work) {
  return !!work.register?.pieces.some(row => !row.legacy);
}

function recordedState(record: Registered, previous?: Step['state']): Step['state'] {
  if (record.legacy && previous && isOver(previous)) return previous;
  if (record.place === 'done') return 'done';
  if (previous && !isOver(previous)) return previous;
  return record.place === 'doing' ? 'working' : 'todo';
}

function alone(record: Registered, work: Work): Unit {
  const { id, title, owner, at, place } = record;
  const added = work.register?.events.find(e => e.id === id && e.kind === 'add');
  return {
    kind: 'purpose',
    id,
    record,
    state: recordedState(record),
    row: {
      id,
      title,
      by: owner,
      started: added?.at ?? record.link?.run ?? record.at,
      last: at,
      finished: place === 'done' ? at : null,
      board: '',
      workspace: '',
      own_board: false,
      steps: [],
      activity: [],
      outputs: [],
      pieces: [],
      now: null,
      why: null,
      outcome: null,
      bet: null,
      name: null,
      same_as: null,
    },
  };
}
function match(work: Work, unit: Unit, row: Registered) {
  const { link, id } = row;
  const board = unit.row.board;
  if (link && (link.board !== board || work.boards.starts?.[board] !== link.run)) return false;
  const steps = unit.kind === 'lone' ? [unit.row] : unit.row.steps;
  if (row.legacy) return !!link && (!link.ticket || steps.some(s => s.id === link.ticket));
  return unit.row.piece_id === id || steps.some(s => s.piece_id === id);
}

// A host-wide row can have no board in this project. It still has a page, without invented steps.
export function withRecords(work: Work, units: Unit[]): Unit[] {
  const entries = work.register?.pieces;
  if (!entries || !hasRegister(work)) return units;
  const used = new Set<string>();
  const linked = new Map<string, Registered[]>();
  for (const entry of entries) {
    if (!entry.link) continue;
    const key = entry.link.board;
    const rows = linked.get(key) ?? [];
    rows.push(entry);
    linked.set(key, rows);
  }
  const result = units.map(unit => {
    if (unit.row.same_as) return unit;
    const matches = linked.get(unit.row.board) ?? [];
    const record =
      matches.find(r => !r.legacy && match(work, unit, r)) ?? matches.find(r => r.legacy && match(work, unit, r));
    if (!record) return unit;
    used.add(record.id);
    return { ...unit, record, state: recordedState(record, unit.state) };
  });
  for (const row of entries) if (!used.has(row.id)) result.push(alone(row, work));
  return result;
}

function heldBy(work: Work, row: Unit['row'], piece: string) {
  const held = signersOf(row).holds;
  if (!held || ownership(work).officers.has(held)) return;
  const steps = 'steps' in row ? row.steps : [row];
  const mirrors = steps.filter(s => s.by === held && s.mirror_owner !== undefined);
  if (!mirrors.length) return held;
  // A mirror cannot change a known team. Only a direct register link can supply a missing one.
  const parent = work.boards.agents[held]?.parent;
  if (parent && work.boards.agents[parent]) return;
  if (mirrors.some(s => (s.piece_id ?? row.piece_id) === piece)) return held;
}

function teams(work: Work, units: Unit[]) {
  const { officers: owners } = ownership(work);
  const byWorker = new Map<string, Set<string>>();
  for (const { record, row } of units) {
    if (!record?.owner || record.legacy) continue;
    const held = heldBy(work, row, record.id);
    if (!held || record.place === 'done') continue;
    const names = byWorker.get(held) ?? new Set<string>();
    names.add(record.owner);
    byWorker.set(held, names);
  }
  const assigned = new Map<string, string>();
  for (const [id, names] of byWorker) {
    const [target] = names;
    if (names.size === 1 && work.boards.agents[target]) assigned.set(id, target);
  }
  return { owners, assigned };
}
const known = new WeakMap<Work, ReturnType<typeof teams>>();
export function boundaries(work: Work, read: (w: Work) => Unit[]) {
  const found = known.get(work);
  if (found) return found;
  const result = teams(work, hasRegister(work) ? read(work) : []);
  known.set(work, result);
  return result;
}

export function canMove(work: Work, row: Registered) {
  if (row.legacy || !row.owner || row.place === 'done' || row.requested || work.register?.failed.length) return false;
  return row.place === 'next' || (work.boards.agents_read && !work.boards.agents[row.owner]);
}
