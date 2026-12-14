import { type PluginComposerPillItemProps, type PluginComposerPillPopoverProps, type PluginWorkspaceLayout, useRpc, useWorkspaceLayout } from '@getpaseo/plugin/client';
import { ComposerPill } from '@getpaseo/plugin/client/ui';
import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { cardRecord } from '../shared/card.ts';
import { ICON } from './icon.ts';
import { pill, STUCK, summary } from './model.ts';
import { QUERY } from './pane.tsx';
import { button, chip, row, words, type Ui } from './views.tsx';

function useRecord(agentId: string) {
  const read = useRpc(cardRecord);
  return useQuery({ queryKey: [QUERY, 'record', agentId, ''], queryFn: () => read({ agentId }), refetchInterval: 5000 });
}

function showSide(workspace: PluginWorkspaceLayout) {
  workspace.explorer.show();
  workspace.open({ panelId: 'blueprint' }, { placement: { type: 'explorer' } });
}

export function CardSummary({ theme, layout, workspaceId, agentId, close }: PluginComposerPillPopoverProps) {
  const ui: Ui = { theme, compact: layout.compact };
  const workspace = useWorkspaceLayout(workspaceId);
  const read = useRecord(agentId).data;
  if (read?.state !== 'record') return <View testID="pill-summary" style={{ padding: 12 }}>{words(ui, '讀不到卡片', { muted: true })}</View>;
  const { name, done, total, open, stuck, waiting } = summary(read.record);
  return (
    <View testID="pill-summary" style={{ padding: 12, gap: 8 }}>
      {words(ui, read.origin === 'dispatch' ? '派工卡片' : '目前的卡片', { muted: true, small: true })}
      {words(ui, name, { bold: true, id: 'pill-summary-title' })}
      {row(<>
        {chip(ui, `完成 ${done}/${total}`)}
        {stuck.length ? chip(ui, `▲ 卡住 ${stuck.length}`, 'bad') : words(ui, '沒有卡住', { muted: true, small: true })}
        {open.length ? chip(ui, `？等你回答 ${open.length}`, 'warn') : null}
      </>)}
      {stuck.length ? words(ui, `卡住：${stuck.map(item => `${item.ticket ?? ''} ${STUCK[item.kind] ?? item.kind}`).join('・')}`, { muted: true, small: true }) : null}
      {waiting.length ? words(ui, `等待（不算卡住）：${waiting.map(ticket => `${ticket.id} 等 ${ticket.waitsFor}`).join('・')}`, { tone: 'accent', small: true }) : null}
      {row(<>
        {button(ui, 'pill-open-side', '打開側欄', () => { showSide(workspace); close(); }, { primary: true })}
        {button(ui, 'pill-open-center', '在中間開 ↗', () => {
          workspace.open({ panelId: 'blueprint', params: { agentId, cardId: read.record.card.id } }, { placement: { type: 'focused' } });
          close();
        })}
      </>)}
    </View>
  );
}

export function CardPill({ workspaceId, agentId, openPopover }: PluginComposerPillItemProps) {
  const workspace = useWorkspaceLayout(workspaceId);
  const shown = pill(useRecord(agentId));
  if (!shown) return null;
  return <ComposerPill icon={ICON} label={shown.label} title={shown.title} onPress={() => (shown.ready ? openPopover(CardSummary) : showSide(workspace))} />;
}
