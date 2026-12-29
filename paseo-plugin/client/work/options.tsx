import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Question } from '../../shared/work.ts';
import { inOwnWords } from './model.ts';
import { Press, Words, faded, his, useScreen } from './parts.tsx';
import type { Word } from './words.ts';

function Tag({ word }: { word: Word }) {
  const { colors, say } = useScreen();
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: faded(colors.foregroundMuted, '66'),
        borderRadius: 4,
        paddingHorizontal: 5,
      }}
    >
      <Words tone="soft" style={{ fontSize: 11, lineHeight: 16 }}>
        {say(word)}
      </Words>
    </View>
  );
}

type Marked = { own?: boolean; text?: string; ink: string; ground: string };
export function Letter({ own, text, ink, ground }: Marked) {
  const circle = { width: 22, height: 22, marginTop: -1, borderRadius: 11, backgroundColor: ground };
  return (
    <View style={{ ...circle, alignItems: 'center', justifyContent: 'center' }}>
      {own ? (
        <Icon name="Pencil" size={13} color={ink} />
      ) : (
        <Words as="note" bold style={{ color: ink, lineHeight: 22 }}>
          {text}
        </Words>
      )}
    </View>
  );
}

// `goes`: at its right end, what goes out when he sends it.
function Name({ text, bold, tag, goes }: { text: string | null; bold: boolean; tag?: Word; goes?: Word }) {
  const { say } = useScreen();
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 }}>
        <Words style={{ lineHeight: 20, fontWeight: bold ? '600' : '500' }}>{text}</Words>
        {tag && <Tag word={tag} />}
      </View>
      {goes && (
        <Words testID="work-goes" as="small" tone="soft" style={{ lineHeight: 20 }}>
          {say(goes)}
        </Words>
      )}
    </View>
  );
}

type Option = { letter: string | null; label: string | null; consequence?: string | null };
function Choice({
  option: { letter, label, consequence },
  own,
  on,
  tag,
  goes,
  choose,
}: {
  option: Option;
  // The last one, for none of the others.
  own?: boolean;
  on: boolean;
  tag?: Word;
  goes?: Word;
  choose?: () => void;
}) {
  const { colors } = useScreen();
  const line = faded(colors.foregroundMuted, '66');
  // His colour while he chooses; what he chose waits for nobody.
  const [fill, onFill] = choose ? [his.fill, his.on] : [colors.foreground, colors.surface0];
  // The line is drawn inside, so that a thicker one moves nothing.
  const style = {
    ...({ flexDirection: 'row', gap: 12, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 9 } as const),
    boxShadow: `inset 0 0 0 ${on ? 1.5 : 1}px ${on ? fill : line}`,
    backgroundColor: on ? faded(fill, choose ? '1f' : '14') : undefined,
  };
  const body = (
    <>
      <Letter
        own={own}
        text={letter ?? ''}
        ink={on ? onFill : colors.foreground}
        ground={on ? fill : colors.surface2}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Name text={label} bold={!own || on} tag={tag} goes={goes} />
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
      hover={style.backgroundColor ?? colors.surface1}
      style={style}
    >
      {body}
    </Press>
  );
}

// The options as he is shown them, before he answers and after. `choose`: he can still choose, his own words with them;
// an empty one undoes it. `goes`: what the chosen one says goes out.
export function Options({
  question: { options, recommend },
  chosen,
  goes,
  choose,
}: {
  question: Question;
  chosen: string | null;
  goes?: Word;
  choose?: (choice: string) => void;
}) {
  const { say } = useScreen();
  if (!options.length) return null;
  const press = (choice: string) => choose && (() => choose(choice === chosen ? '' : choice));
  return (
    <View accessibilityRole={choose && 'radiogroup'} style={{ gap: 8 }}>
      {options.map(option => {
        const { letter, label } = option;
        const advised = letter !== null && letter === recommend;
        return (
          <Choice
            key={letter ?? label}
            option={option}
            on={letter !== null && letter === chosen}
            goes={letter !== null && letter === chosen ? goes : undefined}
            tag={advised ? (choose ? 'advises' : 'advised') : undefined}
            choose={letter === null ? undefined : press(letter)}
          />
        );
      })}
      {choose && (
        <Choice
          option={{ letter: inOwnWords, label: say('noneOfThese') }}
          own
          on={chosen === inOwnWords}
          goes={chosen === inOwnWords ? goes : undefined}
          choose={press(inOwnWords)}
        />
      )}
    </View>
  );
}
