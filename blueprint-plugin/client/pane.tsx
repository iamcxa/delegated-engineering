import { type PluginWorkspacePanelProps, useAgent, useRpc, useTabState, useWorkspaceLayout } from '@getpaseo/plugin/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { z } from 'zod';
import { cardList, cardRecord, cardUnbind, cardUse, questionAnswer, type CardRecord } from '../shared/card.ts';
import { focusedAgent, matching, outline } from './model.ts';
import { box, button, cardView, chip, listView, row, words, type Answering, type Ui } from './views.tsx';

export const paneParams = z.object({ agentId: z.string().optional(), cardId: z.string().optional() });
type Params = z.infer<typeof paneParams>;

const paneState = z.object({
  // The agent (side pane) or the opening (center tab) this state belongs to; another one starts again.
  key: z.string(),
  screen: z.enum(['own', 'list', 'detail']),
  search: z.string(),
  selected: z.string().nullable(),
  mode: z.enum(['map', 'list']),
});
type PaneState = z.infer<typeof paneState>;

type Notice = { agent: string | null; tone: 'good' | 'bad'; text: string; next?: string };
// `from` is the view it was opened on (`own`, `list`, or `detail:<card>`); leaving that view dismisses it.
type Confirm = { agent: string; from: string } & ({ kind: 'use'; card: string; name: string } | { kind: 'unbind' });

export const QUERY = 'blueprint';

