import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Activity, Deliverable } from '../../shared/work.ts';
import { askedIn, useAskedOf } from './asked.tsx';
import { Card } from './card.tsx';
import { FileRow } from './files.tsx';
import { PopView, besideOf } from './frame.tsx';
import { OfStep } from './grounds.tsx';
import { clock, nameOf, stepAt } from './model.ts';
import { Tabs, Words, useScreen, type Pop } from './parts.tsx';
import { AskedRow } from './question.tsx';
import { AllLine, Empty, Numbered, Row, rowHeight } from './rows.tsx';
import { Section } from './section.tsx';
import { madeIn, type Row as Made } from './view.ts';
import { Mild, Quiet } from './who.tsx';

const newest = <Kept extends { at: string }>(rows: Made<Kept>[]) =>
  [...rows].sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
const asPop = ({ row, board }: Made<Activity>): Pop => ({ kind: 'activity', id: `${board}#${row.id}` });

const dayOf = (at: string) => clock(at).split(' ')[0];
// A number with its day where the run that gave it is over.
const lead = ({ row, past }: Made<{ id: string; at: string }>) => (
  <Numbered id={row.id} day={past ? dayOf(row.at) : undefined} />
);

function useStepName() {
  const { work } = useScreen();
  return (board: string, ticket: string | null | undefined) => {
    const step = stepAt(work, board, ticket)?.step;
    return step && nameOf(step);
  };
}

export function ActivityRow(made: Made<Activity>) {
  const stepName = useStepName();
  const { row, board } = made;
  return (
    <Row
      testID={`work-activity-${row.id}`}
      lead={lead(made)}
      title={row.text ?? row.id}
      bits={[clock(row.at), stepName(board, row.ticket)]}
      pop={asPop(made)}
    />
  );
}

export function OutputRow(made: Made<Deliverable>) {
  const { row, board } = made;
  const about = [clock(row.at), useStepName()(board, row.ticket)].filter(Boolean).join(' · ');
  return (
    <FileRow
      testID={`work-output-${row.id}`}
      place={row}
      lead={lead(made)}
      name={row.title ?? row.path ?? row.url ?? row.id}
      about={{ board, ticket: row.ticket, at: row.at, id: row.id }}
      bits={[about]}
    />
  );
}

// What was done and made in what the page shows, the newest first.
function useMade() {
  const { place, work } = useScreen();
  const { activity, outputs } = madeIn(work, place);
  return { activity: newest(activity), outputs: newest(outputs) };
}

// What belongs to a run that is over stands in a part of its own: its numbers were given again since.
function ByRun<Kept>({ rows, row }: { rows: Made<Kept>[]; row: (made: Made<Kept>) => ReactNode }) {
  const { say } = useScreen();
  const [now, past] = [rows.filter(made => !made.past), rows.filter(made => made.past)];
  return (
    <>
      {now.map(row)}
      {past.length > 0 && (
        <Section name={say('earlierRuns')} count={past.length}>
          <Words as="small" tone="muted" style={{ marginBottom: 4 }}>
            {say('earlierRunsWhy')}
          </Words>
          {past.map(row)}
        </Section>
      )}
    </>
  );
}

export function ActivitiesView() {
  const { say } = useScreen();
  const { activity } = useMade();
  return (
    <PopView title={say('activityCount', { count: activity.length })} bits={[say('newestFirst')]}>
      <ByRun rows={activity} row={made => <ActivityRow key={`${made.board}#${made.row.id}`} {...made} />} />
    </PopView>
  );
}

export function OutputsView() {
  const { say } = useScreen();
  const { outputs } = useMade();
  return (
    <PopView title={say('outputsCount', { count: outputs.length })} bits={[say('newestFirst')]}>
      <ByRun rows={outputs} row={made => <OutputRow key={`${made.board}#${made.row.id}`} {...made} />} />
    </PopView>
  );
}

// One thing that was done. It may come from a step of work the page does not show.
export function ActivityView({ id }: { id: string }) {
  const { say, work } = useScreen();
  const shown = useMade().activity;
  const idOf = ({ board, row }: Made<Activity>) => `${board}#${row.id}`;
  const all = madeIn(work, { kind: 'all', missing: false }).activity;
  const made = [...shown, ...all].find(entry => idOf(entry) === id);
  if (!made) return null;
  const at = shown.findIndex(entry => idOf(entry) === id);
  return (
    <PopView
      title={made.row.text ?? say('activity')}
      quiet={
        <Quiet>
          <OfStep board={made.board} ticket={made.row.ticket} />
          <Mild mark="clock" after={clock(made.row.at)} style={{ flexShrink: 0 }} />
        </Quiet>
      }
      foot={{ unit: 'unitActivity', beside: besideOf(shown, at, asPop) }}
    />
  );
}

const few = 3;
// What he was asked, what was done and what was made: the newest of each, and one line to all of it.
export function WorkLists() {
  const { place, say } = useScreen();
  const among = askedIn(place);
  const asked = useAskedOf({ ...among, limit: 20 });
  const { activity, outputs } = useMade();
  const tabs = [
    { key: 'questions', label: say('asked'), count: asked?.all },
    { key: 'activity', label: say('activity'), count: activity.length },
    { key: 'outputs', label: say('outputs'), count: outputs.length },
  ] as const;
  const [key, setKey] = useState<(typeof tabs)[number]['key']>();
  // Until the questions are read nobody knows whether there are none.
  const first = asked ? tabs.find(tab => tab.count)?.key : undefined;
  const chosen = key ?? first ?? 'questions';
  const count = tabs.find(tab => tab.key === chosen)?.count;
  const none = { questions: 'askedNone', activity: 'activityNone', outputs: 'outputsNone' } as const;
  const all = { questions: 'askedAll', activity: 'activityAll', outputs: 'outputsAll' } as const;
  const pops = { questions: 'asked', activity: 'activities', outputs: 'outputs' } as const;
  return (
    <Card testID="work-lists">
      <Tabs tabs={[...tabs]} chosen={chosen} choose={setKey} edge={0} />
      <View style={{ height: 4 }} />
      {chosen === 'questions' &&
        asked?.rows
          .slice(0, few)
          .map((row, _, rows) => <AskedRow key={row.key} question={row} among={among} rows={rows} />)}
      {chosen === 'activity' &&
        activity.slice(0, few).map(made => <ActivityRow key={`${made.board}#${made.row.id}`} {...made} />)}
      {chosen === 'outputs' &&
        outputs.slice(0, few).map(made => <OutputRow key={`${made.board}#${made.row.id}`} {...made} />)}
      {count === 0 && <Empty text={say(none[chosen])} />}
      {count === undefined && (
        <View testID="work-list-reading" style={{ minHeight: few * rowHeight }}>
          <Empty text={say('reading')} />
        </View>
      )}
      {!!count && count > few && (
        <AllLine testID="work-list-all" text={say(all[chosen], { count })} pop={{ kind: pops[chosen] }} />
      )}
    </Card>
  );
}
