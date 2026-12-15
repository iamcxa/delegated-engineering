import type { ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { FlowRun } from '../shared/runs.ts';
import { flowName, stageName } from './flow-model.ts';
import type { FlowSession } from './flow-session.ts';
import { prWord, spanWord, statusWord } from './runs-model.ts';

// What the flow screen lends these views: its colours, type and pressable, so both are drawn alike.
export type Kit = {
  t: { fg: string; muted: string; border: string; strong: string; card: string; field: string; warn: string; ok: string; accent: string; tintWarn: string };
  text: object; small: object; muted: object; raw: object;
  icon: (name: string, color?: string, size?: number) => ReactNode;
  press: (id: string, onPress: () => unknown, child: ReactNode, style?: object, disabled?: boolean) => ReactNode;
  narrow: boolean;
};

const row = { flexDirection: 'row', alignItems: 'center' } as const;
const stepWord = (run: FlowRun) => (run.stage ? stageName(run.workflow, run.stage) : '沒有步驟');
const timeWord = (run: FlowRun) => (run.stage_minutes === null ? '時間不明' : spanWord(run.stage_minutes));
const keyOf = (run: FlowRun) => `${run.workflow}/${run.slug}`;

function person(kit: Kit, label: string, agent: FlowRun['worker']) {
  const on = agent?.status === 'running' || agent?.status === 'initializing';
  return (
    <View style={{ ...row, gap: 5 }}>
      <Text style={{ ...kit.muted, width: 40 }}>{label}</Text>
      {agent && <View style={{ width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: on ? kit.t.ok : kit.t.muted, backgroundColor: on ? kit.t.ok : 'transparent' }} />}
      <Text numberOfLines={1} style={{ ...(agent ? kit.small : kit.muted), flexShrink: 1 }}>{agent ? agent.name ?? agent.id.slice(0, 8) : '沒有'}</Text>
    </View>
  );
}

// What the reading could not tell, said once above the runs.
function notes(kit: Kit, session: FlowSession) {
  const read = session.running;
  const lines = !read ? [] : [
    ...(session.runsFailed ? ['最新一次沒有讀到；下面是上一次讀到的。'] : []),
    ...(read.watched ? [] : ['看守沒有看這個專案，看不出哪些停住了；只標出等你決定的。']),
    ...(read.unread ? [`有 ${read.unread} 項讀不到，數字可能不完整。`] : []),
  ];
  return lines.map(line => <Text key={line} testID="runs-note" style={{ ...kit.small, color: kit.t.warn }}>{line}</Text>);
}

// Shown in place of the runs while there are none to show.
function waiting(kit: Kit, session: FlowSession) {
  if (session.running) return null;
  return <Text testID="runs-waiting" style={{ ...kit.muted, padding: 16 }}>{session.runsReading ? '正在讀進行中的工作…' : session.runsFailed ? '讀不到進行中的工作。' : '還沒讀到進行中的工作。'}</Text>;
}

const again = (kit: Kit, session: FlowSession) => kit.press('runs-again', () => session.loadRuns(),
  <View style={{ ...row, gap: 4 }}>{kit.icon('refresh', kit.t.muted, 12)}<Text style={kit.muted}>{session.runsReading ? '讀取中…' : '重新整理'}</Text></View>,
  { borderWidth: 1, borderColor: kit.t.border, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 6 }, session.runsReading);

/* The runs of one step, beside the drawing. */
export function runList(kit: Kit, session: FlowSession, workflow: string, stage: string) {
  const read = session.running;
  const runs = read?.runs.filter(run => run.workflow === workflow && run.stage === stage) ?? [];
  const stuck = runs.filter(run => run.stuck).length;
  const card = (run: FlowRun) => (
    <View key={keyOf(run)} testID={`run-${run.slug}`} style={{ borderWidth: 1, borderColor: run.stuck ? kit.t.warn : kit.t.border, backgroundColor: run.stuck ? kit.t.tintWarn : 'transparent', borderRadius: 8, padding: 10, gap: 4 }}>
      <Text numberOfLines={2} style={{ ...kit.text, fontWeight: '600' }}>{run.title}</Text>
      {run.title !== run.slug && <Text numberOfLines={1} style={kit.raw}>{run.slug}</Text>}
      <Text style={kit.small}>在這一步 {timeWord(run)}</Text>
      {person(kit, '工作者', run.worker)}
      {person(kit, 'FO', run.first_officer)}
      <Text style={kit.muted}>{prWord(run)}</Text>
      <Text testID={`why-${run.slug}`} style={{ ...kit.small, color: run.stuck ? kit.t.warn : kit.t.muted }}>{statusWord(run, read?.limit ?? null)}</Text>
    </View>
  );
  return (
    <>
      <View style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: kit.t.border, gap: 6 }}>
        <View style={{ ...row, justifyContent: 'space-between' }}>
          <Text style={kit.muted}>{flowName(workflow)} · 這一步進行中的工作</Text>
          {kit.press('runs-close', () => session.openRuns(null), <View style={{ ...row, gap: 4 }}>{kit.icon('x', kit.t.muted, 13)}<Text style={kit.muted}>{kit.narrow ? '關閉' : '關閉 Esc'}</Text></View>,
            { borderWidth: 1, borderColor: kit.t.border, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 6 })}
        </View>
        <Text testID="runs-title" style={{ ...kit.text, fontSize: 18, lineHeight: 24, fontWeight: '600' }}>{stage ? stageName(workflow, stage) : '沒有步驟'}</Text>
        {!session.flow?.stages.some(item => item.name === stage) && <Text testID="runs-off-page" style={kit.muted}>流程圖上沒有這一步。</Text>}
        {!!read && <Text style={kit.small}>{runs.length} 件{stuck ? <Text style={{ color: kit.t.warn }}>，其中 {stuck} 件卡住</Text> : ''}</Text>}
        {notes(kit, session)}
      </View>
      <ScrollView testID="runs-body" style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
        {waiting(kit, session)}
        {!!read && !runs.length && <Text style={kit.muted}>這一步現在沒有工作。</Text>}
        {runs.filter(run => run.started || run.stuck).map(card)}
        {runs.some(run => !run.started && !run.stuck) && <Text style={{ ...kit.muted, marginTop: 4 }}>還沒開始</Text>}
        {runs.filter(run => !run.started && !run.stuck).map(card)}
      </ScrollView>
    </>
  );
}

