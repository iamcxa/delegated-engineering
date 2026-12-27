import { View } from 'react-native';
import { boxOf, type Given } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { useAnswering } from './answering.tsx';
import { useTurnTo } from './frame.tsx';
import { Words, useScreen } from './parts.tsx';
import { Button, useSeconds } from './writing.tsx';

function Line({ given, question, more }: { given: Given; question: Question; more: number }) {
  const { say } = useScreen();
  const { takeBack } = useAnswering();
  const turnTo = useTurnTo();
  const count = useSeconds(given.due);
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
          takeBack(given);
          turnTo({ kind: 'question', question });
        }}
      />
    </View>
  );
}

// What he sent a moment ago and went on from: he can still take the newest back here, and those before it from the list.
// `but`: the question he looks at says it itself.
// The host holds those of every project; here stand only this one's. When the board dropped or replaced the question since,
// taking back opens it as he answered it, never another one with its key.
export function Undo({ but }: { but?: Question }) {
  const { questions } = useScreen().work.boards;
  const { held, answeredOf } = useAnswering();
  const [newest, ...more] = held
    .flatMap(given => {
      const question = questions.find(row => boxOf(row) === boxOf(given)) ?? answeredOf(given);
      return question && !(but && boxOf(but) === boxOf(question)) ? [{ given, question }] : [];
    })
    .sort((a, b) => b.given.due - a.given.due);
  return newest && <Line key={boxOf(newest.given)} {...newest} more={more.length} />;
}
