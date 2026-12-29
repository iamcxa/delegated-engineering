import { Counting, NumberedLine } from './counting.tsx';
import { useFollowing } from './following.tsx';
import { useScreen, type Said } from './parts.tsx';
import { Small } from './rows.tsx';

export const nameOfTalk = ({ key }: Said) => `talk ${key}`;
// What he can do about his last sentence in a talk while it has not gone out.
export function useTalkBack(talk: Said) {
  const { open, say } = useScreen();
  const { of, leftOf, takeBack } = useFollowing();
  const row = of(talk.key).at(-1);
  if (row?.state !== 'held') return undefined;
  const press = () => {
    takeBack(row.id);
    open({ kind: 'talk', talk, write: true });
  };
  return { row, counts: { left: leftOf(row) }, back: { word: say('takeBack'), press } };
}

// The row of a talk while he can take his last sentence back: in the lists and at the foot.
export function TalkCount({ talk }: { talk: Said }) {
  const { open, popped, say } = useScreen();
  const found = useTalkBack(talk);
  if (!found) return null;
  const { back, counts, row } = found;
  return (
    <Counting
      testID="work-count-talk"
      name={nameOfTalk(talk)}
      counts={counts}
      back={back}
      style={{ marginHorizontal: -8 }}
      line={soon => (
        <NumberedLine
          id={talk.id}
          tone="muted"
          title={talk.said}
          lines={popped ? undefined : 2}
          onPress={() => open({ kind: 'talk', talk })}
        >
          <Small
            tone="soft"
            lines={1}
            bits={[soon, talk.name, say('youWroteBack', { answer: row.said.replace(/\s+/g, ' ').trim() })]}
          />
        </NumberedLine>
      )}
    />
  );
}