const COLUMNS: [label: string, width: number | undefined][] = [['流程', 56], ['工作', undefined], ['步驟', 84], ['在這一步', 92], ['誰在做', 210], ['狀態', 250]];

/* Every running card of the project's flows, stuck first. */
export function runTable(kit: Kit, session: FlowSession) {
  const read = session.running;
  const runs = read?.runs ?? [];
  const live = runs.filter(run => run.started || run.stuck);
  const idle = runs.filter(run => !run.started && !run.stuck);
  const stuck = runs.filter(run => run.stuck).length;
  const cell = (width: number | undefined, child: ReactNode, key: string) => <View key={key} style={width === undefined ? { flex: 1, minWidth: 0 } : { width }}>{child}</View>;
  const line = (run: FlowRun) => {
    const who = <View>{person(kit, '工作者', run.worker)}{person(kit, 'FO', run.first_officer)}</View>;
    const status = <Text numberOfLines={3} style={{ ...kit.small, color: run.stuck ? kit.t.warn : kit.t.muted }}>{run.stuck ? '卡住：' : ''}{statusWord(run, read?.limit ?? null)}</Text>;
    const title = <View><Text numberOfLines={2} style={{ ...kit.small, fontWeight: '600' }}>{run.title}</Text><Text style={kit.muted}>{prWord(run)}</Text></View>;
    const cells: ReactNode[] = [<Text style={kit.small}>{flowName(run.workflow)}</Text>, title, <Text style={kit.small}>{stepWord(run)}</Text>, <Text style={kit.small}>{timeWord(run)}</Text>, who, status];
    return kit.press(`row-${keyOf(run)}`, () => session.openRun(run.workflow, run.stage), kit.narrow
      ? <View style={{ gap: 4 }}>{title}<Text style={kit.small}>{flowName(run.workflow)} · {stepWord(run)} · {timeWord(run)}</Text>{who}{status}</View>
      : <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>{cells.map((child, index) => cell(COLUMNS[index][1], child, COLUMNS[index][0]))}</View>,
      { borderBottomWidth: 1, borderBottomColor: kit.t.border, paddingVertical: 8, paddingHorizontal: 10, borderLeftWidth: 3, borderLeftColor: run.stuck ? kit.t.warn : 'transparent', backgroundColor: run.stuck ? kit.t.tintWarn : 'transparent' });
  };
  return (
    <View testID="runs-table" style={{ flex: 1, minWidth: 0 }}>
      <View style={{ paddingTop: 16, paddingHorizontal: kit.narrow ? 16 : 24, paddingBottom: 8, gap: 4 }}>
        <View style={{ ...row, gap: 12, flexWrap: 'wrap' }}><Text style={{ ...kit.text, fontSize: 20, lineHeight: 26, fontWeight: '600' }}>進行中總表</Text>{again(kit, session)}</View>
        {!!read && <Text testID="runs-summary" style={{ ...kit.text, color: kit.t.muted }}>進行中 {live.length} 件，<Text style={{ color: stuck ? kit.t.warn : kit.t.muted }}>卡住 {stuck} 件</Text>；還沒開始 {idle.length} 件。點一列看它在流程圖的哪一步。</Text>}
        {notes(kit, session)}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: kit.narrow ? 16 : 24, paddingBottom: 16 }}>
        {waiting(kit, session)}
        {!!read && !kit.narrow && <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 4, paddingLeft: 13, paddingRight: 10, borderBottomWidth: 1, borderBottomColor: kit.t.strong }}>
          {COLUMNS.map(([label, width]) => cell(width, <Text style={kit.muted}>{label}</Text>, label))}
        </View>}
        {!!read && !live.length && <Text style={{ ...kit.muted, padding: 10 }}>現在沒有進行中的工作。</Text>}
        {live.map(line)}
        {idle.length > 0 && kit.press('runs-unstarted', () => session.toggleUnstarted(), <Text style={kit.muted}>{session.ui.unstarted ? '收起' : '顯示'}還沒開始的 {idle.length} 件</Text>,
          { alignSelf: 'flex-start', marginTop: 10, borderWidth: 1, borderColor: kit.t.border, borderRadius: 6, paddingVertical: 3, paddingHorizontal: 8 })}
        {session.ui.unstarted && idle.map(line)}
      </ScrollView>
    </View>
  );
}
