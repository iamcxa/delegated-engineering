import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Question } from '../../shared/work.ts';
import { inOwnWords } from './model.ts';
import { Press, Words, advice, faded, his, useScreen } from './parts.tsx';
import type { Word } from './words.ts';

function Tag({ word }: { word: Word }) {
  const { colors, say } = useScreen();
  const neutral = word === 'presentAnswer';
  return (
    <View
      style={{
        borderRadius: 5,
        paddingHorizontal: 6,
        backgroundColor: neutral ? colors.surface2 : advice(colors).ground,
      }}
    >
      <Words as="small" bold style={{ color: neutral ? colors.foreground : advice(colors).ink }}>
        {say(word)}
      </Words>
    </View>
  );
}

type Marked = { present?: boolean; own?: boolean; text?: string; ink: string; ground: string };
function Letter({ own, text, ink, ground, present }: Marked) {
  const { colors } = useScreen();
  const circle = { width: 22, height: 22, marginTop: -1, borderRadius: 11, backgroundColor: ground };
  return (
    <View
      style={{
        ...circle,
        ...(present && { borderWidth: 1.5, borderColor: colors.foreground }),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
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
function Name({
  text,
  bold,
  tag,
  goes,
  present,
}: {
  present?: boolean;
  text: string | null;
  bold: boolean;
  tag?: Word;
  goes?: ReactNode;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 }}>
        <Words style={{ lineHeight: 20, fontWeight: bold ? '600' : '500' }}>{text}</Words>
        {tag && <Tag word={tag} />}
        {present && <Tag word="presentAnswer" />}
      </View>
      {goes && (
        <Words testID="work-goes" as="small" tone="soft" style={{ lineHeight: 20 }}>
          {goes}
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
  present,
  goes,
  choose,
}: {
  option: Option;
  // The last one, for none of the others.
  own?: boolean;
  on: boolean;
  tag?: Word;
  present?: boolean;
  goes?: ReactNode;
  choose?: () => void;
}) {
  const { colors, phone } = useScreen();
  const line = faded(colors.foregroundMuted, '66');
  // The line is drawn inside, so that a thicker one moves nothing. Once he answered there is nothing to choose, so none.
  const edge = `inset 0 0 0 ${on ? 1.5 : 1}px ${on ? his.fill : line}`;
  const selected = choose
    ? { fill: his.fill, ink: his.on, ground: faded(his.fill, '1f') }
    : { fill: colors.foreground, ink: colors.surface0, ground: colors.surface2 };
  const background = choose ? undefined : colors.surface1;
  const style = {
    ...({ flexDirection: 'row', gap: 12, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 9 } as const),
    boxShadow: choose && edge,
    ...(phone && own && { minHeight: 44, alignItems: 'center' as const }),
    backgroundColor: on ? selected.ground : background,
  };
  const body = (
    <>
      <Letter
        present={present}
        own={own}
        text={letter ?? ''}
        ink={on ? selected.ink : colors.foreground}
        ground={on ? selected.fill : colors.surface2}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Name text={label} bold={!own || on} tag={tag} goes={goes} present={present} />
        {consequence && (
          <Words as="small" tone={on ? 'soft' : 'muted'}>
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
  compact,
  question: { options, recommend },
  chosen,
  current,
  goes,
  choose,
}: {
  compact?: boolean;
  question: Question;
  chosen: string | null;
  current?: string | null;
  goes?: ReactNode;
  choose?: (choice: string) => void;
}) {
  const { say } = useScreen();
  if (!options.length) return null;
  const advice: Word = choose ? 'advises' : 'advised';
  const press = (choice: string) => choose && (() => choose(choice === chosen ? '' : choice));
  return (
    <View accessibilityRole={choose && 'radiogroup'} style={{ gap: compact ? 6 : 8 }}>
      {options.map(option => {
        const { letter, label } = option;
        const advised = letter !== null && letter === recommend;
        return (
          <Choice
            key={letter ?? label}
            option={option}
            on={letter !== null && letter === chosen}
            goes={letter !== null && letter === chosen ? goes : undefined}
            tag={advised ? advice : undefined}
            present={letter !== null && letter === current}
            choose={letter === null ? undefined : press(letter)}
          />
        );
      })}
      {choose && (
        <Choice
          option={{ letter: inOwnWords, label: say('noneOfThese') }}
          own
          tag={current === null ? 'presentAnswer' : undefined}
          on={chosen === inOwnWords}
          goes={chosen === inOwnWords ? goes : undefined}
          choose={press(inOwnWords)}
        />
      )}
    </View>
  );
}
