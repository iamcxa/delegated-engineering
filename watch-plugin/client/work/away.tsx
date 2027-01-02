import { ActionBox, LaterBox } from './later.tsx';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { skippedLines } from './notices.ts';
import { nameOfThing, pieceOf, type Last, type Thing } from '../../shared/away.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton, icons } from './acts.tsx';
import { PracticeRow } from './practices.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { OverFrame, PopView, useGoOnTo } from './frame.tsx';
import { calledOf, clock, dayTime } from './model.ts';
import { Press, Words, useScreen, type Pop, type Said } from './parts.tsx';
import { Empty, Numeral, Row, Small } from './rows.tsx';
import { Section } from './section.tsx';
import { useTaking } from './taking.tsx';
import type { Word } from './words.ts';

// What he can name it by: the number, with the word for a piece of work.
function useNamed() {
  const { say } = useScreen();
  return ({ kind, number }: Pick<Last, 'kind' | 'number'>) => {
    if (kind !== 'piece') return number ?? say('talkHead');
    return number ? `${say('piece')} ${number}` : say('piece');
  };
}
// Its page. A question or a talk that the records dropped is told as it stood in the list.
function popOf(last: Last, questions: Question[], name: string): Pop | undefined {
  const { kind, key, asked, agent, title, number, at, talk: noted } = last;
  if (kind === 'piece') return { kind: 'work', id: key };
  if (kind === 'question') {
    const question = questions.find(row => row.key === key && row.asked === asked);
    return question && { kind: 'question', question };
  }
  const talk: Said = {
    ...{ kind: 'talk', id: number ?? undefined, key, agent: agent ?? '', name, closed: false },
    ...{ said: title, answer: noted?.answer ?? null, at: noted?.asked ?? at },
  };
  if (noted?.where) {
    talk.where = noted.where;
    talk.pieceTitle = noted.about ?? undefined;
    talk.state = 'failed';
  }
  return { kind: 'talk', talk };
}

export const nameOfAway = (last: Thing) => `away ${nameOfThing(last)}`;
// The row of something while he can take back that he took it away, or that he put it back. `out`: which of the two takes it
// out of the list it stands in.
export function AwayCount({ last, id, out }: { last: Last; id?: string; out?: Last['act'] }) {
  const { open, popped, say, work } = useScreen();
  const { leftOf, takeBack } = useTaking();
  const named = useNamed();
  const pop = popOf(last, work.boards.questions, calledOf(work, last.agent, say) ?? say('anAgent'));
  return (
    <Counting
      testID="work-count-away"
      name={nameOfAway(last)}
      counts={{ left: leftOf(last.due) }}
      back={{ word: say('takeBackOne', { id: named(last) }), press: () => takeBack(last.id) }}
      leaves={last.act === out}
      line={soon => (
        <NumberedLine
          id={id ?? named(last)}
          title={last.title}
          lines={popped ? undefined : 3}
          onPress={() => pop && open(pop)}
        >
          <Small bits={[soon, say(last.act === 'away' ? 'tookAway' : 'putBack')]} />
        </NumberedLine>
      )}
    />
  );
}

const after: Record<Last['kind'], Word> = { piece: 'backPiece', question: 'backQuestion', talk: 'backTalk' };

type Extra = { menu: boolean; list: ReactNode; question?: Question; wake?: () => void };

// What stands in the bar of a page, and the box over its foot: 更多, then 拿掉, then what that means, before anything
// happens. `first`: what is different for this thing.
export function useAwayTool(thing: Thing, { number, first }: { number: string | null; first: string }, extra?: Extra) {
  const { of, take } = useTaking();
  const named = useNamed()({ kind: thing.kind, number });
  return useRemoval(named, first, after[thing.kind], of(thing)?.state === 'held', () => take(thing), extra);
}

