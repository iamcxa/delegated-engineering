import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { flowRead, flowSave, type FlowStage, type FlowWorkflow } from '../shared/flow.ts';
import { K, flowTitle, textWide, type Lane, type PlacedLink, type Point } from './flow-layout.ts';
import { FlowSession, describe, limitWords, type FlowSel } from './flow-session.ts';

type PluginTheme = PluginWorkspacePanelProps['theme'];
type KeyEvent = { nativeEvent: { key: string } };
type Touch = { nativeEvent: { pageX: number; pageY: number; locationX: number; locationY: number } };
type Stroke = { w: number; color: string; style: 'solid' | 'dashed' | 'dotted' };
type Option = [value: string, label: string];

const web = Platform.OS === 'web';
const same = (a: FlowSel | null, b: FlowSel) => !!a && a.t === b.t && a.wf === b.wf && ('stage' in a ? a.stage : '') === ('stage' in b ? b.stage : '');

export function FlowView({ theme, session }: { theme: PluginTheme; session: FlowSession }) {
  const c = theme.colors;
  const { ui, read } = session;
  const locked = session.locked;
  const font = web ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: c.foreground, fontSize: 13, lineHeight: 19 } as const;
  const small = { ...text, fontSize: 12, lineHeight: 16 } as const;
  const muted = { ...small, color: c.foregroundMuted } as const;
  const strong = { ...text, fontWeight: '600' } as const;
  const ink: Stroke = { w: 1.5, color: c.foreground, style: 'solid' };
  const abs = { position: 'absolute' } as const;
  const escape = (event: KeyEvent) => { if (event.nativeEvent.key === 'Escape') session.escape(); };

  const button = (id: string, label: string, onPress: () => unknown, kind: 'plain' | 'primary' | 'off' = 'plain', size: 'sm' | 'md' | 'lg' = 'md', bold = false) => (
    <Pressable key={id} testID={id} disabled={kind === 'off' || locked} accessibilityRole="button" onPress={() => onPress()}
      style={{ minHeight: size === 'lg' ? 36 : 28, justifyContent: 'center', borderWidth: 1.5, borderRadius: 99, paddingHorizontal: size === 'sm' ? 12 : 14,
        borderColor: kind === 'off' ? c.border : c.foreground, borderStyle: kind === 'off' ? 'dashed' : 'solid', backgroundColor: kind === 'primary' ? c.foreground : c.surface0 }}>
      <Text numberOfLines={1} style={{ ...(size === 'sm' ? small : text), fontSize: size === 'lg' ? 14 : size === 'sm' ? 12 : 13, fontWeight: bold ? '600' : '400', color: kind === 'primary' ? c.surface0 : kind === 'off' ? c.foregroundMuted : c.foreground }}>{label}</Text>
    </Pressable>
  );
  const underlined = (id: string, label: string, onPress: () => unknown) => (
    <Pressable key={id} testID={id} disabled={locked} accessibilityRole="button" onPress={() => onPress()}><Text style={{ ...text, textDecorationLine: 'underline' }}>{label}</Text></Pressable>
  );
  const dot = (id: string, on: boolean, place: object = {}) => on && <View key={id} testID={id} pointerEvents="none" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.statusWarning, ...place }} />;
  const corner = { ...abs, top: -5, right: -5 } as const;
  const tag = (label: string, attn = false, id?: string) => (
    <View testID={id} style={{ borderWidth: attn ? 2 : 1, borderColor: attn ? c.foreground : c.foregroundMuted, borderRadius: 3, paddingHorizontal: 5, backgroundColor: c.surface0, alignSelf: 'flex-start' }}>
      <Text numberOfLines={1} style={{ ...small, lineHeight: 17, color: attn ? c.foreground : c.foregroundMuted, fontWeight: attn ? '600' : '400' }}>{label}</Text>
    </View>
  );
  const ring = (on: boolean, gap = 5, radius = 12) => on && <View pointerEvents="none" style={{ ...abs, left: -gap, top: -gap, right: -gap, bottom: -gap, borderWidth: 3, borderColor: c.foreground, borderRadius: radius }} />;
  const pin = (key: string, x: number, y: number, label: string, child: ReactNode) => {
    const wide = textWide(label) + 80;
    return <View key={key} pointerEvents="box-none" style={{ ...abs, left: x - wide / 2, top: y - 14, width: wide, height: 28, alignItems: 'center', justifyContent: 'center' }}>{child}</View>;
  };

  function line(key: string, points: Point[], stroke: Stroke, press?: () => void, hitId?: string) {
    const path = points.filter((point, index) => index === 0 || point[0] !== points[index - 1][0] || point[1] !== points[index - 1][1]);
    const out: ReactNode[] = [];
    const half = stroke.w / 2;
    const long = (a: Point, b: Point) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const round = path.map((point, index) => (index === 0 || index === path.length - 1 ? 0 : Math.min(8, long(path[index - 1], point) / 2, long(point, path[index + 1]) / 2)));
    for (let i = 0; i < path.length - 1; i += 1) {
      const [a, b] = [path[i], path[i + 1]];
      const level = a[1] === b[1];
      const from = level ? Math.min(a[0], b[0]) + (a[0] < b[0] ? round[i] : round[i + 1]) : Math.min(a[1], b[1]) + (a[1] < b[1] ? round[i] : round[i + 1]);
      const size = Math.max(0, long(a, b) - round[i] - round[i + 1]);
      const box = level ? { left: from, top: a[1] - half, width: size, height: 0, borderTopWidth: stroke.w } : { left: a[0] - half, top: from, width: 0, height: size, borderLeftWidth: stroke.w };
      out.push(<View key={`${key}-s${i}`} testID={i === 0 && hitId ? `${hitId}-line` : undefined} pointerEvents="none" style={{ ...abs, ...box, borderColor: stroke.color, borderStyle: stroke.style }} />);
      if (press) {
        out.push(<Pressable key={`${key}-h${i}`} testID={i === 0 ? hitId : undefined} disabled={locked} accessibilityRole="button" onPress={press}
          style={{ ...abs, ...(level ? { left: from, top: a[1] - 7, width: size, height: 14 } : { left: a[0] - 7, top: from, width: 14, height: size }) }} />);
      }
    }
    for (let i = 1; i < path.length - 1; i += 1) {
      const r = round[i];
      if (r < 1) continue;
      const [a, b, n] = [path[i - 1], path[i], path[i + 1]];
      const beside = a[1] === b[1] ? a : n, above = a[1] === b[1] ? n : a;
      const leftward = beside[0] < b[0], upward = above[1] < b[1];
      out.push(<View key={`${key}-c${i}`} pointerEvents="none" style={{ ...abs, left: leftward ? b[0] - r : b[0] - half, top: upward ? b[1] - r : b[1] - half, width: r + half, height: r + half,
        borderColor: stroke.color, borderStyle: stroke.style,
        ...(leftward ? { borderRightWidth: stroke.w } : { borderLeftWidth: stroke.w }), ...(upward ? { borderBottomWidth: stroke.w } : { borderTopWidth: stroke.w }),
        ...(leftward && upward ? { borderBottomRightRadius: r } : leftward ? { borderTopRightRadius: r } : upward ? { borderBottomLeftRadius: r } : { borderTopLeftRadius: r }) }} />);
    }
    const [tail, tip] = [path[path.length - 2], path[path.length - 1]];
    if (tail && tip) out.push(head(`${key}-a`, tip, tip[0] > tail[0] ? 'right' : tip[0] < tail[0] ? 'left' : tip[1] > tail[1] ? 'down' : 'up', stroke.color));
    return out;
  }
  function head(key: string, [x, y]: Point, to: 'right' | 'left' | 'down' | 'up', color: string) {
    const clear = 'transparent';
    const shape = to === 'right' ? { left: x - 9, top: y - 5, borderTopWidth: 5, borderBottomWidth: 5, borderLeftWidth: 9, borderTopColor: clear, borderBottomColor: clear, borderLeftColor: color }
      : to === 'left' ? { left: x, top: y - 5, borderTopWidth: 5, borderBottomWidth: 5, borderRightWidth: 9, borderTopColor: clear, borderBottomColor: clear, borderRightColor: color }
        : to === 'down' ? { left: x - 5, top: y - 9, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 9, borderLeftColor: clear, borderRightColor: clear, borderTopColor: color }
          : { left: x - 5, top: y, borderLeftWidth: 5, borderRightWidth: 5, borderBottomWidth: 9, borderLeftColor: clear, borderRightColor: clear, borderBottomColor: color };
    return <View key={key} pointerEvents="none" style={{ ...abs, width: 0, height: 0, ...shape }} />;
  }

  const plan = session.layout;
  const marks = session.marks;
  const problems = session.problems;
  const lowz = ui.k < 0.8;
  const sel = ui.sel;
  const marked = (wf: string, stage: string, ...fields: string[]) => marks.has(`${wf}/${stage}`) || fields.some(field => marks.has(`${wf}/${stage}/${field}`));
  const related = (link: PlacedLink) => !sel || (sel.t === 'stage' || sel.t === 'link' ? link.wf === sel.wf && link.stage === sel.stage
    : sel.t === 'in' ? link.to === sel.wf : sel.t === 'out' ? link.wf === sel.wf || (link.to === sel.wf && link.wait) : sel.t === 'wf' ? link.wf === sel.wf || link.to === sel.wf : false);
  const carried = (flow: FlowWorkflow) => `進來：${(flow['input-carries'] ?? []).join('、') || '沒有'}`;
  const handed = (flow: FlowWorkflow) => `出去：${flow['output-hands-back'] ?? '沒有'}`;
  const open = (flow: FlowWorkflow) => (flow['input-from'] ?? []).includes('any');
  const outside = (flow: FlowWorkflow) => (flow['input-from'] ?? []).filter(who => who.startsWith('outside:')).map(who => who.slice(8).trim());
  const chip = (id: string, label: string, picked: boolean, onPress: () => void, lines = 2) => (
    <Pressable testID={id} disabled={locked} accessibilityRole="button" onPress={onPress}
      style={{ borderWidth: 1, borderColor: c.foregroundMuted, borderRadius: 4, paddingVertical: 2, paddingHorizontal: 5, backgroundColor: c.surface2, flexShrink: 1 }}>
      <Text numberOfLines={lines} style={small}>{label}</Text>
      {ring(picked, 4, 7)}
    </Pressable>
  );

  function lane(item: Lane) {
    const flow = item.flow, id = flow.name, top = item.T;
    const pick = (next: FlowSel) => () => session.select(next);
    const name = (
      <Pressable testID={`flow-lane-name-${id}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'wf', wf: id })} style={{ alignSelf: 'flex-start' }}>
        <Text numberOfLines={1} style={{ ...strong, fontSize: lowz ? 26 : 13.5, lineHeight: lowz ? 32 : 19 }}>{id}</Text>
        {ring(same(sel, { t: 'wf', wf: id }), 3, 5)}
      </Pressable>
    );
    if (!item.open) {
      return { bed: null, nodes: (
        <View key={id} testID={`flow-lane-${id}`} style={{ ...abs, left: K.LX, top, width: K.HEADW, height: K.HEADH, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0,
          flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
          {name}
          {!lowz && chip(`flow-in-${id}`, carried(flow), same(sel, { t: 'in', wf: id }), pick({ t: 'in', wf: id }), 1)}
          {open(flow) && tag('接受任何人')}
          {tag(`${flow.stages.length} 個階段`)}
          {!lowz && chip(`flow-out-${id}`, handed(flow), same(sel, { t: 'out', wf: id }), pick({ t: 'out', wf: id }), 1)}
          <View style={{ flex: 1 }} />
          {button(`flow-toggle-${id}`, '打開這個流程 ▾', () => session.toggle(id), 'plain', 'sm')}
          {dot(`flow-dot-lane-${id}`, marks.has(id), corner)}
        </View>
      ) };
    }
    const mid = top + K.TOP + K.SH / 2, under = top + K.TOP + K.SH, count = flow.stages.length;
    const names = flow.stages.map(stage => stage.name);
    const out: ReactNode[] = [];
    const bed = (<View key={id} testID={`flow-lane-${id}`} pointerEvents="none" style={{ ...abs, left: K.LX, top, width: plan.RX - K.LX, height: item.H, borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: c.surface2 }} />);
    const hits: { span: number; node: ReactNode }[] = [];
    if (count) out.push(...line('enter', [[K.LX + K.HW, mid], [item.xs[0], mid]], ink));
    flow.stages.forEach((stage, j) => {
      const box = item.pos[j], last = j === count - 1;
      const dashed: Stroke = { ...ink, color: c.foregroundMuted, style: 'dashed' };
      if (last) out.push(...line(`leave-${j}`, [[box.x + box.w, mid], [item.chip.x, mid]], ink));
      else if (j === count - 2) out.push(...line(`order-${j}`, [[box.x + box.w, mid], [item.slotX, mid]], dashed), ...line(`slot-${j}`, [[item.slotX + 30, mid], [item.xs[count - 1], mid]], dashed));
      else out.push(...line(`order-${j}`, [[box.x + box.w, mid], [item.xs[j + 1], mid]], ink));
      const back = stage['feedback-to'] === undefined ? -1 : names.indexOf(stage['feedback-to']);
      if (back >= 0) {
        const from = box.x + K.SW * 0.78, to = item.pos[back].x + K.SW * 0.22, centre = (from + to) / 2;
        const open = problems.some(problem => problem.wf === id && problem.stage === stage.name && problem.kind === 'ret');
        const picked = same(sel, { t: 'ret', wf: id, stage: stage.name });
        const near = !sel || (sel.wf === id && 'stage' in sel && sel.stage === stage.name);
        const w = picked ? 4.5 : open ? 2.5 : 1.5, color = open || near ? c.foreground : c.border;
        hits.push({ span: from - to, node:
          <Pressable key={`arc-${j}`} testID={`flow-arc-${id}-${stage.name}`} disabled={locked} accessibilityRole="button" accessibilityLabel={`${stage.name} 不過就退回 ${stage['feedback-to']}`}
            onPress={pick({ t: 'ret', wf: id, stage: stage.name })}
            style={{ ...abs, left: to - w / 2, top: under + 9, width: from - to + w, height: 12, borderLeftWidth: w, borderRightWidth: w, borderBottomWidth: w, borderColor: color,
              borderStyle: open ? 'dashed' : 'solid', borderBottomLeftRadius: 12, borderBottomRightRadius: 12 }} /> });
        out.push(
          <View key={`arc-from-${j}`} pointerEvents="none" style={{ ...abs, left: from - w / 2, top: under, width: 0, height: 9, borderLeftWidth: w, borderColor: color, borderStyle: open ? 'dashed' : 'solid' }} />,
          head(`arc-tip-${j}`, [to, under], 'up', color),
        );
        if (open) out.push(pin(`arc-open-${j}`, centre, under + 20, '⚠ 退回線還沒答完', <Pressable testID={`flow-problem-${id}-${stage.name}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'ret', wf: id, stage: stage.name })}>{tag('⚠ 退回線還沒答完', true)}</Pressable>));
        if (picked) {
          const label = `退回 ${stage['feedback-to']}`;
          out.push(pin(`arc-label-${j}`, centre, under + (open ? 46 : 36), label, <View testID={`flow-arc-label-${id}-${stage.name}`} style={{ borderWidth: 2, borderColor: c.foreground, borderRadius: 3, paddingHorizontal: 6, backgroundColor: c.surface0 }}><Text numberOfLines={1} style={small}>{label}</Text></View>));
        }
        out.push(dot(`flow-dot-arc-${id}-${stage.name}`, marked(id, stage.name, 'ret', 'max', 'lim', 'tell'), { ...abs, left: to + 9, top: under + 11 }));
      }
      if (problems.some(problem => problem.wf === id && problem.stage === stage.name && problem.kind === 'res')) {
        out.push(pin(`res-open-${j}`, box.x + K.SW / 2, under + 14, '⚠ 退回線還沒答完', <Pressable testID={`flow-problem-${id}-${stage.name}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'stage', wf: id, stage: stage.name })}>{tag('⚠ 退回線還沒答完', true)}</Pressable>));
      }
      for (const link of item.out.filter(other => other.stage === stage.name)) {
        const port = link.port!;
        out.push(<View key={`tie-${link.id}`} pointerEvents="none" style={{ ...abs, left: Math.min(box.x + box.w / 2, port.cx), top: under, width: Math.abs(port.cx - (box.x + box.w / 2)) + 1.5, height: port.y - under,
          borderLeftWidth: 1.5, borderColor: c.foregroundMuted, borderStyle: 'dashed' }} />);
      }
      out.push(
        <Pressable key={`stage-${j}`} testID={`flow-stage-${id}-${stage.name}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'stage', wf: id, stage: stage.name })}
          style={{ ...abs, left: box.x, top: box.y, width: box.w, height: box.h, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: c.foreground, borderRadius: 10, backgroundColor: c.surface0, paddingHorizontal: 7 }}>
          <Text numberOfLines={1} accessibilityLabel={stage.name} style={{ ...strong, lineHeight: 15, flexShrink: 1 }}>{stage.name}</Text>
          {[-5, box.w - 6.5].map(left => <View key={left} pointerEvents="none" style={{ ...abs, left, top: box.h / 2 - 5.5, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: c.foreground, backgroundColor: c.surface0 }} />)}
          {ring(same(sel, { t: 'stage', wf: id, stage: stage.name }))}
          {dot(`flow-dot-stage-${id}-${stage.name}`, marked(id, stage.name, 'ret', 'max', 'lim', 'tell'), corner)}
        </Pressable>,
      );
    });
    // Arcs ending on one stage share their left end: the longer is drawn first so each shorter one stays clickable above it.
    out.unshift(...hits.sort((a, b) => b.span - a.span).map(hit => hit.node));
    if (count) {
      out.push(
        <Pressable key="slot" testID={`flow-slot-${id}`} disabled={locked} accessibilityRole="button" accessibilityLabel="新增階段" onPress={() => session.openDialog('stage', id)}
          style={{ ...abs, left: item.slotX, top: top + K.TOP, width: 30, height: K.SH, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.foregroundMuted, borderRadius: 8, backgroundColor: c.surface0 }}>
          <Text style={{ ...text, fontSize: 14, color: c.foregroundMuted }}>＋</Text>
        </Pressable>,
      );
    }
    out.push(
      <Pressable key="out" testID={`flow-out-${id}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'out', wf: id })}
        style={{ ...abs, left: item.chip.x, top: item.chip.y, width: item.chip.w, height: item.chip.h, justifyContent: 'center', borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0, paddingVertical: 4, paddingHorizontal: 7 }}>
        <Text numberOfLines={3} style={small}>{handed(flow)}</Text>
        {ring(same(sel, { t: 'out', wf: id }), 5, 12)}
      </Pressable>,
    );
    const outer = outside(flow)[0];
    if (outer !== undefined && count && !lowz) {
      const at = { t: 'outside', wf: id, name: outer } as const;
      out.push(
        <Pressable key="outside" testID={`flow-outside-${id}`} disabled={locked} accessibilityRole="button" onPress={pick(at)}
          style={{ ...abs, left: item.xs[0], top: top + 8, height: 22, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.foreground, borderRadius: 99, backgroundColor: c.surface0, paddingHorizontal: 10 }}>
          <Text numberOfLines={1} style={small}>從外面進來：{outer}</Text>
          {tag('尚未接上')}
          {ring(sel?.t === 'outside' && sel.wf === id, 4, 15)}
        </Pressable>,
        ...line('outside-in', [[item.xs[0] + 54, top + 30], [item.xs[0] + 54, top + K.TOP]], { ...ink, color: c.foregroundMuted, style: 'dashed' }),
      );
    }
    for (const link of item.out) {
      const port = link.port!, picked = same(sel, { t: 'link', wf: link.wf, stage: link.stage }), lite = !related(link);
      const shownChip = !!sel && 'stage' in sel && sel.wf === link.wf && sel.stage === link.stage && (sel.t === 'stage' || sel.t === 'link');
      out.push(
        <Pressable key={`port-${link.id}`} testID={`flow-port-${link.wf}-${link.stage}`} disabled={locked} accessibilityRole="button" accessibilityLabel={`交給 ${flowTitle(link.to)}`} onPress={pick({ t: 'link', wf: link.wf, stage: link.stage })}
          style={{ ...abs, left: port.x, top: port.y, width: port.w, height: port.h, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: lite ? c.border : c.foreground, borderRadius: 6, backgroundColor: c.surface0 }}>
          <Text style={{ ...text, fontSize: 14, lineHeight: 16, color: lite ? c.foregroundMuted : c.foreground }}>↗</Text>
          {ring(picked, 4, 9)}
        </Pressable>,
      );
      if (shownChip) {
        out.push(
          <Pressable key={`exit-${link.id}`} testID={`flow-exit-chip-${link.wf}-${link.stage}`} disabled={locked} accessibilityRole="button" onPress={pick({ t: 'link', wf: link.wf, stage: link.stage })}
            style={{ ...abs, left: link.chipX, top: port.y, width: 118, height: K.MH, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.foreground, borderRadius: 6, backgroundColor: c.surface0, paddingHorizontal: 5 }}>
            <Text numberOfLines={3} style={{ ...small, textAlign: 'center' }}>交給 {flowTitle(link.to)}，{'\n'}{link.wait ? '等結果' : '交出去就結束'} ↗</Text>
            {ring(picked, 4, 9)}
          </Pressable>,
        );
      }
    }
    out.push(
      <View key="head" testID={`flow-lane-head-${id}`} style={{ ...abs, left: K.LX, top, width: K.HW, height: item.H, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0, paddingVertical: 6, paddingHorizontal: 7, gap: 3 }}>
        {name}
        {open(flow) && !lowz && tag('接受任何人')}
        {!lowz && chip(`flow-in-${id}`, carried(flow), same(sel, { t: 'in', wf: id }), pick({ t: 'in', wf: id }))}
        <View style={{ ...abs, left: 7, bottom: 8 }}>{button(`flow-toggle-${id}`, '收起 ▴', () => session.toggle(id), 'plain', 'sm')}</View>
        {dot(`flow-dot-lane-${id}`, marks.has(id), corner)}
      </View>,
    );
    return { bed, nodes: out };
  }

  function between(link: PlacedLink) {
    const lite = !related(link), picked = same(sel, { t: 'link', wf: link.wf, stage: link.stage });
    const press = () => session.select({ t: 'link', wf: link.wf, stage: link.stage });
    const w = picked ? 4.5 : 2;
    const labels: ReactNode[] = [];
    const out: ReactNode[] = line(`f-${link.id}`, link.fpts, { w, color: lite ? c.border : c.foreground, style: link.wait ? 'solid' : 'dashed' }, press, `flow-link-${link.wf}-${link.stage}`);
    const hidden = lowz && (!sel || lite);
    const label = (key: string, id: string, at: { x: number; y: number }, words: string, bold: boolean) => pin(key, at.x, at.y, words, (
      <Pressable testID={id} disabled={locked} accessibilityRole="button" onPress={press}
        style={{ borderWidth: bold ? 2 : 1, borderColor: lite ? c.border : c.foregroundMuted, borderRadius: 3, paddingHorizontal: 6, backgroundColor: c.surface0 }}>
        <Text numberOfLines={1} style={{ ...small, color: lite ? c.foregroundMuted : c.foreground }}>{words}</Text>
      </Pressable>
    ));
    if (!hidden) labels.push(label(`fl-${link.id}`, `flow-label-${link.wf}-${link.stage}`, link.fl, link.label, picked));
    if (link.rpts && link.rl) {
      out.push(...line(`r-${link.id}`, link.rpts, { w, color: lite ? c.border : c.foregroundMuted, style: 'dotted' }, press));
      if (!hidden) labels.push(label(`rl-${link.id}`, `flow-result-label-${link.wf}-${link.stage}`, link.rl, link.resultLabel, false));
    }
    const from = plan.lanes.find(item => item.flow.name === link.wf)!;
    const stage = from.flow.stages.find(item => item.name === link.stage);
    if (from.open && link.wait) {
      for (const pair of stage?.['on-result'] ?? []) {
        const [result, target] = pair.split('=');
        const a = from.pos[from.flow.stages.findIndex(item => item.name === link.stage)], b = from.pos[from.flow.stages.findIndex(item => item.name === target)];
        if (target === 'next' || !a || !b) continue;
        const sx = a.x + K.SW / 2, tx = b.x + K.SW / 2, y = a.y, words = `${flowTitle(link.to)}回『${result}』時`;
        out.push(
          <Pressable key={`back-${link.id}-${result}`} testID={`flow-result-arc-${link.wf}-${link.stage}-${result}`} disabled={locked} accessibilityRole="button" onPress={press}
            style={{ ...abs, left: Math.min(sx, tx) - 1, top: y - 24, width: Math.abs(sx - tx) + 2, height: 15, borderLeftWidth: 2, borderRightWidth: 2, borderTopWidth: 2,
              borderColor: lite ? c.border : c.foregroundMuted, borderStyle: 'dotted', borderTopLeftRadius: 12, borderTopRightRadius: 12 }} />,
          head(`back-tip-${link.id}-${result}`, [tx, y], 'down', lite ? c.border : c.foregroundMuted),
        );
        if (!hidden) labels.push(label(`back-label-${link.id}-${result}`, `flow-result-arc-label-${link.wf}-${link.stage}-${result}`, { x: (sx + tx) / 2, y: y - 25 }, words, false));
      }
    }
    return { lines: out, labels };
  }

  function picker(id: string, options: Option[], value: string, onPick: (value: string) => void, off = false, dim = false) {
    const openNow = ui.menu === id && !off;
    return (
      <View testID={id}>
        <Pressable testID={`${id}-open`} disabled={off || locked} accessibilityRole="button" aria-expanded={openNow} onPress={() => session.toggleMenu(id)}
          style={{ minHeight: 26, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: off ? c.border : c.foreground, borderStyle: off ? 'dashed' : 'solid', borderRadius: 4, paddingHorizontal: 8, backgroundColor: c.surface0 }}>
          <Text testID={`${id}-value`} numberOfLines={1} style={{ ...small, flex: 1, color: off ? c.foregroundMuted : c.foreground, opacity: dim ? 0.55 : 1 }}>{options.find(option => option[0] === value)?.[1] ?? value}</Text>
          <Text style={{ ...small, color: off ? c.foregroundMuted : c.foreground, opacity: dim ? 0.55 : 1 }}>▾</Text>
        </Pressable>
        {openNow && (
          <View style={{ borderWidth: 1.5, borderTopWidth: 0, borderColor: c.foreground, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, backgroundColor: c.surface0 }}>
            {options.map(([key, label]) => (
              <Pressable key={key} testID={`${id}-opt-${key || 'none'}`} accessibilityRole="menuitem" onPress={() => onPick(key)} style={{ minHeight: 26, justifyContent: 'center', paddingHorizontal: 8, backgroundColor: key === value ? c.surface2 : c.surface0 }}>
                <Text numberOfLines={1} style={{ ...small, fontWeight: key === value ? '600' : '400' }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  }

  function exits(flow: FlowWorkflow, stage: FlowStage, mode: 'panel' | 'full', lit: '' | 'ret' | 'h') {
    const names = flow.stages.map(item => item.name), at = names.indexOf(stage.name);
    const earlier: Option[] = names.slice(0, at).map(name => [name, name]);
    const file = session.fileStage;
    const back = stage['feedback-to'], nojudge = back === undefined, noround = nojudge || stage.rounds === undefined;
    const open = problems.some(problem => problem.wf === flow.name && problem.stage === stage.name);
    const link = session.links.find(item => item.wf === flow.name && item.stage === stage.name);
    const calls = stage.calls, waits = stage.wait === true;
    // The board sets a line height of 1.45: 18 in the settings panel, 17 in the full view's table.
    const line = mode === 'full' ? 17 : 18;
    const quiet = { ...muted, lineHeight: line } as const;
    const why = nojudge ? '選了不過要退回哪裡，才能填' : '填了最多幾次就會生效';
    const passTo = at < names.length - 1 ? `下一個階段 ${names[at + 1]}` : '結束';
    const mark = (id: string, ...fields: string[]) => dot(`flow-dot-row-${id}`, fields.some(field => marks.has(`${flow.name}/${stage.name}/${field}`)));
    const none = <Text style={quiet}>—</Text>;
    const typing = (field: 'rounds' | 'tell') => (ui.typing?.field === field ? ui.typing.text : undefined);
    const retPick = picker('flow-ret', [...(file?.['feedback-to'] === undefined ? [['', '未設定'] as Option] : []), ...earlier], back ?? '', value => session.pickReturn(value), !earlier.length);
    const rounds = typing('rounds') ?? stage.rounds ?? '';
    const max = (
      <View testID="flow-max">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={small}>最多</Text>
          <TextInput testID="flow-rounds" value={rounds} onChangeText={value => session.setTyping('rounds', value)} placeholder="未設定" placeholderTextColor={c.foregroundMuted}
            inputMode="numeric" editable={!nojudge && !locked} onSubmitEditing={() => session.commitTyping()} onBlur={() => session.commitTyping()} onKeyPress={web ? undefined : escape}
            style={{ ...small, width: 72, minHeight: 26, borderWidth: 1.5, borderColor: nojudge ? c.border : c.foreground, borderStyle: rounds === '' ? 'dashed' : 'solid', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: c.surface0 }} />
          <Text style={small}>次</Text>
        </View>
        {!!ui.rowError.rounds && <Text testID="flow-rounds-error" style={{ ...small, color: c.statusWarning }}>{ui.rowError.rounds}</Text>}
        {noround && <Text testID="flow-why" style={quiet}>{why}</Text>}
      </View>
    );
    const limPick = picker('flow-limit', [...(file?.['on-limit'] === undefined ? [['', '未設定'] as Option] : []), ['ask', limitWords.ask], ['close-rejected', limitWords['close-rejected']]],
      stage['on-limit'] ?? '', value => session.pickLimit(value as '' | 'ask' | 'close-rejected'), noround, noround);
    const handTo = picker('flow-hand', [['', '未設定'], ...(calls ? [[calls, flowTitle(calls)] as Option] : [])], calls ?? '', () => {}, true);
    const option = (on: boolean, label: string) => <Text style={{ ...quiet, paddingVertical: mode === 'full' ? 1 : 2 }}>{on ? '◉' : '◯'} {label}</Text>;
    const waitMode = <View testID="flow-wait">{option(!!calls && waits, '等結果')}{option(!!calls && !waits, '交出去就結束')}</View>;
    const answers = new Map((stage['on-result'] ?? []).map(pair => pair.split('=') as [string, string]));
    const results = calls && waits ? link?.results ?? [] : [];
    const goes = (result: string) => { const to = answers.get(result); return to === 'next' ? '往下走' : to ? `回到 ${to}` : '未設定'; };
    const resultPick = (result: string) => picker(`flow-result-${result}`, [[goes(result), goes(result)]], goes(result), () => {}, true);
    const hint = nojudge && stage['on-limit'] === undefined && !calls && <Text testID="flow-exit-hint" style={{ ...muted, marginVertical: 4 }}>不過、重試用完、交給別的流程都還沒設定。</Text>;
    const tellValue = typing('tell') ?? stage.tell ?? '';
    const tell = (
      <View testID="flow-tell-field" style={{ marginVertical: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}><Text style={muted}>告訴工作者</Text>{mark('tell', 'tell')}</View>
        <TextInput testID="flow-tell" value={tellValue} onChangeText={value => session.setTyping('tell', value)} placeholder={nojudge ? '選了不過要退回哪裡，才能填' : '一行說明（可以不填）'} placeholderTextColor={c.foregroundMuted}
          editable={!nojudge && !locked} onSubmitEditing={() => session.commitTyping()} onBlur={() => session.commitTyping()} onKeyPress={web ? undefined : escape}
          style={{ ...small, minHeight: 26, borderWidth: 1.5, borderColor: nojudge ? c.border : c.foreground, borderStyle: tellValue === '' ? 'dashed' : 'solid', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: c.surface0 }} />
        {!!ui.rowError.tell && <Text testID="flow-tell-error" style={{ ...small, color: c.statusWarning }}>{ui.rowError.tell}</Text>}
      </View>
    );
    const heading = (lit !== 'ret' || open) && (
      <View testID="flow-exits-heading" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 1, borderColor: c.border }}>
        {lit !== 'ret' && <Text testID="flow-exits-title" style={strong}>出口</Text>}
        {open && tag('退回線還沒答完', true, 'flow-exits-open')}
      </View>
    );
    if (mode === 'full') {
      const cell = (key: string, child: ReactNode, wide: 'a' | 'b' | 'c', head = false, id?: string) => (
        <View key={key} testID={id} style={{ ...(wide === 'a' ? { width: 84 } : { flex: wide === 'b' ? 1 : 1.1 }), paddingVertical: 5, paddingHorizontal: 6, paddingLeft: wide === 'c' ? 12 : 6, minWidth: 0, backgroundColor: head ? c.surface2 : c.surface0 }}>
          {typeof child === 'string' ? <Text style={{ ...(head ? muted : small), lineHeight: line }}>{child}</Text> : child}
        </View>
      );
      const row = (id: string, a: ReactNode, b: ReactNode, limit: ReactNode, head = false) => (
        <View key={id} testID={`flow-exit-${id}`} style={{ flexDirection: 'row', borderTopWidth: head ? 0 : 1, borderColor: c.border }}>
          {cell('a', a, 'a', head)}{cell('b', b, 'b', head)}{cell('c', limit, 'c', head, `flow-exit-limit-${id}`)}
        </View>
      );
      const named = (label: string, ...rest: ReactNode[]) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={{ ...small, lineHeight: line }}>{label}</Text>{rest}</View>;
      return (
        <View>
          {heading}
          <View testID="flow-exit-table" style={{ borderWidth: 1.5, borderColor: c.foreground, borderRadius: 6, overflow: 'hidden', marginVertical: 6 }}>
            {row('head', '結果', '去哪裡', '限制', true)}
            {row('pass', '通過', <Text style={quiet}>{passTo}</Text>, none)}
            {row('fail', named('不過', mark('fail', 'ret', 'max')), retPick, max)}
            {row('limit', named('重試用完', mark('limit', 'lim')), limPick, none)}
            {row('handover', '交給別的流程', handTo, waitMode)}
            {results.map(result => row(`result-${result}`, <Text style={{ ...quiet, paddingLeft: 8 }}>回『{result}』</Text>, resultPick(result), none))}
          </View>
          {hint}
          {tell}
        </View>
      );
    }
    // A picker starts at the top of its row; everything else sits 3 below it, level with the row's name.
    const block = (id: string, title: string, marker: ReactNode, where: ReactNode, limit: ReactNode, on: boolean, pad: [number, number] = [3, 3]) => (
      <View key={id} testID={`flow-exit-${id}`} aria-current={on || undefined} style={{ borderWidth: on ? 2 : 1, borderColor: on ? c.foreground : c.border, borderRadius: 6, padding: on ? 7 : 8, paddingTop: on ? 5 : 6, marginVertical: 6, backgroundColor: on ? c.surface2 : c.surface0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={strong}>{title}</Text>{marker}</View>
        {[['去哪裡', where], ['限制', limit]].map(([key, value], at) => (
          <View key={key as string} style={{ flexDirection: 'row', gap: 8, marginTop: 5, alignItems: 'flex-start' }}>
            <Text style={{ ...quiet, width: 44, paddingTop: 4 }}>{key}</Text>
            <View testID={key === '限制' ? `flow-exit-limit-${id}` : undefined} style={{ flex: 1, minWidth: 0, paddingTop: pad[at] }}>{value}</View>
          </View>
        ))}
      </View>
    );
    return (
      <View>
        {heading}
        {hint}
        {block('pass', '通過', null, <Text style={quiet}>{passTo}</Text>, none, false)}
        {block('fail', '不過', mark('fail', 'ret', 'max'), retPick, max, lit === 'ret', [0, 3])}
        {block('limit', '重試用完', mark('limit', 'lim'), limPick, none, lit === 'ret', [0, 3])}
        {block('handover', '交給別的流程', null, handTo, (
          <View>
            {waitMode}
            {results.map(result => <View key={result} testID={`flow-exit-result-${result}`} style={{ marginTop: 6 }}><Text style={{ ...quiet, marginBottom: 2 }}>對方回『{result}』</Text>{resultPick(result)}</View>)}
          </View>
        ), lit === 'h', [0, 3])}
        {tell}
      </View>
    );
  }

  const heading = (title: string, extra: ReactNode, sub: string) => (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
        <Text testID="flow-panel-title" accessibilityRole="header" numberOfLines={2} style={{ ...strong, fontSize: 16, lineHeight: 22, flex: 1 }}>{title}</Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>{extra}{button('flow-panel-close', '關閉', () => session.select(null), 'plain', 'sm', true)}</View>
      </View>
      {!!sub && <Text testID="flow-panel-context" style={{ ...muted, fontSize: 12.5 }}>{sub}</Text>}
    </View>
  );
  const section = (title: string) => <Text style={{ ...strong, marginTop: 12, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 1, borderColor: c.border }}>{title}</Text>;
  const list = (id: string, items: ReactNode[], none: string) => (
    <View testID={id} style={{ marginVertical: 4, gap: 4 }}>
      {(items.length ? items : [<Text key="none" style={muted}>{none}</Text>]).map((item, index) => (
        <View key={index} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, borderWidth: 1, borderColor: c.border, borderRadius: 4, paddingVertical: 2, paddingHorizontal: 8, backgroundColor: items.length ? c.surface0 : c.surface2 }}>
          {typeof item === 'string' ? <Text style={small}>{item}</Text> : item}
        </View>
      ))}
    </View>
  );

  function panel() {
    const flow = session.flow;
    if (!sel || !flow || ui.full) return null;
    const stage = session.stage;
    const link = 'stage' in sel ? session.links.find(item => item.wf === sel.wf && item.stage === sel.stage) : undefined;
    let body: ReactNode = null;
    if ((sel.t === 'stage' || sel.t === 'ret') && stage) {
      body = (
        <View>
          {heading(sel.t === 'ret' ? `${stage.name} 的出口` : stage.name, sel.t === 'ret' ? button('flow-panel-whole', '看整個階段', () => session.select({ t: 'stage', wf: sel.wf, stage: sel.stage }), 'plain', 'sm', true)
            : button('flow-panel-expand', '展開', () => session.expand(), 'plain', 'sm', true), `${flowTitle(flow.name)}的階段`)}
          {exits(flow, stage, 'panel', sel.t === 'ret' ? 'ret' : '')}
        </View>
      );
    } else if (sel.t === 'link' && stage && link) {
      body = (
        <View>
          {heading(`${flow.name} 的 ${stage.name} → ${flowTitle(link.to)}`, null, `這個階段的工作交給 ${flowTitle(link.to)}。`)}
          {section('這條線')}
          <Text style={small}>從：{flowTitle(flow.name)}的 {stage.name} 階段</Text>
          <Text style={small}>到：{flowTitle(link.to)}</Text>
          <Text style={{ ...muted, marginTop: 7 }}>線的樣子</Text>
          <Text style={small}>{link.wait ? '實線：等對方的結果回來，結果回來用點線畫' : '虛線：交出去就結束'}</Text>
          {exits(flow, stage, 'panel', 'h')}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
            {button('flow-link-target', `到 ${flowTitle(link.to)} 的畫布`, () => session.select({ t: 'wf', wf: link.to }), 'plain', 'sm')}
            {button('flow-link-source', '到出發的階段', () => session.select({ t: 'stage', wf: sel.wf, stage: sel.stage }), 'plain', 'sm')}
          </View>
        </View>
      );
    } else if (sel.t === 'in') {
      const callers = session.links.filter(item => item.to === flow.name).map(item => <View key={item.id} style={{ flexDirection: 'row', flex: 1, justifyContent: 'space-between', gap: 6 }}><Text style={{ ...muted, flexShrink: 1 }}>{flowTitle(item.wf)}的 {item.stage} 階段</Text>{tag('由線決定')}</View>);
      const drawn = session.links.filter(item => item.to === flow.name).map(item => `${item.wf}/${item.stage}`);
      body = (
        <View>
          {heading(`${flowTitle(flow.name)}的輸入`, null, '開一張新卡要帶什麼、誰可以開')}
          {section('開一張新卡要帶什麼')}
          {list('flow-carries', flow['input-carries'] ?? [], '沒有')}
          {section('誰可以開')}
          {list('flow-from', [...callers, ...(flow['input-from'] ?? []).filter(who => who !== 'any' && !drawn.includes(who))], '沒有')}
          <Text testID="flow-open-entrance" style={{ ...muted, marginTop: 10 }}>{open(flow) ? '☑' : '☐'} 接受任何人</Text>
          <Text style={{ ...muted, marginLeft: 20 }}>打勾後，不用畫線，任何階段都能對它開卡</Text>
        </View>
      );
    } else if (sel.t === 'out') {
      body = (
        <View>
          {heading(`${flowTitle(flow.name)}的輸出`, null, '結束時留下什麼、結果是什麼')}
          {section('結束時的結果')}
          {list('flow-results', flow['output-results'] ?? [], '沒有結果值')}
          {section('結束時交回什麼')}
          {list('flow-hands-back', flow['output-hands-back'] ? [flow['output-hands-back']] : [], '沒有')}
        </View>
      );
    } else if (sel.t === 'wf') {
      const lines = session.links.filter(item => item.to === flow.name || item.wf === flow.name);
      body = (
        <View>
          {heading(flowTitle(flow.name), null, '這一版還不能改名或刪除流程')}
          {section('它的樣子')}
          <Text style={small}>{flow.stages.length} 個階段{open(flow) ? '，接受任何人' : ''}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 7 }}>
            {button('flow-wf-toggle', ui.shut[flow.name] ? '打開這個流程' : '收起這個流程', () => session.toggle(flow.name), 'plain', 'sm')}
            {button('flow-wf-in', '看輸入', () => session.select({ t: 'in', wf: flow.name }), 'plain', 'sm')}
            {button('flow-wf-out', '看輸出', () => session.select({ t: 'out', wf: flow.name }), 'plain', 'sm')}
          </View>
          {section('階段')}
          {list('flow-wf-stages', flow.stages.map(item => <Pressable key={item.name} testID={`flow-wf-stage-${item.name}`} accessibilityRole="button" onPress={() => session.select({ t: 'stage', wf: flow.name, stage: item.name })} style={{ flex: 1 }}><Text style={small}>{item.name}</Text></Pressable>), '沒有')}
          {section('線')}
          {list('flow-wf-links', lines.map(item => (
            <Pressable key={item.id} testID={`flow-wf-link-${item.wf}-${item.stage}`} accessibilityRole="button" onPress={() => session.select({ t: 'link', wf: item.wf, stage: item.stage })} style={{ flex: 1, gap: 2 }}>
              <Text style={small}>{item.label}</Text>
              {tag(item.to === flow.name ? `來自 ${item.wf}` : `去 ${item.to}`)}
            </Pressable>
          )), '沒有')}
        </View>
      );
    } else if (sel.t === 'outside') {
      body = (
        <View>
          {heading('從外面進來', null, '專案對外的入口與出口')}
          {section('還沒接上')}
          <Text style={small}>這個地方只標了名字（{sel.name}），還沒有接到外面的任何東西。這一版不能建立，也不能改。</Text>
          <View style={{ marginTop: 8 }}>{tag('尚未接上')}</View>
        </View>
      );
    }
    return (
      <View testID="flow-panel" onStartShouldSetResponder={() => true} style={{ ...abs, right: 0, top: 0, bottom: 0, width: K.PANEL, backgroundColor: c.surface0, borderLeftWidth: 1.5, borderColor: c.foreground, zIndex: 8 }}>
        <ScrollView contentContainerStyle={{ paddingVertical: 12, paddingHorizontal: 16 }}>{body}</ScrollView>
      </View>
    );
  }

  const dim = (key: string, onPress?: () => void) => <Pressable key={key} testID="flow-dim" accessibilityRole="none" onPress={onPress} style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, backgroundColor: c.foreground, opacity: 0.45, zIndex: 10 }} />;
  const sheetBox = { ...abs, backgroundColor: c.surface0, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 10, paddingVertical: 14, paddingHorizontal: 18, zIndex: 11 } as const;

  function full() {
    const flow = session.flow, stage = session.stage;
    if (!ui.full || !flow || !stage || !sel) return null;
    const names = flow.stages.map(item => item.name), at = names.indexOf(stage.name), last = at === names.length - 1;
    const wide = Math.max(900, session.size.w - 60), settings = wide - 580, cardHigh = 56, firstCard = 12 + 31;
    const card = (id: string, title: string, sub: string, faint = false, marker: ReactNode = null) => (
      <View key={id} testID={`flow-card-${id}`} style={{ height: cardHigh, justifyContent: 'center', borderWidth: 1.5, borderColor: faint ? c.border : c.foreground, borderRadius: 10, backgroundColor: c.surface0, paddingHorizontal: 10, marginBottom: 12 }}>
        <Text numberOfLines={1} style={{ ...strong, color: faint ? c.foregroundMuted : c.foreground }}>{title}</Text>
        <Text numberOfLines={2} style={muted}>{sub}</Text>
        {marker}
      </View>
    );
    const ins = at === 0 ? [card('in-new', '開一張新卡', `${flowTitle(flow.name)}的輸入：${(flow['input-carries'] ?? []).join('、') || '沒有'}`),
      ...session.links.filter(item => item.to === flow.name).map(item => card(`in-link-${item.wf}-${item.stage}`, `${item.wf} 的 ${item.stage}`, item.wait ? '交來，並等這裡的結果' : '交來就結束'))]
      : [card('in-prev', names[at - 1], `上一個階段 ${names[at - 1]} 的成果`)];
    for (const other of flow.stages) if (other['feedback-to'] === stage.name) ins.push(card(`in-back-${other.name}`, other.name, '不過就退回到這裡'));
    const back = stage['feedback-to'], limit = stage['on-limit'], calls = session.links.find(item => item.wf === flow.name && item.stage === stage.name);
    const answers = new Map((stage['on-result'] ?? []).map(pair => pair.split('=') as [string, string]));
    const outs = [
      card('out-pass', '通過', last ? `→ 結束：${flow['output-hands-back'] ?? '沒有'}` : `→ 下一個階段 ${names[at + 1]}`),
      card('out-fail', '不過', back ? `→ 退回 ${back}，${stage.rounds === undefined ? '最多幾次還沒定' : `最多 ${stage.rounds} 次`}` : '→ 未設定', !back, dot('flow-dot-card-fail', marked(flow.name, stage.name, 'ret', 'max') && !marks.has(`${flow.name}/${stage.name}`), corner)),
      card('out-limit', '重試用完', `→ ${limit ? limitWords[limit] ?? limit : '未設定'}${limit && (!back || stage.rounds === undefined) ? '（填了最多幾次才生效）' : ''}`, !limit, dot('flow-dot-card-limit', marks.has(`${flow.name}/${stage.name}/lim`), corner)),
      card('out-handover', '交給別的流程', calls ? `→ 交給 ${flowTitle(calls.to)}，${calls.wait ? '等結果' : '交出去就結束'}` : '→ 未設定', !calls),
      ...(calls?.wait ? calls.results.map(result => { const to = answers.get(result); return card(`out-result-${result}`, `對方回『${result}』時`, `→ ${to === 'next' ? '往下走' : to ? `回到 ${to}` : '未設定'}`); }) : []),
    ];
    const colTop = 70, colBox = { ...abs, top: colTop, bottom: 16, borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: c.surface1, paddingVertical: 12, paddingHorizontal: 14, overflow: 'hidden' } as const;
    const title = { ...strong, fontSize: 14, marginBottom: 10 } as const;
    const y = (index: number) => colTop + firstCard + index * (cardHigh + 12) + cardHigh / 2;
    return (
      <View testID="flow-full" pointerEvents="box-none" style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, zIndex: 10 }}>
        {dim('dim', () => session.closeFull())}
        <View testID="flow-full-sheet" onStartShouldSetResponder={() => true} style={{ ...sheetBox, left: 30, top: 20, width: wide, bottom: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}><Text testID="flow-full-title" accessibilityRole="header" style={{ ...strong, fontSize: 17, lineHeight: 23 }}>{stage.name} 的階段設定</Text>{tag(flowTitle(flow.name))}</View>
            {button('flow-full-close', '關閉，回到設定欄', () => session.closeFull(), 'plain', 'sm', true)}
          </View>
          <Text style={{ ...muted, fontSize: 12.5, marginTop: 2 }}>{flowTitle(flow.name)}的輸入：{(flow['input-carries'] ?? []).join('、') || '沒有'}{at > 0 ? `（從 ${names[0]} 階段進來）` : ''}</Text>
          <View testID="flow-full-in" style={{ ...colBox, left: 16, width: 236 }}><Text style={title}>進來的</Text>{ins}</View>
          <View testID="flow-full-settings" style={{ ...colBox, left: 292, width: settings, backgroundColor: c.surface0, borderWidth: 2, borderColor: c.foreground }}>
            <ScrollView><Text style={title}>{stage.name} 的設定</Text>{exits(flow, stage, 'full', '')}</ScrollView>
          </View>
          <View testID="flow-full-out" style={{ ...colBox, left: 292 + settings + 40, width: 232 }}><Text style={title}>出去的</Text>{outs}</View>
          {ins.flatMap((_, index) => line(`in-${index}`, [[252, y(index)], [292, y(index)]], ink))}
          {outs.flatMap((item, index) => line(`out-${index}`, [[292 + settings, y(index)], [292 + settings + 40, y(index)]], { ...ink, w: /out-(limit|handover)$/.test(String(item.key)) ? 4 : 1.5 }))}
        </View>
      </View>
    );
  }

  function dialog() {
    const box = ui.dialog;
    if (!box) return null;
    const flow = session.workflows.find(item => item.name === box.wf);
    return (
      <View testID="flow-dialog" pointerEvents="box-none" style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 12 }}>
        {dim('dim', () => session.cancelDialog())}
        <View onStartShouldSetResponder={() => true} style={{ ...sheetBox, position: 'relative', width: 440, zIndex: 12 }}>
          <Text accessibilityRole="header" style={{ ...strong, fontSize: 16, lineHeight: 22, marginBottom: 8 }}>{box.t === 'flow' ? '新增流程' : '新增階段'}</Text>
          {box.t === 'stage' && !!flow && <Text style={{ ...muted, fontSize: 12.5 }}>會放在 {flowTitle(flow.name)}的最後一個階段 {flow.stages.at(-1)?.name} 前面。</Text>}
          <Text style={{ ...muted, marginTop: 7, marginBottom: 2 }}>{box.t === 'flow' ? '流程叫什麼名字' : '階段叫什麼名字'}</Text>
          <TextInput testID="flow-dialog-name" value={box.name} onChangeText={value => session.setDialogName(value)} placeholder="寫下名字" placeholderTextColor={c.foregroundMuted} autoCapitalize="none" autoCorrect={false} autoFocus
            blurOnSubmit={false} submitBehavior="submit" onSubmitEditing={() => session.submitDialog()} onKeyPress={web ? undefined : escape}
            style={{ ...text, minHeight: 26, borderWidth: 1.5, borderColor: c.foreground, borderStyle: box.name ? 'solid' : 'dashed', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: c.surface0 }} />
          <Text style={{ ...muted, marginTop: 2 }}>小寫英文字母、數字、連字號。</Text>
          <Text testID="flow-dialog-error" style={{ ...small, color: c.statusWarning, minHeight: 16 }}>{box.error}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
            {button('flow-dialog-cancel', '取消', () => session.cancelDialog())}
            {button('flow-dialog-ok', '新增', () => session.submitDialog(), 'primary')}
          </View>
        </View>
      </View>
    );
  }

  function help() {
    if (!ui.help) return null;
    const why = read?.state === 'no-tool' ? noTool[read.why] : undefined;
    return (
      <View testID="flow-help" pointerEvents="box-none" style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 12 }}>
        {dim('dim', () => session.setHelp(false))}
        <View onStartShouldSetResponder={() => true} style={{ ...sheetBox, position: 'relative', width: 440, zIndex: 12 }}>
          <Text accessibilityRole="header" style={{ ...strong, fontSize: 16, lineHeight: 22, marginBottom: 8 }}>怎麼補上缺的程式</Text>
          {why ? <View style={{ gap: 4 }}><Text style={text}>{why[0]}</Text><Text style={text}>下一步：{why[1]}</Text></View>
            : <Text style={text}>請負責安裝的人更新這個工具，裝好後按「重新檢查」。</Text>}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
            {button('flow-help-close', '關閉', () => session.setHelp(false))}
            {button('flow-help-recheck', '重新檢查', () => session.reread(), 'primary')}
          </View>
        </View>
      </View>
    );
  }

  function compare() {
    if (!ui.compare) return null;
    const rows = session.compareRows, waiting = rows.filter(row => row.clash && !session.choice(row)).length;
    const cell = (child: ReactNode, flex: number, head = false) => <View style={{ flex, paddingVertical: head ? 5 : 6, paddingHorizontal: 8, borderWidth: 0.5, borderColor: c.border, backgroundColor: head ? c.surface2 : undefined }}>{typeof child === 'string' ? <Text style={head ? { ...small, fontWeight: '600' } : small}>{child}</Text> : child}</View>;
    const pickOne = (row: (typeof rows)[number], pick: 'mine' | 'file', label: string) => (
      <Pressable testID={`flow-compare-${pick}-${row.index}`} accessibilityRole="radio" aria-checked={session.choice(row) === pick} onPress={() => session.choose(row.index, pick)}><Text style={small}>{session.choice(row) === pick ? '◉' : '◯'} {label}</Text></Pressable>
    );
    return (
      <View testID="flow-compare" pointerEvents="box-none" style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, zIndex: 12 }}>
        {dim('dim')}
        <View onStartShouldSetResponder={() => true} style={{ ...sheetBox, left: 30, top: 20, right: 30, maxHeight: session.size.h - 40, zIndex: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text accessibilityRole="header" style={{ ...strong, fontSize: 17, lineHeight: 23 }}>看差別</Text>{tag('你的修改 和 檔案現在的樣子')}</View>
          <ScrollView style={{ marginTop: 10 }}>
            <View style={{ flexDirection: 'row' }}>{cell('項目', 1.2, true)}{cell('你改成', 1, true)}{cell('檔案現在是', 1.2, true)}{cell('怎麼處理', 1.2, true)}</View>
            {rows.map(row => (
              <View key={row.index} testID={`flow-compare-row-${row.index}`} aria-invalid={row.clash || undefined} style={{ flexDirection: 'row', backgroundColor: row.clash ? c.surface2 : undefined }}>
                {cell(row.what, 1.2)}{cell(row.mine, 1)}
                {cell(<View style={{ gap: 2 }}><Text style={small}>{row.same ? `和你改之前一樣：${row.file}` : row.file}</Text>{row.clash && tag('撞在一起', true)}</View>, 1.2)}
                {cell(row.clash ? <View>{pickOne(row, 'mine', '用我的')}{pickOne(row, 'file', '用檔案的')}</View> : '沒有撞到，會照你的修改儲存', 1.2)}
              </View>
            ))}
            {!rows.length && <Text style={{ ...small, padding: 8 }}>兩邊沒有差別</Text>}
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 }}>
            <Text style={{ ...muted, flex: 1 }}>{waiting ? '先選好撞在一起的那一項' : '都處理好了'}</Text>
            {button('flow-compare-back', '回去繼續改', () => session.closeCompare())}
            {button('flow-compare-apply', '套用後儲存', () => session.applyCompare(), waiting ? 'off' : 'primary')}
          </View>
        </View>
      </View>
    );
  }

  function strips() {
    const strip = (id: string, title: string, words: string, actions: ReactNode) => (
      <View key={id} testID={id} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingVertical: 6, paddingHorizontal: 16, borderBottomWidth: 1.5, borderColor: c.foreground, backgroundColor: c.surface2 }}>
        <Text style={strong}>{title}</Text>
        <Text style={{ ...text, flex: 1, minWidth: 200 }}>{words}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{actions}</View>
      </View>
    );
    const out: ReactNode[] = [];
    const count = session.draft.length;
    const unreadable = session.unreadable;
    if (read?.state === 'no-tool') {
      out.push(strip('flow-strip-missing', '這個工具缺少它需要的程式', '存不了檔，先把缺的程式補上。', button('flow-strip-help', '看怎麼補上', () => session.setHelp(true), 'plain', 'sm')));
    }
    if (unreadable.length) {
      out.push(strip('flow-strip-unreadable', '這一頁流程檔打不開', `${unreadable.map(page => `${page.path}${page.row ? ` 第 ${page.row} 行讀不懂` : ' 打不開或讀不懂'}`).join('；')}，所以這一頁暫時畫不出來。`,
        button('flow-strip-reload', '重新讀取', () => session.reread(), 'plain', 'sm')));
    }
    if (ui.changed) {
      out.push(strip('flow-strip-changed', '檔案被別人改過', '你編輯的時候，這個流程的檔案被別人改過了。', [
        button('flow-strip-compare', '看差別', () => session.openCompare(), 'plain', 'sm'),
        ui.confirmReread ? (
          <View key="confirm" testID="flow-strip-confirm" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8, backgroundColor: c.surface0 }}>
            <Text style={text}>放棄 {count} 項修改？</Text>
            {button('flow-strip-confirm-yes', '放棄', () => session.takeFile(), 'plain', 'sm')}
            {button('flow-strip-confirm-no', '留著', () => session.keepMine(), 'plain', 'sm')}
          </View>
        ) : button('flow-strip-reread', count ? `放棄我的 ${count} 項修改，重新讀取…` : '重新讀取', () => session.askReread(), 'plain', 'sm'),
      ]));
    }
    if (ui.stale && !ui.busy) {
      out.push(
        <View key="flow-stale" testID="flow-stale" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingVertical: 6, paddingHorizontal: 16, borderBottomWidth: 1.5, borderColor: c.foreground, backgroundColor: c.surface2 }}>
          <Text style={{ ...strong, flex: 1 }}>畫面沒有重新讀到檔案，現在顯示的可能是舊的，所以先不能改。</Text>
          <Pressable testID="flow-reread" accessibilityRole="button" onPress={() => session.reread()} style={{ minHeight: 28, justifyContent: 'center', borderWidth: 1.5, borderRadius: 99, borderColor: c.foreground, paddingHorizontal: 12, backgroundColor: c.surface0 }}>
            <Text style={small}>重新讀取</Text>
          </Pressable>
        </View>,
      );
    }
    return out;
  }

  function bar() {
    const count = session.draft.length, rest = count === 0;
    return (
      <View testID="flow-bar" style={{ height: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderTopWidth: 1, borderColor: c.foreground, backgroundColor: c.surface0 }}>
        {button('flow-bar-discard', '放棄全部', () => session.askDiscard(), rest ? 'off' : 'plain')}
        <View testID="flow-bar-message" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          {rest ? <Text style={{ ...text, color: c.foregroundMuted }}>沒有未儲存的修改</Text> : (
            <>
              {dot('flow-bar-dot', true)}
              <Text style={text}>未儲存的修改 <Text testID="flow-bar-count" style={strong}>{count}</Text> 項</Text>
              {underlined('flow-bar-list', ui.sheet === 'list' ? '收合 ▾' : '看清單 ▴', () => session.toggleList())}
            </>
          )}
          {problems.length > 0 && (
            <View testID="flow-bar-problems" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 16 }}>
              <Text style={text}>⚠ 問題 {problems.length} 個</Text>
              {underlined('flow-bar-problem-goto', '帶我去', () => session.nextProblem())}
            </View>
          )}
        </View>
        {button('flow-bar-undo', '復原上一項', () => session.undo(), rest ? 'off' : 'plain')}
        {button('flow-bar-save', '儲存', () => session.askSave(), session.canSave ? 'primary' : 'off')}
      </View>
    );
  }

  function sheet() {
    if (!ui.sheet || !session.draft.length) return null;
    const saving = ui.sheet === 'save';
    const where = (problem: (typeof problems)[number]) => `${flowTitle(problem.wf)}的 ${problem.stage} 階段，退回線還沒答完`;
    return (
      <View testID="flow-sheet" onStartShouldSetResponder={() => true} style={{ ...abs, left: 0, right: 0, bottom: 0, maxHeight: 440, backgroundColor: c.surface0, borderTopWidth: 1.5, borderColor: c.foreground, zIndex: 9 }}>
        <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: 12, paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text accessibilityRole="header" style={{ ...strong, fontSize: 14 }}>未儲存的修改 {session.draft.length} 項</Text>
            {!saving && underlined('flow-sheet-collapse', '收合 ▾', () => session.toggleList())}
          </View>
          {session.draft.map((action, index) => (
            <View key={index} testID={`flow-change-${index}`} aria-invalid={ui.note?.at === index || undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: ui.note?.at === index ? 2 : 1, borderColor: ui.note?.at === index ? c.foreground : c.border, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 10, marginBottom: 5 }}>
              {dot(`flow-change-dot-${index}`, true)}
              <Text testID={`flow-change-text-${index}`} style={{ ...text, flex: 1 }}>{describe(action)}</Text>
              {underlined(`flow-change-goto-${index}`, '帶我去', () => session.gotoChange(index))}
              {underlined(`flow-change-cancel-${index}`, '取消這一項', () => session.cancelItem(index))}
            </View>
          ))}
          {problems.length ? (
            <View style={{ marginTop: 8 }}>
              <Text style={strong}>{saving ? '儲存前' : ''}還有 {problems.length} 個問題</Text>
              {problems.map((problem, index) => (
                <View key={index} testID={`flow-sheet-problem-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 2, borderColor: c.foreground, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 10, marginVertical: 3 }}>
                  {tag('⚠ 退回線還沒答完', true)}
                  <Text style={{ ...text, flex: 1 }}>{where(problem)}{saving ? '　可以先儲存，這個問題不擋' : ''}</Text>
                  {underlined(`flow-sheet-problem-goto-${index}`, '帶我去', () => session.gotoProblem(index))}
                </View>
              ))}
            </View>
          ) : <Text testID="flow-sheet-no-problems" style={{ ...text, color: c.foregroundMuted, marginTop: 8 }}>沒有問題</Text>}
          {saving && (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
              {button('flow-sheet-back', '回去繼續改', () => session.closeSheet())}
              {button('flow-sheet-save', '確定儲存', () => session.save(), session.canSave ? 'primary' : 'off')}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  const lanes = plan.lanes.map(lane), links = plan.links.map(between);
  const state = (id: string, words: string) => <Text testID={id} style={{ ...text, padding: 24 }}>{words}</Text>;
  const waitingFor = !read ? state('flow-status', session.failed ? '讀不到這個專案的流程，請關掉這個分頁再開一次。' : '正在讀取流程…')
    : read.state === 'no-workspace' ? state('flow-status', '這個 workspace 沒有專案資料夾，沒有流程可以編輯。')
      : read.state === 'refused' ? ListingRefused({ theme }) : null;
  const ready = session.ready;
  const empty = ready && !session.workflows.length;
  const covered = ui.full || ui.compare || !!ui.dialog || ui.help;
  const { w, h } = plan.world;
  const mini = (() => {
    const small = session.panelOpen, wide = small ? 96 : 130, high = small ? 50 : 66, scale = Math.min((wide - 10) / w, (high - 10) / h);
    return (
      <Pressable testID="flow-mini" accessibilityRole="button" accessibilityLabel="小地圖" onPress={(event: Touch) => session.centerOn((event.nativeEvent.locationX - 5) / scale, (event.nativeEvent.locationY - 5) / scale)}
        style={{ ...abs, right: small ? K.PANEL + 12 : 12, bottom: 10, width: wide, height: high, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 6, backgroundColor: c.surface0, overflow: 'hidden', zIndex: 5 }}>
        {plan.lanes.map(item => <View key={item.flow.name} pointerEvents="none" style={{ ...abs, left: 5 + K.LX * scale, top: 5 + item.T * scale, width: (plan.RX - K.LX) * scale, height: Math.max(3, item.H * scale * 0.8), borderRadius: 2, backgroundColor: c.border }} />)}
        <View testID="flow-mini-view" pointerEvents="none" style={{ ...abs, left: 5 + (-ui.tx / ui.k) * scale, top: 5 + (-ui.ty / ui.k) * scale, width: (session.size.w / ui.k) * scale, height: (session.size.h / ui.k) * scale, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.foreground }} />
      </Pressable>
    );
  })();
  const zoomCell = (id: string, label: string, onPress: (() => void) | undefined, last = false) => (
    <Pressable key={id} testID={id} disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'} onPress={onPress} style={{ paddingVertical: 4, paddingHorizontal: 12, borderRightWidth: last ? 0 : 1, borderColor: c.border }}><Text style={text}>{label}</Text></Pressable>
  );
  const cluster = { ...abs, bottom: 10, flexDirection: 'row', borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0, overflow: 'hidden', zIndex: 5 } as const;
  const sample = (stroke: Stroke) => <View style={{ width: 56, height: 0, borderTopWidth: stroke.w, borderColor: stroke.color, borderStyle: stroke.style }} />;
  const grid = web ? { backgroundImage: `radial-gradient(${c.border} 1px, transparent 1px)`, backgroundSize: '20px 20px', userSelect: 'none' } as object : {};

  return (
    <View testID="flow-screen" style={{ flex: 1, minHeight: 0, backgroundColor: c.surface0 }}>
      <View testID="flow-path" style={{ height: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: c.foreground }}>
        {read && 'project' in read ? <Text testID="flow-crumb" style={{ ...text, color: c.foregroundMuted }}><Text style={strong}>{read.project}</Text> › 流程</Text> : <Text accessibilityRole="header" style={strong}>流程編輯器</Text>}
        <View style={{ flex: 1 }} />
        {ready && !empty && button('flow-add', '＋ 新增流程', () => session.openDialog('flow'))}
      </View>
      {strips()}
      <View testID="flow-canvas" onLayout={event => session.setSize(event.nativeEvent.layout.width, event.nativeEvent.layout.height)}
        onStartShouldSetResponder={() => ready} onResponderGrant={(event: Touch) => session.panStart(event.nativeEvent.pageX, event.nativeEvent.pageY)}
        onResponderMove={(event: Touch) => session.panMove(event.nativeEvent.pageX, event.nativeEvent.pageY)} onResponderRelease={() => session.panEnd()}
        style={{ flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: c.surface1, ...grid }}>
        {waitingFor}
        {ready && (
          <View testID="flow-world" pointerEvents={locked ? 'none' : 'box-none'} style={{ ...abs, left: 0, top: 0, width: w, height: h, opacity: locked ? 0.5 : 1,
            transform: [{ translateX: ui.tx - (w / 2) * (1 - ui.k) }, { translateY: ui.ty - (h / 2) * (1 - ui.k) }, { scale: ui.k }] }}>
            {lanes.map(item => item.bed)}
            {links.map(item => item.lines)}
            {lanes.map(item => item.nodes)}
            {links.map(item => item.labels)}
          </View>
        )}
        {ready && !empty && !covered && mini}
        {ready && !empty && !covered && (
          <View testID="flow-zoom" style={{ ...cluster, left: 12 }}>
            {zoomCell('flow-zoom-out', '－', () => session.zoomTo(ui.k - 0.1))}
            {zoomCell('flow-zoom-level', `${Math.round(ui.k * 100)}%`, undefined)}
            {zoomCell('flow-zoom-in', '＋', () => session.zoomTo(ui.k + 0.1))}
            {zoomCell('flow-zoom-fit', '適合大小', () => session.fit(), true)}
          </View>
        )}
        {ready && !empty && !covered && <View style={{ ...cluster, left: 236 }}>{zoomCell('flow-legend-open', '線的樣子', () => session.toggleLegend(), true)}</View>}
        {ui.legend && !covered && (
          <View testID="flow-legend" onStartShouldSetResponder={() => true} style={{ ...abs, left: 236, bottom: 54, width: 330, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0, paddingVertical: 10, paddingHorizontal: 14, gap: 6, zIndex: 12 }}>
            <Text style={{ ...strong, fontSize: 14 }}>線的樣子</Text>
            {([[{ ...ink, w: 2 }, '實線：等對方的結果回來'], [{ ...ink, w: 2, style: 'dashed' }, '虛線：交出去就結束'], [{ w: 2, color: c.foregroundMuted, style: 'dotted' }, '點線：結果回來'], [{ ...ink, w: 4.5 }, '變粗：選到的線']] as [Stroke, string][])
              .map(([stroke, words]) => <View key={words} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{sample(stroke)}<Text style={text}>{words}</Text></View>)}
          </View>
        )}
        {empty && (
          <View testID="flow-empty" pointerEvents="box-none" style={{ ...abs, left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <Text accessibilityRole="header" style={{ ...strong, fontSize: 18, lineHeight: 24 }}>{session.unreadable.length ? '這一頁讀不出來' : '這個專案還沒有流程'}</Text>
            <Text style={{ ...text, color: c.foregroundMuted }}>{session.unreadable.length ? '讀得出來以後，流程才會顯示在這裡。' : '流程是一串一串的階段。先新增第一個流程，再往裡面加階段。'}</Text>
            {!session.unreadable.length && button('flow-add-first', '＋ 新增第一個流程', () => session.openDialog('flow'), 'primary', 'lg')}
          </View>
        )}
        {panel()}
        {full()}
        {compare()}
        {dialog()}
        {help()}
        {sheet()}
        {ui.confirmDiscard && session.draft.length > 0 && (
          <View testID="flow-discard-confirm" onStartShouldSetResponder={() => true} style={{ ...abs, left: 16, bottom: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: c.foreground, borderRadius: 8, backgroundColor: c.surface0, paddingVertical: 8, paddingHorizontal: 12, zIndex: 13 }}>
            <Text style={text}>放棄 {session.draft.length} 項修改？</Text>
            {button('flow-discard-yes', '放棄', () => session.discard(), 'plain', 'sm')}
            {button('flow-discard-no', '留著', () => session.keep(), 'plain', 'sm')}
          </View>
        )}
        {ui.note?.kind === 'done' && (
          <View testID="flow-toast" pointerEvents="none" style={{ ...abs, left: 0, right: 0, bottom: 16, alignItems: 'center', zIndex: 30 }}>
            <View style={{ borderRadius: 99, backgroundColor: c.foreground, paddingVertical: 5, paddingHorizontal: 18 }}><Text style={{ ...text, color: c.surface0 }}>{ui.note.text}</Text></View>
          </View>
        )}
      </View>
      {!!ui.note && ui.note.kind !== 'done' && (
        <View testID={`flow-note-${ui.note.kind}`} style={{ paddingVertical: 6, paddingHorizontal: 16, borderTopWidth: 1.5, borderColor: c.foreground, backgroundColor: c.surface2 }}><Text style={strong}>⚠ {ui.note.text}</Text></View>
      )}
      {ui.busy && <Text testID="flow-busy" style={{ ...muted, paddingHorizontal: 16, paddingVertical: 4 }}>儲存中…</Text>}
      {ready && bar()}
    </View>
  );
}

const reinstall = '重新安裝這個外掛（整個 repo 一起裝，不能只複製外掛資料夾），再打開這個分頁。';
const noTool: Record<'absent' | 'unusable' | 'list' | 'copies' | 'unsure', [string, string]> = {
  absent: ['缺的是：外掛安裝位置旁邊的 bin/de。', reinstall],
  unusable: ['無法使用外掛安裝位置旁邊的 bin/de。', reinstall],
  list: ['Paseo 的外掛清單這次沒有讀到。', '關掉這個分頁再開一次；還是不行，就重新啟動 Paseo。'],
  copies: ['Paseo 的外掛清單裡，這個外掛開著的不是剛好一份。', '在 Paseo 裡讓這個外掛只開著一份，再打開這個分頁。'],
  unsure: ['Paseo 的外掛清單裡有讀不懂的外掛資料，所以認不出這個外掛裝在哪裡。', '修好或移除那個讀不懂的外掛，再打開這個分頁。'],
};

export function ListingRefused({ theme }: { theme: PluginTheme }) {
  const font = web ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: theme.colors.foreground, fontSize: 13, lineHeight: 19 } as const;
  return (
    <View testID="flow-refused" style={{ padding: 24, gap: 6 }}>
      <Text style={{ ...text, fontWeight: '600' }}>！ 現在列不出這個專案的流程。</Text>
      <Text testID="flow-refused-line" style={text}>這次沒有拿到這個專案的流程清單。</Text>
      <Text style={text}>下一步：關掉這個分頁再開一次；還是不行，就請 agent 查這個專案的流程清單為什麼拿不到。</Text>
    </View>
  );
}

export function FlowPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const [read, save] = [useRpc(flowRead), useRpc(flowSave)];
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const session = useRef<FlowSession | null>(null);
  session.current ??= new FlowSession({
    read: () => read({ workspaceId }),
    save: (changes, digests) => save({ workspaceId, changes, digests }),
  }, redraw);
  useEffect(() => {
    void session.current?.load();
    const page = globalThis as { addEventListener?: (type: string, run: (event: { key: string }) => void) => void; removeEventListener?: (type: string, run: (event: { key: string }) => void) => void };
    const key = (event: { key: string }) => { if (event.key === 'Escape') session.current?.escape(); };
    page.addEventListener?.('keydown', key);
    return () => page.removeEventListener?.('keydown', key);
  }, []);
  return <View style={{ flex: 1, minHeight: 0 }}><FlowView theme={theme} session={session.current} /></View>;
}
