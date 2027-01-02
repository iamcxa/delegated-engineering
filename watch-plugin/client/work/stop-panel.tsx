import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { IconButton, waitAction } from './acts.tsx';
import type { Halt } from './halts.ts';
import { faded, useScreen, Words } from './parts.tsx';
import { useStopCard, type Entry, type Surface } from './stop-actions.tsx';
import { hiddenLines, retryText, visibleMarks, type StopText } from './stop-press.ts';

type Actions = NonNullable<ReturnType<typeof useStopCard>>;
const labels = { allow: 'stopAllow', deny: 'stopDeny', retry: 'stopRetry' } as const;
const inspect = {
  shell: 'seeCommand',
  file: 'stopSeeFile',
  error: 'seeWhy',
  tool: 'stopSeeRequest',
  chat: 'stopChat',
} as const;
const inTime = (row: Entry) => row.phase === 'holding' && row.until;
const sent = (row: Entry) => row.phase === 'checking' || row.phase === 'sent';

export function useStopPanel(row: Halt, surface: Surface, go?: () => void, lead?: boolean) {
  const { say } = useScreen();
  const actions = useStopCard(row);
  if (!actions) return undefined;
  const { id } = row;
  const card = actions.card(id);
  const open = actions.open();
  const shown = open?.row.id === id && open.surface === surface;
  const entries = card?.entries ?? [];
  const ready = entries.filter(entry => entry.phase !== 'gone');
  const text = (ready[0] ?? entries[0])?.text;
  const view = { actions, row, surface, shown, lead: !open && !!lead, go, text };
  const closed = shown ? undefined : closedState(entries, text);
  const note = card?.unread ? 'stopUnread' : closed?.gone ? 'stopGone' : undefined;
  return {
    act: closed?.counting ? <TakeBack actions={actions} id={id} entry={closed.counting} /> : stopHeader(view, say),
    summary: closed?.status ? (
      <StopStatus entry={closed.status} />
    ) : (
      note && (
        <Words as="small" tone="muted">
          {say(note)}
        </Words>
      )
    ),
    preview: closed?.preview,
    readable: !!card && !card.unread,
    count: ready.length,
    detail: shown && <StopBody id={id} actions={actions} go={go} />,
  };
}

function closedState(entries: Entry[], text?: StopText) {
  const counting = entries.find(inTime);
  const status = counting ?? entries.find(sent);
  const preview =
    !status && entries.length === 1 && text?.kind === 'shell' ? visibleMarks(text.text.split('\n')[0]) : undefined;
  return { counting, status, preview, gone: entries.some(entry => entry.phase === 'gone') };
}

type Header = {
  actions: Actions;
  row: Halt;
  surface: Surface;
  shown: boolean;
  lead: boolean;
  go?: () => void;
  text?: StopText;
};

function stopHeader(
  { actions, row, surface, shown, lead, go, text }: Header,
  say: ReturnType<typeof useScreen>['say'],
) {
  const local = shown || (!!text && text.kind !== 'chat');
  const onPress = local ? () => actions.toggle(row, surface) : go;
  if (!onPress) return;
  const word = say(shown ? 'stopFold' : inspect[text?.kind ?? 'chat']);
  return (
    <IconButton
      act={shown ? 'fold' : local ? 'inspect' : 'talk'}
      style={surface === 'waiting' ? waitAction : undefined}
      testID={surface === 'waiting' ? `work-chat-${row.id}` : 'work-check-stop'}
      onPress={onPress}
      look={lead ? 'lead' : 'end'}
      word={word}
      short={word}
    />
  );
}

function TakeBack({ actions, id, entry }: { actions: Actions; id: string; entry: Entry }) {
  const { say } = useScreen();
  const word = say('takeBack');
  return (
    <IconButton
      act="undo"
      look="end"
      testID="work-stop-undo"
      word={word}
      short={word}
      until={entry.until}
      onPress={() => actions.undo(id, entry)}
    />
  );
}

function StopStatus({ entry }: { entry: Entry }) {
  const { say } = useScreen();
  return (
    <Words as="small" tone={entry.phase === 'holding' ? 'his' : 'muted'} accessibilityLiveRegion="polite">
      {entry.phase === 'holding' && entry.action
        ? say('stopHolding', { action: say(labels[entry.action]) })
        : entry.phase === 'sent'
          ? say('stopSent')
          : say('stopChecking')}
    </Words>
  );
}

function StopBody({ id, actions, go }: { id: string; actions: Actions; go?: () => void }) {
  const { colors, say, width } = useScreen();
  const card = actions.card(id);
  const entries = card?.entries ?? [];
  const main = entries.find(
    entry =>
      ['ready', 'failed'].includes(entry.phase) &&
      entry.text.kind !== 'chat' &&
      (entry.text.kind === 'error' || entry.whole || !hiddenLines(entry.text)),
  );
  const chat = go && <Chat go={go} />;
  const narrow = (width ?? 390) < 360;
  if (!entries.length)
    return (
      <View style={{ borderTopWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        <Words tone="muted">{say(card?.unread ? 'stopUnread' : card ? 'stopGone' : 'stopReading')}</Words>
        {chat}
      </View>
    );
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
      {entries.map((entry, index) => (
        <View
          key={entry.text.id}
          style={{ gap: 8, ...(index > 0 && { borderTopWidth: 1, borderColor: colors.border, paddingTop: 8 }) }}
        >
          {entries.length > 1 && (
            <Words as="small" bold>
              {index + 1}／{entries.length} {entry.text.name ?? say('seeWhy')}
            </Words>
          )}
          <StopEntry
            id={id}
            actions={actions}
            entry={entry}
            main={main === entry}
            chat={!narrow && index === entries.length - 1 && chat}
          />
        </View>
      ))}
      {narrow && chat}
    </View>
  );
}

function Chat({ go }: { go: () => void }) {
  const { say } = useScreen();
  const word = say('stopChat');
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <IconButton act="talk" testID="work-stop-chat" word={word} short={word} onPress={go} />
    </View>
  );
}

