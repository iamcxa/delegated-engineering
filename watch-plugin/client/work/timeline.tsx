import { Icon } from '@getpaseo/plugin/client/ui';
import { useCardStyle } from './waiting-section.tsx';
import { clock, daysBetween } from './model.ts';
import { useLive } from './live.ts';
import { Moment, Pulse } from './pulse.tsx';
import type { Entry } from './entries.tsx';
import { useState } from 'react';
import { View } from 'react-native';
import { Find } from './asked.tsx';
import { useEntries, type Kind, type Of } from './entries.tsx';
import { ScreenProvider, Press, Words, useScreen } from './parts.tsx';
import { AllLine, Empty } from './rows.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';
import type { Word } from './words.ts';

const few = 5;
const page = 20;
type Shown = Kind | 'all';
const kinds = ['all', 'question', 'output', 'talk', 'move'] as const;
const names: Record<Shown, Word> = {
  ...({
    all: 'lineEverything',
    question: 'lineQuestions',
    output: 'outputs',
    talk: 'tabTalks',
    move: 'lineMoves',
  } as const),
};
function Filter({
  counts,
  kind,
  choose,
}: {
  counts: Record<Shown, number | undefined>;
  kind: Shown;
  choose: (kind: Shown) => void;
}) {
  const { colors, phone, say, wide } = useScreen();
  const roomy = wide || phone;
  return (
    <View
      testID="work-line-kinds"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: roomy ? 4 : 0,
        marginLeft: roomy ? -8 : -6,
        marginBottom: 4,
      }}
    >
      {kinds.map(name => (
        <Press
          key={name}
          testID={`work-line-${name}`}
          pressed={kind === name}
          onPress={() => choose(name)}
          hover={colors.surface2}
          style={{
            ...({ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 8 } as const),
            ...{ height: phone ? 44 : 32, paddingHorizontal: roomy ? 8 : 6 },
            backgroundColor: kind === name ? colors.surface2 : undefined,
          }}
        >
          <Words as="note" bold={kind === name} tone={kind === name ? 'plain' : 'muted'}>
            {say(names[name])}
          </Words>
          {counts[name] !== undefined && (
            <Words as="small" tone="muted">
              {counts[name]}
            </Words>
          )}
        </Press>
      ))}
    </View>
  );
}

