import { View } from 'react-native';
import { PopView } from './frame.tsx';
import { historyStatus } from './notices.ts';
import { SeeMap } from './map.tsx';
import {
  byState,
  cardsOff,
  clock,
  daysBetween,
  finished,
  lastOf,
  markWord,
  nameOf,
  placed,
  unitWord,
  unitsOff,
  type Unit,
} from './model.ts';
import { outcomeAsPop, usePieceState } from './outcome.tsx';
import { Arrow, Mark, Press, Words, useScreen } from './parts.tsx';
import { Group, Row } from './rows.tsx';

const loose = (work: ReturnType<typeof useScreen>['work']) => {
  const { active, queued, left } = unitsOff(work);
  return { active, queued, left, cards: cardsOff(work) };
};
const countOf = (off: ReturnType<typeof loose>) => Object.values(off).reduce((sum, rows) => sum + rows.length, 0);

// The whole map in one line; the squares and the list stand in its pop-up.
export function MapLine() {
  const { colors, open, say, wide, work } = useScreen();
  const { outcomes } = work;
  const off = countOf(loose(work));
  if (!outcomes.length && !off) return null;
  const done = outcomes.filter(({ state }) => state === 'done').length;
  return (
    <Press
      testID="work-everyone"
      onPress={() => open(outcomes.length ? { kind: 'map' } : { kind: 'off' })}
      hover={colors.surface2}
      style={{
        flexDirection: 'row',
        alignItems: wide ? 'center' : 'flex-start',
        gap: 10,
        marginHorizontal: -8,
        paddingHorizontal: 8,
        paddingVertical: 8,
        borderRadius: 9,
      }}
    >
      <Words style={{ flex: 1 }}>
        {outcomes.length ? say('mapLine', { all: outcomes.length, done }) : say('offCount', { count: off })}
      </Words>
      <Arrow to="right" />
    </Press>
  );
}

// One square for one outcome, with the number, the mark and the order of the list below.
function Squares() {
  const { open, say, work } = useScreen();
  return (
    <View style={{ flexDirection: 'row', gap: 3, marginBottom: 8 }}>
      {placed(work.outcomes).map(({ outcome, number }) => (
        <Press
          key={outcome.id}
          testID={`work-square-${number}`}
          label={say('square', { number, name: nameOf(outcome), state: say(markWord[outcome.state]) })}
          onPress={() => open(outcomeAsPop(outcome))}
          hover="transparent"
          style={{ flex: 1, minWidth: 0 }}
        >
          <Mark state={outcome.state} number={number} style={{ width: '100%', height: 24 }} />
        </Press>
      ))}
    </View>
  );
}

function Legend() {
  const { say, work } = useScreen();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
      {byState(work.outcomes).map(({ state, rows }) => (
        <View key={state} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Mark state={state} />
          <Words as="note" tone="soft">
            {say(markWord[state])} <Words bold>{rows.length}</Words>
          </Words>
        </View>
      ))}
    </View>
  );
}

export function MapView() {
  const screen = useScreen();
  const { say, work } = screen;
  const status = historyStatus(screen);
  if (status) return <PopView title={say(status)} />;
  const { outcomes } = work;
  const groups = byState(outcomes).filter(({ rows }) => rows.length);
  const off = countOf(loose(work));
  const done = outcomes.filter(({ state }) => state === 'done').length;
  return (
    <PopView
      title={say('outcomesDone', { done, all: outcomes.length })}
      bits={[say('squares')]}
      foot={{ act: <SeeMap /> }}
    >
      <Squares />
      <Legend />
      <Words as="note" tone="soft" style={{ marginTop: 10 }}>
        <Words as="note" bold>
          {say('goalOpen')}
        </Words>
        {say('goalAll')}
      </Words>
      {groups.map(({ state, rows }) => (
        <Group key={state} text={say(markWord[state])}>
          {rows.map(({ outcome, number }) => (
            <Row
              key={outcome.id}
              testID={`work-outcome-${outcome.id}`}
              lead={<Mark state={state} number={number} />}
              title={nameOf(outcome)}
              bits={[
                say('piecesDone', {
                  done: outcome.pieces.filter(piece => finished(piece.state)).length,
                  all: outcome.pieces.length,
                }),
                state === 'stopped' && outcome.moved && say('still', { count: daysBetween(outcome.moved, work.at) }),
              ]}
              pop={outcomeAsPop(outcome)}
            />
          ))}
        </Group>
      ))}
      {off > 0 && (
        <Group text={say('offTitle')}>
          <Row testID="work-off" title={say('off')} bits={[say('offCount', { count: off })]} pop={{ kind: 'off' }} />
        </Group>
      )}
    </PopView>
  );
}

// The work that stands under no outcome: what a board tells of it, then the cards no board tells.
export function OffView() {
  const screen = useScreen();
  const { say, work } = screen;
  const state = usePieceState();
  const status = historyStatus(screen);
  if (status) return <PopView title={say(status)} />;
  const off = loose(work);
  const units = (rows: Unit[]) =>
    rows.map(unit => (
      <Row
        key={unit.id}
        testID={`work-off-${unit.id}`}
        title={nameOf(unit.row)}
        bits={[say(unitWord(unit)), say('lastMove', { time: clock(lastOf(unit)) })]}
        pop={{ kind: 'work', id: unit.id }}
      />
    ));
  const parts = [
    { word: 'offNow', rows: units(off.active) },
    { word: 'offWaits', rows: units(off.queued) },
    { word: 'offLeft', rows: units(off.left) },
    {
      word: 'offCards',
      rows: off.cards.map(card => <Row key={card.key} title={nameOf(card)} bits={state(card)} />),
    },
  ] as const;
  return (
    <PopView title={say('off')} bits={[say('offCount', { count: countOf(off) })]}>
      {parts.map(
        ({ word, rows }) =>
          rows.length > 0 && (
            <Group key={word} text={say(word, { count: rows.length })}>
              {rows}
            </Group>
          ),
      )}
    </PopView>
  );
}
