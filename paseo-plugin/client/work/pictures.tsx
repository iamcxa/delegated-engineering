import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { Icon, ScrollView } from '@getpaseo/plugin/client/ui';
import { pictureRead } from '../../shared/picture.ts';
import type { Question } from '../../shared/work.ts';
import { AttachedRow, attachedFiles, fileName, useFiles, type Attached } from './files.tsx';
import { Press, Words, faded, useScreen } from './parts.tsx';
import { useKept } from './stack.tsx';

type Picture = Attached & { size: { width: number; height: number } };
const addressOf = (bytes: Uint8Array) => {
  try {
    return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  } catch {
    return undefined;
  }
};
// One picture: read once while the question is open, then drawn wherever it stands.
function usePicture(question: Question, index: number) {
  const { workspaceId } = useScreen();
  const { key, asked } = question;
  const read = useRpc(pictureRead);
  const { data, isError } = useQuery({
    queryKey: ['work-picture', workspaceId, key, asked, index],
    queryFn: () => read({ workspaceId, key, asked, index }),
    ...{ staleTime: Number.POSITIVE_INFINITY, gcTime: 60_000, retry: 1 },
  });
  const [source, setSource] = useState<{ uri: string }>();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!data) return;
    const uri = addressOf(data);
    if (!uri) return setBroken(true);
    setSource({ uri });
    return () => URL.revokeObjectURL(uri);
  }, [data]);
  return { source, bad: isError || broken, spoil: () => setBroken(true) };
}
type Shown = ReturnType<typeof usePicture>;

const fill = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } as const;
// The place it takes, grey until it is there.
function Sheet({ shown, name, whole }: { shown: Shown; name: string; whole?: boolean }) {
  const { colors } = useScreen();
  return (
    <View style={{ ...fill, backgroundColor: colors.surface2 }}>
      {shown.source && !shown.bad && (
        <Image
          source={shown.source}
          accessibilityLabel={name}
          resizeMode={whole ? 'contain' : 'cover'}
          onError={shown.spoil}
          style={{ width: '100%', height: '100%' }}
        />
      )}
    </View>
  );
}

// In a row a very long or very flat one is cut, so that it still can be told what it is.
const inRow = ({ width, height }: Picture['size']) => Math.min(3, Math.max(0.45, width / height));

function Thumb({
  question,
  picture,
  on,
  onPress,
}: {
  question: Question;
  picture: Picture;
  on: boolean;
  onPress: () => void;
}) {
  const { colors, say } = useScreen();
  const { openFile } = useFiles();
  const shown = usePicture(question, picture.index);
  const { bad, source } = shown;
  const name = fileName(picture.file);
  const ratio = inRow(picture.size);
  const does = say(bad ? 'pictureTab' : on ? 'pictureLess' : 'pictureMore');
  return (
    <Press
      testID={`work-picture-${picture.index}`}
      label={say(bad ? 'pictureBadDoes' : 'pictureDoes', { name, does })}
      open={bad ? undefined : on}
      onPress={bad ? () => openFile(picture.file, question.key) : onPress}
      hover="transparent"
      style={{ flexGrow: ratio, flexShrink: 1, flexBasis: 0, maxWidth: ratio * 85, minWidth: 0, borderRadius: 6 }}
    >
      <View
        style={{
          aspectRatio: ratio,
          borderRadius: 5,
          overflow: 'hidden',
          boxShadow: `0 0 0 ${on ? 2 : 1}px ${on ? colors.foreground : faded(colors.foregroundMuted, '66')}`,
        }}
      >
        <Sheet shown={shown} name={name} />
        {(source || bad) && (
          <View
            aria-hidden
            style={{
              ...{ position: 'absolute', right: 4, bottom: 4, width: 22, height: 22, borderRadius: 6 },
              ...{ alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,20,19,0.82)' },
            }}
          >
            <Icon name={bad ? 'ExternalLink' : on ? 'X' : 'ZoomIn'} size={14} color="#fafafa" />
          </View>
        )}
      </View>
      <Words as="small" tone={on ? 'plain' : 'muted'} bold={on} style={{ marginTop: 4 }}>
        {bad ? say('pictureBad', { name }) : name}
      </Words>
    </Press>
  );
}

