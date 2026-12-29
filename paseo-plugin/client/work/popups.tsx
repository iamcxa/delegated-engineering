import { useEffect, useRef, type ReactNode } from 'react';
import { Modal } from '@getpaseo/plugin/client/ui';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { AnsweringCarrier, useAnswering, useReach } from './answering.tsx';
import { AskedListView } from './asked.tsx';
import { MapView, OffView } from './everyone.tsx';
import { FilesCarrier, FileView, useFiles } from './files.tsx';
import { FollowingCarrier, useFollowing } from './following.tsx';
import { FrameProvider } from './frame.tsx';
import { HintSurface } from './hints.tsx';
import { ActivitiesView, ActivityView, OutputsView } from './lists.tsx';
import { askedName, everyUnit, nameOf, placed, stepAt } from './model.ts';
import { OutcomeView } from './outcome.tsx';
import { ScreenProvider, keyOf, useScreen, type AskedOf, type Pop } from './parts.tsx';
import { WorksView } from './progress.tsx';
import { isAnswered, isMoving, isOpen } from './reach.ts';
import { StepsView } from './purpose.tsx';
import { AskedView } from './question.tsx';
import { KeptProvider, large, type Entry } from './stack.tsx';
import { StepView } from './step.tsx';
import { TalkView } from './talk.tsx';
import { TalksView } from './talks.tsx';
import { AsksView, RoundCarrier, useAsked, useRound } from './waiting-list.tsx';
import { WaitingView } from './waiting.tsx';
import { asItIs, turnIn } from './whose.ts';
import { WorkView } from './work-view.tsx';

// The records as they are now, for what a pop-up names.
function useFound() {
  const { work } = useScreen();
  const round = useRound();
  const reachOf = useReach();
  return {
    unit: (id: string) => everyUnit(work).find(unit => unit.id === id),
    outcome: (id: string) => placed(work.outcomes).find(row => row.outcome.id === id),
    step: (board: string, id: string) => stepAt(work, board, id),
    // An answer he gives while this stands open shows how far it got, not the record of it.
    question: (old: Question) => {
      const row = asItIs(work, old);
      const turn = turnIn(round, row.key, other => isAnswered(reachOf(other).reach));
      return { row, turn, open: isOpen(row, reachOf(row).reach, !!turn) };
    },
  };
}

// `id`: the number he knows it by, when it has one.
type Names = { head: string; name: string; id?: string };
const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text);
const brief = ({ id, name }: Names, length: number) => id ?? cut(name, length);
// What a pop-up says it is, in the line over it; and its name, for the ways to it from another one. Nothing when the
// records no longer hold it.
function useNames() {
  const { say, work } = useScreen();
  const found = useFound();
  const { of } = useFollowing();
  const { noted, told } = useAsked();
  const alone = (head: string): Names => ({ head, name: head });
  const waiting = (question: Question): Names => {
    const { row, turn, open } = found.question(question);
    const name = askedName(row);
    if (!open || !row.waits || told.has(row.key) || noted.has(row.key))
      return { head: `${say('asked')} · ${row.id}`, name, id: row.id };
    const all = turn?.rows.length ?? 0;
    return { head: `${say('waiting')} · ${all > 1 ? say('turnOf', { id: row.id, all }) : row.id}`, name, id: row.id };
  };
  return (pop: Pop): Names | undefined => {
    switch (pop.kind) {
      case 'question':
        return waiting(pop.question);
      case 'step': {
        const step = found.step(pop.board, pop.id);
        return step && { head: `${say('step')} · ${nameOf(step.at.row)}`, name: nameOf(step.step), id: step.step.id };
      }
      case 'work': {
        const unit = found.unit(pop.id);
        if (!unit) return undefined;
        // A step on a shared board has a number he knows it by; a whole purpose has none.
        const id = unit.kind === 'lone' ? unit.row.id : undefined;
        return { head: id ? `${say('piece')} · ${id}` : say('piece'), name: nameOf(unit.row), id };
      }
      case 'steps':
        return found.unit(pop.id) && alone(say('stepsEvery'));
      case 'outcome': {
        const entry = found.outcome(pop.id);
        const args = entry && { number: entry.number, all: work.outcomes.length };
        return entry && { head: say('outcomeOf', args), name: nameOf(entry.outcome) };
      }
      case 'talk':
        return { head: say('talkRounds', { count: of(pop.talk.key).length + 1 }), name: pop.talk.said };
      case 'file':
        return { head: say('file'), name: pop.name };
      case 'asks':
        return { head: say('waiting'), name: say('asksTitle') };
      default:
        return alone(say(plain[pop.kind]));
    }
  };
}
const plain = {
  activity: 'activity',
  activities: 'activity',
  asked: 'asked',
  map: 'map',
  off: 'off',
  outputs: 'outputs',
  talks: 'tabTalks',
  works: 'progress',
} as const;

