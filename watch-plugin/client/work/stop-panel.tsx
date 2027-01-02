import { Icon } from '@getpaseo/plugin/client/ui';
import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { IconButton, waitAction } from './acts.tsx';
import type { Halt } from './halts.ts';
import { dayTime } from './model.ts';
import { isDark, Press, useScreen, Words } from './parts.tsx';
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

export function useStopPanel(row: Halt, surface: Surface, go?: () => void, lead?: boolean, enabled = true) {
  const { say } = useScreen();
  const actions = useStopCard(row, enabled);
  if (!actions) return undefined;
  const { id } = row;
  const card = actions.card(id);
  const open = actions.open();
  const shown = open?.row.id === id && open.surface === surface;
  const entries = card?.entries ?? [];
  const ready = entries.filter(entry => entry.phase !== 'gone' && entry.phase !== 'sent');
  const text = card?.unread ? undefined : (ready[0] ?? entries[0])?.text;
  const view = { actions, row, surface, shown, lead: !open && !!lead, go, text };
  const closed = shown ? undefined : closedState(entries, text);
  const note = !shown && closedNote(card?.unread, closed?.gone);
  return {
    act: closed?.counting ? <TakeBack actions={actions} id={id} entry={closed.counting} /> : stopHeader(view, say),
    summary: closed?.status ? <StopStatus entry={closed.status} closed /> : note && <Words>{say(note)}</Words>,
    preview: closed?.preview,
    shown,
    readable: !!card && !card.unread,
    count: ready.length,
    files: text?.files?.length,
    detail: shown && <StopBody id={id} actions={actions} go={go} />,
  };
}

function closedNote(unread?: boolean, gone?: boolean) {
  return unread ? 'stopUnread' : gone ? 'stopGone' : undefined;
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

function StopStatus({ entry, closed }: { entry: Entry; closed?: boolean }) {
  const { say } = useScreen();
  const counting = entry.phase === 'holding';
  return (
    <Words
      as={counting && !closed ? 'body' : 'small'}
      tone={counting ? 'plain' : 'muted'}
      accessibilityLiveRegion="polite"
    >
      {entry.phase === 'holding' && entry.action
        ? say('stopHolding', { action: say(labels[entry.action]) })
        : entry.phase === 'sent'
          ? say('stopSent')
          : say('stopChecking')}
    </Words>
  );
}

function StopBody({ id, actions, go }: { id: string; actions: Actions; go?: () => void }) {
  const { colors, say, phone, width } = useScreen();
  const card = actions.card(id);
  const entries = card?.entries ?? [];
  const main = entries.find(
    entry =>
      ['ready', 'failed'].includes(entry.phase) &&
      entry.text.kind !== 'chat' &&
      (entry.text.kind === 'error' || entry.whole || !hiddenLines(entry.text)),
  );
  const chat = go && <Chat go={go} />;
  const chatBelow = phone || (width ?? 390) < 360 || entries.at(-1)?.phase === 'holding';
  if (!card) return null;
  if (card.unread || !entries.length)
    return (
      <View style={{ borderTopWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        {entries.map(entry => (
          <StopStatus key={entry.text.id} entry={entry} />
        ))}
        <Words>{say(card.unread ? 'stopUnread' : 'stopGone')}</Words>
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
            <Words bold>
              <Words tone="muted" style={{ fontWeight: '400' }}>
                {index + 1}／{entries.length}
              </Words>
              {'  '}
              {requestName(entry.text, say)}
            </Words>
          )}
          <StopEntry
            id={id}
            actions={actions}
            entry={entry}
            main={main === entry}
            chat={!chatBelow && index === entries.length - 1 && chat}
          />
        </View>
      ))}
      {chatBelow && chat}
    </View>
  );
}

function requestName(request: StopText, say: ReturnType<typeof useScreen>['say']) {
  const count = request.files?.length ?? 0;
  return count > 1 ? say('stopFileCount', { count }) : (request.name ?? say('seeWhy'));
}