export function useRemoval(
  named: string,
  first: string,
  back: Word,
  hidden: boolean,
  remove: () => void,
  extra?: Extra,
) {
  const { say, colors } = useScreen();
  const goOnTo = useGoOnTo();
  const [stage, setStage] = useState<'menu' | 'box' | 'later'>();
  const trigger = useRef<View>(null);
  const close = () => setStage(undefined);
  if (hidden) return { tool: null, box: null };
  const spaced = (word: Word) => say(word, { name: /^[A-Z]/.test(named) ? ` ${named}` : named });
  const word = say(extra?.wake ? 'askNow' : 'askLater');
  const Later = extra?.menu ? MenuRow : IconButton;
  const actions = extra && (
    <>
      {extra.question && (
        <Later
          act={extra.wake ? 'wake' : 'later'}
          look="small"
          testID="work-later"
          word={word}
          short={word}
          onPress={() => {
            setStage(extra.wake || stage === 'later' ? undefined : 'later');
            extra.wake?.();
          }}
        />
      )}
      {extra.list}
    </>
  );
  const tool = (
    <>
      {!extra?.menu && actions}
      <View ref={trigger} collapsable={false} testID="work-more-anchor" {...(stage === 'menu' && nativeEscape(close))}>
        <IconButton
          act="more"
          look="small"
          testID="work-more-acts"
          style={stage === 'menu' ? { backgroundColor: colors.surface2 } : undefined}
          word={say('moreActs')}
          short={say('moreActs')}
          onPress={() => setStage(stage === 'menu' ? undefined : 'menu')}
        />
      </View>
      {stage === 'menu' && (
        <OverFrame>
          <OverlayMenu trigger={trigger} close={close}>
            {extra?.menu && actions}
            <MenuRow act="drop" testID="work-take-away" word={say('takeAwayAsk')} onPress={() => setStage('box')} />
          </OverlayMenu>
        </OverFrame>
      )}
    </>
  );
  if (stage === 'later' && extra?.question && !extra.wake)
    return { tool, box: <LaterBox question={extra.question} cancel={() => setStage(undefined)} /> };
  const box = stage === 'box' && (
    <ActionBox testID="work-away-box" label={spaced('takeAway')}>
      <Words bold>{spaced('takeAwayHead')}</Words>
      <Words as="note" tone="soft">
        {first}
      </Words>
      <Words as="note" tone="soft">
        {say('awayThen', { back: say(back) })}
      </Words>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
        <IconButton
          act="keep"
          look="row"
          testID="work-away-keep"
          word={spaced('keepIt')}
          short={spaced('keepIt')}
          first
          onPress={() => setStage(undefined)}
        />
        <IconButton
          act="drop"
          look="row"
          testID="work-away-yes"
          word={spaced('takeAway')}
          short={spaced('takeAway')}
          onPress={() => {
            setStage(undefined);
            remove();
            goOnTo(null, true);
          }}
        />
      </View>
    </ActionBox>
  );
  return { tool, box };
}

function PutBack({ thing, named, end }: { thing: Thing; named: string; end?: boolean }) {
  const { say } = useScreen();
  const { pressedOf, putBack } = useTaking();
  return (
    <IconButton
      act="putBack"
      look={end ? 'small' : 'plain'}
      side={end ? 'left' : undefined}
      testID="work-put-back"
      word={say('putBackOne', { name: named })}
      short={say('putBackShort')}
      off={!!pressedOf(thing)}
      onPress={() => putBack(thing)}
    />
  );
}

// What stands in the place of what he could do with it, on the page of something that is away.
export function useAwayFoot(thing: Thing): { act: ReactNode; when: string } | undefined {
  const { say, work } = useScreen();
  const { isGone, of } = useTaking();
  const named = useNamed();
  const last = of(thing);
  if (!last || !isGone(thing)) return undefined;
  const when = dayTime(last.at, work.at, say);
  if (last.state === 'held') return { act: null, when };
  return { act: <PutBack thing={thing} named={named(last)} />, when };
}

// The questions he put back that no record holds any more: their agent was told to ask again and has asked nothing
// since, or nobody was there to be told. They stay in sight until something comes.
function useAwaited(): Last[] {
  const { work } = useScreen();
  const { back } = useTaking();
  const { questions } = work.boards;
  return back.filter(({ kind, key, asked, agent, at, note }) => {
    if (
      kind !== 'question' ||
      note === 'answered' ||
      questions.some(row => row.key === key && row.asked === asked && row.waits)
    )
      return false;
    return !questions.some(row => row.by === agent && Date.parse(row.asked) > Date.parse(at));
  });
}
// Nobody knows whether the agent got what he pressed.
function useUnsure() {
  const { say } = useScreen();
  return ({ state }: Last) => state === 'unsure' && { text: say('unsureRow'), tone: 'danger' as const };
}
function AwaitedRow({ last }: { last: Last }) {
  const { say, work } = useScreen();
  const named = useNamed()(last);
  const gone = last.state === 'gone';
  const unsure = useUnsure()(last);
  return (
    <Row
      testID="work-awaited-row"
      lead={<Numeral id={named} broad />}
      title={last.title}
      bits={[
        gone ? { text: say('askAgainGone'), tone: 'danger' } : unsure || say('askAgain'),
        calledOf(work, last.agent, say),
        dayTime(last.at, work.at, say),
      ]}
    />
  );
}

