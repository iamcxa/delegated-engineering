import { useState } from 'react';
import { View } from 'react-native';
import type { Activity, Deliverable } from '../../shared/work.ts';
import { askedIn, useAskedOf } from './asked.tsx';
import { Card } from './card.tsx';
import { FileRow } from './files.tsx';
import { Close, FootBar, PopView, besideOf } from './frame.tsx';
import { clock, nameOf, stepAt } from './model.ts';
import { Tabs, Words, useScreen, type Pop } from './parts.tsx';
import { AskedRow } from './question.tsx';
import { AllLine, Empty, Row, rowHeight } from './rows.tsx';
import { madeIn, type Row as Made } from './view.ts';

const newest = <Kept extends { at: string }>(rows: Made<Kept>[]) =>
  [...rows].sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at));
const asPop = ({ row, board }: Made<Activity>): Pop => ({ kind: 'activity', id: `${board}#${row.id}` });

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
      title={row.text ?? row.id}
      bits={[clock(row.at), stepName(board, row.ticket)]}
      pop={asPop(made)}
    />
  );
}

export function OutputRow({ row, board }: Made<Deliverable>) {
  const about = [clock(row.at), useStepName()(board, row.ticket)].filter(Boolean).join(' · ');
  return (
    <FileRow
      testID={`work-output-${row.id}`}
      place={row}
      name={row.title ?? row.path ?? row.url ?? row.id}
      about={about}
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

export function ActivitiesView() {
  const { say } = useScreen();
  const { activity } = useMade();
  return (
    <PopView
      title={say('activityCount', { count: activity.length })}
      bits={[say('newestFirst')]}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
    >
      {activity.map(made => (
        <ActivityRow key={`${made.board}#${made.row.id}`} {...made} />
      ))}
    </PopView>
  );
}

export function OutputsView() {
  const { say } = useScreen();
  const { outputs } = useMade();
  return (
    <PopView
      title={say('outputsCount', { count: outputs.length })}
      bits={[say('newestFirst')]}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
    >
      {outputs.map(made => (
        <OutputRow key={`${made.board}#${made.row.id}`} {...made} />
      ))}
    </PopView>
  );
}

// One thing that was done. It may come from a step of work the page does not show.
export function ActivityView({ id }: { id: string }) {
  const { say, work } = useScreen();
  const stepName = useStepName();
  const shown = useMade().activity;
  const idOf = ({ board, row }: Made<Activity>) => `${board}#${row.id}`;
  const all = madeIn(work, { kind: 'all', missing: false }).activity;
  const made = [...shown, ...all].find(entry => idOf(entry) === id);
  if (!made) return null;
  const at = shown.findIndex(entry => idOf(entry) === id);
  return (
    <PopView
      title={stepName(made.board, made.row.ticket) ?? say('activity')}
      bits={[clock(made.row.at)]}
      foot={
        <FootBar unit="unitActivity" beside={besideOf(shown, at, asPop)}>
          <Close />
        </FootBar>
      }
    >
      <Words>{made.row.text}</Words>
    </PopView>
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