function Chat({ go }: { go: () => void }) {
  const { say, colors, phone } = useScreen();
  const word = say('stopChat');
  return (
    <Press
      label={word}
      testID="work-stop-chat"
      onPress={go}
      style={{ alignSelf: 'flex-start', height: phone ? 44 : 32, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    >
      <Icon name="MessageSquare" size={16} color={colors.foregroundMuted} />
      <Words tone="muted">{word}</Words>
    </Press>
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
  const { say, phone, width } = useScreen();
  if (entry.text.kind === 'chat' && entry.phase === 'ready')
    return (
      <>
        <RequestHeading request={entry.text} />
        <Words tone="muted">{say('stopInChat')}</Words>
        {chat}
      </>
    );
  const { text, previous, phase } = entry;
  const remaining = entry.whole ? 0 : hiddenLines(text);
  const expand = remaining && phase !== 'gone' && !sent(entry) ? () => actions.whole(id, entry) : undefined;
  const error = text.kind === 'error';
  const showRetry = error && ['ready', 'failed', 'holding'].includes(phase);
  const fullFooter = phone || (width ?? 390) < 360 || phase === 'holding';
  return (
    <>
      <View style={phase === 'gone' && { opacity: 0.55 }}>
        <RequestText request={text} remaining={remaining} expand={expand} previousErrorAt={entry.previousErrorAt} />
      </View>
      {previous && (
        <View>
          <Words>
            {say(entry.action === 'allow' && previous.kind === 'shell' ? 'stopCommandChanged' : 'stopChanged')}
          </Words>
          <Words as="small" tone="muted">
            {say('stopBefore')} {visibleMarks(previous.text)}
          </Words>
        </View>
      )}
      {phase === 'failed' && <Words tone="danger">{say('stopFailed')}</Words>}
      {showRetry && (
        <Words as="small" tone="muted">
          {say('stopRetrySays', { text: retryText })}
        </Words>
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        {chat}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            marginLeft: 'auto',
            gap: 8,
            ...(fullFooter && { width: '100%' }),
          }}
        >
          <StopFooter id={id} actions={actions} entry={entry} main={main} remaining={remaining} />
        </View>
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
  if (entry.phase === 'gone') return <Words>{say('stopGone')}</Words>;
  if (entry.phase === 'holding')
    return (
      <View
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <StopStatus entry={entry} />
        </View>
        <View style={{ flexShrink: 0 }}>
          <TakeBack id={id} actions={actions} entry={entry} />
        </View>
      </View>
    );
  if (sent(entry)) return <StopStatus entry={entry} />;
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
  const buttons =
    entry.text.kind === 'error' ? (['retry'] as const) : remaining ? (['deny'] as const) : (['deny', 'allow'] as const);
  return (
    <>
      {buttons.map(action => {
        const label = say(labels[action]);
        return (
          <IconButton
            key={action}
            act={action === 'deny' ? 'drop' : action}
            look={main && action !== 'deny' ? 'lead' : 'end'}
            word={label}
            short={label}
            testID={`work-stop-${action}`}
            onPress={() => actions.start(id, entry, action)}
          />
        );
      })}
      {!!remaining && (
        <Words as="small" tone="muted">
          {say('stopReadAll')}
        </Words>
      )}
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

function RequestHeading({ request, previousErrorAt }: { request: StopText; previousErrorAt?: string }) {
  const { work, say } = useScreen();
  const place = request.files?.join('\n') ?? request.path ?? request.tool;
  let label = place && visibleMarks(place);
  if (label && request.kind === 'shell') label = say('stopRunsIn', { folder: label });
  if (request.at) {
    const at = request.at;
    const day = dayTime(at, work.at, say);
    const precise =
      previousErrorAt && Math.floor(Date.parse(previousErrorAt) / 60_000) === Math.floor(Date.parse(at) / 60_000);
    const time = precise ? day + ':' + String(new Date(at).getSeconds()).padStart(2, '0') : day;
    label = say('stopErrorAt', { time });
  }
  return (
    label && (
      <Words
        selectable
        as="small"
        tone="muted"
        style={{
          paddingHorizontal: 12,
          paddingTop: 8,
          ...(Platform.OS === 'web' && { overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }),
        }}
      >
        {label}
      </Words>
    )
  );
}

function MoreLines({ remaining, expand }: { remaining: number; expand: () => void }) {
  const { say, colors, phone } = useScreen();
  const label = say('stopOtherLines', { count: remaining });
  return (
    <Press
      testID="work-stop-more"
      label={label}
      onPress={expand}
      hover={colors.surface2}
      style={{
        minHeight: phone ? 44 : 36,
        flexDirection: 'row',
        gap: 6,
        alignItems: 'center',
        justifyContent: 'center',
        borderTopWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Words bold>{label}</Words>
      <Icon name="ChevronDown" size={14} color={colors.foreground} />
    </Press>
  );
}

function RequestText({
  request,
  remaining,
  expand,
  previousErrorAt,
}: {
  request: StopText;
  remaining: number;
  expand?: () => void;
  previousErrorAt?: string;
}) {
  const { colors } = useScreen();
  const lines = request.text.split('\n');
  const shown = remaining ? lines.slice(0, 12) : lines;
  const mono = {
    fontFamily:
      Platform.OS === 'web'
        ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
        : Platform.OS === 'ios'
          ? 'Menlo'
          : 'monospace',
    ...(Platform.OS === 'web' && { whiteSpace: 'pre-wrap' as const, overflowWrap: 'anywhere' as const }),
  };
  const noBreak = { ...mono, whiteSpace: 'nowrap' };
  return (
    <View
      style={{
        backgroundColor: isDark(colors.surface0) ? colors.surface0 : '#fff',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: 'hidden',
      }}
    >
      <RequestHeading request={request} previousErrorAt={previousErrorAt} />
      <View style={{ paddingTop: 6, paddingBottom: expand ? 0 : 10 }}>
        {request.diff ? (
          textParts(shown).map(({ part: line, key }) => {
            const removed = line.startsWith('-');
            const backgroundColor = removed ? '#e5837a1f' : line.startsWith('+') ? '#6cb17b22' : undefined;
            return (
              <Words as="small" selectable key={key} style={{ ...mono, backgroundColor, paddingHorizontal: 12 }}>
                {visibleMarks(removed ? '−' + line.slice(1) : line) || '\u00a0'}
              </Words>
            );
          })
        ) : (
          <Words as="small" selectable style={{ ...mono, paddingHorizontal: 12 }}>
            {textParts(shown.join('\n').split(/(\S+-\S+)/u)).map(({ part, key }) =>
              Platform.OS === 'web' && part.includes('-') && part.length <= 24 ? (
                <Words key={key} as="small" style={noBreak}>
                  {visibleMarks(part)}
                </Words>
              ) : (
                visibleMarks(part)
              ),
            )}
          </Words>
        )}
      </View>
      {expand && <MoreLines remaining={remaining} expand={expand} />}
    </View>
  );
}