function AwayRow({ last }: { last: Last }) {
  const { say, work } = useScreen();
  const named = useNamed()(last);
  const { lostOf } = useTaking();
  const unsure = useUnsure()(last);
  const with_ = work.boards.questions.filter(
    row => row.waits && last.kind === 'piece' && pieceOf(work, row.board, row.ticket) === last.key,
  ).length;
  if (last.state === 'held') return <AwayCount last={last} id={named} out="back" />;
  return (
    <Row
      testID="work-away-row"
      lead={<Numeral id={named} broad />}
      title={last.title}
      bits={[
        (lostOf(last) || last.state === 'failed') && { text: say('askMeLost'), tone: 'danger' },
        say('tookAway'),
        calledOf(work, last.agent, say),
        dayTime(last.at, work.at, say),
        with_ > 0 && say('withQuestions', { count: with_ }),
        last.state === 'gone' && say('nobodyTold'),
        last.note === 'unheld' && say('nobodyStopped'),
        unsure,
      ]}
      act={<PutBack end thing={last} named={named} />}
      pop={popOf(last, work.boards.questions, calledOf(work, last.agent, say) ?? say('anAgent'))}
    />
  );
}
// Everything he took away, whoever's it was: the only way back.
function awayEmpty(failed?: boolean, loading?: boolean) {
  return failed ? 'partialRead' : loading ? 'reading' : 'awayNone';
}
export function AwayView() {
  const { say, practices } = useScreen();
  const removed = practices?.removed ?? [];
  const { away, failed, loading } = useTaking();
  const awaited = useAwaited();
  const heads = { piece: 'piece', question: 'lineQuestion', talk: 'talkHead' } as const;
  const here = (['piece', 'question', 'talk'] as const).filter(kind => away.some(row => row.kind === kind));
  const lines = [
    ...away.map(last => ({ at: Date.parse(last.at), item: <AwayRow key={nameOfThing(last)} last={last} /> })),
    ...awaited.map(last => ({ at: Date.parse(last.at), item: <AwaitedRow key={nameOfThing(last)} last={last} /> })),
    ...removed.map(row => ({
      at: row.removedAt ? Date.parse(row.removedAt) : -Infinity,
      item: <PracticeRow removed key={row.id} row={row} />,
    })),
  ].sort((a, b) => b.at - a.at);
  return (
    <PopView title={lines.length ? `${say('awayList')} ${lines.length}` : say('awayList')} bits={[]}>
      {lines.map(line => line.item)}
      {!lines.length && <Empty text={say(awayEmpty(failed || practices?.failed, loading || practices?.loading))} />}
      {(here.length > 0 || removed.length > 0) && (
        <Section name={say('afterBack')}>
          {removed.length > 0 && (
            <Words as="note" tone="soft">
              {say('afterBackOf', { kind: say('tabPractices'), what: say('backPractice') })}
            </Words>
          )}
          {here.map(kind => (
            <Words key={kind} as="note" tone="soft">
              {say('afterBackOf', { kind: say(heads[kind]), what: say(after[kind]) })}
            </Words>
          ))}
        </Section>
      )}
    </PopView>
  );
}

