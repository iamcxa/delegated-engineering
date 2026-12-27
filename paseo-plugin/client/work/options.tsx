import { View } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { Press, Words, faded, his, useScreen } from './parts.tsx';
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
function Choice({ option, on, tag, choose }: { option: Option; on: boolean; tag?: Word; choose?: () => void }) {
  const { colors } = useScreen();
  const { letter, label, consequence } = option;
  const line = faded(colors.foregroundMuted, '66');
  const style = {
    ...({ flexDirection: 'row', gap: 11, paddingVertical: 7, paddingHorizontal: 12 } as const),
    ...{ borderRadius: 9, borderWidth: 1, borderColor: on ? his.fill : line },
    backgroundColor: on ? faded(his.fill, '1f') : undefined,
  };
  const circle = { width: 16, height: 16, marginTop: 2, borderRadius: 8 };
  const body = (
    <>
      <View style={{ ...circle, borderWidth: on ? 5 : 1.5, borderColor: on ? his.fill : colors.foregroundMuted }} />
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
    </>
  );
  if (!choose) return <View style={style}>{body}</View>;
  return (
    <Press
      testID={`work-option-${letter}`}
      checked={on}
      onPress={choose}
      hover={style.backgroundColor ?? colors.surface2}
      style={style}
    >
      {body}
    </Press>
  );
}

// The options as he is shown them, before he answers and after. `choose`: he can still choose; an empty letter undoes it.
export function Options({
  question: { options, recommend },
  chosen,
  choose,
}: {
  question: Question;
  chosen: string | null;
  choose?: (letter: string) => void;
}) {
  if (!options.length) return null;
  return (
    <View accessibilityRole={choose && 'radiogroup'} style={{ gap: 6, marginTop: 14 }}>
      {options.map(option => {
        const { letter, label } = option;
        const on = letter !== null && letter === chosen;
        const advised = letter !== null && letter === recommend;
        return (
          <Choice
            key={letter ?? label}
            option={option}
            on={on}
            tag={advised ? (choose ? 'advises' : 'advised') : undefined}
            choose={choose && letter !== null ? () => choose(on ? '' : letter) : undefined}
          />
        );
      })}
    </View>
  );
}
