import { View } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { Words, faded, his, useScreen } from './parts.tsx';
import type { Word } from './words.ts';

function Tag({ word }: { word: Word }) {
  const { colors, say } = useScreen();
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 4, paddingHorizontal: 5 }}>
      <Words tone="soft" style={{ fontSize: 11, lineHeight: 16 }}>
        {say(word)}
      </Words>
    </View>
  );
}

type Option = Question['options'][number];
function Choice({ option, on, tag }: { option: Option; on?: boolean; tag?: Word }) {
  const { colors } = useScreen();
  const { label, consequence } = option;
  const line = faded(colors.foregroundMuted, '66');
  const style = {
    ...({ flexDirection: 'row', gap: 11, paddingVertical: 7, paddingHorizontal: 12 } as const),
    ...{ borderRadius: 9, borderWidth: 1, borderColor: on ? his.fill : line },
    backgroundColor: on ? faded(his.fill, '1f') : undefined,
  };
  const circle = { width: 16, height: 16, marginTop: 2, borderRadius: 8 };
  return (
    <View style={style}>
      {on !== undefined && (
        <View style={{ ...circle, borderWidth: on ? 5 : 1.5, borderColor: on ? his.fill : colors.foregroundMuted }} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 }}>
          <Words bold style={{ lineHeight: 20 }}>
            {label}
          </Words>
          {tag && <Tag word={tag} />}
        </View>
        {consequence && (
          <Words as="small" tone="muted">
            {consequence}
          </Words>
        )}
      </View>
    </View>
  );
}

// The options as he is shown them. Without `chosen` they are only to read, and carry no circle to press.
export function Options({
  question: { options, recommend, answer },
  chosen,
}: {
  question: Question;
  chosen?: string | null;
}) {
  if (!options.length) return null;
  return (
    <View style={{ gap: 6, marginTop: 14 }}>
      {options.map(option => {
        const { letter, label } = option;
        const on = chosen === undefined ? undefined : letter !== null && letter === chosen;
        const advised = letter !== null && letter === recommend;
        return (
          <Choice
            key={letter ?? label}
            option={option}
            on={on}
            tag={advised ? (answer ? 'advised' : 'advises') : undefined}
          />
        );
      })}
    </View>
  );
}
