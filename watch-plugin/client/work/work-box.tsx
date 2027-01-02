import { useDraft, useWritten } from './draft.ts';
import { useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { useRpc } from '@getpaseo/plugin/client';
import { useQuery } from '@tanstack/react-query';
import { workspaceOf } from '../../shared/need.ts';
import { hasLeft, isThere, type Lone, type Purpose, type Step } from '../../shared/work.ts';
import {
  locationKey,
  inTalk,
  readWorkContext,
  roundsHere,
  sameStop,
  unsent,
  onWork,
  owner,
  prepareWork,
  type Aim,
} from '../../shared/work-talks.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { useFollowing } from './following.tsx';
import { calledOf, stepOwner } from './model.ts';
import { useScreen, Words } from './parts.tsx';
import { NotSaved, OwnBox } from './writing.tsx';

export function Chat({ agent }: { agent: string }) {
  const { say, work } = useScreen();
  const { openAgent } = useAnswering();
  const name = calledOf(work, agent, say) ?? say('holder');
  return (
    openAgent &&
    isThere(work.boards.agents[agent]) && (
      <IconButton
        act="talk"
        look="small"
        testID="work-ask-chat"
        word={say('goTo', { name })}
        short={say('goToShort')}
        onPress={() => openAgent(agent)}
      />
    )
  );
}

function Unavailable({ agent, workspace }: { agent: string | null; workspace?: string }) {
  const { say, work } = useScreen();
  const { agents } = work.boards;
  const other = Object.keys(agents).find(
    id => id !== agent && workspace && agents[id].workspaceId === workspace && isThere(agents[id]),
  );
  const name = calledOf(work, agent, say) ?? say('holder');
  const gone = agent && work.boards.agents_read && hasLeft(work.boards, agent);
  const here = agent && isThere(agents[agent], workspace);
  const reason = !agent ? 'noOwner' : gone ? 'ownerGone' : here ? 'ownerChanged' : 'ownerElse';
  return (
    <View>
      <Words as="note" tone="muted">
        {say(reason, { name })}
      </Words>
      {other && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Words as="note" style={{ flexShrink: 1 }}>
            {say('askInstead', { name: calledOf(work, other, say) ?? say('holder') })}
          </Words>
          <Chat agent={other} />
        </View>
      )}
    </View>
  );
}