// Inside a pop-up it stands as he left it when he comes back.
function useStays<Value>(name: string, initial: Value) {
  const { popped } = useScreen();
  const here = useState(initial);
  const kept = useKept(name, initial);
  return popped ? kept : here;
}
// What happened in what the page shows, the newest first: what he was asked and answered, what was made, what he talked
// over, and each move of the steps. The first few, and more whenever he asks.
function filtered(entries: Entry[], counts: Record<Kind, number | undefined>, kind: Shown, count: number) {
  const known = Object.values(counts);
  const all = known.some(n => n === undefined) ? undefined : known.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const total = kind === 'all' ? all : counts[kind];
  const shown = entries.filter(e => kind === 'all' || e.kind === kind).slice(0, count);
  const rows = [...entries.filter(e => e.held && !shown.includes(e)), ...shown];
  return { all, total, rows, left: (total ?? shown.length) - shown.length, open: count > few };
}
function showFilter(kind: Shown, total: number | undefined, entries: Entry[]) {
  return kind !== 'all' || (total ?? entries.length) > 1;
}
function emptyLine(incomplete: boolean | undefined, unread: boolean, total: number | undefined, find: string) {
  if (incomplete || unread) return;
  return total === undefined ? 'reading' : find ? 'nothingFound' : 'lineNone';
}
export function TimelinePart(of: Of) {
  const { say, work, incomplete } = useScreen();
  const [kind, setKind] = useStays<Shown>('kind', 'all');
  const [count, setCount] = useStays('line', few);
  const [find, setFind] = useStays('find', '');
  const { entries, counts, unread, since } = useEntries(
    of,
    Math.max(page, count),
    kind === 'question' ? find : '',
    kind === 'talk' ? find : '',
  );
  const { all, total, rows, left, open } = filtered(entries, counts, kind, count);
  const more = say(entries.some(e => daysBetween(e.at, work.at) > 1) ? 'olderEntries' : 'moreEntries', { count: left });
  const empty = !rows.length && emptyLine(incomplete, unread, total, find);
  const show = () => setCount(open ? count + page : page);
  return (
    <Section
      testID="work-line"
      name={say('line')}
      folds={open ? { open, turn: on => setCount(on ? page : few), more } : undefined}
    >
      {showFilter(kind, all, entries) && (
        <Filter
          counts={{ ...counts, all }}
          kind={kind}
          choose={next => {
            setFind('');
            setKind(next);
            setCount(few);
          }}
        />
      )}
      {(kind === 'question' || kind === 'talk') && <Find talk={kind === 'talk'} value={find} onChange={setFind} />}
      {unread && (of.step || of.place.kind === 'work' || kind === 'talk') && (
        <Words as="small" tone="warning">
          {say('talksUnread')}
        </Words>
      )}
      <Rail rows={rows} goesOn={left > 0} />
      {empty && <Empty text={say(empty, { text: find })} />}
      {left > 0 && (
        <View>
          <RailLine last />
          <AllLine testID="work-line-more" text={more} onPress={show} />
        </View>
      )}
      {kind === 'talk' && (
        <Words as="small" tone="muted">
          {say('talksNoted')}
          {!left && since && say('talksSince', { date: clock(since).split(' ')[0] })}
        </Words>
      )}
    </Section>
  );
}
function RailLine({ last, above, dot }: { last?: boolean; above?: boolean; dot?: boolean }) {
  const { colors } = useScreen();
  const edge = last
    ? { top: 0, bottom: '50%' as const }
    : above
      ? { top: 0, height: dot ? 12 : 8 }
      : { top: dot ? 19 : 23, bottom: 0 };
  return (
    <View
      style={{
        position: 'absolute',
        left: 7,
        width: 2,
        backgroundColor: colors.foregroundMuted,
        opacity: 0.72,
        ...edge,
      }}
    />
  );
}
function EntryMark({ kind, current }: { kind: Kind; current: boolean }) {
  const { colors, popped } = useScreen();
  if (current) return <Pulse state="working" size={popped ? 14 : 12} />;
  if (kind === 'move')
    return <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.foregroundMuted }} />;
  const marks = { question: 'CircleHelp', output: 'Package', talk: 'MessageSquareText' } as const;
  return (
    <View style={{ opacity: 0.82 }}>
      <Icon name={marks[kind]} size={15} color={colors.foreground} />
    </View>
  );
}
function LatestBox() {
  const { colors } = useScreen();
  const style = useCardStyle();
  return (
    <View
      testID="work-latest"
      pointerEvents="none"
      style={{
        ...style,
        borderColor: colors.surface4 ?? style.borderColor,
        position: 'absolute',
        left: -6,
        right: -8,
        top: 0,
        bottom: 0,
      }}
    />
  );
}
function Rail({ rows, goesOn }: { rows: Entry[]; goesOn: boolean }) {
  const screen = useScreen();

  const [width, setWidth] = useState(0);
  const latest = rows.length > 1 ? rows.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a)) : undefined;
  const live = useLive();
  const current = rows.find(e => e.step && live(e.step));
  return (
    <>
      {rows.map((entry, i) => {
        const item = entry.row();
        const dot = entry.kind === 'move' && entry !== current;
        return (
          <View
            key={item && typeof item === 'object' && 'key' in item ? item.key : entry.at}
            style={{ paddingLeft: 22 }}
          >
            {entry === latest && <LatestBox />}
            {i > 0 && <RailLine above dot={dot} />}
            {(goesOn || i < rows.length - 1) && <RailLine dot={dot} />}
            <View
              style={{
                position: 'absolute',
                top: 8,
                left: 0,
                width: 16,
                height: 16,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <EntryMark kind={entry.kind} current={entry === current} />
            </View>
            <ScreenProvider
              value={{ ...screen, timeline: true, latestInset: entry === latest ? width + 12 : undefined }}
            >
              {item}
            </ScreenProvider>
            <View
              style={{ position: 'absolute', top: 8, right: 0 }}
              key={entry === latest ? 'latest' : 'time'}
              onLayout={entry === latest ? e => setWidth(e.nativeEvent.layout.width) : undefined}
            >
              <Moment at={entry.at} latest={entry === latest} />
            </View>
          </View>
        );
      })}
    </>
  );
}