// Once he looks at an answer that did not arrive, or may not have, no strip has to say so.
function useSeen(question: Question) {
  const { lostOf, see } = useAnswering();
  const { given } = useReach()(question);
  const missed = lostOf(question) || (!!given && !isMoving(given));
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is said once, when that is so
  useEffect(() => {
    if (missed) see(question);
  }, [missed]);
}

function QuestionView({ question, among }: { question: Question; among?: AskedOf }) {
  const { row, turn, open } = useFound().question(question);
  useSeen(row);
  return open ? <WaitingView question={row} /> : <AskedView question={row} turn={turn} among={among} />;
}

function View({ pop }: { pop: Pop }) {
  const found = useFound();
  switch (pop.kind) {
    case 'question':
      return <QuestionView question={pop.question} among={pop.among} />;
    case 'step': {
      const step = found.step(pop.board, pop.id);
      return step && <StepView found={step} />;
    }
    case 'work':
    case 'steps': {
      const unit = found.unit(pop.id);
      if (pop.kind === 'steps') return unit?.kind === 'purpose' && <StepsView purpose={unit.row} />;
      return unit && <WorkView whole={unit} />;
    }
    case 'outcome': {
      const entry = found.outcome(pop.id);
      return entry && <OutcomeView outcome={entry.outcome} />;
    }
    case 'talk':
      return <TalkView talk={pop.talk} write={pop.write} />;
    case 'activity':
      return <ActivityView id={pop.id} />;
    case 'file':
      return <FileView {...pop} />;
    default: {
      const Listed = lists[pop.kind];
      return <Listed />;
    }
  }
}
const lists = {
  activities: ActivitiesView,
  asked: AskedListView,
  asks: AsksView,
  map: MapView,
  off: OffView,
  outputs: OutputsView,
  talks: TalksView,
  works: WorksView,
};

// On a phone Paseo draws a pop-up as a sheet of its own, outside the panel, so what the panel holds is handed over. A
// pop-up has its own width, whatever that of the panel is.
function useCarried() {
  const screen = useScreen();
  const files = useFiles();
  const answering = useAnswering();
  const following = useFollowing();
  const round = useRound();
  return (inner: ReactNode) => (
    <ScreenProvider value={{ ...screen, wide: true, popped: true }}>
      <AnsweringCarrier value={answering}>
        <FollowingCarrier value={following}>
          <RoundCarrier value={round}>
            <FilesCarrier value={files}>{inner}</FilesCarrier>
          </RoundCarrier>
        </FollowingCarrier>
      </AnsweringCarrier>
    </ScreenProvider>
  );
}

// The way back, in the bar of the pop-up.
function Back({ to, go }: { to?: Names; go: () => void }) {
  const { phone, say } = useScreen();
  const word = say('backTo', { name: to ? brief(to, 10) : '' });
  return (
    <IconButton
      shown
      act="back"
      testID="work-back"
      word={word}
      short={word}
      onPress={go}
      style={{ height: phone ? 44 : 32, marginLeft: -8, marginRight: 4 }}
    />
  );
}

const flush = { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, gap: 0, flexShrink: 1, minHeight: 0 } as const;
// One pop-up over the whole window. A new one takes the place of the one before it, with the way back in its bar.
export function PopUp({
  stack,
  turnTo,
  back,
  keep,
}: {
  stack: Entry[];
  turnTo: (pop: Pop) => void;
  back: () => void;
  keep: (name: string, value: unknown) => void;
}) {
  const { open } = useScreen();
  const carried = useCarried();
  const namesOf = useNames();
  const entry = stack.at(-1);
  const before = stack.at(-2);
  const names = entry && namesOf(entry.pop);
  const stood = useRef(false);
  useEffect(() => {
    stood.current = !!entry;
  });
  // What he opened is no longer in the records: close it, or a pop-up would come up by itself when it returns.
  const lost = !!entry && !names;
  useEffect(() => {
    if (lost) open(null);
  }, [lost, open]);
  if (!entry || !names) return null;
  const { pop } = entry;
  const arrow = before && carried(<Back to={namesOf(before.pop)} go={back} />);
  const briefly = (other: Pop) => {
    const found = namesOf(other);
    return found ? brief(found, 16) : '';
  };
  // A way back that Paseo gives to every pop-up at once takes away the picture over this one, and this one stays.
  const shut = () => (typeof entry.kept[large] === 'number' ? keep(large, null) : open(null));
  return (
    <Modal title={names.head} icon={arrow} open onOpenChange={next => next || shut()}>
      <Modal.Content key={entry.id} scrollable={false} contentContainerStyle={flush}>
        {carried(
          <KeptProvider value={{ kept: entry.kept, keep }}>
            <FrameProvider value={{ turnTo, at: pop.kind, stood, brief: briefly }}>
              <HintSurface free style={{ flexGrow: 1, flexShrink: 1, minHeight: 0 }}>
                <View key={keyOf(pop)} pop={pop} />
              </HintSurface>
            </FrameProvider>
          </KeptProvider>,
        )}
      </Modal.Content>
    </Modal>
  );
}