function stopOf(row: Lone | Purpose, step?: Step) {
  const part = step ?? ('steps' in row ? undefined : row);
  return part && JSON.stringify([part.state, part.by, part.state_since ?? part.updated]);
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function useRecipient(row: Lone | Purpose, step?: Step, fixed?: string) {
  const { work, workspaceId, chinese } = useScreen();
  const { paused } = useAnswering();
  const { tied } = useFollowing();
  const where = onWork(work, row, step);
  const key = locationKey(where);
  const agent = owner(row, step);
  const workspace = workspaceOf(row.board);
  const available = agent && where.run && isThere(work.boards.agents[agent], workspace);
  const unknown = !where.run || (agent && !work.boards.agents_read && !isThere(work.boards.agents[agent]));
  const piece = roundsHere(tied.rows, where);
  const here = piece.filter(r => r.where.step === where.step);
  const last = here.at(-1);
  const prior = here.filter(r => inTalk(r) && r.agent === agent && (!fixed || r.talk === fixed)).at(-1);
  const [split, setSplit] = useState<string>();

  const talk = prior && prior.talk !== split ? prior.talk : null;
  const stop = stopOf(row, step);
  const pending = tied.goingOf(key, stop);
  const preparing = !!pending?.preset;
  const held = here.some(r => r.agent === agent && (!fixed || r.talk === fixed) && paused?.(r));
  const busy = held || !!pending || last?.state === 'held' || last?.state === 'sending';
  const locked = busy && !(preparing || (!pending && last?.preset));
  const box = tied.boxOf(key);
  const aim: Aim = { where, timeZone, workspaceId, agent: agent ?? '', language: chinese ? 'zh' : 'en', talk };
  const failed = unsent(piece).filter(r => !fixed || r.talk === fixed);
  const lost = tied.lostOf(key);
  return {
    agent,
    workspace,
    available,
    aim,
    last,
    key,
    prior,
    talk,
    setSplit,
    box,
    locked,
    preparing,
    held,
    stop,
    busy,
    failed,
    lost,
    unknown,
  };
}

export function useWorkAsk(row: Lone | Purpose, step?: Step, preset?: string) {
  const { tied } = useFollowing();
  const { aim, available, busy, preparing, failed, lost, last, key, stop } = useRecipient(row, step);
  const lostStep =
    !step && 'steps' in row && row.steps.some(s => tied.lostOf(locationKey({ ...aim.where, step: s.id })));
  const ready = tied.ready && available && !busy;
  const send = ready
    ? (said: string) => {
        if (preset === undefined || said === preset) tied.send(aim, undefined, said, stop);
      }
    : undefined;
  const missed = preset
    ? tied.lostOf(key, stop) ||
      failed.some(r => {
        const part = step ?? ('steps' in row ? undefined : row);
        return part && r.where.step === aim.where.step && sameStop(r, part);
      })
    : lost || lostStep || failed.some(r => !r.preset);
  return { last, failed: missed, preparing, send };
}

function useTarget(row: Lone | Purpose, step?: Step, fixed?: string) {
  const target = useRecipient(row, step, fixed);
  const { aim, last, prior, available } = target;
  const written = useWritten(target.box) && !target.busy;
  const prepare = useRpc(prepareWork);
  const preview = useQuery({
    networkMode: 'always',
    queryKey: ['work-preview', aim, written, last?.press, prior?.reply?.at],
    queryFn: () => prepare(aim),
    enabled: !!available && written,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });

  return { ...target, written, preview, failed: target.failed.filter(r => !r.preset) };
}

type Target = ReturnType<typeof useTarget>;
function Along({ target, name, fixed }: { target: Target; name: string; fixed?: string }) {
  const { say } = useScreen();
  const { prior, talk, setSplit, preview } = target;
  const [expanded, expand] = useState(false);
  const join = say('joinTalk', { id: prior?.number ? `C${prior.number}` : say('talkHead') });
  const start = say('splitTalk');
  const toggle = say(expanded ? 'hideAlong' : 'seeAlong', { name });
  return (
    <>
      {prior && !fixed && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Words as="small" tone="muted">
            {talk ? join : start}
          </Words>
          <IconButton
            act={talk ? 'ask' : 'reply'}
            look="small"
            word={talk ? start : join}
            short={talk ? start : join}
            testID="work-ask-split"
            onPress={() => setSplit(talk ?? undefined)}
          />
        </View>
      )}
      {preview.isError ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Words as="note" tone="danger" style={{ flex: 1 }}>
            {say('noPreview')}
          </Words>
          <IconButton
            act="reply"
            look="small"
            testID="work-ask-retry"
            word={say('retryPreview')}
            short={say('retryPreview')}
            onPress={() => void preview.refetch()}
          />
        </View>
      ) : (
        <IconButton
          act={expanded ? 'fold' : 'unfold'}
          look="small"
          word={toggle}
          short={toggle}
          style={{ alignSelf: 'flex-start', maxWidth: '100%' }}
          testID="work-ask-preview"
          onPress={() => expand(!expanded)}
        />
      )}
      {expanded && preview.data && <Enclosure along={preview.data.along} />}
    </>
  );
}

// Read one immutable enclosure when opened, not all of them on every poll of the work list.
export function SentContext({ press }: { press: string }) {
  const { say, workspaceId } = useScreen();
  const [open, setOpen] = useState(false);
  const read = useRpc(readWorkContext);
  const query = useQuery({
    networkMode: 'always',
    queryKey: ['work-sent-context', workspaceId, press],
    queryFn: () => read({ workspaceId, press }),
    enabled: open,
    staleTime: Infinity,
    retry: false,
  });
  const label = say(open ? 'hideAlong' : 'sentAlong');
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <IconButton
        testID="work-sent-context"
        act={open ? 'fold' : 'unfold'}
        look="small"
        word={label}
        short={label}
        onPress={() => setOpen(!open)}
      />
      {open && query.data && <Enclosure along={query.data.along} />}
      {open && (query.isError || query.data === null) && (
        <Words as="note" tone="danger">
          {say('contextUnavailable')}
        </Words>
      )}
    </View>
  );
}

