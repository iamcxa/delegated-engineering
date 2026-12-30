import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';
import { Modal } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import type { Prior } from '../../shared/answer.ts';
import { ChangePage } from './waiting.tsx';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { AnsweringCarrier, useAnswering, useReach } from './answering.tsx';
import { MapView, OffView } from './everyone.tsx';
import { FilesCarrier, FileView, useFiles } from './files.tsx';
import { FollowingCarrier, useFollowing } from './following.tsx';
import { FrameProvider } from './frame.tsx';
import { HintSurface } from './hints.tsx';
import { ActivityView } from './lists.tsx';
import { askedName, everyUnit, nameOf, placed, stepAt, type Found } from './model.ts';
import { NeedingCarrier, useNeeding } from './needing.tsx';
import { PracticeView } from './practices.tsx';
import { titleOfPractice } from '../../shared/practices.ts';
import { OutcomeView } from './outcome.tsx';
import { ScreenProvider, Words, keyOf, useScreen, type AskedOf, type Pop } from './parts.tsx';
import { isHis, isMoving, isOpen, standingOf } from './reach.ts';
import { AskedView, TakenView } from './question.tsx';
import { KeptProvider, large, type Entry } from './stack.tsx';
import { StepView } from './step.tsx';
import { TakingCarrier, useIsTaken, useTaking } from './taking.tsx';
import { AwayView } from './away.tsx';
import { TalkView } from './talk.tsx';
import { TalksView } from './talks.tsx';
import { AsksView, RoundCarrier, useRound } from './waiting-list.tsx';
import { WaitingView } from './waiting.tsx';
import { asItIs, turnIn } from './whose.ts';
import type { Word } from './words.ts';
import { WorkConversation } from './work-conversation.tsx';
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
      const turn = turnIn(round, row.key, other => !isHis(standingOf(other, reachOf(other))));
      return { row, turn, open: isOpen(row, reachOf(row).reach, !!turn) };
    },
  };
}

// `id`: the number he knows it by, when it has one.
type Names = { head: string; name: string; id?: string; list?: boolean };
const cut = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text);
const brief = ({ id, name }: Names, length: number) => id ?? cut(name, length);
// What a pop-up says it is, in the line over it; and its name, for the ways to it from another one. Nothing when the
// records no longer hold it.
export function useNames() {
  const { say, work, practices } = useScreen();
  const found = useFound();
  const alone = (head: string): Names => ({ head, name: head, list: true });
  // What it is, with its number where it has one.
  const numbered = (word: Word, id?: string) => ({ head: id ? `${say(word)} · ${id}` : say(word), id });
  const waiting = (question: Question): Names => {
    const { row } = found.question(question);
    return { ...numbered('lineQuestion', row.id), name: askedName(row) };
  };
  const stepNames = ({ step, at }: Found): Names => ({
    ...numbered(at.whole ? 'step' : 'piece', step.id),
    name: nameOf(step),
  });
  const outcomeNames = ({ number, outcome }: NonNullable<ReturnType<typeof found.outcome>>): Names => ({
    head: say('outcomeOf', { number, all: work.outcomes.length }),
    name: nameOf(outcome),
  });
  return (pop: Pop): Names | undefined => {
    switch (pop.kind) {
      case 'question':
        return waiting(pop.question);
      case 'step': {
        const step = found.step(pop.board, pop.id);
        return step && stepNames(step);
      }
      case 'work': {
        const unit = found.unit(pop.id);
        if (!unit) return undefined;
        // A piece of work without steps has a number he knows it by; one with steps has none.
        const id = unit.kind === 'lone' ? unit.row.id : undefined;
        return { ...numbered('piece', id ?? say('whole')), id, name: nameOf(unit.row) };
      }
      case 'outcome': {
        const entry = found.outcome(pop.id);
        return entry && outcomeNames(entry);
      }
      case 'practice': {
        const row = practices?.rows.find(row => row.id === pop.id);
        return row && { ...numbered('tabPractices', row.id), name: titleOfPractice(row) };
      }
      case 'talk':
        return { ...numbered('talkHead', pop.talk.id), name: pop.talk.said };
      case 'file':
        return { ...numbered(pop.about.id ? 'outputs' : 'file', pop.about.id), name: pop.name };
      case 'activity':
        return { ...numbered('activity', pop.id.split('#').at(-1)), name: say('activity') };
      case 'asks':
        return { head: say('waiting'), name: say('asksTitle'), list: true };
      default:
        return alone(say(plain[pop.kind]));
    }
  };
}
const plain = {
  away: 'awayList',
  map: 'map',
  off: 'off',
  talks: 'tabTalks',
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
  const [prior, change] = useState<Prior>();
  const { given } = useReach()(row);
  useSeen(row);
  const taken = useIsTaken()(row);
  if (taken && row.waits) return <TakenView question={row} />;
  if (prior) return <ChangePage question={row} prior={prior} cancel={() => change(undefined)} />;
  if (given?.from && (given.state === 'held' || given.state === 'sending')) return <WaitingView question={row} />;
  return open ? (
    <WaitingView question={row} change={change} />
  ) : (
    <AskedView question={row} change={change} turn={turn} among={among} />
  );
}

