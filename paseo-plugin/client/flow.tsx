import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import { flowRead, flowSave, type FlowStage, type FlowWorkflow } from '../shared/flow.ts';
import { END_LINE, LIMITS, atWord, boardOf, endLines, flowHasName, flowName, flowSummary, kindOf, layoutOf, moveWord, openerWord, pageOf, pillText, resultWord, skillHasName, skillTitle, skillsOf, stageName,
  troubleOf, uncapped, whoText, type Graph, type Pt, type Step } from './flow-model.ts';
import { FlowSession } from './flow-session.ts';
import { flowRuns } from '../shared/runs.ts';
import { runList, runTable } from './runs.tsx';
import { RUNS_VIEW, badgeWord, countsOf } from './runs-model.ts';

type PluginTheme = PluginWorkspacePanelProps['theme'];
type Option = [value: string, label: string];
type Tone = 'line' | 'loop' | 'handoff';

const web = Platform.OS === 'web';
const ICONS: Record<string, string> = {
  step: 'CircleDot', gate: 'OctagonPause', handoff: 'ExternalLink', hourglass: 'Hourglass', loop: 'RotateCcw', branch: 'Diamond', info: 'Info',
  warn: 'TriangleAlert', plus: 'Plus', x: 'X', chev: 'ChevronDown', check: 'Check', play: 'CirclePlay', flag: 'Flag', eye: 'Eye', layers: 'Layers',
  book: 'BookOpen', arrowR: 'ArrowRight', file: 'File', refresh: 'RefreshCw', puzzle: 'Puzzle', sliders: 'SlidersHorizontal',
};

// The host theme names surfaces and text only; the colours that carry a meaning here (his decision,
// a hand-off, a return, a warning) are this screen's own, one set for a dark host and one for a light one.
export function tokensOf(c: PluginTheme['colors']) {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c.surface0);
  const dark = !hex || (0.299 * parseInt(hex[1], 16) + 0.587 * parseInt(hex[2], 16) + 0.114 * parseInt(hex[3], 16)) < 128;
  const base = { bg: c.surface0, rail: c.surface1, card: c.surface1, field: c.surface2, border: c.border, fg: c.foreground, muted: c.foregroundMuted,
    accent: c.accent, onAccent: c.accentForeground, unsaved: c.accent, ok: c.statusSuccess };
  return dark
    ? { ...base, dark, strong: '#52525b', line: '#8b8b94', gate: '#f5a524', handoff: '#b39dff', loop: '#3fc7c0', branch: '#f38ec4', warn: '#ff7b72',
      tintBranch: 'rgba(243,142,196,0.10)', tintGate: 'rgba(245,165,36,0.10)', tintHandoff: 'rgba(179,157,255,0.10)', tintWarn: 'rgba(255,123,114,0.10)', tintOk: 'rgba(62,207,142,0.10)', scrim: 'rgba(0,0,0,0.45)' }
    : { ...base, dark, strong: '#b8b8b3', line: '#85858c', gate: '#a8530a', handoff: '#6d3fd6', loop: '#0f7069', branch: '#b4175a', warn: '#c22a2a',
      tintBranch: 'rgba(180,23,90,0.07)', tintGate: 'rgba(180,83,9,0.08)', tintHandoff: 'rgba(109,63,214,0.07)', tintWarn: 'rgba(194,42,42,0.07)', tintOk: 'rgba(20,122,58,0.08)', scrim: 'rgba(0,0,0,0.25)' };
}

const METHODS = ['wave'];
const methodWord = (name: string) => { const id = name.split(':').at(-1) ?? name; return id.charAt(0).toUpperCase() + id.slice(1); };

