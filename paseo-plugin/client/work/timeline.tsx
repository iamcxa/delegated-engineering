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
export function TimelinePart(of: Of) {
  const { say } = useScreen();
  const [kind, setKind] = useStays<Shown>('kind', 'all');
  const [count, setCount] = useStays('line', few);
  const [find, setFind] = useStays('find', '');
  const { entries, counts, unread } = useEntries(of, Math.max(page, count), kind === 'question' ? find : '');
  const known = Object.values(counts);
  const all = known.some(one => one === undefined)
    ? undefined
    : known.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  const total = kind === 'all' ? all : counts[kind];
  const shown = entries.filter(entry => kind === 'all' || entry.kind === kind).slice(0, count);
  const rows = [...entries.filter(e => e.held && !shown.includes(e)), ...shown];
  const left = (total ?? shown.length) - shown.length;
  const open = count > few;
  const more = say('moreEntries', { count: left });
  const show = () => setCount(open ? count + page : page);
  return (
    <Section
      testID="work-line"
      name={say('line')}
      count={total}
      folds={open || left > 0 ? { open, turn: on => setCount(on ? page : few), more } : undefined}
    >
      <Filter
        counts={{ ...counts, all }}
        kind={kind}
        choose={next => {
          setKind(next);
          setCount(few);
        }}
      />
      {kind === 'question' && (open || find !== '') && <Find value={find} onChange={setFind} />}
      {unread && (
        <Words as="small" tone="warning">
          {say('talksUnread')}
        </Words>
      )}
      {rows.map(entry => entry.row())}
      {!rows.length && <Empty text={say(total === undefined ? 'reading' : find ? 'foundNone' : 'lineNone')} />}
      {open && left > 0 && <AllLine testID="work-line-more" to="down" text={more} onPress={show} />}
    </Section>
  );
}