function Shown({ pop }: { pop: Pop }) {
  const found = useFound();
  switch (pop.kind) {
    case 'question':
      return <QuestionView key={pop.question.key} question={pop.question} among={pop.among} />;
    case 'step': {
      const step = found.step(pop.board, pop.id);
      const alone = step && !step.at.whole && found.unit(step.at.id);
      if (alone) return <WorkView whole={alone} />;
      return step && <StepView found={step} />;
    }
    case 'work': {
      const unit = found.unit(pop.id);
      return unit && <WorkView whole={unit} steps={pop.steps} write={pop.write} />;
    }
    case 'outcome': {
      const entry = found.outcome(pop.id);
      return entry && <OutcomeView outcome={entry.outcome} />;
    }
    case 'practice':
      return <PracticeView id={pop.id} />;
    case 'talk':
      if (pop.talk.where) return <WorkConversation talk={pop.talk} where={pop.talk.where} />;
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
  asks: AsksView,
  away: AwayView,
  map: MapView,
  off: OffView,
  talks: TalksView,
};

// On a phone Paseo draws a pop-up as a sheet of its own, outside the panel, so what the panel holds is handed over. A
// pop-up has its own width, whatever that of the panel is.
function useCarried() {
  const screen = useScreen();
  const files = useFiles();
  const answering = useAnswering();
  const following = useFollowing();
  const needing = useNeeding();
  const taking = useTaking();
  const round = useRound();
  return (inner: ReactNode) => (
    <ScreenProvider value={{ ...screen, wide: true, popped: true }}>
      <AnsweringCarrier value={answering}>
        <FollowingCarrier value={following}>
          <TakingCarrier value={taking}>
            <NeedingCarrier value={needing}>
              <RoundCarrier value={round}>
                <FilesCarrier value={files}>{inner}</FilesCarrier>
              </RoundCarrier>
            </NeedingCarrier>
          </TakingCarrier>
        </FollowingCarrier>
      </AnsweringCarrier>
    </ScreenProvider>
  );
}

// A list has no name of its own.
function useBackWord() {
  const { say } = useScreen();
  return (to?: Names) => (to && !to.list ? say('backTo', { name: brief(to, 10) }) : say('backToList'));
}

// The pages that stepped aside, over the page of the pane: the way back to them, and away with them.
export function Aside({ stack, comeBack, putAway }: { stack: Entry[]; comeBack: () => void; putAway: () => void }) {
  const { colors, say } = useScreen();
  const names = useNames();
  const word = useBackWord();
  const entry = stack.at(-1);
  const found = entry && names(entry.pop);
  if (!found) return null;
  const back = word(found);
  return (
    <View testID="work-aside" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <IconButton
        act="back"
        look="small"
        tone="plain"
        testID="work-come-back"
        word={back}
        short={back}
        onPress={comeBack}
        style={{ backgroundColor: colors.surface2 }}
      />
      <Words as="small" tone="muted" style={{ flex: 1 }}>
        {say('stillOpen')}
      </Words>
      <IconButton
        alone
        act="close"
        look="small"
        side="left"
        testID="work-put-away"
        word={say('close')}
        short={say('close')}
        onPress={putAway}
      />
    </View>
  );
}

// The way back, in the bar of the pop-up.
function Back({ to, go }: { to?: Names; go: () => void }) {
  const { phone } = useScreen();
  const word = useBackWord()(to);
  return (
    <IconButton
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
  goOn,
  keep,
  scrolled,
}: {
  stack: Entry[];
  turnTo: (pop: Pop) => void;
  back: () => void;
  goOn: (pop: Pop | null, left: boolean) => void;
  keep: (name: string, value: unknown) => void;
  scrolled: RefObject<number>;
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
            <FrameProvider
              value={{ turnTo, goOn, on: before?.pop.kind, at: pop.kind, stood, scrolled, brief: briefly }}
            >
              <HintSurface free style={{ flexGrow: 1, flexShrink: 1, minHeight: 0 }}>
                <Shown key={keyOf(pop)} pop={pop} />
              </HintSurface>
            </FrameProvider>
          </KeptProvider>,
        )}
      </Modal.Content>
    </Modal>
  );
}
