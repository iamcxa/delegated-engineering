import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Modal } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import type { Prior } from '../../shared/answer.ts';
import { ChangePage, useRefusedChange } from './waiting.tsx';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { AnsweringCarrier, useAnswering, useReach } from './answering.tsx';
import { MapView, OffView } from './everyone.tsx';
import { FilesCarrier, FileView, useFiles } from './files.tsx';
import { FollowingCarrier, useFollowing } from './following.tsx';
import { KeyboardRoom, useKeyboardRoom } from './keyboard.ts';
import { FrameProvider, PopView, ToolRoom } from './frame.tsx';
import { historyStatus } from './notices.ts';
import { HintSurface } from './hints.tsx';
import { ActivityView } from './lists.tsx';
import { askedName, everyUnit, nameOf, placed, stepAt, type Found } from './model.ts';
import { NeedingCarrier, useNeeding } from './needing.tsx';
import { PracticesList, PracticeView } from './practices.tsx';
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

import { AsksView, LaterView, RoundCarrier, useRound } from './waiting-list.tsx';
import { WaitingView } from './waiting.tsx';
import { asItIs, turnIn } from './whose.ts';
import type { Word } from './words.ts';
import { WorkConversation } from './work-conversation.tsx';
import { pieceNumber } from './model.ts';
import { WorkView } from './work-view.tsx';