export function BlueprintPanel({ theme, layout, workspaceId, params, revision, tab }: PluginWorkspacePanelProps<Params>) {
  const ui: Ui = { theme, compact: layout.compact };
  const workspace = useWorkspaceLayout(workspaceId);
  const focused = useWorkspaceLayout(workspaceId, focusedAgent);
  const center = params.agentId !== undefined;
  const [last, setLast] = useState<string | null>(null);
  if (!center && focused && focused !== last) setLast(focused);
  const agentId = center ? params.agentId! : focused ?? last;

  const key = center ? `center:${revision}` : `side:${agentId ?? ''}`;
  const [stored, store] = useTabState<PaneState>(tab, paneState, { key: '', screen: 'own', search: '', selected: null, mode: 'map' });
  const state: PaneState = stored.key === key ? stored
    : center
      ? { ...stored, key, screen: params.cardId ? 'detail' : 'list', selected: params.cardId ?? stored.selected }
      : { key, screen: 'own', search: '', selected: null, mode: stored.mode };
  useEffect(() => { if (state !== stored) store(state); }, [key]);
  const set = (change: Partial<PaneState>) => store({ ...state, ...change });
  // A settling action reads the pane as it is now, not as it was when the action began.
  const [latest] = useState({ key, state });
  latest.key = key;
  latest.state = state;

  const agent = useAgent(agentId ?? '', entity => ({ title: entity.title, parent: entity.parentAgentId }));
  const parentTitle = useAgent(agent?.parent ?? '', entity => entity.title);
  const name = agent?.title ?? agentId ?? '';

  const readRecord = useRpc(cardRecord);
  const readList = useRpc(cardList);
  const sendUse = useRpc(cardUse);
  const sendUnbind = useRpc(cardUnbind);
  const sendAnswer = useRpc(questionAnswer);
  const queries = useQueryClient();

  const own = useQuery({
    queryKey: [QUERY, 'record', agentId, ''], queryFn: () => readRecord({ agentId: agentId! }),
    enabled: agentId !== null, refetchInterval: 5000,
  });
  const detail = useQuery({
    queryKey: [QUERY, 'record', agentId, state.selected], queryFn: () => readRecord({ agentId: agentId!, cardId: state.selected! }),
    enabled: agentId !== null && state.screen === 'detail' && state.selected !== null, refetchInterval: 5000,
  });
  const list = useQuery({
    queryKey: [QUERY, 'list', agentId], queryFn: () => readList({ agentId: agentId! }),
    enabled: agentId !== null && state.screen === 'list', refetchInterval: 15000,
  });

  const [form, setForm] = useState<Record<string, { picked?: string; typed?: string }>>({});
  const [sending, setSending] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ question: string; error: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const view = state.screen === 'detail' ? `detail:${state.selected}` : state.screen;
  const asked = confirm?.agent === agentId && confirm.from === view ? confirm : null;
  if (confirm && !asked) setConfirm(null);

  // Two agents can hold one card, so every record on screen is read again.
  const reread = () => queries.invalidateQueries({ queryKey: [QUERY] });

  // Every worktree numbers its questions from Q1, so a pick, typed words and a send belong to one agent's card.
  const answeringFor = (card: string): Answering => {
    const scope = `${agentId}/${card}/`;
    const at = (question: string) => scope + question;
    return {
      picked: question => form[at(question)]?.picked,
      typed: question => form[at(question)]?.typed ?? '',
      pick: (question, letter) => setForm({ ...form, [at(question)]: { ...form[at(question)], picked: letter } }),
      type: (question, text) => setForm({ ...form, [at(question)]: { ...form[at(question)], typed: text } }),
      // Another card's send still blocks this one, without labelling any question here as sending.
      sending: sending === null ? null : sending.startsWith(scope) ? sending.slice(scope.length) : '',
      refused: refused?.question.startsWith(scope) ? { question: refused.question.slice(scope.length), error: refused.error } : null,
      send: async question => {
        const picked = form[at(question)]?.picked;
        if (!picked || !agentId) return;
        setSending(at(question));
        setRefused(null);
        try {
          const result = await sendAnswer({ agentId, questionId: question, choice: picked, words: form[at(question)]?.typed?.trim() || undefined });
          if (result.state === 'refused') setRefused({ question: at(question), error: result.error });
          await reread();
        } catch (error) {
          setRefused({ question: at(question), error: error instanceof Error ? error.message : String(error) });
        } finally {
          setSending(null);
        }
      },
    };
  };

  const change = async (ask: () => Promise<{ state: 'done' } | { state: 'refused'; error: string; next?: string }>, done: string, after: Partial<PaneState>) => {
    const origin = key;
    setBusy(true);
    setConfirm(null);
    try {
      const result = await ask();
      if (result.state === 'refused') setNotice({ agent: agentId, tone: 'bad', text: result.error, next: result.next });
      else {
        setNotice({ agent: agentId, tone: 'good', text: done });
        if (latest.key === origin) store({ ...latest.state, ...after });
      }
      await reread();
    } catch (error) {
      setNotice({ agent: agentId, tone: 'bad', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  // A card of its own makes an agent a first officer whoever made it; only an agent with no card is read from its maker.
  const worker = (read: CardRecord | undefined) => (read && read.state !== 'absent' ? read.origin === 'dispatch' || (read.origin === 'none' && !!agent?.parent) : !!agent?.parent);
  const ownCard = own.data?.state === 'record' ? own.data.record.card : own.data?.state === 'unreadable' ? own.data.card : undefined;
  const toParent = () => { if (agent?.parent) workspace.open({ panelId: 'paseo/agent', params: { agentId: agent.parent } }); };
  const parentName = parentTitle ?? agent?.parent ?? '';

  const frame = (children: ReactNode) => (
    <ScrollView testID="blueprint-pane" style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 12 : 16, gap: 10 }}>{children}</ScrollView>
  );
  if (!agentId) return frame(box(ui, words(ui, '先點一個 agent 的分頁，這裡會跟著它顯示它的卡片。', { muted: true }), { id: 'state-no-agent' }));

  const isWorker = worker(own.data);
  const noMap = own.data?.state === 'absent' ? own.data : undefined;
  const agentLine = row(<>
    {words(ui, name, { bold: true, id: 'agent-title' })}
    {chip(ui, isWorker ? '工人' : 'FO', isWorker ? 'plain' : 'accent', 'agent-role')}
    {!noMap && isWorker && agent?.parent ? words(ui, `${own.data && own.data.state !== 'absent' && own.data.origin === 'dispatch' ? '派工卡片' : '沒有派工卡片'}，來自 ${parentName}`, { muted: true, small: true, id: 'agent-provenance' }) : null}
  </>, 'agent-line');

  if (noMap) return frame(<>
    {agentLine}
    {box(ui, <>
      {words(ui, '這個 repo 沒有藍圖地圖', { bold: true })}
      {words(ui, `找過：${noMap.looked.join('、')}`, { muted: true, small: true, id: 'no-map-looked' })}
      {words(ui, '地圖放在別處的話，到 Paseo 設定裡的 Blueprint 填「地圖檔」路徑。', { muted: true, small: true })}
    </>, { id: 'state-no-map' })}
  </>);

  const shown = notice?.agent === agentId ? notice : null;
  const noticeBox = shown ? box(ui, <>
    {words(ui, shown.text, { tone: shown.tone })}
    {shown.next ? words(ui, shown.next, { muted: true, small: true, id: 'notice-next' }) : null}
    {button(ui, 'notice-close', '知道了', () => setNotice(null))}
  </>, { id: `notice-${shown.tone}`, tone: shown.tone, alert: shown.tone === 'bad' }) : null;

  const confirmBox = !asked ? null : asked.kind === 'unbind' ? box(ui, <>
    {words(ui, `解除「${name}」和「${ownCard?.name ?? ownCard?.id ?? ''}」的綁定？`, { bold: true })}
    {words(ui, `只解除 ${name} 這一個 agent 的目前卡片；卡片上的步驟、提問、紀錄都留著。`, { muted: true, small: true })}
    {row(<>
      {button(ui, 'confirm-cancel', '取消', () => setConfirm(null))}
      {button(ui, 'confirm-unbind', '解除綁定', () => change(() => sendUnbind({ agentId: asked.agent }), `${name} 已解除綁定。`, { screen: center ? 'list' : 'own' }), { primary: true })}
    </>)}
  </>, { id: 'confirm-unbind-box', tone: 'warn' }) : box(ui, <>
    {words(ui, `${ownCard ? '換掉' : '設定'}「${name}」的卡片？`, { bold: true })}
    {words(ui, `現在：${ownCard?.name ?? ownCard?.id ?? '（還沒有卡片）'}`, { muted: true, small: true })}
    {words(ui, `換成：${asked.name}`, { small: true })}
    {words(ui, `只換 ${name} 這一個 agent 的目前卡片；其他 agent 的卡片都不動。`, { muted: true, small: true, id: 'confirm-only-this' })}
    {row(<>
      {button(ui, 'confirm-cancel', '取消', () => setConfirm(null))}
      {button(ui, 'confirm-use', '用這張', () => change(() => sendUse({ agentId: asked.agent, cardId: asked.card }), `${name} 現在用「${asked.name}」。`, center ? {} : { screen: 'own' }), { primary: true })}
    </>)}
  </>, { id: 'confirm-use-box', tone: 'accent' });

  const unreadable = (read: { data?: CardRecord; error?: unknown; refetch: () => unknown }, id: string) => {
    const said = read.data?.state === 'unreadable' ? read.data : undefined;
    return box(ui, <>
      {words(ui, `讀不到${isWorker && agent?.parent ? `${parentName} 派給 ${name}` : name}的卡片`, { bold: true })}
      {words(ui, said?.error ?? (read.error instanceof Error ? read.error.message : '讀取失敗'), { muted: true, id: `${id}-error` })}
      {said?.next ? words(ui, said.next, { muted: true, small: true, id: `${id}-next` }) : null}
      {row(<>
        {button(ui, `${id}-retry`, '重試', () => { void read.refetch(); }, { primary: true })}
        {isWorker ? (agent?.parent ? button(ui, 'go-parent', `請 ${parentName} 處理`, toParent) : null) : button(ui, 'pick-other', '改挑別張', () => set({ screen: 'list' }))}
      </>)}
    </>, { id, tone: 'bad', alert: true });
  };
  const loading = (id: string) => box(ui, words(ui, `讀取 ${name} 的卡片…`, { muted: true }), { id });

  if (state.screen === 'list') {
    const cards = list.data?.state === 'listed' ? list.data.cards : [];
    const found = matching(cards, state.search);
    const rows = state.mode === 'map' && !state.search.trim() ? outline(cards) : found.map(card => ({ card, depth: 0 }));
    return frame(<>
      {agentLine}
      {noticeBox}
      {ownCard && !center ? row(button(ui, 'back-own', '← 回到目前的卡片', () => set({ screen: 'own' }))) : null}
      {list.data?.state === 'unreadable' || list.isError ? box(ui, <>
        {words(ui, '讀不到這張地圖', { bold: true })}
        {words(ui, list.data?.state === 'unreadable' ? list.data.error : list.error instanceof Error ? list.error.message : '讀取失敗', { muted: true, id: 'list-error' })}
        {list.data?.state === 'unreadable' && list.data.next ? words(ui, list.data.next, { muted: true, small: true }) : null}
        {button(ui, 'list-retry', '重試', () => { void list.refetch(); }, { primary: true })}
      </>, { id: 'list-unreadable', tone: 'bad', alert: true })
        : !list.data ? loading('list-loading')
          : listView(ui, {
            cards: rows, search: state.search, selected: state.selected, current: ownCard?.id, mode: state.mode,
            setSearch: text => set({ search: text }), setMode: mode => set({ mode }),
            open: card => set({ screen: 'detail', selected: card }),
          })}
    </>);
  }

  if (state.screen === 'detail') {
    const read = detail.data;
    const mine = read?.state === 'record' && read.own;
    return frame(<>
      {agentLine}
      {row(<>
        {button(ui, 'back-list', '← 返回清單', () => set({ screen: 'list' }))}
        {read?.state === 'record' && !center ? button(ui, 'open-center', '在中間開 ↗', () => workspace.open({ panelId: 'blueprint', params: { agentId, cardId: read.record.card.id } }, { placement: { type: 'focused' } })) : null}
        {mine ? chip(ui, isWorker ? '派工卡片' : '目前的卡片', 'accent', 'detail-current') : null}
        {read?.state === 'record' && !mine && !isWorker
          ? button(ui, 'use-card', '用這張', () => setConfirm({ agent: agentId, from: view, kind: 'use', card: read.record.card.id, name: read.record.card.name ?? read.record.card.id }), { primary: true, disabled: busy }) : null}
      </>, 'detail-bar')}
      {read?.state === 'record' && !mine ? words(ui, `只是在看，不是 ${name} 的${isWorker ? '派工卡片' : `目前卡片；按「用這張」才只換 ${name}`}。`, { muted: true, small: true, id: 'detail-viewing' }) : null}
      {confirmBox}
      {noticeBox}
      {detail.isError && read?.state === 'record' ? unreadable(detail, 'detail-unreadable') : null}
      {read?.state === 'record' ? cardView(ui, read.record, answeringFor(read.record.card.id))
        : detail.isError || read ? unreadable(detail, 'detail-unreadable') : loading('detail-loading')}
    </>);
  }

  const read = own.data;
  return frame(<>
    {agentLine}
    {read?.state === 'record' ? row(<>
      {center ? button(ui, 'open-list', '卡片清單', () => set({ screen: 'list' }))
        : button(ui, 'open-center', '在中間開 ↗', () => workspace.open({ panelId: 'blueprint', params: { agentId, cardId: read.record.card.id } }, { placement: { type: 'focused' } }))}
      {isWorker ? (agent?.parent ? button(ui, 'go-parent', `到 ${parentName} 的分頁換卡片`, toParent) : null) : <>
        {button(ui, 'switch-card', '換卡片', () => set({ screen: 'list' }), { disabled: busy })}
        {button(ui, 'unbind', '解除綁定', () => setConfirm({ agent: agentId, from: view, kind: 'unbind' }), { disabled: busy })}
      </>}
    </>, 'action-bar') : null}
    {confirmBox}
    {noticeBox}
    {own.isError && (read?.state === 'record' || read?.state === 'none') ? unreadable(own, 'state-unreadable') : null}
    {read?.state === 'record' ? cardView(ui, read.record, answeringFor(read.record.card.id))
      : read?.state === 'none' ? (isWorker ? box(ui, <>
        {words(ui, `${name} 沒有派工卡片`, { bold: true })}
        {words(ui, `${parentName} 派它的時候自己沒有卡片，所以沒有東西可以帶過來。工人不會自己選卡片，請問 ${parentName}。`, { muted: true })}
        {agent?.parent ? button(ui, 'go-parent', `到 ${parentName} 的分頁`, toParent, { primary: true }) : null}
      </>, { id: 'state-no-dispatch' }) : box(ui, <>
        {words(ui, `${name} 還沒有藍圖卡片`, { bold: true })}
        {words(ui, '這個 agent 沒有目前卡片，所以輸入框也沒有藥丸。', { muted: true })}
        {words(ui, read.error, { muted: true, small: true, id: 'state-empty-error' })}
        {read.next ? words(ui, read.next, { muted: true, small: true, id: 'state-empty-next' }) : null}
        {button(ui, 'pick-card', '選一張卡', () => set({ screen: 'list' }), { primary: true })}
        {words(ui, `選的卡片只會成為 ${name} 的目前卡片。`, { muted: true, small: true })}
      </>, { id: 'state-empty' }))
        : own.isError || read ? unreadable(own, 'state-unreadable') : loading('state-loading')}
  </>);
}
