import { useEffect, useRef } from 'react';
import { Image, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Question } from '../../shared/work.ts';
import { icons, takeFocus } from './acts.tsx';
import { attachedFiles, fileName } from './files.tsx';
import { LargePicture } from './large-picture.tsx';
import { usePicture, type Picture } from './one-picture.ts';
import { Press, Words, softGround, useScreen } from './parts.tsx';
import { large, useKept } from './stack.tsx';

// In a row a very long or very flat one is cut, so that it still can be told what it is.
const inRow = ({ width, height }: Picture['size']) => Math.min(3, Math.max(0.45, width / height));

function Thumb({
  question,
  picture,
  worded,
  onPress,
  hold,
}: {
  question: Question;
  picture: Picture;
  // The same sign stands on every one of them, and its word on this.
  worded: boolean;
  onPress: () => void;
  hold: (place: View | null) => void;
}) {
  const { colors, say } = useScreen();
  const { bad, source, spoil } = usePicture(question, picture.index);
  const name = fileName(picture.file);
  const ratio = inRow(picture.size);
  return (
    <Press
      hold={hold}
      testID={`work-picture-${picture.index}`}
      label={say(bad ? 'pictureBadDoes' : 'pictureDoes', { name })}
      hint={{ word: say('pictureLarge'), side: 'on' }}
      onPress={onPress}
      hover="transparent"
      style={{
        flexGrow: ratio,
        flexShrink: 1,
        flexBasis: 0,
        maxWidth: ratio * 85,
        minWidth: worded ? 88 : 0,
        borderRadius: 7,
      }}
    >
      <View
        style={{
          ...{ aspectRatio: ratio, borderRadius: 7, padding: 3, backgroundColor: softGround(colors) },
          ...{ alignItems: 'center', justifyContent: 'center' },
        }}
      >
        {bad && <Icon name="ImageOff" size={20} color={colors.foregroundMuted} />}
        {source && !bad && (
          <Image source={source} accessibilityLabel={name} resizeMode="cover" onError={spoil} style={whole} />
        )}
        <View
          aria-hidden
          style={{
            ...{ position: 'absolute', right: 4, bottom: 4, minWidth: 24, height: 24, borderRadius: 6 },
            ...{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
            ...{ backgroundColor: 'rgba(20,20,19,0.82)', paddingHorizontal: worded ? 6 : 0 },
          }}
        >
          <Icon name={icons.large} size={14} color="#fafafa" />
          {worded && (
            <Words as="small" style={{ color: '#fafafa' }}>
              {say('pictureLarge')}
            </Words>
          )}
        </View>
      </View>
      <Words as="small" tone="muted" style={{ marginTop: 4 }}>
        {bad ? say('pictureBad', { name }) : name}
      </Words>
    </Press>
  );
}
const whole = { width: '100%', height: '100%', borderRadius: 4 } as const;

const rowsOf = (pictures: Picture[]) =>
  Array.from({ length: Math.ceil(pictures.length / 4) }, (_, row) => pictures.slice(row * 4, row * 4 + 4));

// The pictures he is asked about, the first `count` of them small and side by side; a press shows one over nearly the
// whole window, and from there he comes to all.
export function Pictures({ question, count }: { question: Question; count: number }) {
  const [shown, show] = useKept<number | null>(large, null);
  const places = useRef(new Map<number, View | null>());
  const last = useRef(shown);
  useEffect(() => {
    if (shown === null && last.current !== null) takeFocus(places.current.get(last.current) ?? null);
    last.current = shown;
  }, [shown]);
  const small = attachedFiles(question).flatMap(row =>
    row.file.picture && !row.file.too_big ? [{ ...row, size: row.file.picture }] : [],
  );
  const wide = small.slice(0, count).find(({ size }) => size.width >= size.height) ?? small[0];
  const at = small.findIndex(picture => picture.index === shown);
  return (
    <View testID="work-pictures">
      {rowsOf(small.slice(0, count)).map((row, index) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 8, marginTop: index ? 8 : 0 }}>
          {row.map(picture => (
            <Thumb
              key={picture.key}
              question={question}
              picture={picture}
              worded={picture === wide}
              onPress={() => show(picture.index)}
              hold={place => places.current.set(picture.index, place)}
            />
          ))}
        </View>
      ))}
      {at >= 0 && (
        <LargePicture
          question={question}
          pictures={small}
          at={at}
          turn={next => show(next === null ? null : small[next].index)}
        />
      )}
    </View>
  );
}
