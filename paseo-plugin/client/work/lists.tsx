import type { Activity, Deliverable } from '../../shared/work.ts';
import { FileRow } from './files.tsx';
import { PopView, besideOf } from './frame.tsx';
import { EntryQuiet } from './grounds.tsx';
import { dayTime } from './model.ts';
import { useScreen, type Pop } from './parts.tsx';
import { Row } from './rows.tsx';
import { useCalled } from './stands.tsx';
import { madeIn, type Row as Made } from './view.ts';

const asPop = ({ row, board }: Made<Activity>): Pop => ({ kind: 'activity', id: `${board}#${row.id}` });

// Something that was done. `step`: the one it was done for, where that is not the page it stands on.
export function ActivityRow({ step, ...made }: Made<Activity> & { step?: string }) {
  const { say, work } = useScreen();
  const called = useCalled();
  const { at, by, id, text } = made.row;
  return (
    <Row
      testID={`work-activity-${id}`}
      id={id}
      title={text ?? id}
      bits={[say('writtenDown'), called(by), dayTime(at, work.at, say)]}
      under={[step]}
      pop={asPop(made)}
    />
  );
}

export function OutputRow({ step, row, board }: Made<Deliverable> & { step?: string }) {
  const { say, work } = useScreen();
  const called = useCalled();
  const { at, by, id, path, ticket, title, url } = row;
  return (
    <FileRow
      testID={`work-output-${id}`}
      place={row}
      id={id}
      name={title ?? path ?? url ?? id}
      about={{ board, ticket, at, id, by }}
      bits={[say('handedIn'), called(by), dayTime(at, work.at, say)]}
      under={step ? [step] : []}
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
