import { View } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { AttachedRow, attachedFiles } from './files.tsx';
import { useScreen } from './parts.tsx';
import { Pictures } from './pictures.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';

const few = 4;
// What stands there of so many files: up to four all of them, unless he folds them away; of more only a beginning, until
// he wants all.
export function shownOf<Kept>(pictures: Kept[], others: Kept[], open: boolean) {
  if (open) return { pictures, others };
  if (pictures.length + others.length <= few) return { pictures: [], others: [] };
  return { pictures: pictures.slice(0, few), others: pictures.length ? [] : others.slice(0, 2) };
}

// Everything the agent attached: pictures small, side by side, and the other files as rows.
export function FilesPart({ question }: { question: Question }) {
  const { say } = useScreen();
  const files = attachedFiles(question);
  const many = files.length > few;
  const [open, turn] = useKept('files', !many);
  if (!files.length) return null;
  const isPicture = ({ file }: (typeof files)[number]) => !!file.picture && !file.too_big;
  const shown = shownOf(
    files.filter(isPicture),
    files.filter(row => !isPicture(row)),
    open,
  );
  return (
    <Section
      testID="work-files"
      name={say('files')}
      count={files.length}
      folds={{
        open,
        turn,
        more: many
          ? say('moreFiles', { count: files.length - shown.pictures.length - shown.others.length })
          : say('openShort'),
      }}
    >
      {shown.pictures.length > 0 && <Pictures question={question} count={shown.pictures.length} />}
      {shown.others.length > 0 && (
        <View style={{ marginTop: shown.pictures.length ? 4 : 0 }}>
          {shown.others.map(row => (
            <AttachedRow key={row.key} question={question} attached={row} />
          ))}
        </View>
      )}
    </Section>
  );
}