// The records as they are now, for what a pop-up names.
function useFound() {
  const screen = useScreen();
  const { work, say } = screen;
  const round = useRound();
  const reachOf = useReach();
  return {
    unit: (id: string) => everyUnit(work).find(unit => unit.id === id),
    outcome: (id: string) => {
      const status = historyStatus(screen);
      return status ? say(status) : placed(work.outcomes).find(row => row.outcome.id === id);
    },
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
type Names = { work?: boolean; head: string; name: string; id?: string; list?: boolean };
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
  const stepNames = ({ step, at }: Found): Names => {
    if (!('steps' in at.row)) return { ...numbered('piece', step.id), name: nameOf(step) };
    return {
      head: say('stepNumber', { n: at.row.steps.indexOf(step) + 1, all: at.row.steps.length }),
      name: nameOf(step),
      id: `${say('step')} ${at.row.steps.indexOf(step) + 1}`,
    };
  };
  const outcomeNames = ({ number, outcome }: ReturnType<typeof placed>[number]): Names => ({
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
        const id = pieceNumber(unit.row, unit.record);
        return { ...numbered('piece', id), name: nameOf(unit.row), work: true };
      }
      case 'outcome': {
        const entry = found.outcome(pop.id);
        if (typeof entry === 'string') return { head: say('outcome'), name: say('outcome') };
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
  later: 'putOffList',
  practices: 'tabPractices',
  away: 'awayList',
  map: 'map',
  off: 'off',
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
  useRefusedChange(row, prior, change);
  const { given, paused } = useReach()(row);
  useSeen(row);
  const taken = useIsTaken()(row);
  if (taken && row.waits) return <TakenView question={row} />;
  if (paused && !row.waits) return <AskedView question={row} turn={turn} among={among} />;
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
      return unit && <WorkView whole={unit} write={pop.write} />;
    }
    case 'outcome': {
      const entry = found.outcome(pop.id);
      if (typeof entry === 'string') return <PopView title={entry} />;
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
  later: LaterView,
  practices: PracticesList,
  away: AwayView,
  map: MapView,
  off: OffView,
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
    <ScreenProvider value={{ ...screen, wide: screen.width === undefined || screen.wide, popped: true }}>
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
  return (to?: Names) => {
    if (!to || to.list) return say('backToList');
    const name = to.work && to.id ? `${say('piece')} ${to.id}` : brief(to, 10);
    return say(/^[\u3400-\u9fff]/.test(name) ? 'backChinese' : 'backTo', { name });
  };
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
    <View testID="work-aside" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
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
  const { phone, chinese, width } = useScreen();
  const word = useBackWord()(to);
  return (
    <IconButton
      act="back"
      testID="work-back"
      alone={!!to?.list && width !== undefined && width < (chinese ? 320 : 370)}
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
  const { open, width } = useScreen();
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
  const body = (
    <>
      {carried(
        <KeptProvider value={{ kept: entry.kept, keep }}>
          <FrameProvider
            value={{
              turnTo,
              goOn: pop.kind === 'question' && pop.fromWaiting ? (_, left) => goOn(null, left) : goOn,
              on: before?.pop.kind,
              previous: before?.pop,
              at: pop.kind,
              stood,
              scrolled,
              brief: briefly,
            }}
          >
            <HintSurface free style={{ flexGrow: 1, flexShrink: 1, minHeight: 0 }}>
              <Shown key={keyOf(pop)} pop={pop} />
            </HintSurface>
          </FrameProvider>
        </KeptProvider>,
      )}
    </>
  );
  if (width !== undefined)
    return (
      <Sheet
        tools={
          pop.kind === 'question' ? 'question' : ['work', 'practice', 'talk'].includes(pop.kind) ? 'menu' : undefined
        }
        key={entry.id}
        title={names.head}
        back={arrow}
        close={shut}
      >
        {body}
      </Sheet>
    );
  return (
    <Modal title={names.head} icon={arrow} open onOpenChange={next => next || shut()}>
      <Modal.Content key={entry.id} scrollable={false} contentContainerStyle={flush}>
        {body}
      </Modal.Content>
    </Modal>
  );
}
export function sheetKeys(e: React.KeyboardEvent<HTMLElement>, close: () => void) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    e.preventDefault();
    close();
    return;
  }
  if (e.key !== 'Tab') return;
  const targets = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[tabindex="0"],textarea,input,button'),
  ).filter(el => el.offsetHeight && el.tabIndex >= 0 && !el.hasAttribute('disabled'));
  const first = targets[0],
    last = targets.at(-1);
  if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
    e.preventDefault();
    (e.shiftKey ? last : first)?.focus();
  }
}
function useSheetFocus(panel: RefObject<View | null>) {
  const browser = Platform.OS === 'web' && typeof document !== 'undefined' && typeof HTMLElement !== 'undefined';
  useEffect(() => {
    const sheet = panel.current;
    if (!browser || !(sheet instanceof HTMLElement)) return;
    const before = document.activeElement;
    if (!sheet.contains(before)) sheet.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [browser, panel]);
  return browser;
}
function Sheet({
  tools,
  title,
  back,
  children,
  close,
}: {
  tools?: 'menu' | 'question';
  title: string;
  back: ReactNode;
  children: ReactNode;
  close: () => void;
}) {
  const { colors, say, wide, phone } = useScreen();
  const panel = useRef<View>(null);
  const { room, space, container } = useKeyboardRoom(true);
  const pad = phone ? 0 : wide ? 12 : 6;
  const limit = space && Math.max(0, space.left - 2 * pad) * 0.96;
  const [head, setHead] = useState(0);
  const [available, setAvailable] = useState(Infinity);
  const footLimit = limit === undefined ? undefined : Math.max(0, limit - head);
  const browser = useSheetFocus(panel);
  return (
    <View
      {...container}
      testID="work-sheet-room"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 20,
        padding: pad,
        justifyContent: 'flex-end',
      }}
    >
      <Pressable
        accessible={false}
        tabIndex={-1}
        onPress={close}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0008' }}
      />
      <View
        testID="work-sheet"
        ref={panel}
        tabIndex={-1}
        role="dialog"
        accessibilityLabel={title}
        accessibilityViewIsModal
        {...(browser && { onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => sheetKeys(e, close) })}
        style={{
          maxHeight: limit ?? '96%',
          ...(space && { marginBottom: space.overlap }),
          flexShrink: 1,
          minHeight: 0,
          backgroundColor: colors.surface0,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 14,
          outlineWidth: 0,
          boxShadow: '0 8px 28px #0004',
        }}
      >
        {phone && (
          <View
            style={{
              width: 40,
              height: 4,
              marginTop: 7,
              borderRadius: 2,
              alignSelf: 'center',
              backgroundColor: colors.foregroundMuted,
            }}
          />
        )}
        <View
          onLayout={room ? ({ nativeEvent: { layout } }) => setHead(layout.y + layout.height + 1) : undefined}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingLeft: 24,
            paddingRight: 8,
            minHeight: phone ? 60 : 52,
            borderBottomWidth: 1,
            borderColor: colors.border,
          }}
        >
          {back}
          <Words bold lines={1} style={{ flexShrink: 1, minWidth: 0 }}>
            {title}
          </Words>
          <View
            style={{ flexGrow: 1, minWidth: tools ? 78 : 0 }}
            onLayout={tools === 'question' ? e => setAvailable(e.nativeEvent.layout.width - 8) : undefined}
          />
          <IconButton
            testID="work-close"
            act="close"
            alone
            look="small"
            word={say('close')}
            short={say('close')}
            onPress={close}
          />
        </View>
        <ToolRoom.Provider value={available}>
          <KeyboardRoom.Provider value={{ room, footLimit }}>{children}</KeyboardRoom.Provider>
        </ToolRoom.Provider>
      </View>
    </View>
  );
}
