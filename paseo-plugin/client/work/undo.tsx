import { View } from 'react-native';
import type { Given } from '../../shared/answer.ts';
import { useAnswering } from './answering.tsx';
import { useTurnTo } from './frame.tsx';
import { Words, useScreen } from './parts.tsx';
import { Button, useSeconds } from './writing.tsx';

function Line({ given, more }: { given: Given; more: number }) {
  const { say, work } = useScreen();
  const { takeBack } = useAnswering();
  const turnTo = useTurnTo();
  const count = useSeconds(given.due);
  const question = work.boards.questions.find(row => row.key === given.key);
  if (!question) return null;
  return (
    <View testID="work-undo" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8 }}>
      <Words as="note" tone="soft" style={{ flex: 1 }}>
        {[say('sentBefore', { id: question.id, count }), more > 0 && say('sentMore', { count: more })]
          .filter(Boolean)
          .join(say('comma'))}
      </Words>
      <Button
        testID="work-undo-back"
        label={say('takeBack')}
        onPress={() => {
          takeBack(given.key);
          turnTo({ kind: 'question', question });
        }}
      />
    </View>
  );
}

// What he sent a moment ago and went on from: he can still take the newest back here, and those before it from the list.
// `but`: the question he looks at says it itself.
// The host holds those of every project; here stand only this one's.
export function Undo({ but }: { but?: string }) {
  const { questions } = useScreen().work.boards;
  const [newest, ...more] = useAnswering()
    .held.filter(({ key }) => key !== but && questions.some(row => row.key === key))
    .sort((a, b) => b.due - a.due);
  return newest && <Line key={newest.key} given={newest} more={more.length} />;
}
