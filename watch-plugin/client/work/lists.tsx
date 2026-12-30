import type { Activity, Deliverable } from '../../shared/work.ts';
import { lasted } from './model.ts';
import type { Move } from './view.ts';
import { FileRow } from './files.tsx';
import { PopView, besideOf } from './frame.tsx';
import { EntryQuiet } from './grounds.tsx';
import { useScreen, type Pop } from './parts.tsx';
import { Row } from './rows.tsx';
import { useCalled } from './stands.tsx';
import { madeIn, type Row as Made } from './view.ts';

const asPop = ({ row, board }: Made<Activity>): Pop => ({ kind: 'activity', id: `${board}#${row.id}` });

// Something that was done. `step`: the one it was done for, where that is not the page it stands on.
function useDetails(move: Move | undefined, title: string) {
  const { say } = useScreen();
  const note = move?.notes.at(-1)?.text;
  return {
    time: move?.until && say('stageTook', { time: lasted(move.at, move.until, say) }),
    under: note && note !== title ? [note] : [],
  };
}
export function ActivityRow({
  step,
  move,
  owner,
  ...made
}: Made<Activity> & { step?: string; move?: Move; owner?: string | null }) {
  const called = useCalled();
  const { by, id, text } = made.row;
  const title = text ?? id;
  const { time, under } = useDetails(move, title);
  return (
    <Row
      testID={`work-activity-${id}`}
      id={id}
      title={title}
      bits={[step || (owner !== by && called(by)), time]}
      under={under}
      pop={asPop(made)}
    />
  );
}

export function OutputRow({ step, row, board, move }: Made<Deliverable> & { step?: string; move?: Move }) {
  const { say } = useScreen();
  const called = useCalled();
  const { at, by, id, path, ticket, title, url } = row;
  const { time, under } = useDetails(move, title ?? path ?? url ?? id);
  return (
    <FileRow
      testID={`work-output-${id}`}
      place={row}
      id={id}
      name={title ?? path ?? url ?? id}
      about={{ board, ticket, at, id, by }}
      bits={[say('handedIn'), step || called(by), time]}
      under={under}
    />
  );
}

// One thing that was done. It may come from a step of work the page does not show.
export function ActivityView({ id }: { id: string }) {
  const { place, say, work } = useScreen();
  const newest = (rows: Made<Activity>[]) => rows.sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
  const shown = newest(madeIn(work, place).activity);
  const idOf = ({ board, row }: Made<Activity>) => `${board}#${row.id}`;
  const all = madeIn(work, { kind: 'all', missing: false }).activity;
  const made = [...shown, ...all].find(entry => idOf(entry) === id);
  if (!made) return null;
  const at = shown.findIndex(entry => idOf(entry) === id);
  return (
    <PopView
      title={made.row.text ?? say('activity')}
      quiet={<EntryQuiet board={made.board} {...made.row} as="notedBy" />}
      foot={{ unit: 'unitActivity', beside: besideOf(shown, at, asPop) }}
    />
  );
}