const line = { flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingHorizontal: 8, borderRadius: 8 };
function Do({ text, away, onPress, testID }: { text: string; away?: boolean; onPress: () => void; testID: string }) {
  const { colors } = useScreen();
  return (
    <Press testID={testID} onPress={onPress} hover={colors.surface2} style={line as object}>
      <Words as="note" tone="soft">
        {text}
      </Words>
      {away && <Icon name="ExternalLink" size={13} color={colors.foregroundMuted} />}
    </Press>
  );
}

const tallest = 430;
// How wide it is drawn when he wants to see its details, or nothing where it stands there in full already.
function closeUp({ width, height }: Picture['size']) {
  if (width < height) return height > tallest ? ('100%' as const) : undefined;
  return width > 520 ? Math.min(width, 1440) : undefined;
}

// The one he pressed, as large as the pop-up lets it be, in its place under the row.
function Large({ question, picture, shut }: { question: Question; picture: Picture; shut: () => void }) {
  const { colors, say } = useScreen();
  const { openFile } = useFiles();
  const [near, setNear] = useState(false);
  const shown = usePicture(question, picture.index);
  const { size, file } = picture;
  const name = fileName(file);
  const ratio = size.width / size.height;
  const tall = ratio < 1;
  const width = closeUp(size);
  const sheet = <Sheet shown={shown} name={name} whole />;
  const edge = { borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surface1 } as const;
  const whole = { width: '100%', maxWidth: tall ? tallest * ratio : undefined, alignSelf: 'center' } as const;
  return (
    <View testID="work-picture-large" style={{ marginTop: 8 }}>
      {near && width ? (
        <ScrollView style={{ ...edge, height: tall ? tallest : 294 }} nestedScrollEnabled>
          <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ minWidth: '100%' }}>
            <View style={{ width, aspectRatio: ratio }}>{sheet}</View>
          </ScrollView>
        </ScrollView>
      ) : (
        <View style={{ ...edge, ...whole, aspectRatio: ratio }}>{sheet}</View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 4, marginHorizontal: -8, paddingTop: 4 }}>
        {shown.source && width && (
          <Do
            testID="work-picture-near"
            text={say(near ? 'pictureWhole' : 'pictureNear')}
            onPress={() => setNear(!near)}
          />
        )}
        <Do testID="work-picture-tab" text={say('pictureTab')} away onPress={() => openFile(file, question.key)} />
        <View style={{ flexGrow: 1 }} />
        <Do testID="work-picture-less" text={say('pictureLess')} onPress={shut} />
      </View>
    </View>
  );
}

const rowsOf = (pictures: Picture[]) =>
  Array.from({ length: Math.ceil(pictures.length / 4) }, (_, row) => pictures.slice(row * 4, row * 4 + 4));

// The pictures he is asked about: small ones side by side, and the one he pressed large under them.
export function Pictures({ question }: { question: Question }) {
  const [large, setLarge] = useKept<number | null>('picture', null);
  const all = attachedFiles(question).flatMap(row => (row.file.picture ? [{ ...row, size: row.file.picture }] : []));
  if (!all.length) return null;
  const [big, small] = [all.filter(row => row.file.too_big), all.filter(row => !row.file.too_big)];
  return (
    <View testID="work-pictures">
      {rowsOf(small).map((row, at) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 8, marginTop: at ? 8 : 0 }}>
          {row.map(picture => (
            <Thumb
              key={picture.key}
              question={question}
              picture={picture}
              on={picture.index === large}
              onPress={() => setLarge(picture.index === large ? null : picture.index)}
            />
          ))}
        </View>
      ))}
      {small
        .filter(picture => picture.index === large)
        .map(picture => (
          <Large key={picture.key} question={question} picture={picture} shut={() => setLarge(null)} />
        ))}
      {big.length > 0 && (
        <View style={{ marginTop: small.length ? 8 : 0 }}>
          {big.map(row => (
            <AttachedRow key={row.key} question={question} attached={row} />
          ))}
        </View>
      )}
    </View>
  );
}
