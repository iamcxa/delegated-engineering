import { Icon } from '@getpaseo/plugin/client/ui';
import { ScreenProvider } from './parts.tsx';
import { whenOf, clock, daysBetween } from './model.ts';
import { useLive } from './live.ts';
import { useHint } from './hints.tsx';
import type { Entry } from './entries.tsx';
import { useState } from 'react';
import { View } from 'react-native';
import { Find } from './asked.tsx';
import { useEntries, type Kind, type Of } from './entries.tsx';
import { Press, Words, useScreen } from './parts.tsx';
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
  const roomy = wide && !phone;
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
export function TimelinePart(of: Of) {
  const { say, work } = useScreen();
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
  const show = () => setCount(open ? count + page : page);
  return (
    <Section
      testID="work-line"
      name={say('line')}
      folds={open ? { open, turn: on => setCount(on ? page : few), more } : undefined}
    >
      <Filter
        counts={{ ...counts, all }}
        kind={kind}
        choose={next => {
          setFind('');
          setKind(next);
          setCount(few);
        }}
      />
      {(kind === 'question' || kind === 'talk') && <Find talk={kind === 'talk'} value={find} onChange={setFind} />}
      {unread && (of.step || of.place.kind === 'work' || kind === 'talk') && (
        <Words as="small" tone="warning">
          {say('talksUnread')}
        </Words>
      )}
      <Rail rows={rows} />
      {!rows.length && (
        <Empty text={say(total === undefined ? 'reading' : find ? 'nothingFound' : 'lineNone', { text: find })} />
      )}
      {left > 0 && <AllLine testID="work-line-more" to="down" text={more} onPress={show} />}
      {kind === 'talk' && (
        <Words as="small" tone="muted">
          {say('talksNoted')}
          {!left && since && say('talksSince', { date: clock(since).split(' ')[0] })}
        </Words>
      )}
    </Section>
  );
}
const marks = { question: 'CircleHelp', output: 'Package', talk: 'MessageSquareText', move: 'Circle' } as const;
function Time({ at }: { at: string }) {
  const { work, say } = useScreen();
  const { ref, onHoverIn, onHoverOut } = useHint({ word: clock(at), side: 'left' });
  return (
    <View
      ref={ref}
      {...{ onMouseEnter: onHoverIn, onMouseLeave: onHoverOut }}
      style={{ position: 'absolute', top: 8, right: 0, pointerEvents: 'auto' }}
    >
      <Words as="small" tone="muted">
        {whenOf(at, work.at, say)}
      </Words>
    </View>
  );
}
function Rail({ rows }: { rows: Entry[] }) {
  const screen = useScreen();
  const { colors, wide } = screen;
  const live = useLive();
  const current = rows.find(e => e.step && live(e.step));
  return (
    <ScreenProvider value={{ ...screen, timeline: true }}>
      {rows.map((entry, i) => {
        const item = entry.row();
        return (
          <View
            key={item && typeof item === 'object' && 'key' in item ? item.key : entry.at}
            style={{ paddingLeft: 22, paddingRight: wide ? 86 : 62 }}
          >
            {i > 0 && (
              <View
                style={{
                  position: 'absolute',
                  left: 7,
                  top: 0,
                  height: 11,
                  width: 2,
                  backgroundColor: colors.foregroundMuted,
                  opacity: 0.72,
                }}
              />
            )}
            {i < rows.length - 1 && (
              <View
                style={{
                  position: 'absolute',
                  left: 7,
                  top: 26,
                  bottom: 0,
                  width: 2,
                  backgroundColor: colors.foregroundMuted,
                  opacity: 0.72,
                }}
              />
            )}
            <View style={{ position: 'absolute', top: 10, left: 0 }}>
              <Icon
                name={entry === current ? 'CircleDot' : marks[entry.kind]}
                size={16}
                color={entry === current ? colors.statusSuccess : colors.foregroundMuted}
              />
            </View>
            {item}
            <Time at={entry.at} />
          </View>
        );
      })}
    </ScreenProvider>
  );
}