function Enclosure({ along }: { along: string }) {
  const { say, colors } = useScreen();
  const [show, setShow] = useState(false);
  const cut = along.lastIndexOf('\n\n');
  const label = say(show ? 'sectionLess' : 'replyInstructions');
  return (
    <ScrollView
      style={{ maxHeight: 220, backgroundColor: colors.surface2, borderRadius: 8 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ padding: 10, gap: 6 }}>
        <Words as="note" testID="work-ask-along" style={{ lineHeight: 23 }}>
          {cut < 0 ? along : along.slice(0, cut)}
        </Words>
        {cut >= 0 && (
          <IconButton
            testID="work-ask-instructions"
            act={show ? 'fold' : 'unfold'}
            look="small"
            word={label}
            short={label}
            onPress={() => setShow(!show)}
            style={{ alignSelf: 'flex-start' }}
          />
        )}
        {show && (
          <Words as="small" tone="muted" testID="work-ask-command">
            {along.slice(cut + 2)}
          </Words>
        )}
      </View>
    </ScrollView>
  );
}

function Failed({ target: { failed, lost, box, available, locked } }: { target: Target }) {
  const { say } = useScreen();
  const text = useDraft(failed.length || lost ? box : undefined);
  if (!failed.length && !lost) return null;
  const shown = available && !locked ? text : '';
  const rows = new Map(failed.map(({ said, press }) => [said, press]));
  if (lost && text) rows.set(text, 'draft');
  rows.delete(shown);
  return (
    <ScrollView style={{ maxHeight: 120 }} keyboardShouldPersistTaps="handled">
      <Words as="note" tone="danger">
        {say('workMissed')}
      </Words>
      {[...rows].map(([said, press]) => (
        <View key={press} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
          <Words as="note" style={{ flex: 1 }}>
            {said}
          </Words>
          <CopyButton text={said} does="copyWritten" side="above" testID="work-ask-copy" />
        </View>
      ))}
    </ScrollView>
  );
}

const hintFor = (talk: string | null, step?: Step) => (talk ? 'goOnHint' : step ? 'askStep' : 'askPiece');

export function useWorkBox(row: Lone | Purpose, step?: Step, fixed?: string, focus?: boolean | number) {
  const { say, work } = useScreen();
  const { tied } = useFollowing();
  const target = useTarget(row, step, fixed);
  if (target.held) return {};
  const { agent, workspace, available, aim, preview, key, talk, box, locked, written, unknown } = target;
  if (!available)
    return {
      above: (
        <>
          <Failed target={target} />
          {!unknown && <Unavailable agent={owner(row, step, s => stepOwner(work, s))} workspace={workspace} />}
        </>
      ),
    };
  const name = calledOf(work, agent, say) ?? say('holder');
  const hint = say(hintFor(talk, step), { name });
  const send =
    written && preview.data
      ? () => {
          tied.send(aim, preview.data, box.value);
        }
      : undefined;
  const above = (
    <View style={{ paddingBottom: 8 }}>
      <Failed target={target} />
      {written && <Along target={target} name={name} fixed={fixed} />}
      {tied.ready && (
        <OwnBox
          key={key + locked}
          box={locked ? { value: '' } : box}
          focus={focus}
          editable={!locked}
          testID="work-ask-box"
          label={hint}
          hint={locked ? say('goOnOut') : hint}
          send={send}
        />
      )}
      {tied.unsaved(key) && <NotSaved />}
    </View>
  );
  const act = (
    <IconButton
      act="send"
      look="main"
      testID="work-ask-send"
      off={!send}
      word={say(written ? 'sendTalkDoes' : 'sendNoWords', { name })}
      short={say(written ? 'sendOwn' : 'sendNoWords')}
      onPress={() => send?.()}
    />
  );
  return { above, act };
}
