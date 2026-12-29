import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { openExternalUrl, useWorkspace, useWorkspaceLayout } from '@getpaseo/plugin/client';
import { View } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { CopyButton } from './acts.tsx';
import { PopView } from './frame.tsx';
import { askedName } from './model.ts';
import { Words, useLit, useScreen, type FilePlace, type Pop } from './parts.tsx';
import { Fact, Row, type Bit } from './rows.tsx';
import type { Word } from './words.ts';

type Files = {
  isOpen: (place: FilePlace) => boolean;
  inFront: (place: FilePlace) => boolean;
  // `from`: the question it was opened from.
  openFile: (place: FilePlace, from?: string) => void;
  // Whether a file he opened from this question still stands open.
  openOf: (question: string) => boolean;
};
const FilesContext = createContext<Files | null>(null);
export const FilesCarrier = FilesContext.Provider;
export function useFiles() {
  const files = useContext(FilesContext);
  if (!files) throw new Error('This part stands outside the work panel');
  return files;
}

const filePanel = 'paseo/file';
// Paseo names a file of the viewed workspace by its path inside it and any other by its full path.
const fullPath = (path: string, folder: string) => (path.startsWith('/') ? path : `${folder}/${path}`);

// Which files stand open as tabs is Paseo's to say; the panel only remembers which question a file was opened from.
export function FilesProvider({ children }: { children: ReactNode }) {
  const { open: openPop, workspaceId } = useScreen();
  const layout = useWorkspaceLayout(workspaceId);
  const folder = useWorkspace(workspaceId, workspace => workspace.directory) ?? '';
  const tabs = useWorkspaceLayout(workspaceId, state => state.tabs);
  const focused = useWorkspaceLayout(workspaceId, state => state.focusedTabId);
  const [from, setFrom] = useState<Record<string, string[]>>({});
  const files = useMemo<Files>(() => {
    const shown = tabs
      .filter(tab => tab.panelId === filePanel)
      .map(tab => ({ id: tab.id, path: fullPath(String(tab.params.path ?? ''), folder) }));
    const open = new Set(shown.map(tab => tab.path));
    const front = shown.find(tab => tab.id === focused)?.path;
    return {
      isOpen: place => !!place.open && open.has(place.open),
      inFront: place => !!place.open && place.open === front,
      openFile: ({ open: path }, question) => {
        if (!path) return;
        layout.open({ panelId: filePanel, params: { path } });
        if (question) setFrom(known => ({ ...known, [path]: [...new Set([...(known[path] ?? []), question])] }));
        openPop(null);
      },
      openOf: question => [...open].some(path => from[path]?.includes(question)),
    };
  }, [tabs, focused, folder, from, layout, openPop]);
  return <FilesContext.Provider value={files}>{children}</FilesContext.Provider>;
}

// Why a recorded file cannot be opened, if so.
const troubleOf = ({ url, open, gone, too_big }: FilePlace): Word | undefined => {
  if (url) return undefined;
  if (gone) return 'fileGone';
  if (!open) return 'fileFolder';
  return too_big ? 'fileTooBig' : undefined;
};

// A recorded file. A press opens it at once, in a tab beside the conversation or, an address, outside; one that cannot
// be opened says why in the pop-up.
export function FileRow({
  place,
  name,
  about,
  bits = [],
  from,
  testID,
}: {
  place: FilePlace;
  name: string;
  about: string;
  bits?: Bit[];
  from?: string;
  testID: string;
}) {
  const { say } = useScreen();
  const { inFront, isOpen, openFile } = useFiles();
  const lit = useLit();
  const trouble = troubleOf(place);
  const pop: Pop = { kind: 'file', id: testID, name, about, place };
  const { url } = place;
  const go = url ? () => void openExternalUrl(url) : () => openFile(place, from);
  return (
    <Row
      testID={testID}
      title={name}
      bits={[
        isOpen(place) && { text: say('fileOpen'), tone: 'success' },
        trouble && say(trouble),
        url && say('outside'),
        ...bits,
      ]}
      lit={inFront(place) && lit}
      trail={
        trouble === 'fileTooBig' && (
          <Words as="note" tone="muted">
            {say('seePlace')}
          </Words>
        )
      }
      {...(trouble ? { pop } : { onPress: go, to: url ? 'outside' : 'beside' })}
    />
  );
}

const fileAddress = (path: string) => `file://${path.split('/').map(encodeURIComponent).join('/')}`;
export function FileView({ name, about, place }: Extract<Pop, { kind: 'file' }>) {
  const { say } = useScreen();
  const { open, path, too_big } = place;
  const trouble = troubleOf(place) ?? 'fileGone';
  return (
    <PopView title={name} bits={[about]}>
      <Words>{say(too_big ? 'fileTooBigHow' : trouble)}</Words>
      <Fact label={say('fileAt')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Words as="note" style={{ flex: 1, minWidth: 0 }}>
            {open ?? path ?? say('notWritten')}
          </Words>
          {too_big && open && (
            <CopyButton testID="work-copy" side="above" text={fileAddress(open)} does="copyAddress" />
          )}
        </View>
      </Fact>
    </PopView>
  );
}

export type Attached = { file: Question['files'][number]; index: number; key: string };
export const attachedFiles = (question: Question): Attached[] =>
  question.files.map((file, index) => ({ file, index, key: `${question.key}:${index}` }));
export const fileName = ({ label, path, url }: Attached['file']) => label ?? path ?? url ?? '';
export function AttachedRow({ question, attached: { file, key } }: { question: Question; attached: Attached }) {
  return (
    <FileRow
      testID={`work-file-${key}`}
      place={file}
      name={fileName(file)}
      about={askedName(question)}
      from={question.key}
    />
  );
}
