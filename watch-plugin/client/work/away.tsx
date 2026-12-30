import { ActionBox, LaterBox } from './later.tsx';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { nameOfThing, pieceOf, type Last, type Thing } from '../../shared/away.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { PracticeRow } from './practices.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { PopView, useGoOnTo } from './frame.tsx';
import { calledOf, dayTime } from './model.ts';
import { Words, useScreen, type Pop, type Said } from './parts.tsx';
import { Empty, Row, Small } from './rows.tsx';
import { Section } from './section.tsx';
import { useTaking } from './taking.tsx';
import type { Word } from './words.ts';

// What he can name it by: the number, with the word for a piece of work, or that it is a whole one.
function useNamed() {
  const { say } = useScreen();
  return ({ kind, number }: Pick<Last, 'kind' | 'number'>) => {
    if (kind !== 'piece') return number ?? say('talkHead');
    return number ? `${say('piece')} ${number}` : say('whole');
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
  const { colors, say } = useScreen();
  const goOnTo = useGoOnTo();
  const [stage, setStage] = useState<'menu' | 'box' | 'later'>();
  if (hidden) return { tool: null, box: null };
  const spaced = (word: Word) => say(word, { name: /^[A-Z]/.test(named) ? ` ${named}` : named });
  const word = say(extra?.wake ? 'askNow' : 'askLater');
  const actions = extra && (
    <>
      {extra.question && (
        <IconButton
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
      <View style={{ zIndex: 3 }}>
        <IconButton
          act="more"
          look="small"
          testID="work-more-acts"
          word={say('moreActs')}
          short={say('moreActs')}
          onPress={() => setStage(stage === 'menu' ? undefined : 'menu')}
        />
        {stage === 'menu' && (
          <View
            role="menu"
            style={{
              ...{ position: 'absolute', top: '100%', right: 0, marginTop: 4, borderRadius: 9 },
              ...{ backgroundColor: colors.surface2, boxShadow: '0 4px 14px rgba(0,0,0,0.35)' },
            }}
          >
            {extra?.menu && actions}
            <IconButton
              act="drop"
              look="small"
              testID="work-take-away"
              word={say('takeAwayAsk')}
              short={say('takeAwayAsk')}
              onPress={() => setStage('box')}
            />
          </View>
        )}
      </View>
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

export function PutBack({ thing, named, end }: { thing: Thing; named: string; end?: boolean }) {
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
      id={named}
      broad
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
      id={named}
      broad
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

// The way to that list, over the tabs, while something lies in it.
export function AwayButton() {
  const { open, say, practices } = useScreen();
  const count = useTaking().away.length + useAwaited().length + (practices?.removed.length ?? 0);
  if (!count) return null;
  const word = say('awayCount', { count });
  return (
    <IconButton
      act="away"
      look="small"
      testID="work-away"
      word={word}
      short={word}
      onPress={() => open({ kind: 'away' })}
    />
  );
}
