import type { Asked } from '../shared/asked.ts';
import type { Question, Work } from '../shared/work.ts';

// A purpose with a board of its own was asked all that stands on that board. On a shared board a question belongs to
// the purpose whose card or file its step names.
function belongs(work: Work, of: string): (row: Question) => boolean {
  const purpose = work.boards.purposes.find(row => row.id === of);
  if (purpose?.own_board) return row => row.board === purpose.board;
  if (purpose) return row => purpose.id === `${row.board}/${row.root}`;
  const lone = work.boards.tickets.find(row => `${row.board}#${row.id}` === of);
  if (lone?.root) return row => row.board === lone.board && row.root === lone.root;
  return row => row.board === lone?.board && lone.questions.includes(row.key);
}

export function askedOf(work: Work, of: string | null, find: string, limit: number, by: string | null = null): Asked {
  const mine = of === null ? () => true : belongs(work, of);
  const all = work.boards.questions
    .filter(row => row.answer && mine(row) && (by === null || row.by === by))
    .sort((a, b) => Date.parse(b.answer?.at ?? '') - Date.parse(a.answer?.at ?? ''));
  const wanted = find.trim().toLowerCase();
  const text = ({ id, title, question, answer, options }: Question) => {
    const picked = options.find(option => option.letter === answer?.choice)?.label;
    return [id, title, question, answer?.words, picked].join(' ').toLowerCase();
  };
  const found = wanted ? all.filter(row => text(row).includes(wanted)) : all;
  return { all: all.length, found: found.length, rows: found.slice(0, limit) };
}