function StopEntry({
  id,
  actions,
  entry,
  main,
  chat,
}: {
  id: string;
  actions: Actions;
  entry: Entry;
  main: boolean;
  chat: ReactNode;
}) {
  const { say } = useScreen();
  if (entry.text.kind === 'chat' && entry.phase === 'ready')
    return (
      <>
        <Words tone="muted">{say('stopInChat')}</Words>
        {chat}
      </>
    );
  const { text, previous, phase } = entry;
  const remaining = entry.whole ? 0 : hiddenLines(text);
  const more = say('stopOtherLines', { count: remaining });
  return (
    <>
      <View style={phase === 'gone' && { opacity: 0.55 }}>
        <RequestText request={text} remaining={remaining} />
      </View>
      {!!remaining && phase !== 'gone' && (
        <View style={{ alignSelf: 'flex-start' }}>
          <IconButton
            act="more"
            word={more}
            short={more}
            testID="work-stop-more"
            onPress={() => actions.whole(id, entry)}
          />
        </View>
      )}
      {previous && (
        <Words as="small" tone="muted">
          {say('stopChanged')}
          {'\n'}
          {say('stopBefore')} {visibleMarks(previous.text)}
        </Words>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 4,
        }}
      >
        {chat || <View />}
        <StopFooter id={id} actions={actions} entry={entry} main={main} remaining={remaining} />
      </View>
    </>
  );
}

function StopFooter({
  id,
  actions,
  entry,
  main,
  remaining,
}: {
  id: string;
  actions: Actions;
  entry: Entry;
  main: boolean;
  remaining: number;
}) {
  const { say } = useScreen();
  if (entry.phase === 'gone')
    return (
      <Words as="small" tone="muted">
        {say('stopGone')}
      </Words>
    );
  if (entry.phase === 'holding' || sent(entry))
    return (
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 4,
        }}
      >
        <StopStatus entry={entry} />
        {entry.phase === 'holding' && <TakeBack id={id} actions={actions} entry={entry} />}
      </View>
    );
  if (entry.phase === 'changed') {
    const label = say('stopReconsider');
    return (
      <View style={{ alignSelf: 'flex-end' }}>
        <IconButton
          act="inspect"
          look="end"
          word={label}
          short={label}
          testID="work-stop-reconsider"
          onPress={() => actions.reconsider(id, entry)}
        />
      </View>
    );
  }
  const error = entry.text.kind === 'error';
  const buttons = error ? (['retry'] as const) : remaining ? (['deny'] as const) : (['deny', 'allow'] as const);
  return (
    <>
      {entry.phase === 'failed' && (
        <Words as="small" tone="danger">
          {say('stopFailed')}
        </Words>
      )}
      {error && (
        <Words as="small" tone="muted">
          {say('stopRetrySays', { text: retryText })}
        </Words>
      )}
      <View
        style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}
      >
        {!!remaining && (
          <Words as="small" tone="muted">
            {say('stopReadAll')}
          </Words>
        )}
        {buttons.map(action => {
          const label = say(labels[action]);
          return (
            <IconButton
              key={action}
              act={action === 'deny' ? 'drop' : action === 'retry' ? 'retry' : 'send'}
              look={main && action !== 'deny' ? 'lead' : 'plain'}
              word={label}
              short={label}
              testID={`work-stop-${action}`}
              onPress={() => actions.start(id, entry, action)}
            />
          );
        })}
      </View>
    </>
  );
}

function textParts(parts: string[]) {
  const seen = new Map<string, number>();
  return parts.map(part => {
    const count = (seen.get(part) ?? 0) + 1;
    seen.set(part, count);
    return { part, key: `${count}:${part}` };
  });
}

function RequestText({ request, remaining }: { request: StopText; remaining: number }) {
  const { colors } = useScreen();
  const lines = request.text.split('\n');
  const shown = remaining ? lines.slice(0, 12) : lines;
  const noBreak = { whiteSpace: 'nowrap', fontFamily: 'ui-monospace, monospace' };
  const mono = {
    fontFamily: Platform.OS === 'web' ? 'ui-monospace, monospace' : Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    ...(Platform.OS === 'web' && { whiteSpace: 'pre-wrap' as const, overflowWrap: 'anywhere' as const }),
  };
  return (
    <View
      style={{
        backgroundColor: colors.surface0,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        padding: 8,
        gap: 4,
      }}
    >
      {request.path && (
        <Words selectable as="small" bold>
          {visibleMarks(request.path)}
        </Words>
      )}
      {request.diff ? (
        textParts(shown).map(({ part: line, key }) => {
          const removed = line.startsWith('-');
          const added = line.startsWith('+');
          const backgroundColor = removed
            ? faded(colors.statusDanger, '1f')
            : added
              ? faded(colors.statusSuccess, '21')
              : undefined;
          return (
            <Words as="small" selectable key={key} style={{ ...mono, backgroundColor }}>
              {visibleMarks(removed ? '−' + line.slice(1) : line) || '\u00a0'}
            </Words>
          );
        })
      ) : (
        <Words as="small" selectable style={mono}>
          {textParts(shown.join('\n').split(/(\S+-\S+)/u)).map(({ part, key }) => (
            <Words
              key={key}
              as="small"
              style={Platform.OS === 'web' && part.includes('-') && part.length <= 24 ? noBreak : undefined}
            >
              {visibleMarks(part)}
            </Words>
          ))}
        </Words>
      )}
    </View>
  );
}
