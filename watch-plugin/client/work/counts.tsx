import { RestCount, restName } from './later.tsx';
import { useRound } from './waiting-list.tsx';
import { View, type ViewStyle } from 'react-native';
import { AnswerRow, nameOfCount, useWays } from './counting.tsx';
import { needsIn } from '../../shared/need.ts';
import { useFollowing } from './following.tsx';
import { nameOf } from './model.ts';
import { NeedCount, nameOfTold } from './need.tsx';
import { AwayCount, nameOfAway } from './away.tsx';
import { useTaking } from './taking.tsx';
import { useNeeding } from './needing.tsx';
import { softGround, useScreen } from './parts.tsx';
import { PracticeCount } from './practices.tsx';
import { TalkCount, nameOfTalk } from './talk-count.tsx';

// Everything he sent of which something is to be said now, each with its row.
export function useCounts() {
  const { held } = useFollowing();
  const { work, practices } = useScreen();
  const { held: away } = useTaking();
  const needs = useNeeding().held.flatMap(told => {
    const found = needsIn(work).find(({ board, step }) => `${board}#${step.id}` === told.key);
    return found ? [{ told, ...found }] : [];
  });
  return [
    ...useRound().putting.map(row => ({ name: restName(row.question), row: <RestCount {...row} /> })),
    ...useWays().map(({ question }) => ({ name: nameOfCount(question), row: <AnswerRow question={question} /> })),
    ...needs.map(({ told, board, step, whole }) => ({
      name: nameOfTold(told),
      row: (
        <NeedCount
          told={told}
          id={step.id}
          title={nameOf(step)}
          by={step.by}
          pop={whole ? { kind: 'step', board, id: step.id } : { kind: 'work', id: `${board}#${step.id}` }}
        />
      ),
    })),
    ...(practices?.rows
      .filter(row => practices.held(row.id))
      .map(row => ({ name: `practice ${row.id}`, row: <PracticeCount row={row} /> })) ?? []),
    ...away.map(last => ({ name: nameOfAway(last), row: <AwayCount last={last} /> })),
    ...held.map(talk => ({ name: nameOfTalk(talk), row: <TalkCount talk={talk} /> })),
  ];
}
export type Count = ReturnType<typeof useCounts>[number];

// The same rows at the foot of a page, for those of which no row is in sight there.
export function FootRows({ counts, out, style }: { counts: Count[]; out: string[]; style?: ViewStyle }) {
  const { colors } = useScreen();
  const shown = counts.filter(({ name }) => out.includes(name));
  if (!shown.length) return null;
  return (
    <View testID="work-foot-rows" style={{ gap: 8, paddingBottom: 12, ...style }}>
      {shown.map(({ name, row }) => (
        <View
          key={name}
          style={{
            ...{ borderRadius: 10, paddingHorizontal: 8, overflow: 'hidden', backgroundColor: colors.surface1 },
            boxShadow: `inset 0 0 0 1px ${softGround(colors)}`,
          }}
        >
          {row}
        </View>
      ))}
    </View>
  );
}