export function FlowView({ theme, session }: { theme: PluginTheme; session: FlowSession }) {
  const t = tokensOf(theme.colors);
  const { ui, read } = session;
  const locked = session.locked;
  const narrow = session.narrow;
  const font = web ? { fontFamily: 'system-ui' } : {};
  const mono = web ? { fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace' } : { fontFamily: 'Menlo' };
  const text = { ...font, color: t.fg, fontSize: 13, lineHeight: 19 } as const;
  const small = { ...text, fontSize: 12, lineHeight: 17 } as const;
  const muted = { ...small, color: t.muted } as const;
  const raw = { ...muted, ...mono } as const;
  const abs = { position: 'absolute' } as const;
  const row = { flexDirection: 'row', alignItems: 'center' } as const;
  const clip = (value: string) => (web ? ({ clipPath: value } as object) : {});

  const icon = (name: string, color: string = t.muted, size = 14) => <Icon name={ICONS[name]} size={size} color={color} />;
  const dot = (id: string | undefined, size = 8, style: object = {}) => <View testID={id} pointerEvents="none" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.unsaved, ...style }} />;
  const press = (id: string, onPress: () => unknown, child: ReactNode, style: object = {}, disabled = false) => (
    <Pressable key={id} testID={id} disabled={disabled} accessibilityRole="button" onPress={() => onPress()} style={style}>{child}</Pressable>
  );
  const btn = (id: string, label: string, onPress: () => unknown, kind: 'plain' | 'primary' = 'plain', disabled = false) => press(id, onPress,
    <Text numberOfLines={1} style={{ ...text, fontWeight: kind === 'primary' ? '600' : '400', color: kind === 'primary' ? t.onAccent : t.fg }}>{label}</Text>,
    { borderWidth: 1, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 14, borderColor: kind === 'primary' ? t.accent : t.strong,
      backgroundColor: kind === 'primary' ? t.accent : 'transparent', opacity: disabled ? 0.45 : 1 }, disabled || locked);
  const iconBtn = (id: string, name: string | null, label: string, onPress: () => unknown) => press(id, onPress,
    <View style={{ ...row, gap: 4 }}>{name && icon(name, t.muted, 13)}<Text numberOfLines={1} style={muted}>{label}</Text></View>,
    { borderWidth: 1, borderColor: t.border, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 6 });
  const link = (id: string, label: string, onPress: () => unknown, color: string = t.accent) => press(id, onPress, <Text style={{ ...small, color, textDecorationLine: 'underline' }}>{label}</Text>);
  const chip = (label: string, color: string, tint: string, name?: string, id?: string) => (
    <View testID={id} style={{ ...row, gap: 4, borderRadius: 999, paddingHorizontal: 7, backgroundColor: tint, alignSelf: 'flex-start' }}>
      {name && icon(name, color, 12)}<Text numberOfLines={1} style={{ ...small, lineHeight: 18, color }}>{label}</Text>
    </View>
  );
  const input = (key: string, current: string, commit: () => unknown, placeholder: string, code = false) => (
    <View>
      <TextInput testID={`in-${key}`} value={session.typed(key, current)} editable={!locked} placeholder={placeholder} placeholderTextColor={t.muted}
        onChangeText={value => session.type(key, value)} onBlur={() => commit()} onSubmitEditing={() => commit()}
        style={{ ...(code ? { ...small, ...mono } : text), borderWidth: 1, borderColor: ui.errors[key] ? t.warn : t.line, backgroundColor: t.field, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 }} />
      {!!ui.errors[key] && <Text testID={`err-${key}`} style={{ ...small, color: t.warn, marginTop: 3 }}>{ui.errors[key]}</Text>}
    </View>
  );
  // A picker drawn in place: the button, and under it the choices while it is open.
  const dropdown = (id: string, value: string, options: Option[], pick: (value: string) => unknown, flags: { changed?: boolean; missing?: boolean } = {}) => {
    const open = ui.menu === id;
    const label = options.find(option => option[0] === value)?.[1] ?? value;
    return (
      <View key={id} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
        {press(`${id}-open`, () => session.toggleMenu(id),
          <View style={{ ...row, gap: 6 }}><Text numberOfLines={1} style={{ ...text, flexShrink: 1 }}>{label}</Text>{flags.changed && dot(`${id}-changed`, 7)}{icon('chev', t.muted, 12)}</View>,
          { borderWidth: flags.missing ? 2 : 1, borderColor: flags.missing ? t.warn : open ? t.accent : t.line, backgroundColor: t.field, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 8 }, locked)}
        {open && <View testID={`${id}-list`} style={{ marginTop: 4, borderWidth: 1, borderColor: t.strong, borderRadius: 8, backgroundColor: t.card, padding: 4 }}>
          {options.map(([option, name]) => press(`${id}-opt-${option}`, () => pick(option),
            <View style={{ ...row, gap: 6 }}><View style={{ width: 14 }}>{option === value && icon('check', t.fg, 12)}</View><Text style={text}>{name}</Text></View>,
            { borderRadius: 6, paddingVertical: 4, paddingHorizontal: 6, backgroundColor: option === value ? t.field : 'transparent' }))}
        </View>}
      </View>
    );
  };
  const seg = (items: [id: string, label: string, on: boolean, pick: () => unknown, gate?: boolean][]) => (
    <View style={{ ...row, alignSelf: 'flex-start', borderWidth: 1, borderColor: t.line, borderRadius: 8, overflow: 'hidden' }}>
      {items.map(([id, label, on, pick, gate], index) => press(id, pick,
        <View style={{ ...row, gap: 4 }}>{gate && icon('gate', on ? t.gate : t.muted, 13)}<Text style={{ ...text, color: on ? (gate ? t.gate : t.fg) : t.muted, fontWeight: on ? '600' : '400' }}>{label}</Text></View>,
        { paddingVertical: 4, paddingHorizontal: 12, borderLeftWidth: index ? 1 : 0, borderLeftColor: t.line, backgroundColor: on ? (gate ? t.tintGate : t.field) : 'transparent',
          ...(on ? { borderWidth: 2, borderColor: gate ? t.gate : t.line, borderLeftWidth: 2, borderLeftColor: gate ? t.gate : t.line } : {}) }, locked))}
    </View>
  );
  const section = (id: string, label: string, children: ReactNode, changed = false) => (
    <View key={id} testID={`sec-${id}`} style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.border, gap: 6 }}>
      <View style={{ ...row, gap: 6 }}><Text style={muted}>{label}</Text>{changed && dot(`sec-${id}-changed`)}</View>
      {children}
    </View>
  );
  const hint = (value: string, color: string = t.muted) => <Text style={{ ...small, color }}>{value}</Text>;
  const readOnly = (rows: ReactNode) => <View style={{ borderRadius: 8, backgroundColor: t.field, paddingVertical: 8, paddingHorizontal: 10, gap: 4 }}>{rows}</View>;
  const fact = (label: string) => <View key={label} style={{ borderWidth: 1, borderColor: t.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}><Text style={muted}>{label}</Text></View>;

  // A polyline of level and upright runs with rounded corners, drawn with borders, and an arrowhead on its last point.
  function line(key: string, points: Pt[], tone: Tone, faint = false, wide = 1.5, arrow = true) {
    const color = tone === 'loop' ? t.loop : tone === 'handoff' ? t.handoff : t.line;
    const style = tone === 'loop' ? 'dashed' : 'solid';
    const path = points.filter((point, index) => index === 0 || point[0] !== points[index - 1][0] || point[1] !== points[index - 1][1]);
    const out: ReactNode[] = [];
    const half = wide / 2;
    const long = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const round = path.map((point, index) => (index === 0 || index === path.length - 1 ? 0 : Math.min(8, long(path[index - 1], point) / 2, long(point, path[index + 1]) / 2)));
    const look = { borderColor: color, borderStyle: style, opacity: faint ? 0.75 : 1 } as const;
    for (let i = 0; i < path.length - 1; i += 1) {
      const [a, b] = [path[i], path[i + 1]];
      const level = a[1] === b[1];
      const from = level ? Math.min(a[0], b[0]) + (a[0] < b[0] ? round[i] : round[i + 1]) : Math.min(a[1], b[1]) + (a[1] < b[1] ? round[i] : round[i + 1]);
      const size = Math.max(0, long(a, b) - round[i] - round[i + 1]);
      const box = level ? { left: from, top: a[1] - half, width: size, height: 0, borderTopWidth: wide } : { left: a[0] - half, top: from, width: 0, height: size, borderLeftWidth: wide };
      out.push(<View key={`${key}-s${i}`} pointerEvents="none" style={{ ...abs, ...box, ...look }} />);
    }
    for (let i = 1; i < path.length - 1; i += 1) {
      const r = round[i];
      if (r < 1) continue;
      const [a, b, n] = [path[i - 1], path[i], path[i + 1]];
      const beside = a[1] === b[1] ? a : n, above = a[1] === b[1] ? n : a;
      const leftward = beside[0] < b[0], upward = above[1] < b[1];
      out.push(<View key={`${key}-c${i}`} pointerEvents="none" style={{ ...abs, left: leftward ? b[0] - r : b[0] - half, top: upward ? b[1] - r : b[1] - half, width: r + half, height: r + half, ...look,
        ...(leftward ? { borderRightWidth: wide } : { borderLeftWidth: wide }), ...(upward ? { borderBottomWidth: wide } : { borderTopWidth: wide }),
        ...(leftward && upward ? { borderBottomRightRadius: r } : leftward ? { borderTopRightRadius: r } : upward ? { borderBottomLeftRadius: r } : { borderTopLeftRadius: r }) }} />);
    }
    if (arrow && path.length > 1) {
      const [a, b] = [path[path.length - 2], path[path.length - 1]];
      const clear = { borderColor: 'transparent', width: 0, height: 0, opacity: faint ? 0.75 : 1 } as const;
      const head = a[0] === b[0]
        ? (b[1] > a[1] ? { left: b[0] - 4.5, top: b[1] - 6, borderLeftWidth: 4.5, borderRightWidth: 4.5, borderTopWidth: 7, borderTopColor: color }
          : { left: b[0] - 4.5, top: b[1] - 1, borderLeftWidth: 4.5, borderRightWidth: 4.5, borderBottomWidth: 7, borderBottomColor: color })
        : (b[0] > a[0] ? { left: b[0] - 6, top: b[1] - 4.5, borderTopWidth: 4.5, borderBottomWidth: 4.5, borderLeftWidth: 7, borderLeftColor: color }
          : { left: b[0] - 1, top: b[1] - 4.5, borderTopWidth: 4.5, borderBottomWidth: 4.5, borderRightWidth: 7, borderRightColor: color });
      out.push(<View key={`${key}-a`} pointerEvents="none" style={{ ...abs, ...clear, ...head }} />);
    }
    return out;
  }

  /* ---------- states with no flow to draw ---------- */
  const centred = (id: string, head: string, body: string, action?: ReactNode, art?: ReactNode) => (
    <View testID={id} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <View style={{ maxWidth: 440, alignItems: 'center', gap: 8 }}>
        {art}
        <Text style={{ ...text, fontSize: 18, lineHeight: 24, fontWeight: '600', textAlign: 'center' }}>{head}</Text>
        <Text style={{ ...text, color: t.muted, textAlign: 'center' }}>{body}</Text>
        {action}
      </View>
    </View>
  );
  const frame = (children: ReactNode) => <View testID="flow-screen" onLayout={event => session.setWidth(event.nativeEvent.layout.width)} style={{ flex: 1, minHeight: 0, backgroundColor: t.bg }}>{children}</View>;
  if (!read) return frame(centred('flow-loading', session.failed ? '讀不到流程' : '正在讀流程…', session.failed ? '沒有讀到這個專案的流程頁。' : '', session.failed ? btn('flow-retry', '再讀一次', () => session.load()) : undefined));
  if (read.state === 'no-workspace') return frame(centred('flow-no-workspace', '這個工作區沒有專案資料夾', '流程頁放在專案的 docs/ 底下；這個工作區沒有對應的資料夾，所以沒有東西可以畫。'));
  if (read.state === 'no-tool') {
    return frame(centred('flow-no-tool', '找不到讀寫流程頁的工具', read.why === 'absent' ? '外掛資料夾旁邊沒有它的工具。這個外掛要連同整個套件一起安裝。'
      : read.why === 'unusable' ? '工具在，但不能執行。請檢查它的執行權限。' : '從 Paseo 的外掛清單認不出這個外掛裝在哪裡，所以找不到工具。'));
  }
  if (read.state === 'refused') return frame(centred('flow-refused', '讀不到這個專案的流程', 'docs/ 底下的流程頁現在讀不出來。頁面修好後再讀一次。', btn('flow-retry', '再讀一次', () => session.load())));

  const flows = session.workflows;
  const flow = session.flow;
  const graph = flow ? session.graph(flow) : undefined;
  const empty = !flows.length && !session.unreadable.length;
  const overview = ui.flow === 'overview';
  const selected = ui.sel?.t === 'step' ? session.stage : undefined;
  const sheetOpen = !!flow && !!ui.sel && (ui.sel.t === 'flow' || !!selected);
  const title = (name: string) => stageName(ui.flow, name);
  const runsView = ui.flow === RUNS_VIEW;
  const kit = { t, text, small, muted, raw, icon, press, narrow };
  const running = session.running;
  const counts = running && flow ? countsOf(running.runs, flow.name) : undefined;
  const stuckNow = running?.runs.filter(run => run.stuck).length ?? 0;
  const listOpen = !!flow && !!graph && ui.runs !== null;

  /* ---------- top bar and rail ---------- */
  const troubleSwitch = press('trouble-toggle', () => session.toggleTrouble(),
    <View style={{ ...row, gap: 8 }}>
      <View style={{ width: 28, height: 16, borderRadius: 8, backgroundColor: ui.trouble ? t.accent : t.line }}>
        <View style={{ ...abs, top: 2, left: ui.trouble ? 14 : 2, width: 12, height: 12, borderRadius: 6, backgroundColor: ui.trouble ? t.onAccent : t.card }} />
      </View>
      <Text style={small}>{narrow ? '出問題時' : '顯示出問題時的處理'}</Text>
    </View>,
    { borderWidth: 1, borderColor: t.border, borderRadius: 999, paddingVertical: 5, paddingLeft: 6, paddingRight: 10, opacity: flows.length ? 1 : 0.45 }, !flows.length);
  const current = empty ? '還沒有流程' : overview ? '整體' : runsView ? '進行中總表' : flowName(ui.flow);
  const top = (
    <View testID="flow-top" style={{ ...row, height: 48, gap: narrow ? 8 : 12, paddingHorizontal: 16, backgroundColor: t.rail, borderBottomWidth: 1, borderBottomColor: t.border }}>
      {narrow ? press('flow-menu-button', () => session.toggleFlowMenu(), <View style={{ ...row, gap: 6 }}><Text style={{ ...text, fontWeight: '600' }}>{current}</Text>{icon('chev', t.muted, 12)}</View>,
        { borderWidth: 1, borderColor: t.border, backgroundColor: t.card, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 10 })
        : <><Text style={{ ...text, fontSize: 15, fontWeight: '600' }}>流程</Text><Text style={muted}>{read.project}</Text></>}
      <View style={{ flex: 1 }} />
      {!empty && press('runs-open', () => session.openFlow(RUNS_VIEW),
        <View style={{ ...row, gap: 6 }}>{icon('layers', runsView ? t.fg : t.muted, 13)}<Text numberOfLines={1} style={{ ...small, fontWeight: runsView ? '600' : '400' }}>{narrow ? '總表' : '進行中總表'}</Text>
          {stuckNow > 0 && <Text testID="runs-stuck" numberOfLines={1} style={{ ...small, color: t.warn }}>卡住 {stuckNow}</Text>}</View>,
        { borderWidth: 1, borderColor: runsView ? t.fg : t.border, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10 })}
      {troubleSwitch}
      {narrow && iconBtn('legend-button', 'info', '圖例', () => session.toggleLegend())}
    </View>
  );
  const warnRow = (name: string, value: string, fix?: () => unknown) => (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
      <View style={{ marginTop: 2 }}>{icon('warn', t.warn, 13)}</View>
      <Text style={{ ...small, color: t.warn, flex: 1 }}>{value}{fix ? ' ' : ''}{fix && <Text testID={`fix-${name}`} onPress={() => fix()} style={{ textDecorationLine: 'underline' }}>去補</Text>}</Text>
    </View>
  );
  const flowRow = (item: FlowWorkflow) => {
    const itemGraph = session.graph(item), on = ui.flow === item.name;
    return press(`rail-${item.name}`, () => session.openFlow(item.name),
      <View>
        {on && <View style={{ ...abs, left: -10, top: 1, bottom: 1, width: 3, borderRadius: 2, backgroundColor: t.fg }} />}
        <View style={{ ...row, gap: 8 }}>
          <Text style={{ ...text, fontSize: 14, fontWeight: '600', flex: 1, ...(flowHasName(item.name) ? {} : mono) }}>{flowName(item.name)}</Text>
          {flowHasName(item.name) && <Text style={raw}>{item.name}</Text>}
        </View>
        <View style={{ ...row, gap: 6 }}><Text style={muted}>{itemGraph.counts}</Text>
          {session.dirty(item.name) && <><Text style={muted}>·</Text>{dot(`rail-${item.name}-unsaved`, 7)}<Text style={muted}>未存</Text></>}</View>
        {itemGraph.warn && warnRow(item.name, itemGraph.warn.text, () => session.openFlow(item.name, itemGraph.warn?.step.id))}
      </View>,
      { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: on ? t.field : 'transparent' });
  };
  const addFlow = ui.adding
    ? <View testID="add-flow-form" style={{ margin: 8, gap: 6, borderWidth: 1, borderColor: t.strong, borderRadius: 8, backgroundColor: t.card, padding: 10 }}>
      <Text style={muted}>新流程的英文代號（流程頁的資料夾名）</Text>
      <TextInput testID="add-flow-name" value={ui.adding.name} autoFocus placeholder="例如 release" placeholderTextColor={t.muted} onChangeText={value => session.typeAdding(value)} onSubmitEditing={() => session.addFlow()}
        style={{ ...small, ...mono, borderWidth: 1, borderColor: ui.adding.error ? t.warn : t.line, backgroundColor: t.field, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 }} />
      {!!ui.adding.error && <Text testID="add-flow-error" style={{ ...small, color: t.warn }}>{ui.adding.error}</Text>}
      {hint(`儲存後才建立流程頁 ${pageOf(ui.adding.name.trim() || '…')}；新流程先有開頭和結尾兩步。`)}
      <View style={{ ...row, gap: 8, justifyContent: 'flex-end' }}>{btn('add-flow-cancel', '取消', () => session.closeAdding())}{btn('add-flow-make', '加進草稿', () => session.addFlow(), 'primary')}</View>
    </View>
    : press('add-flow', () => session.openAdding(), <View style={{ ...row, gap: 6 }}>{icon('plus', t.muted, 13)}<Text style={{ ...text, color: t.muted }}>新增流程</Text></View>,
      { margin: 8, borderWidth: 1, borderColor: t.border, borderRadius: 8, backgroundColor: t.card, paddingVertical: 8, paddingHorizontal: 10 }, locked);
  const railList = (
    <>
      <Text style={{ ...muted, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 6 }}>這個專案的流程</Text>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 8 }}>
        {empty ? <Text style={{ ...muted, paddingVertical: 8, paddingHorizontal: 10 }}>還沒有流程</Text> : <>
          {press('rail-overview', () => session.openFlow('overview'),
            <View>{overview && <View style={{ ...abs, left: -10, top: 1, bottom: 1, width: 3, borderRadius: 2, backgroundColor: t.fg }} />}
              <View style={{ ...row, gap: 6 }}>{icon('layers', t.fg, 14)}<Text style={{ ...text, fontSize: 14, fontWeight: '600' }}>整體</Text></View>
              <Text style={muted}>流程之間怎麼交接</Text></View>,
            { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: overview ? t.field : 'transparent' })}
          <View style={{ height: 1, backgroundColor: t.border, marginVertical: 6, marginHorizontal: 10 }} />
          {flows.map(flowRow)}
          {session.unreadable.map(page => {
            const name = page.path.split('/')[1], on = ui.flow === name;
            return press(`rail-${name}`, () => session.openFlow(name),
              <View><Text style={{ ...text, fontSize: 14, fontWeight: '600' }}>{flowName(name)}</Text>{warnRow(name, `${page.path} 的設定讀不懂`)}</View>,
              { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: on ? t.field : 'transparent' });
          })}
        </>}
      </ScrollView>
      {!empty && addFlow}
    </>
  );
  const board = (size: { cw: number; ch: number; gx: number; gy: number }) => boardOf(flows, size);
  const mini = () => {
    const laid = board({ cw: 76, ch: 24, gx: 56, gy: 22 });
    return (
      <View testID="minimap" style={{ marginTop: 'auto', marginHorizontal: 12, marginBottom: 12, borderWidth: 1, borderColor: t.border, borderRadius: 10, padding: 10, backgroundColor: t.bg }}>
        <View style={{ ...row, justifyContent: 'space-between', marginBottom: 6 }}><Text style={muted}>整體</Text>{iconBtn('minimap-open', null, '展開', () => session.openFlow('overview'))}</View>
        <View style={{ width: laid.width, height: laid.height, alignSelf: 'center' }}>
          {laid.lines.flatMap((item, index) => line(`mini-${index}`, item.pts, item.kind === 'back' ? 'loop' : 'handoff', false, item.kind === 'wait' ? 2.5 : 1.3))}
          {laid.cards.map(card => press(`mini-${card.name}`, () => session.openFlow(card.name),
            <Text numberOfLines={1} style={{ ...small, textAlign: 'center', lineHeight: 22, color: ui.flow === card.name ? t.bg : t.fg, fontWeight: ui.flow === card.name ? '600' : '400' }}>{flowName(card.name)}</Text>,
            { ...abs, left: card.x, top: card.y, width: card.w, height: card.h, borderRadius: 6, borderWidth: 1, borderColor: ui.flow === card.name ? t.fg : t.strong, backgroundColor: ui.flow === card.name ? t.fg : t.card }))}
        </View>
      </View>
    );
  };
  const rail = <View testID="flow-rail" style={{ width: 264, backgroundColor: t.rail, borderRightWidth: 1, borderRightColor: t.border }}>{railList}{!empty && !overview && flows.length > 1 && mini()}</View>;

  /* ---------- the graph of one flow ---------- */
  const legend = (!narrow || ui.legend) && (
    <View testID="legend" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, maxWidth: narrow ? undefined : 380, marginLeft: narrow ? 0 : 'auto' }}>
      {([['step', t.muted, '步驟'], ['gate', t.gate, '問你（你決定）'], ['branch', t.branch, '有條件才跑'], ['handoff', t.handoff, '交給別的流程']] as const).map(([name, color, label]) => (
        <View key={name} style={{ ...row, gap: 6 }}>{icon(name, color, 13)}<Text style={muted}>{label}</Text></View>))}
      <View style={{ ...row, gap: 6 }}><View style={{ width: 20, borderTopWidth: 1.6, borderStyle: 'dashed', borderColor: t.loop }} /><Text style={muted}>不過時回頭</Text></View>
      <View style={{ ...row, gap: 6 }}>{icon('puzzle', t.muted, 13)}<Text style={muted}>有擴充加入</Text></View>
      <View style={{ ...row, gap: 6 }}>{dot(undefined, 8)}<Text style={muted}>還沒存</Text></View>
    </View>
  );
  const handTag = (stage: FlowStage, id?: string) => chip(`${flowName(stage.calls ?? '')} · ${stage.wait ? '等結果' : '不等'}`, t.handoff, t.tintHandoff, stage.wait ? 'hourglass' : 'arrowR', id);
  function node(step: Step, box: { x: number; y: number; w: number; h: number }) {
    const { stage } = step;
    const on = ui.sel?.t === 'step' && ui.sel.stage === step.id;
    const skills = skillsOf(stage);
    const methods = skills.filter(skill => METHODS.includes(skill.name.split(':').at(-1) ?? ''));
    const others = skills.filter(skill => !methods.includes(skill));
    const joins = stage.steps?.length ?? 0;
    const branch = step.kind === 'branch';
    const inner = (
      <>
        <View style={{ ...row, gap: 7 }}>
          {icon(step.kind, step.kind === 'gate' ? t.gate : step.kind === 'handoff' ? t.handoff : step.kind === 'branch' ? t.branch : t.muted, 14)}
          <Text numberOfLines={1} style={{ ...text, fontSize: step.raw ? 13 : 14, fontWeight: '600', flexShrink: 1, ...(step.raw ? mono : {}) }}>{step.title}</Text>
          <View style={{ flex: 1 }} />
          {stage.gate === true && <View style={{ ...row, gap: 4, borderWidth: 1, borderColor: t.gate, borderRadius: 999, paddingHorizontal: 7 }}>{icon('gate', t.gate, 12)}<Text style={{ ...small, lineHeight: 16, color: t.gate }}>問你</Text></View>}
          {!!stage.calls && stage.gate !== true && handTag(stage)}
        </View>
        <View style={{ ...row, gap: 8, marginTop: 2 }}>
          <Text numberOfLines={1} testID={branch ? `cond-${step.id}` : undefined} style={{ ...muted, flex: 1 }}>{branch ? `若「${stage.if}」` : step.summary || (step.raw ? '沒有中文名，顯示原名' : '還沒寫做什麼')}</Text>
          {joins > 0 && icon('puzzle', t.muted, 12)}
          {!stage.calls && methods.map(skill => (
            <View key={skill.name} testID={`method-${step.id}-${skill.name}`} style={{ ...row, gap: 3, borderWidth: 1, borderColor: t.accent, borderRadius: 999, paddingHorizontal: 6 }}>
              {icon('book', t.accent, 12)}<Text style={{ ...small, lineHeight: 16, color: t.accent, fontWeight: '600' }}>{methodWord(skill.name)}</Text></View>))}
          {others.length > 0 && !stage.calls && <View style={{ ...row, gap: 3, borderWidth: 1, borderColor: t.border, borderRadius: 5, paddingHorizontal: 5 }}>
            {icon('book', t.muted, 12)}<Text numberOfLines={1} style={{ ...muted, lineHeight: 16 }}>{skillTitle(others[0].name)}{others.length > 1 ? ` +${others.length - 1}` : ''}</Text></View>}
          {!!stage.calls && stage.gate === true && handTag(stage)}
        </View>
      </>
    );
    const place = { ...abs, left: box.x, top: box.y, width: box.w, height: box.h } as const;
    const hexa = 'polygon(14px 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 14px 100%, 0 50%)';
        const body = branch
      ? <View style={{ flex: 1, backgroundColor: on ? t.fg : t.branch, borderRadius: web ? 0 : 10, ...clip(hexa) }}>
        <View style={{ flex: 1, margin: on ? 2.5 : 1.5, backgroundColor: t.card, borderRadius: web ? 0 : 9, ...clip(hexa) }}>
          <View style={{ flex: 1, backgroundColor: t.tintBranch, paddingVertical: on ? 7 : 8, paddingLeft: 20, paddingRight: 18 }}>{inner}</View>
        </View>
      </View>
      : step.kind === 'gate'
      ? <View style={{ flex: 1, backgroundColor: on ? t.fg : t.gate, borderRadius: web ? 0 : 10, ...clip('polygon(10px 0, calc(100% - 10px) 0, 100% 10px, 100% calc(100% - 10px), calc(100% - 10px) 100%, 10px 100%, 0 calc(100% - 10px), 0 10px)') }}>
        <View style={{ flex: 1, margin: on ? 2.5 : 1.5, backgroundColor: t.card, borderRadius: web ? 0 : 9, ...clip('polygon(9.4px 0, calc(100% - 9.4px) 0, 100% 9.4px, 100% calc(100% - 9.4px), calc(100% - 9.4px) 100%, 9.4px 100%, 0 calc(100% - 9.4px), 0 9.4px)') }}>
          <View style={{ flex: 1, backgroundColor: t.tintGate, paddingVertical: on ? 7 : 8, paddingHorizontal: on ? 10 : 11 }}>{inner}</View>
        </View>
      </View>
      : <View style={{ flex: 1, borderRadius: 10, backgroundColor: t.card, borderWidth: on ? 2 : 1, borderColor: on ? t.fg : t.border, paddingVertical: on ? 8 : 9, paddingHorizontal: on ? 11 : 12,
        ...(step.kind === 'handoff' ? { borderLeftWidth: 3, borderLeftColor: t.handoff, paddingLeft: 10 } : {}) }}>{inner}</View>;
    const count = counts?.[step.id];
    const ring = (id: string, color: string, gap: number) => <View key={id} testID={id} pointerEvents="none"
      style={{ ...abs, left: box.x - gap, top: box.y - gap, width: box.w + gap * 2, height: box.h + gap * 2, borderWidth: 2, borderColor: color, borderRadius: 10 + gap }} />;
    return [
      !!count?.stuck && ring(`lit-${step.id}`, t.warn, 3),
      ui.runs === step.id && ring(`listed-${step.id}`, t.accent, 7),
      press(`node-${step.id}`, () => session.select({ t: 'step', stage: step.id }), body, place),
      counts && press(`count-${step.id}`, () => session.openRuns(step.id),
        <Text numberOfLines={1} style={{ ...small, lineHeight: 16, fontWeight: count?.stuck ? '600' : '400', color: count?.stuck ? t.warn : count ? t.fg : t.muted }}>{badgeWord(count)}</Text>,
        { ...abs, left: box.x - 6, top: box.y - 11, borderWidth: 1, borderColor: count?.stuck ? t.warn : t.strong, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, backgroundColor: t.bg }),
      session.touched(step.id) && dot(`node-${step.id}-unsaved`, 10, { ...abs, left: box.x + box.w - 6, top: box.y - 4, borderWidth: 2, borderColor: t.bg }),
    ];
  }
  function pill(which: 'start' | 'end', box: { x: number; y: number; w: number; h: number }, drawn: Graph) {
    const { sub, hand } = pillText(drawn, which);
    const end = which === 'end' ? drawn.end : undefined;
    const on = which === 'end' ? !!end && ui.sel?.t === 'step' && ui.sel.stage === end.name : ui.sel?.t === 'flow';
    const states = which === 'end' ? endLines(drawn.flow) : [];
    const head = (
      <View style={{ ...row, gap: 8, ...(states.length ? { height: 44 } : { flex: 1 }) }}>
        {icon(which === 'start' ? 'play' : 'flag', t.muted, 14)}
        <Text style={{ ...text, fontSize: 14, fontWeight: '600' }}>{which === 'start' ? '開始' : '結束'}</Text>
        <Text numberOfLines={1} style={{ ...muted, flexShrink: 1 }}>{sub}</Text>
        {!!hand && end && handTag(end, 'end-hand')}
      </View>
    );
    return press(`${which}-pill`, () => (which === 'start' ? session.select({ t: 'flow' }) : end ? session.select({ t: 'step', stage: end.name }) : undefined),
      states.length ? <View>{head}{endRows(drawn.flow, 'end-node')}</View> : head,
      { ...abs, left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: states.length ? 16 : 23, borderWidth: on ? 2 : 1, borderColor: on ? t.fg : t.strong, backgroundColor: t.card, paddingHorizontal: on ? 15 : 16 });
  }
  function endRows(drawn: FlowWorkflow, id: string) {
    return <View testID={id}>{endLines(drawn).map((state, index) => (
      <Text key={index} testID={`${id}-${state.good ? 'good' : `bad-${index}`}`} style={{ ...small, lineHeight: END_LINE, color: state.good ? t.ok : t.warn }}>{state.text}</Text>))}</View>;
  }
  function drawGraph(drawn: Graph) {
    const laid = layoutOf(drawn, { narrow, trouble: ui.trouble });
    const pop = ui.pop && laid.inserts.find(item => item.after === ui.pop?.after);
    return (
      <View testID="graph" style={{ width: laid.width, height: laid.height }}>
        {laid.edges.flatMap((edge, index) => line(`e${index}`, edge.pts, edge.tone, edge.tone === 'loop' && ui.trouble))}
        {!narrow && laid.troubles.map(item => <View key={`tc-${item.step}`} pointerEvents="none" style={{ ...abs, left: item.from + 4, top: item.mid, width: item.x - item.from - 8, borderTopWidth: 1, borderColor: t.line }} />)}
        {laid.troubles.map(item => {
          const trouble = troubleOf(drawn, drawn.steps.find(step => step.id === item.step) as Step);
          const tone = trouble.tone === 'gate' ? t.gate : trouble.tone === 'loop' ? t.loop : trouble.tone === 'warn' ? t.warn : t.muted;
          return (
            <View key={`t-${item.step}`} testID={`trouble-${item.step}`} style={{ ...abs, left: item.x, top: item.y, width: item.w, borderWidth: 1, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10,
              borderColor: trouble.tone === 'warn' ? t.warn : trouble.tone === 'none' ? 'transparent' : t.border, backgroundColor: trouble.tone === 'warn' ? t.tintWarn : trouble.tone === 'none' ? 'transparent' : t.card }}>
              <View style={{ ...row, gap: 6 }}>{icon(trouble.icon, tone, 13)}<Text style={{ ...small, flex: 1, fontWeight: trouble.tone === 'none' ? '400' : '600', color: trouble.tone === 'warn' ? t.warn : trouble.tone === 'none' ? t.muted : t.fg }}>{trouble.head}</Text></View>
              {trouble.tone !== 'none' && trouble.lines.map(item2 => <Text key={item2} style={muted}>{item2}</Text>)}
              {trouble.fix && link(`trouble-fix-${item.step}`, '去補：設定最多幾次', () => { session.select({ t: 'step', stage: item.step }); session.fixWarning(); })}
            </View>
          );
        })}
        {pill('start', laid.pills.start, drawn)}
        {drawn.steps.flatMap(step => node(step, laid.boxes[step.id]))}
        {pill('end', laid.pills.end, drawn)}
        {laid.passes.map(item => <View key={`p-${item.text}-${item.y}`} pointerEvents="none" style={{ ...abs, left: item.x, top: item.y, backgroundColor: t.bg, paddingHorizontal: 4 }}><Text numberOfLines={1} style={{ ...muted, lineHeight: 18 }}>{item.text}</Text></View>)}
        {!ui.trouble && laid.loops.map(item => (
          <View key={`l-${item.step}-${item.text}`} testID={`loop-${item.limit ? 'limit-' : ''}${item.step}`} pointerEvents="none"
            style={{ ...abs, left: item.x, top: item.y, width: item.w, backgroundColor: t.bg, paddingVertical: 2, paddingHorizontal: 4, alignItems: item.side === 'left' ? 'flex-end' : 'flex-start' }}>
            <View style={{ ...row, gap: 5 }}>{icon('loop', t.loop, 13)}<Text numberOfLines={1} style={small}>{item.text}</Text>
              {!item.limit && session.touchedBy(item.step, ['back-to', 'rounds', 'on-limit', 'no-loop', 'call']) && dot(`loop-${item.step}-unsaved`, 8)}</View>
            {!!item.rounds && <View style={{ ...row, gap: 4, marginTop: 2, borderWidth: 1, borderColor: t.loop, borderRadius: 999, paddingHorizontal: 6 }}>{icon('loop', t.loop, 12)}<Text style={{ ...small, lineHeight: 16, color: t.loop }}>{item.rounds}</Text></View>}
            {!!item.lim && <Text numberOfLines={1} style={muted}>{item.lim}</Text>}
          </View>
        ))}
        {laid.inserts.map(item => press(`ins-${item.after}`, () => session.openInsert(item.after),
          <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: ui.pop?.after === item.after ? t.accent : t.line, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', opacity: ui.pop?.after === item.after ? 1 : 0.75 }}>{icon('plus', t.fg, 12)}</View>,
          { ...abs, left: item.x - 22, top: item.y - 15, width: 44, height: 30, alignItems: 'center', justifyContent: 'center' }, locked))}
        {pop && ui.pop && (
          <View testID="insert-menu" style={{ ...abs, left: Math.max(8, Math.min(pop.x + 18, laid.width - 256)), top: pop.y - 16, width: 248, backgroundColor: t.card, borderWidth: 1, borderColor: t.strong, borderRadius: 10, padding: 8, gap: 6, zIndex: 20 }}>
            <Text style={muted}>在{title(ui.pop.after)}之後加一步</Text>
            <TextInput testID="pop-name" value={ui.pop.name} autoFocus placeholder="英文代號，例如 deploy-check" placeholderTextColor={t.muted} onChangeText={value => session.typeInsert(value)}
              style={{ ...small, ...mono, borderWidth: 1, borderColor: ui.pop.error ? t.warn : t.line, backgroundColor: t.field, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 }} />
            {!!ui.pop.error && <Text testID="pop-error" style={{ ...small, color: t.warn }}>{ui.pop.error}</Text>}
            {press('pop-step', () => session.addStep(false), <View style={{ flexDirection: 'row', gap: 10 }}>{icon('step', t.muted, 16)}<View><Text style={text}>一般的一步</Text><Text style={muted}>工作者做完就往下走</Text></View></View>, { paddingVertical: 6, paddingHorizontal: 6, borderRadius: 6 })}
            {press('pop-branch', () => session.addStep(false, true), <View style={{ flexDirection: 'row', gap: 10 }}>{icon('branch', t.branch, 16)}<View><Text style={text}>有條件才跑的一步</Text><Text style={muted}>條件不成立就跳過</Text></View></View>, { paddingVertical: 6, paddingHorizontal: 6, borderRadius: 6 })}
            <TextInput testID="pop-cond" value={ui.pop.cond} placeholder="有條件的一步：條件寫一句，例如 方向還沒定" placeholderTextColor={t.muted} onChangeText={value => session.typeCond(value)}
              style={{ ...small, borderWidth: 1, borderColor: t.line, backgroundColor: t.field, borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 }} />
            {press('pop-gate', () => session.addStep(true), <View style={{ flexDirection: 'row', gap: 10 }}>{icon('gate', t.gate, 16)}<View><Text style={text}>要問你的一步</Text><Text style={muted}>停下來，等你說可以</Text></View></View>, { paddingVertical: 6, paddingHorizontal: 6, borderRadius: 6 })}
          </View>
        )}
      </View>
    );
  }

  /* ---------- the draft bar ---------- */
  function draftBar(floating: boolean) {
    const lines = session.lines, save = ui.save;
    if (!lines.length && !save) return null;
    const pages = session.draftPages;
    const tone = save?.state === 'saved' ? t.ok : save?.state === 'failed' || save?.state === 'unknown' ? t.warn : save?.state === 'stale' ? t.gate : t.fg;
    const tint = save?.state === 'saved' ? t.tintOk : save?.state === 'failed' || save?.state === 'unknown' ? t.tintWarn : save?.state === 'stale' ? t.tintGate : 'transparent';
    const list = (open: boolean) => open && (
      <View testID="draft-lines" style={{ gap: 4, marginTop: 8 }}>
        {lines.map(item => (
          <View key={item.index} style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
            <Text style={{ ...small, color: save?.state === 'failed' && save.at === item.index ? t.warn : t.unsaved }}>{save?.state === 'failed' && save.at === item.index ? '✕' : '●'}</Text>
            <Text style={{ ...small, flex: 1 }}>{item.workflow !== ui.flow ? `${flowName(item.workflow)} · ` : ''}{item.text}</Text>
            {press(`undo-${item.index}`, () => session.revert(item.index), <Text style={{ ...small, lineHeight: 20 }}>復原</Text>, { borderWidth: 1, borderColor: t.border, borderRadius: 6, paddingHorizontal: 8 }, locked)}
          </View>
        ))}
      </View>
    );
    let body: ReactNode;
    if (save?.state === 'saved') {
      body = <>
        <View style={{ ...row, gap: 8 }}>{icon('check', t.ok, 14)}<Text style={{ ...text, fontWeight: '600', color: t.ok, flex: 1 }}>已寫進 {save.lines.length} 處到 <Text style={mono}>{save.pages.join('、')}</Text></Text></View>
        <View testID="saved-lines" style={{ gap: 4, marginTop: 8 }}>{save.lines.map((item, index) => <View key={index} style={{ flexDirection: 'row', gap: 6 }}><Text style={{ ...small, color: t.ok }}>✓</Text><Text style={{ ...small, flex: 1 }}>{item}</Text></View>)}</View>
        {save.problems.length > 0 && <Text testID="saved-problems" style={{ ...small, color: t.warn, marginTop: 6 }}>存進去了，但檢查在 {[...new Set(save.problems)].join('、')} 找到 {save.problems.length} 個問題，例如兩個流程的交接對不上。請 agent 檢查這一頁。</Text>}
        <View style={{ ...row, justifyContent: 'flex-end', marginTop: 10 }}>{btn('saved-ok', '好', () => session.dismiss())}</View>
      </>;
    } else if (save?.state === 'stale') {
      body = <>
        <View style={{ ...row, gap: 8 }}>{icon('refresh', t.gate, 14)}<Text style={{ ...text, fontWeight: '600', color: t.gate }}>頁面在你編輯時被改過</Text></View>
        <Text style={{ ...small, marginTop: 6 }}>有人（或另一個 agent）改了 <Text style={mono}>{save.pages.join('、')}</Text>，跟你打開時不一樣了，所以一處都沒寫入。重新載入後，還對得上的改動會留在草稿裡。</Text>
        {list(true)}
        <View style={{ ...row, gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>{btn('draft-discard', '放棄我的草稿', () => session.discard())}{btn('draft-reload', '重新載入，保留草稿', () => session.reload(), 'primary')}</View>
      </>;
    } else if (save?.state === 'failed' || save?.state === 'unknown') {
      body = <>
        <View style={{ ...row, gap: 8 }}>{icon('warn', t.warn, 14)}<Text style={{ ...text, fontWeight: '600', color: t.warn }}>{save.state === 'failed' ? '沒存成' : '不確定有沒有存成'}</Text></View>
        <Text testID="save-problem" style={{ ...small, marginTop: 6 }}>{save.state === 'failed' ? `第 ${save.at + 1} 項：${save.text}一處都沒寫入，${lines.length} 處改動都還在草稿裡。` : save.text}</Text>
        {list(true)}
        <View style={{ ...row, gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
          {lines.length > 0 ? <>{btn('draft-discard', '放棄…', () => session.askDiscard())}{btn('draft-save', '再試一次', () => session.save(), 'primary', !session.canSave)}</> : btn('saved-ok', '好', () => session.dismiss())}</View>
      </>;
    } else {
      body = <>
        <View style={{ ...row, gap: 8 }}>{dot(undefined, 8)}<Text style={{ ...text, fontWeight: '600', flex: 1 }}>{lines.length} 處改動還沒存</Text>
          {iconBtn('draft-expand', null, ui.draftOpen ? '收起' : '看改了什麼', () => session.toggleDraft())}</View>
        {list(ui.draftOpen)}
        <Text style={{ ...muted, marginTop: 6 }}>按儲存寫 {lines.length} 處到 <Text style={{ ...mono, color: t.fg }}>{pages.join('、')}</Text>。</Text>
        {ui.confirmDiscard
          ? <View style={{ ...row, gap: 8, justifyContent: 'flex-end', marginTop: 10 }}><Text style={{ ...small, flex: 1, color: t.warn }}>放棄後 {lines.length} 處改動都會不見。</Text>{btn('discard-keep', '留著', () => session.keep())}{btn('discard-yes', '放棄草稿', () => session.discard())}</View>
          : <View style={{ ...row, gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>{btn('draft-discard', '放棄…', () => session.askDiscard())}{btn('draft-save', ui.busy ? '儲存中…' : '儲存', () => session.save(), 'primary', !session.canSave)}</View>}
      </>;
    }
    return (
      <View testID="draft-bar" style={{ backgroundColor: t.card, ...(floating ? { alignSelf: 'center', width: '100%', maxWidth: 720, borderWidth: 1, borderColor: save ? tone : t.strong, borderRadius: 12, marginTop: 4, marginBottom: 8 } : { borderTopWidth: 1, borderTopColor: t.border }) }}>
        <View style={{ backgroundColor: tint, paddingTop: 12, paddingHorizontal: 16, paddingBottom: 14, borderRadius: floating ? 12 : 0 }}>{body}</View>
      </View>
    );
  }

  /* ---------- the sheet of a step, and of the flow ---------- */
  function extensionRows(drawn: FlowWorkflow, stages: FlowStage[]) {
    const on = session.extensionsOn(drawn.name);
    const joins = stages.flatMap(stage => (stage.steps ?? []).map(join => ({ stage: stage.name, join })));
    if (!joins.length) return null;
    return joins.map(({ stage, join }) => {
      const state = on === undefined ? '專案沒有設定檔，看不出開或關' : on.includes(join.uses) ? '開著' : '關著';
      const off = on !== undefined && !on.includes(join.uses);
      return (
        <View key={`${stage}/${join.uses}`} testID={`ext-${stage}-${join.uses}`} style={{ flexDirection: 'row', gap: 6, opacity: off ? 0.5 : 1 }}>
          <View style={{ marginTop: 2 }}>{icon('puzzle', t.muted, 13)}</View>
          <View style={{ flex: 1 }}>
            <Text style={small}><Text style={mono}>{join.uses}</Text> · {state}</Text>
            <Text style={muted}>在{stages.length > 1 ? `${title(stage)}的` : ''}{atWord(join.at) || '這一步'}加入{join.if ? `；條件：${join.if}` : ''}</Text>
          </View>
        </View>
      );
    });
  }
  function stepSheet(drawn: Graph, stage: FlowStage) {
    const step = drawn.steps.find(item => item.id === stage.name);
    const isEnd = drawn.end?.name === stage.name;
    const index = drawn.flow.stages.indexOf(stage);
    const names = drawn.flow.stages.map(item => item.name);
    const earlier = drawn.flow.stages.slice(0, index);
    const next = drawn.flow.stages[index + 1];
    const kind = kindOf(stage);
    const fresh = session.isNew(stage.name);
    const file = session.fileStage;
    const named = stageName(ui.flow, stage.name) !== stage.name;
    const skills = skillsOf(stage);
    const loop = stage['feedback-to'];
    const failWord = stage.gate ? '你說不行' : '不過';
    const passWord = stage.gate ? '你說可以' : stage.calls && stage.wait ? '結果回來' : loop !== undefined ? '通過' : '做完就往下走';
    const callee = stage.calls ? flows.find(item => item.name === stage.calls) : undefined;
    const answers = Object.fromEntries((stage['on-result'] ?? []).map(pair => pair.split('=') as [string, string]));
    const results = stage.calls && stage.wait ? callee?.['output-results'] ?? Object.keys(answers) : [];
    const passed = Object.entries(stage.with ?? {}).filter((pair): pair is [string, string] => typeof pair[1] === 'string');
    const inputs = (callee?.inputs ?? {}) as Record<string, { description?: unknown } | undefined>;
    const others = flows.filter(item => item.name !== ui.flow);
    const kindChip = { step: ['step', '一般的一步', t.muted, t.field], gate: ['gate', '要問你', t.gate, t.tintGate], branch: ['branch', '有條件才跑', t.branch, t.tintBranch], handoff: ['handoff', '交給別的流程', t.handoff, t.tintHandoff] }[kind] as [string, string, string, string];
    const choices = session.skillChoices.filter(name => !skills.some(skill => skill.name === name));
    const ext = extensionRows(drawn.flow, [stage]);
    return (
      <>
        <View style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: t.border, gap: 6 }}>
          <View style={{ ...row, justifyContent: 'space-between' }}>
            <Text style={muted}>{flowName(ui.flow)} · {isEnd ? '結束' : `第 ${(step?.index ?? index) + 1} 步`}{fresh ? ' · 還沒存' : ''}</Text>
            {iconBtn('sheet-close', 'x', narrow ? '關閉' : '關閉 Esc', () => session.select(null))}
          </View>
          <View style={{ ...row, gap: 8, alignItems: 'baseline' }}>
            <Text testID="sheet-title" style={{ ...text, fontSize: named ? 18 : 16, lineHeight: 24, fontWeight: '600', ...(named ? {} : mono) }}>{stageName(ui.flow, stage.name)}</Text>
            {named && <Text style={raw}>{stage.name}</Text>}
          </View>
          {!named && hint(fresh ? '這一步是新加的，只有英文代號；步驟的中文名在流程頁沒有欄位。' : '這一步是專案自己加的，標籤表裡沒有它的中文名，所以顯示原名。')}
          {chip(kindChip[1], kindChip[2], kindChip[3], kindChip[0], 'sheet-kind')}
        </View>
        <ScrollView testID="sheet-body" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
          {section('what', '做什麼', <>
            {!!step?.summary && step.summary !== stage.description && <Text style={text}>{step.summary}</Text>}
            {input('description', stage.description ?? '', () => session.commitDescription(), '一句話說這一步做什麼')}
            {hint('流程頁上的說明；agent 讀的是這一句。')}
          </>, session.touchedBy(stage.name, ['describe']))}
          {(stage.if !== undefined || session.touchedBy(stage.name, ['if'])) && section('if', '什麼時候跑', <>
            {input('if', stage.if ?? '', () => session.commitIf(), '條件，例如：方向還沒定')}
            {hint('條件成立才做這一步，不成立就跳過；清空就是每次都做。由負責的 agent（FO）照這句話判斷。')}
          </>, session.touchedBy(stage.name, ['if']))}
          {section('method', '用哪套做法', stage.calls && !skills.length ? <Text style={{ ...text, color: t.muted }}>做法由「{flowName(stage.calls)}」流程裡的步驟決定。</Text> : <>
            {skills.length === 0 && <Text style={{ ...text, color: t.muted }}>不指定</Text>}
            {skills.map(skill => (
              <View key={skill.name} testID={`skill-${skill.name}`} style={{ borderWidth: 1, borderColor: t.line, backgroundColor: t.field, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10, gap: 6 }}>
                <View style={{ ...row, gap: 8 }}>{icon('book', t.muted, 14)}
                  <Text numberOfLines={1} style={{ ...text, fontWeight: '600', flexShrink: 1, ...(skillHasName(skill.name) ? {} : mono) }}>{skillTitle(skill.name)}</Text>
                  <Text numberOfLines={1} style={{ ...raw, flex: 1, textAlign: 'right' }}>{skill.name}</Text>
                  {press(`skill-x-${skill.name}`, () => session.removeSkill(skill.name), icon('x', t.muted, 13), { padding: 2 }, locked)}</View>
                {input(`skill-if/${skill.name}`, skill.if ?? '', () => session.commitSkillIf(skill.name), '只在這個條件下用（選填）')}
              </View>
            ))}
            {press('skill-add-open', () => session.toggleMenu('skill-add'), <View style={{ ...row, gap: 6 }}>{icon('plus', t.muted, 13)}<Text style={{ ...text, color: t.muted }}>加一套做法</Text></View>,
              { alignSelf: 'flex-start', borderWidth: 1, borderColor: ui.menu === 'skill-add' ? t.accent : t.border, borderRadius: 6, paddingVertical: 3, paddingHorizontal: 8 }, locked)}
            {ui.menu === 'skill-add' && <View testID="skill-list" style={{ borderWidth: 1, borderColor: t.strong, borderRadius: 10, backgroundColor: t.card, padding: 6, gap: 2 }}>
              {choices.map(name => press(`skill-opt-${name}`, () => session.addSkill(name),
                <View style={{ ...row, gap: 8 }}><Text style={{ ...text, flexShrink: 1, ...(skillHasName(name) ? {} : mono) }}>{skillTitle(name)}</Text><Text numberOfLines={1} style={{ ...raw, flex: 1, textAlign: 'right' }}>{name}</Text></View>,
                { borderRadius: 6, paddingVertical: 5, paddingHorizontal: 8 }))}
              <View style={{ paddingHorizontal: 4, paddingTop: 4 }}>{input('skill-name', '', () => session.commitSkillName(), '其他做法的名字', true)}</View>
            </View>}
          </>, session.touchedBy(stage.name, ['skills']))}
          {section('who', '誰做', <Text style={text}>{whoText(stage)}</Text>)}
          {section('next', '結果去哪', <>
            {!isEnd && !step?.moves.length && <View style={{ ...row, gap: 8 }}><Text style={{ ...text, color: t.muted }}>{passWord} →</Text><Text style={text}>{next ? title(next.name) : '結束'}</Text></View>}
            {step?.moves.map(move => (
              <View key={move.to} testID={`move-${move.to}`} style={{ gap: 4 }}>
                <View style={{ ...row, gap: 8 }}><Text style={{ ...text, color: t.muted }}>{moveWord(move.label) || '走這條'} →</Text><Text style={text}>{names.indexOf(move.to) === names.length - 1 && drawn.end?.name === move.to ? '結束' : title(move.to)}</Text></View>
                {input(`branch/${move.to}`, move.label, () => session.commitBranch(move.to), '走這條路的條件')}
              </View>
            ))}
            {!!step?.moves.length && hint('條件是流程頁上的原文；由負責的 agent（FO）照這句話判斷走哪邊。')}
            {!isEnd && !step?.moves.length && !(stage.calls && stage.wait) && (
              <View style={{ ...row, gap: 8, flexWrap: 'wrap' }}><Text style={{ ...text, color: t.muted }}>{failWord} →</Text>
                {dropdown('fail-to', loop ?? '', [['', '不回頭（停下來問你）'], ...earlier.map((item): Option => [item.name, `回到${title(item.name)}`])], value => session.setBackTo(value),
                  { changed: (file?.['feedback-to'] ?? '') !== (loop ?? '') })}</View>
            )}
            {isEnd && !stage.calls && <Text style={{ ...text, color: t.muted }}>這是最後一步，做完就結束。</Text>}
          </>, session.touchedBy(stage.name, ['back-to', 'no-loop', 'branch']))}
          {section('handoff', '交給別的流程', <>
            <View style={{ ...row, gap: 8, flexWrap: 'wrap' }}><Text style={{ ...text, color: t.muted }}>交給</Text>
              {dropdown('call-to', stage.calls ?? '', [['', '不交給別的流程'], ...others.map((item): Option => [item.name, `「${flowName(item.name)}」流程`]),
                ...(stage.calls && !callee ? [[stage.calls, `${stage.calls}（找不到這個流程）`] as Option] : [])], value => session.setCallTo(value), { changed: (file?.calls ?? '') !== (stage.calls ?? '') })}</View>
            {!!stage.calls && seg([['wait-yes', '等結果回來', stage.wait === true, () => session.setWait(true)], ['wait-no', '不等，直接往下', stage.wait !== true, () => session.setWait(false)]])}
            {results.map(result => (
              <View key={result} style={{ ...row, gap: 8, flexWrap: 'wrap' }}><Text style={{ ...text, color: t.muted }}>結果「{resultWord(result)}」→</Text>
                {dropdown(`answer-${result}`, answers[result] ?? 'next', [['next', next ? `往下：${title(next.name)}` : '往下：結束'], ...earlier.map((item): Option => [item.name, `回到${title(item.name)}`])],
                  value => session.setAnswer(result, value), { changed: !!file && (Object.fromEntries((file['on-result'] ?? []).map(pair => pair.split('=')))[result] ?? 'next') !== (answers[result] ?? 'next') })}</View>
            ))}
            {passed.length > 0 && <Text style={muted}>交過去的東西（流程頁上的原文）</Text>}
            {passed.map(([field, value]) => (
              <View key={field} testID={`with-${field}`} style={{ gap: 3 }}>
                <Text style={small}><Text style={mono}>{field}</Text>{typeof inputs[field]?.description === 'string' ? <Text style={{ color: t.muted }}> · 對方要的：{String(inputs[field]?.description)}</Text> : null}</Text>
                {input(`with/${field}`, value, () => session.commitWith(field), '這一步交過去什麼')}
              </View>
            ))}
          </>, session.touchedBy(stage.name, ['call']))}
          {!isEnd && section('trouble', '出問題時', <>
            {loop !== undefined ? <>
              <View style={{ ...row, gap: 6, flexWrap: 'wrap' }}><Text style={text}>{failWord}時最多重做</Text>
                {dropdown('rounds', stage.rounds ?? '', [...(stage.rounds === undefined ? [['', '不限'] as Option] : []), ...['1', '2', '3', '4', '5'].map((count): Option => [count, `${count} 次`]),
                  ...(stage.rounds && Number(stage.rounds) > 5 ? [[stage.rounds, `${stage.rounds} 次`] as Option] : [])], value => (value ? session.setRounds(value) : session.toggleMenu('rounds')),
                { changed: file?.rounds !== stage.rounds, missing: stage.rounds === undefined || ui.highlight === 'rounds' })}</View>
              {stage.rounds !== undefined && <View style={{ ...row, gap: 6, flexWrap: 'wrap' }}><Text style={text}>用完就</Text>
                {dropdown('on-limit', stage['on-limit'] ?? '', [...(stage['on-limit'] === undefined ? [['', '還沒選'] as Option] : []), ...Object.entries(LIMITS).map(([value, label]): Option => [value, label])],
                  value => (value ? session.setOnLimit(value) : session.toggleMenu('on-limit')), { changed: file?.['on-limit'] !== stage['on-limit'], missing: stage['on-limit'] === undefined })}</View>}
              {uncapped(stage) && <View style={{ ...row, gap: 6 }}>{icon('warn', t.warn, 13)}<Text testID="uncapped" style={{ ...small, color: t.warn, flex: 1 }}>沒有上限：會一直回到{title(loop)}。</Text></View>}
            </> : stage.gate ? <Text style={text}>卡在你這裡：等你回答，不會自己往下走。</Text>
              : stage.calls && stage.wait ? <Text style={text}>等「{flowName(stage.calls)}」流程的結果，回來才往下。</Text> : <Text style={{ ...text, color: t.muted }}>這一步沒有特別規則。</Text>}
            {readOnly(<>
              <View style={{ flexDirection: 'row', gap: 6 }}><View style={{ marginTop: 2 }}>{icon('eye', t.muted, 13)}</View><Text style={{ ...small, flex: 1 }}>太久沒動靜：看守叫醒負責的 agent（多久算久：依看守設定）</Text></View>
              <View style={{ flexDirection: 'row', gap: 6 }}><View style={{ marginTop: 2 }}>{icon('warn', t.muted, 13)}</View><Text style={{ ...small, flex: 1 }}>模型額度用完：每次都先問你</Text></View>
              <Text style={muted}>這兩條這裡只能看，要改請到看守設定。</Text>
            </>)}
          </>, session.touchedBy(stage.name, ['rounds', 'on-limit']))}
          {!isEnd && section('ask', '走下一步前要問我嗎', seg([['ask-no', '不用，直接往下', stage.gate !== true, () => session.setGate(false)], ['ask-yes', '要，先問我', stage.gate === true, () => session.setGate(true), true]]),
            session.touchedBy(stage.name, ['gate']))}
          {ext && section('ext', '擴充', <>{ext}{hint('開或關寫在專案的設定檔，這裡只能看。')}</>)}
        </ScrollView>
      </>
    );
  }
  function flowSheet(drawn: FlowWorkflow) {
    const on = (drawn.on ?? {}) as Record<string, unknown>;
    const call = on.workflow_call as { from?: unknown } | undefined;
    const callers = Array.isArray(call?.from) ? call.from.map(who => (typeof who === 'string' ? who : `${(who as { flow?: string }).flow}/${(who as { step?: string }).step}`)) : [];
    const timed = Array.isArray(on.schedule) ? (on.schedule as { name?: string; cron?: string }[]) : [];
    const openers = drawn.on ? [...('workflow_dispatch' in on ? ['你手動開一張'] : []), ...callers.map(who => `${openerWord(who)}交過來`), ...timed.map(item => `排程：${item.name ?? ''}${item.cron ? `（${item.cron}）` : ''}`)]
      : (drawn['input-from'] ?? []).map(openerWord);
    const inputs = Object.entries((drawn.inputs ?? {}) as Record<string, { description?: unknown }>);
    const carried = inputs.length ? inputs.map(([key, value]) => [key, typeof value?.description === 'string' ? value.description : ''] as const) : (drawn['input-carries'] ?? []).map(key => [key, ''] as const);
    const outputs = (drawn.outputs ?? {}) as { results?: unknown; description?: unknown };
    const results = Array.isArray(outputs.results) ? outputs.results.map(String) : drawn['output-results'] ?? [];
    const handsBack = typeof outputs.description === 'string' ? outputs.description : drawn['output-hands-back'];
    const load = (drawn.load ?? []).map(item => (item && typeof item === 'object' ? Object.entries(item as Record<string, unknown>).map(([key, value]) => `${key === 'file' ? '檔案' : key === 'skill' ? '做法' : key}：${String(value)}`).join('，') : String(item)));
    const enabled = session.extensionsOn(drawn.name);
    const ext = extensionRows(drawn, drawn.stages);
    const list = (items: string[], none: string) => (items.length ? items.map(item => <Text key={item} style={text}>· {item}</Text>) : <Text style={{ ...text, color: t.muted }}>{none}</Text>);
    return (
      <>
        <View style={{ paddingTop: 14, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: t.border, gap: 6 }}>
          <View style={{ ...row, justifyContent: 'space-between' }}><Text style={muted}>流程的進出</Text>{iconBtn('sheet-close', 'x', narrow ? '關閉' : '關閉 Esc', () => session.select(null))}</View>
          <View style={{ ...row, gap: 8, alignItems: 'baseline' }}><Text testID="sheet-title" style={{ ...text, fontSize: 18, lineHeight: 24, fontWeight: '600' }}>{flowName(drawn.name)}</Text>{flowHasName(drawn.name) && <Text style={raw}>{drawn.name}</Text>}</View>
          {hint('這一張只能看；要改，到流程頁改。')}
        </View>
        <ScrollView testID="sheet-body" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
          {section('desc', '這個流程做什麼', <Text style={text}>{drawn.description ?? '頁面沒寫'}</Text>)}
          {section('on', '誰可以開一張卡', list(openers, '頁面沒寫從哪來'))}
          {section('inputs', '開卡時要帶什麼', carried.length ? carried.map(([key, note]) => <Text key={key} style={text}><Text style={mono}>{key}</Text>{note ? <Text style={{ color: t.muted }}> · {note}</Text> : null}</Text>) : <Text style={{ ...text, color: t.muted }}>頁面沒寫</Text>)}
          {section('outputs', '結束時交出什麼', <>
            <Text style={text}>{handsBack ?? '頁面沒寫交出什麼'}</Text>
            {results.length > 0 && <Text style={muted}>可能的結果：{results.map(result => (resultWord(result) === result ? result : `${resultWord(result)}（${result}）`)).join('、')}</Text>}
          </>)}
          {!!drawn.end && section('end', '什麼時候算結束', endRows(drawn, 'sheet-end'))}
          {section('load', '開始前先讀', list(load, '頁面沒寫'))}
          {section('ext', '擴充', <>
            {enabled === undefined ? <Text style={{ ...text, color: t.muted }}>專案沒有設定檔，看不出哪些擴充開著。</Text> : <Text style={text}>這個流程開著的：{enabled.length ? enabled.join('、') : '沒有'}</Text>}
            {ext}{hint('開或關寫在專案的設定檔，這裡只能看。')}
          </>)}
        </ScrollView>
      </>
    );
  }
  const listed = listOpen && !sheetOpen && (
    <View testID="runs-panel" style={narrow
      ? { ...abs, left: 0, right: 0, bottom: 0, height: '74%', backgroundColor: t.card, borderTopWidth: 1, borderTopColor: t.strong, borderTopLeftRadius: 16, borderTopRightRadius: 16, zIndex: 26 }
      : { width: 340, backgroundColor: t.card, borderLeftWidth: 1, borderLeftColor: t.border }}>
      {runList(kit, session, flow.name, ui.runs as string)}
    </View>
  );
  const offDiagram = running && flow && graph ? running.runs.filter(run => run.workflow === flow.name && !graph.steps.some(step => step.id === run.stage)).length : 0;
  const sheet = sheetOpen && flow && graph && (
    <View testID="sheet" style={narrow
      ? { ...abs, left: 0, right: 0, bottom: 0, height: '74%', backgroundColor: t.card, borderTopWidth: 1, borderTopColor: t.strong, borderTopLeftRadius: 16, borderTopRightRadius: 16, zIndex: 26 }
      : { width: 340, backgroundColor: t.card, borderLeftWidth: 1, borderLeftColor: t.border }}>
      {narrow && <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: t.strong, alignSelf: 'center', marginTop: 8 }} />}
      {ui.sel?.t === 'flow' ? flowSheet(flow) : selected ? stepSheet(graph, selected) : null}
      {draftBar(false)}
    </View>
  );

  /* ---------- the main area ---------- */
  const note = (name: string, children: ReactNode, id: string) => (
    <View testID={id} style={{ flexDirection: 'row', gap: 8, marginHorizontal: narrow ? 16 : 24, marginBottom: 12, borderWidth: 1, borderColor: t.border, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: t.card }}>
      <View style={{ marginTop: 2 }}>{icon(name, t.muted, 14)}</View><Text style={{ ...small, flex: 1 }}>{children}</Text>
    </View>
  );
  let main: ReactNode;
  if (empty) {
    main = centred('empty-state', '這個專案還沒有流程', '流程說的是一件工作怎麼走：收到什麼、經過哪幾步、不過時回到哪、最後交出什麼。',
      ui.adding ? <View style={{ width: 320 }}>{addFlow}</View> : press('empty-new', () => session.openAdding(), <View style={{ ...row, gap: 6 }}>{icon('plus', t.onAccent, 13)}<Text style={{ ...text, fontWeight: '600', color: t.onAccent }}>新增第一個流程</Text></View>,
        { borderRadius: 8, paddingVertical: 6, paddingHorizontal: 14, backgroundColor: t.accent, marginTop: 8 }),
      <View style={{ ...row, gap: 8 }}><View style={{ borderWidth: 1, borderColor: t.strong, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 12 }}><Text style={muted}>開始</Text></View>{icon('arrowR', t.muted, 13)}
        <View style={{ borderWidth: 1, borderColor: t.strong, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 14 }}><Text style={muted}>？</Text></View>{icon('arrowR', t.muted, 13)}
        <View style={{ borderWidth: 1, borderColor: t.strong, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 12 }}><Text style={muted}>結束</Text></View></View>);
  } else if (runsView) {
    main = runTable(kit, session);
  } else if (overview) {
    const laid = board(narrow ? { cw: 200, ch: 96, gx: 150, gy: 96 } : { cw: 210, ch: 96, gx: 230, gy: 114 });
    main = (
      <View testID="overview" style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingTop: 16, paddingHorizontal: narrow ? 16 : 24, paddingBottom: 8 }}>
          <View><Text style={{ ...text, fontSize: 20, lineHeight: 26, fontWeight: '600' }}>整體</Text><Text style={{ ...text, color: t.muted }}>流程之間怎麼交接。點一個流程進去。</Text></View>
          <View style={{ ...row, gap: 16, marginLeft: narrow ? 0 : 'auto', flexWrap: 'wrap' }}>
            <View style={{ ...row, gap: 6 }}><View style={{ width: 24, borderTopWidth: 1.5, borderColor: t.handoff }} /><Text style={muted}>交出去，不等</Text></View>
            <View style={{ ...row, gap: 6 }}><View style={{ width: 24, borderTopWidth: 3, borderColor: t.handoff }} /><Text style={muted}>等結果</Text></View>
            <View style={{ ...row, gap: 6 }}><View style={{ width: 24, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: t.loop }} /><Text style={muted}>結果回來</Text></View>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 24, paddingTop: 8 }}>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View testID="overview-board" style={{ width: laid.width, height: laid.height + 8 }}>
              {laid.lines.flatMap((item, index) => line(`o${index}`, item.pts, item.kind === 'back' ? 'loop' : 'handoff', false, item.kind === 'wait' ? 3 : 1.5))}
              {laid.cards.map(card => {
                const item = flows.find(found => found.name === card.name) as FlowWorkflow, cardGraph = session.graph(item);
                return press(`ov-${card.name}`, () => session.openFlow(card.name),
                  <View>
                    <View style={{ ...row, gap: 6 }}><Text style={{ ...text, fontSize: 14, fontWeight: '600', ...(flowHasName(card.name) ? {} : mono) }}>{flowName(card.name)}</Text>{flowHasName(card.name) && <Text style={raw}>{card.name}</Text>}</View>
                    <Text numberOfLines={1} style={muted}>{flowSummary(item)}</Text>
                    <Text style={muted}>{cardGraph.counts}</Text>
                    {cardGraph.warn && <Text numberOfLines={1} style={{ ...small, color: t.warn }}>{cardGraph.warn.text}</Text>}
                    {(laid.far[card.name] ?? []).map(hand => <Text key={`${hand.stage}-${hand.to}`} numberOfLines={1} style={{ ...small, color: t.handoff }}>→ {flowName(hand.to)} · {hand.wait ? '等結果' : '不等'}</Text>)}
                  </View>,
                  { ...abs, left: card.x, top: card.y, width: card.w, minHeight: card.h, borderWidth: 1, borderColor: t.border, borderRadius: 10, backgroundColor: t.card, paddingVertical: 10, paddingHorizontal: 12 });
              })}
              {laid.lines.map((item, index) => (
                <View key={`ol${index}`} pointerEvents="none" style={{ ...abs, left: item.at[0], top: item.at[1], backgroundColor: t.bg, paddingHorizontal: 4 }}>
                  <Text numberOfLines={1} style={{ ...small, lineHeight: 18 }}>{item.label}{item.note ? <Text style={{ color: t.muted }}> · {item.note}</Text> : null}</Text></View>
              ))}
            </View>
          </ScrollView>
        </ScrollView>
        {flows.some(item => item['input-from']?.includes('any')) && note('gate', `任何流程要問你之前，都可以先交給${flows.filter(item => item['input-from']?.includes('any')).map(item => flowName(item.name)).join('、')}（它收「任何流程」的問題）。`, 'overview-note')}
        {draftBar(true)}
      </View>
    );
  } else if (session.unreadablePage) {
    const page = session.unreadablePage;
    main = (
      <View testID="unreadable" style={{ flex: 1, minWidth: 0 }}>
        <View style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 8 }}><Text style={{ ...text, fontSize: 20, lineHeight: 26, fontWeight: '600' }}>{flowName(ui.flow)}</Text><Text style={{ ...text, color: t.muted }}>流程頁 {page.path}</Text></View>
        <View testID="unreadable-banner" style={{ ...row, gap: 8, marginHorizontal: 24, borderWidth: 1, borderColor: t.warn, backgroundColor: t.tintWarn, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 }}>
          {icon('warn', t.warn, 14)}<Text style={{ ...small, flex: 1 }}>讀不懂 <Text style={mono}>{page.path}</Text> 開頭的流程設定{page.row ? `（第 ${page.row} 行）` : ''}，所以這裡先不畫圖，也不能改。頁面修好後，再讀一次就會出現。</Text>
        </View>
        {centred('unreadable-body', '這一頁現在讀不懂', '可能是有人手改時打錯了格式。其他流程不受影響。', btn('flow-retry', '再讀一次', () => session.load()), icon('file', t.muted, 28))}
      </View>
    );
  } else if (flow && graph) {
    const concurrency = flow.defaults?.concurrency;
    main = (
      <View testID="flow-canvas" style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: narrow ? 8 : 16, paddingTop: narrow ? 12 : 16, paddingHorizontal: narrow ? 16 : 24, paddingBottom: 8 }}>
          <View style={{ flexShrink: 1 }}>
            <View style={{ ...row, gap: 8 }}><Text testID="flow-title" style={{ ...text, fontSize: narrow ? 18 : 20, lineHeight: 26, fontWeight: '600', ...(flowHasName(flow.name) ? {} : mono) }}>{flowName(flow.name)}</Text>{flowHasName(flow.name) && <Text style={raw}>{flow.name}</Text>}
              {session.isNewFlow(flow.name) && chip('還沒存', t.unsaved, 'transparent', undefined, 'flow-new')}</View>
            <Text style={{ ...text, color: t.muted, marginTop: 2 }}>{flowSummary(flow)}</Text>
            <View style={{ ...row, gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {!running && <Text testID="runs-line" style={muted}>{session.runsFailed && !session.runsReading ? '讀不到進行中的工作' : '正在讀進行中的工作…'}</Text>}
              {!!running && session.runsFailed && <Text testID="runs-stale" style={{ ...muted, color: t.warn }}>進行中的數字是上一次讀到的</Text>}
              {!!running && !running.watched && <Text style={{ ...muted, color: t.warn }}>看守沒有看這個專案</Text>}
              {offDiagram > 0 && link('runs-off', `另有 ${offDiagram} 件停在圖上沒有的步驟`, () => session.openAllRuns())}
              {typeof concurrency === 'number' && fact(`同時最多 ${concurrency} 件`)}{fact(`流程頁 ${flow.path}`)}
              {press('flow-info', () => session.select({ t: 'flow' }), <View style={{ ...row, gap: 4 }}>{icon('info', t.muted, 12)}<Text style={muted}>流程的進出與擴充</Text></View>,
                { borderWidth: 1, borderColor: ui.sel?.t === 'flow' ? t.fg : t.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 })}
            </View>
            {!narrow && <Text style={{ ...muted, marginTop: 6 }}>按兩步之間的 ＋，可以加一步。</Text>}
          </View>
          {legend}
        </View>
        <ScrollView testID="graph-scroll" style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12 }}>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>{drawGraph(graph)}</ScrollView>
        </ScrollView>
        {!sheetOpen && <View style={{ paddingHorizontal: narrow ? 16 : 24 }}>{draftBar(true)}</View>}
        {ui.trouble && note('eye', '每一步都適用：太久沒動靜（多久算久：依看守設定），看守叫醒負責這個流程的 agent（FO）。模型額度用完，每次都先問你。', 'trouble-footer')}
      </View>
    );
  } else {
    main = centred('flow-none', '選一個流程', '從左邊的清單選一個流程。');
  }

  return frame(
    <>
      {top}
      {ui.stale && <View testID="flow-stale" style={{ ...row, gap: 8, paddingVertical: 6, paddingHorizontal: 16, backgroundColor: t.tintWarn }}>{icon('warn', t.warn, 13)}<Text style={{ ...small, flex: 1 }}>沒有重新讀到流程頁；畫面上是上一次讀到的樣子，現在不能改。</Text>{link('flow-retry', '再讀一次', () => session.load())}</View>}
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
        {!narrow && rail}
        <View testID="flow-main" style={{ flex: 1, minWidth: 0, minHeight: 0, flexDirection: 'row' }}>{main}{!narrow && sheet}{!narrow && listed}</View>
      </View>
      {narrow && ui.flowMenu && <>
        {press('flow-menu-scrim', () => session.toggleFlowMenu(), null, { ...abs, left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.scrim, zIndex: 25 })}
        <View testID="flow-menu" style={{ ...abs, left: 12, top: 52, width: 300, maxHeight: '80%', zIndex: 30, backgroundColor: t.rail, borderWidth: 1, borderColor: t.strong, borderRadius: 12, paddingBottom: 4 }}>{railList}</View>
      </>}
      {narrow && !!listed && <>{press('runs-scrim', () => session.openRuns(null), null, { ...abs, left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.scrim, zIndex: 25 })}{listed}</>}
      {narrow && sheetOpen && <>{press('sheet-scrim', () => session.select(null), null, { ...abs, left: 0, right: 0, top: 0, bottom: 0, backgroundColor: t.scrim, zIndex: 25 })}{sheet}</>}
    </>,
  );
}

export function FlowPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const [read, save, runs] = [useRpc(flowRead), useRpc(flowSave), useRpc(flowRuns)];
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const session = useRef<FlowSession | null>(null);
  session.current ??= new FlowSession({
    read: () => read({ workspaceId }),
    save: (changes, digests) => save({ workspaceId, changes, digests }),
    runs: () => runs({ workspaceId }),
  }, redraw);
  useEffect(() => {
    void session.current?.load();
    void session.current?.loadRuns();
    const again = setInterval(() => void session.current?.loadRuns(), 120_000);
    const page = globalThis as { addEventListener?: (type: string, run: (event: { key: string }) => void) => void; removeEventListener?: (type: string, run: (event: { key: string }) => void) => void };
    const key = (event: { key: string }) => { if (event.key === 'Escape') session.current?.escape(); };
    page.addEventListener?.('keydown', key);
    return () => { clearInterval(again); page.removeEventListener?.('keydown', key); };
  }, []);
  return <View style={{ flex: 1, minHeight: 0 }}><FlowView theme={theme} session={session.current} /></View>;
}