type WithTrigger = { trigger?: RefObject<View | null> };
function nativeEscape(close: () => void) {
  if (Platform.OS === 'web') return {};
  return {
    onAccessibilityEscape: close,
    onKeyDown: (event: { nativeEvent: { key: string }; stopPropagation: () => void }) => {
      if (event.nativeEvent.key !== 'Escape') return;
      event.stopPropagation();
      close();
    },
  };
}
function Menu({
  children,
  style,
  dismiss,
  trigger,
}: WithTrigger & { children: ReactNode; style: ViewStyle; dismiss: () => void }) {
  const { colors } = useScreen();
  const menu = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dismiss();
      const anchor = trigger?.current as unknown as HTMLElement | null;
      anchor?.querySelector<HTMLElement>('[role="button"]')?.focus({ preventScroll: true });
    };
    const outside = (e: MouseEvent) => {
      const path: unknown[] = e.composedPath();
      if (!path.includes(menu.current) && !path.includes(trigger?.current)) dismiss();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('click', outside, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('click', outside, true);
    };
  }, [dismiss, trigger]);
  return (
    <View
      ref={menu}
      testID="work-header-menu"
      {...nativeEscape(dismiss)}
      role="menu"
      style={{
        ...{ position: 'absolute', marginTop: 4, borderRadius: 9 },
        ...{ backgroundColor: colors.surface2, boxShadow: '0 4px 14px rgba(0,0,0,0.35)' },
        borderColor: colors.surface4 ?? colors.border,
        borderWidth: 1,
        ...style,
      }}
    >
      {children}
    </View>
  );
}

type Edges = { top: number; right: number };
export function OverlayMenu({
  close,
  children,
  style,
  trigger,
  ...edges
}: WithTrigger &
  (Edges | { top?: never; right?: never }) & {
    close: () => void;
    children: ReactNode;
    style?: ViewStyle;
  }) {
  const outside = useRef<View>(null);
  const [anchor, setAnchor] = useState<Edges>();
  const measure = () => {
    outside.current?.measureInWindow((left, start, width) => {
      trigger?.current?.measureInWindow((x, y, w, h) => setAnchor({ top: y + h - start, right: left + width - x - w }));
    });
  };
  const at = edges.top === undefined ? anchor : edges;
  return (
    <>
      <Pressable
        ref={outside}
        onLayout={edges.top === undefined ? measure : undefined}
        testID="work-menu-outside"
        accessible={false}
        onPress={close}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 3 }}
      />
      {at && (
        <Menu trigger={trigger} dismiss={close} style={{ ...at, width: 216, zIndex: 4, padding: 4, ...style }}>
          {children}
        </Menu>
      )}
    </>
  );
}

export function MenuRow({
  act,
  testID,
  word,
  onPress,
  count,
}: {
  act: keyof typeof icons;
  testID: string;
  word: string;
  onPress: () => void;
  count?: number;
}) {
  const { colors, phone, say } = useScreen();
  return (
    <Press
      testID={testID}
      label={count === undefined ? word : say('awayCount', { count })}
      onPress={onPress}
      hover={colors.surface1}
      style={{
        width: '100%',
        height: phone ? 44 : 36,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: 8,
        paddingHorizontal: 10,
        borderRadius: 6,
      }}
    >
      <Icon name={icons[act]} size={16} color={colors.foreground} />
      <Words as="note" style={{ flex: 1 }}>
        {word}
      </Words>
      {count !== undefined && (
        <Words as="note" tone="muted">
          {count}
        </Words>
      )}
    </Press>
  );
}

export function HeaderMenu({
  top,
  right,
  close,
  trigger,
}: WithTrigger & { top: number; right: number; close: () => void }) {
  const { open, say, practices, work, colors } = useScreen();
  const count = useTaking().away.length + useAwaited().length + (practices?.removed.length ?? 0);
  return (
    <OverlayMenu trigger={trigger} top={top} right={right} close={close}>
      {count > 0 && (
        <>
          <MenuRow
            act="away"
            testID="work-away"
            word={say('awayList')}
            count={count}
            onPress={() => {
              close();
              open({ kind: 'away' });
            }}
          />
          <View
            style={{
              height: 1,
              backgroundColor: colors.surface4 ?? colors.border,
              marginHorizontal: 6,
              marginVertical: 4,
            }}
          />
        </>
      )}
      <View style={{ paddingHorizontal: 10, paddingVertical: 6, gap: 4 }}>
        <Words testID="work-read-at" as="small" tone="muted">
          {say('readAt', { time: clock(work.at) })}
        </Words>
        {skippedLines(work, say).map(line => (
          <Words key={line} as="small" tone="muted">
            {line}
          </Words>
        ))}
      </View>
    </OverlayMenu>
  );
}
