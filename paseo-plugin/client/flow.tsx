import { useEffect, useReducer, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { flowAct, flowCheck, flowRead, type FlowWorkflow } from '../shared/flow.ts';
import { FlowSession, incomplete, limitWords, loopsOf, missingOf, screenLine } from './flow-session.ts';

export const wideFrom = 1100;
const pitch = 160, stageWide = 120, stageHigh = 104, rowTop = 28, left = 40;

type PluginTheme = PluginWorkspacePanelProps['theme'];
type KeyEvent = { nativeEvent: { key: string } };

// Border styles carry one meaning each: solid is something the page holds, dashed is a place
// to add something, dotted is a page that cannot be read, and the warning colour is a return
// line or a field still unanswered.
export function FlowView({ theme, width, session }: { theme: PluginTheme; width: number; session: FlowSession }) {
  const colors = theme.colors;
  const { ui, read, flow } = session;
  const wide = width >= wideFrom;
  const locked = session.locked;
  const dimmed = { pointerEvents: locked ? 'none' : 'auto', style: { opacity: locked ? 0.5 : 1 } } as const;
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: colors.foreground, fontSize: 13, lineHeight: 19 } as const;
  const muted = { ...text, color: colors.foregroundMuted, fontSize: 12 } as const;
  const strong = { ...text, fontWeight: '600' } as const;
  const solid = { borderWidth: 1.5, borderColor: colors.foreground, borderRadius: 6, backgroundColor: colors.surface0 } as const;
  const dashed = { ...solid, borderWidth: 2, borderStyle: 'dashed' } as const;
  const input = { ...text, ...solid, borderRadius: 4, minHeight: 32, paddingHorizontal: 8, paddingVertical: 3 } as const;
  const link = (id: string, label: string, onPress: () => void) => (
    <Pressable disabled={locked} testID={id} accessibilityRole="button" onPress={onPress} style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 6 }}>
      <Text style={{ ...text, textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
  const escape = (event: KeyEvent) => { if (event.nativeEvent.key === 'Escape') session.cancel(); };
  const problem = (id: string, label: string) => <Text testID={id} style={{ ...strong, marginTop: 6 }}>{'！ ' + label}</Text>;

  const noteLine = ui.note && (
    <View testID={`flow-note-${ui.note.kind}`} style={{ ...solid, borderWidth: ui.note.kind === 'written' ? 1 : 2, alignSelf: 'flex-start',
      maxWidth: '100%', paddingVertical: 6, paddingHorizontal: 14, marginHorizontal: 24, marginBottom: 16, marginTop: 8 }}>
      <Text style={ui.note.kind === 'written' ? text : strong}>
        {(ui.note.kind === 'written' ? '' : '！ ') + ui.note.text}
        {!!ui.note.cleared && <Text testID="flow-note-cleared">{'　' + ui.note.cleared}</Text>}
      </Text>
    </View>
  );

  function projectCanvas() {
    const flows = session.workflows;
    const pages = [...flows.map(item => ({ path: item.path, item, row: undefined as number | undefined })), ...session.unreadable.map(page => ({ ...page, item: undefined }))]
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    const naming = ui.naming || !pages.length;
    return (
      <ScrollView testID="flow-project" style={{ flex: 1 }} contentContainerStyle={{ padding: 24, paddingLeft: left }}>
        {!pages.length && <Text testID="flow-empty" style={{ ...text, color: colors.foregroundMuted, textAlign: 'center', marginBottom: 16 }}>這個專案還沒有流程</Text>}
        <View testID="flow-cards" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 36 }}>
          {pages.map(({ path, item, row }) => {
            const folder = path.split('/').at(-2) ?? path;
            if (!item) {
              return (
                <View key={path} testID={`flow-unreadable-${folder}`} style={{ width: 190 }}>
                  <View style={{ ...solid, borderStyle: 'dotted', backgroundColor: colors.surface2, minHeight: 92, paddingVertical: 9, paddingHorizontal: 12 }}>
                    <Text numberOfLines={1} style={{ ...strong, fontSize: 15 }}>{folder}</Text>
                    <Text style={muted}>讀不了，不能編輯</Text>
                  </View>
                  <Text testID={`flow-unreadable-line-${folder}`} style={{ ...strong, fontSize: 11, lineHeight: 14, marginTop: 4 }}>{path}{row ? ` 第 ${row} 行讀不懂` : ' 打不開或讀不懂'}</Text>
                  <Text style={{ ...muted, fontSize: 11, lineHeight: 14, marginTop: 2 }}>要先修好這一頁：自己改，或請 agent 改。</Text>
                </View>
              );
            }
            const open = incomplete(item);
            return (
              <Pressable disabled={locked} key={item.name} testID={`flow-card-${item.name}`} accessibilityRole="button" onPress={() => session.open(item.name)}
                style={{ ...solid, ...(open ? { borderColor: colors.statusWarning, borderWidth: 2.5 } : {}), width: 150, minHeight: 92, paddingVertical: 9, paddingHorizontal: 12 }}>
                <Text numberOfLines={1} style={{ ...strong, fontSize: 15 }}>{item.name}</Text>
                <Text style={muted}>{item.stages.length} 個階段</Text>
                {open && <Text testID={`flow-card-open-${item.name}`} style={{ ...muted, color: colors.statusWarning, fontWeight: '600' }}>！ 退回線還沒答完</Text>}
              </Pressable>
            );
          })}
        </View>
        {naming ? (
          <View testID="flow-new-open" style={{ ...dashed, width: 340, maxWidth: '100%', paddingVertical: 10, paddingHorizontal: 14, marginTop: pages.length ? 36 : 0 }}>
            <Text style={strong}>＋ 新增流程</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
              <Text style={text}>流程名稱</Text>
              <TextInput testID="flow-name" value={ui.name} onChangeText={value => session.setName(value)} placeholder="例：release"
                placeholderTextColor={colors.foregroundMuted} autoCapitalize="none" autoCorrect={false} autoFocus editable={!locked} blurOnSubmit={false} submitBehavior="submit"
                onSubmitEditing={() => session.submitName()} onKeyPress={escape} style={{ ...input, flex: 1, minWidth: 0 }} />
            </View>
            <Text style={{ ...muted, marginTop: 4 }}>小寫英文字母、數字、連字號。按 Enter 確認。</Text>
            {!!ui.nameError && problem('flow-name-error', ui.nameError)}
            {pages.length > 0 && link('flow-new-cancel', '取消', () => session.cancel())}
          </View>
        ) : (
          <Pressable disabled={locked} testID="flow-new" accessibilityRole="button" onPress={() => session.openNaming()}
            style={{ ...dashed, width: 190, minHeight: 56, paddingVertical: 10, paddingHorizontal: 14, marginTop: 36 }}>
            <Text style={strong}>＋ 新增流程</Text>
          </Pressable>
        )}
      </ScrollView>
    );
  }

  function workflowCanvas(item: FlowWorkflow) {
    const names = item.stages.map(stage => stage.name);
    const count = names.length;
    const x = (index: number) => left + index * pitch;
    const place = (index: number) => (index === count - 1 ? count : index);
    const loops = loopsOf(item).filter(loop => names.includes(loop.to))
      .sort((a, b) => (names.indexOf(a.from) - names.indexOf(a.to)) - (names.indexOf(b.from) - names.indexOf(b.to)));
    const under = rowTop + stageHigh + 2;
    const named = (stage: string) => session.problems.filter(line => line.includes(`: stage ${stage}: `));
    const depths = loops.reduce<number[]>((all, loop, rank) => [...all, rank ? all[rank - 1] + 52 + 20 * named(loops[rank - 1].from).length : 44], []);
    const depth = (rank: number) => depths[rank];
    const general = session.problems.filter(line => !loops.some(loop => named(loop.from).includes(line)));
    const innerWide = left + (count + 1) * pitch + 20;
    const innerHigh = under + (loops.length ? depth(loops.length - 1) + 40 + 20 * named(loops[loops.length - 1].from).length : 30);
    const arrow = (index: number) => (
      <View key={`order-${index}`} pointerEvents="none" style={{ position: 'absolute', left: x(index) + stageWide + 3, top: rowTop + 47, width: pitch - stageWide - 6, height: 10, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, height: 1.5, backgroundColor: colors.foreground }} />
        <View style={{ width: 0, height: 0, borderTopWidth: 5, borderBottomWidth: 5, borderLeftWidth: 9, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: colors.foreground }} />
      </View>
    );
    return (
      <View testID="flow-workflow" style={{ flex: 1, minHeight: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: 18, paddingTop: 6 }}>
          {link('flow-back', '← 回專案畫布', () => session.back())}
          <Text testID="flow-path" style={{ ...text, color: colors.foregroundMuted, marginLeft: 14 }}>
            {item.name} · {item.path}{innerWide > width * (wide ? 0.7 : 1) ? ' · 階段多，可左右捲動' : ''}
          </Text>
        </View>
        {!!ui.draw && (
          <View testID="flow-draw" style={{ paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
            <Text style={text}><Text style={strong}>拉退回線：</Text>從 {ui.draw} 出發，點前面的一個階段當作退回的目標</Text>
            {link('flow-draw-cancel', '取消', () => session.cancel())}
            {!!ui.drawError && problem('flow-draw-error', ui.drawError)}
          </View>
        )}
        {session.unchecked && <Text testID="flow-unchecked" style={{ ...strong, color: colors.statusWarning, paddingHorizontal: 24 }}>！ 這次沒有收到檢查結果，所以無法列出問題。</Text>}
        {general.map((line, index) => <Text key={index} testID="flow-problem" style={{ ...strong, color: colors.statusWarning, paddingHorizontal: 24 }}>{'！ ' + screenLine(line)}</Text>)}
        <ScrollView horizontal testID="flow-stages" style={{ flex: 1 }} contentContainerStyle={{ minHeight: innerHigh }}>
          <View style={{ width: innerWide, height: innerHigh }}>
            {names.map((_, index) => arrow(index))}
            {loops.map((loop, rank) => {
              const from = x(place(names.indexOf(loop.from))) + stageWide / 2;
              const to = x(names.indexOf(loop.to)) + stageWide / 2 + 14 * loops.slice(0, rank).filter(other => other.to === loop.to).length;
              const selected = ui.selLoop === loop.from;
              const open = missingOf(loop).length > 0;
              const colour = open ? colors.statusWarning : colors.foreground;
              const stroke = selected ? 5 : 3;
              const said = named(loop.from);
              return (
                <View key={loop.from} testID={`flow-line-${loop.from}`} pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, width: innerWide, height: innerHigh }}>
                  <Pressable disabled={locked} testID={`flow-line-hit-${loop.from}`} accessibilityRole="button" accessibilityLabel={`${loop.from} 不過就退回 ${loop.to}`} onPress={() => session.pickLoop(loop.from)}
                    style={{ position: 'absolute', left: to - stroke / 2, top: under + 12, width: from - to + stroke, height: depth(rank) - 12,
                      borderLeftWidth: stroke, borderRightWidth: stroke, borderBottomWidth: stroke, borderColor: colour, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }} />
                  <View pointerEvents="none" style={{ position: 'absolute', left: from - stroke / 2, top: under - 2, width: stroke, height: 14, backgroundColor: colour }} />
                  <View pointerEvents="none" style={{ position: 'absolute', left: to - 9, top: under, width: 0, height: 0, borderLeftWidth: 9, borderRightWidth: 9, borderBottomWidth: 14,
                    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: colour }} />
                  <View pointerEvents="box-none" style={{ position: 'absolute', left: Math.max(0, (from + to) / 2 - 220), width: 440, top: under + depth(rank) - 16, alignItems: 'center' }}>
                    <Pressable disabled={locked} testID={`flow-line-label-${loop.from}`} accessibilityRole="button" onPress={() => session.pickLoop(loop.from)}
                      style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 3, borderWidth: selected ? 1.5 : 1,
                        borderColor: colour, backgroundColor: selected ? colors.foreground : colors.surface0 }}>
                      <Text numberOfLines={1} style={{ ...text, fontSize: 12, fontWeight: selected ? '600' : '400', color: selected ? colors.surface0 : colors.foreground }}>
                        {(open ? '！ ' : '') + loop.from + ' 不過就退回' + (open ? '（還沒答完）' : '')}
                      </Text>
                    </Pressable>
                    {said.map((line, index) => <Text key={index} testID={`flow-line-problem-${loop.from}`} numberOfLines={1} style={{ ...muted, color: colors.statusWarning, backgroundColor: colors.surface1, lineHeight: 20 }}>{screenLine(line)}</Text>)}
                  </View>
                </View>
              );
            }).reverse()}
            {ui.slot ? (
              <View testID="flow-slot-open" style={{ ...dashed, backgroundColor: colors.surface1, position: 'absolute', left: x(count - 1), top: rowTop, width: stageWide, height: stageHigh, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                <TextInput testID="flow-stage-name" value={ui.stageName} onChangeText={value => session.setStageName(value)} placeholder="階段名稱"
                  placeholderTextColor={colors.foregroundMuted} autoCapitalize="none" autoCorrect={false} autoFocus editable={!locked} blurOnSubmit={false} submitBehavior="submit"
                  onSubmitEditing={() => session.submitStage()} onKeyPress={escape} style={{ ...input, width: '100%' }} />
                <Text style={{ ...muted, fontSize: 11, textAlign: 'center', marginTop: 4 }}>Enter 確認{'\n'}Esc 取消</Text>
              </View>
            ) : (
              <Pressable disabled={locked} testID="flow-slot" accessibilityRole="button" onPress={() => session.openSlot()}
                style={{ ...dashed, position: 'absolute', left: x(count - 1), top: rowTop, width: stageWide, height: stageHigh, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ ...strong, fontSize: 14 }}>＋ 階段</Text>
              </Pressable>
            )}
            {ui.slot && !!ui.stageError && (
              <View style={{ position: 'absolute', left: x(count - 1), top: 0, width: 320 }}>{problem('flow-stage-error', ui.stageError)}</View>
            )}
            {item.stages.map((stage, index) => {
              const first = index === 0, last = index === count - 1;
              const selected = ui.selStage === stage.name || ui.draw === stage.name;
              const lined = stage['feedback-to'] !== undefined;
              return (
                <Pressable disabled={locked} key={stage.name} testID={`flow-stage-${stage.name}`} accessibilityRole="button" onPress={() => session.pickStage(stage.name)}
                  style={{ ...solid, borderWidth: selected ? 4 : 1.5, borderRadius: last ? 30 : 6, position: 'absolute', left: x(place(index)), top: rowTop, width: stageWide, height: stageHigh,
                    paddingVertical: 9, paddingHorizontal: 12, alignItems: last ? 'center' : 'flex-start' }}>
                  <Text numberOfLines={1} accessibilityLabel={stage.name} style={{ ...strong, fontSize: 15, maxWidth: '100%' }}>{stage.name}</Text>
                  <Text style={muted}>{first ? '開始' : last ? '結束' : stage['feedback-to'] !== undefined ? '查核' : ''}</Text>
                  {(ui.selStage === stage.name || (lined && ui.selLoop === stage.name)) && !first && !last && !ui.draw && (
                    <Pressable disabled={locked} testID="flow-draw-start" accessibilityRole="button" onPress={() => session.startDraw(stage.name)}
                      style={{ ...solid, borderRadius: 99, minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, marginTop: 4 }}>
                      <Text style={text}>{lined ? '重拉退回線' : '拉退回線'}</Text>
                    </Pressable>
                  )}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  }

  function form() {
    const loop = session.loop;
    if (flow && ui.draw) return null;
    if (!flow || !loop) return <Text testID="flow-panel-line" style={{ ...text, color: colors.foregroundMuted }}>{session.panelLine()}</Text>;
    const missing = missingOf(loop);
    const unanswered = { borderColor: colors.statusWarning, borderWidth: 2.5 } as const;
    const row = (label: string, control: React.ReactNode, state: string, id: string) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 4 }}>
        <Text style={{ ...text, width: 100 }}>{label}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>{control}</View>
        <Text testID={id} style={{ ...text, width: 74 }}>{state}</Text>
      </View>
    );
    const tellShown = ui.tell ?? loop.tell ?? '例：把沒過的檢查修好再送回來';
    const tellWide = [...tellShown].reduce((sum, letter) => sum + (letter.charCodeAt(0) < 0x2e80 ? 8 : 13.5), 0) * 1.15;
    const tellRows = Math.max(1, Math.ceil(tellWide / ((wide ? width * 0.3 : width) - 70)));
    const unsaved = ui.tell !== null && ui.tell.trim() !== (loop.tell ?? '');
    const held = ui.stale ? '上次讀到的值' : ui.note?.kind === 'refused' ? '原本的值' : ui.note?.kind === 'unknown' ? '檔案裡的值' : '✓ 已寫入';
    const answered = (yes: boolean, kind: string) => (ui.writing === kind ? '寫入中…' : yes || ui.stale ? held : '還沒答');
    const step = (id: string, label: string, by: number) => (
      <Pressable disabled={locked} testID={id} accessibilityRole="button" accessibilityLabel={by > 0 ? '多一輪' : '少一輪'} onPress={() => session.nudgeRounds(by)}
        style={{ width: 32, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderColor: colors.border }}>
        <Text style={text}>{label}</Text>
      </Pressable>
    );
    return (
      <View testID="flow-form">
        <Text accessibilityRole="header" style={{ ...strong, fontSize: 15, marginBottom: 6 }}>退回線：{loop.from} → {loop.to}</Text>
        {row('退回哪裡', <Text style={{ ...text, color: colors.foregroundMuted }}>{loop.to}</Text>, '重拉線才改', 'flow-to-state')}
        {row('最多修幾輪', (
          <View style={{ ...solid, borderRadius: 4, ...(loop.rounds === undefined ? unanswered : {}), flexDirection: 'row', minHeight: 32 }}>
            <TextInput testID="flow-rounds" value={ui.rounds ?? (loop.rounds === undefined ? '' : String(loop.rounds))} onChangeText={value => session.setRounds(value)}
              placeholder="—" placeholderTextColor={colors.foregroundMuted} inputMode="numeric" editable={!locked}
              onSubmitEditing={() => session.commitRounds()} onBlur={() => session.commitRounds()} style={{ ...text, flex: 1, minWidth: 0, paddingHorizontal: 8 }} />
            {step('flow-rounds-less', '−', -1)}
            {step('flow-rounds-more', '＋', 1)}
          </View>
        ), answered(loop.rounds !== undefined, 'rounds'), 'flow-rounds-state')}
        {!!ui.rowError.rounds && problem('flow-rounds-error', ui.rowError.rounds)}
        {row('到上限怎麼辦', (
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(['ask', 'close-rejected'] as const).map(value => (
              <Pressable disabled={locked} key={value} testID={`flow-limit-${value}`} accessibilityRole="radio" aria-checked={loop.limit === value} onPress={() => session.pickLimit(value)}
                style={{ ...solid, borderRadius: 99, ...(loop.limit === undefined ? unanswered : {}), minHeight: 32, justifyContent: 'center', paddingHorizontal: 9,
                  backgroundColor: loop.limit === value ? colors.foreground : colors.surface0 }}>
                <Text style={{ ...text, color: loop.limit === value ? colors.surface0 : colors.foreground }}>{limitWords[value]}</Text>
              </Pressable>
            ))}
          </View>
        ), answered(loop.limit !== undefined, 'on-limit'), 'flow-limit-state')}
        {row('告訴工作者', unsaved ? <Text testID="flow-tell-how" style={muted}>按 Enter 或點別的地方就寫入</Text> : null,
          ui.writing === 'tell' ? '寫入中…' : unsaved ? '還沒寫入' : loop.tell !== undefined || ui.stale ? held : '可以不填', 'flow-tell-state')}
        <TextInput testID="flow-tell" value={ui.tell ?? loop.tell ?? ''} onChangeText={value => session.setTell(value)} placeholder="例：把沒過的檢查修好再送回來"
          placeholderTextColor={colors.foregroundMuted} editable={!locked} multiline blurOnSubmit submitBehavior="blurAndSubmit"
          onSubmitEditing={() => session.commitTell()} onBlur={() => session.commitTell()}
          style={{ ...input, width: '100%', height: 8 + 19 * tellRows, marginBottom: 4 }} />
        {!!ui.rowError.tell && problem('flow-tell-error', ui.rowError.tell)}
        {missing.length > 0 && problem('flow-missing', `這條退回線還缺：${missing.join('、')}。缺的時候這個流程還不能用。`)}
      </View>
    );
  }

  const line = { borderColor: colors.foreground } as const;
  const body = !read ? <Text testID="flow-status" style={{ ...text, padding: 24 }}>{session.failed ? '讀不到這個專案的流程，請關掉這個分頁再開一次。' : '正在讀取流程…'}</Text>
    : read.state === 'no-workspace' ? <Text testID="flow-status" style={{ ...text, padding: 24 }}>這個 workspace 沒有專案資料夾，沒有流程可以編輯。</Text>
      : read.state === 'no-tool' ? (
        <View testID="flow-no-tool" style={{ padding: 24, gap: 6 }}>
          <Text style={strong}>！ 這個畫面現在不能用：找不到它要用的工具。</Text>
          <Text style={text}>{noTool[read.why][0]}</Text>
          <Text style={text}>下一步：{noTool[read.why][1]}</Text>
        </View>
      ) : read.state === 'refused' ? ListingRefused({ theme })
        : flow ? workflowCanvas(flow) : projectCanvas();
  const shown = read?.state === 'shown';
  const canvas = (
    <View testID="flow-canvas" style={{ flex: wide ? 7 : undefined, minHeight: wide ? 0 : 430, backgroundColor: colors.surface1 }}>
      <View testID="flow-lockable" pointerEvents={dimmed.pointerEvents} style={{ ...dimmed.style, flex: 1, minHeight: 0 }}>{body}</View>
      {shown && noteLine}
      {shown && ui.stale && !ui.busy && (
        <View testID="flow-stale" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginHorizontal: 24, marginBottom: 16 }}>
          <Text style={strong}>！ 畫面沒有重新讀到檔案，現在顯示的可能是舊的，所以先不能改。</Text>
          <Pressable testID="flow-reread" accessibilityRole="button" onPress={() => session.reread()} style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 6 }}>
            <Text style={{ ...text, textDecorationLine: 'underline' }}>重新讀取</Text>
          </Pressable>
        </View>
      )}
      {shown && ui.busy && <Text testID="flow-busy" style={{ ...muted, marginHorizontal: 24, marginBottom: 16 }}>寫入中…</Text>}
    </View>
  );
  const side = shown && (
    <View testID="flow-side" style={{ ...line, flex: wide ? 3 : undefined, backgroundColor: colors.surface0, ...(wide ? { borderLeftWidth: 1 } : { borderTopWidth: 1 }) }}>
      <View style={{ ...line, paddingTop: 14, paddingBottom: 10, paddingHorizontal: 18, borderBottomWidth: flow && ui.draw ? 0 : 1 }}><View {...dimmed}>{form()}</View></View>
    </View>
  );
  return (
    <View testID="flow-screen" style={{ flex: 1, minHeight: 0, backgroundColor: colors.surface0 }}>
      <View style={{ ...line, minHeight: 48, flexDirection: 'row', alignItems: 'center', alignContent: 'center', flexWrap: 'wrap', columnGap: 16, paddingHorizontal: 20, borderBottomWidth: 1 }}>
        <Text accessibilityRole="header" style={strong}>流程編輯器</Text>
        {read && 'project' in read && <Text testID="flow-crumb" style={{ ...text, color: colors.foregroundMuted }}>專案：{read.project} · docs/</Text>}
        {wide && <View style={{ flex: 1 }} />}
        {shown && <Text testID="flow-hint" style={{ ...muted, maxWidth: '100%', paddingVertical: wide ? 0 : 4 }}>每個動作當下就寫進檔案，沒有草稿、沒有儲存鍵{flow ? `；要退回：${session.undo(flow.name)}` : ''}</Text>}
      </View>
      {wide ? <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>{canvas}{side}</View>
        : <ScrollView testID="flow-narrow" style={{ flex: 1 }}>{canvas}{side}</ScrollView>}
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
  const font = Platform.OS === 'web' ? { fontFamily: 'system-ui' } : {};
  const text = { ...font, color: theme.colors.foreground, fontSize: 13, lineHeight: 19 } as const;
  return (
    <View testID="flow-refused" style={{ padding: 24, gap: 6 }}>
      <Text style={{ ...text, fontWeight: '600' }}>！ 現在列不出這個專案的流程。</Text>
      <Text testID="flow-refused-line" style={text}>這次沒有拿到這個專案的流程清單。</Text>
      <Text style={text}>下一步：關掉這個分頁再開一次；還是不行，就請 agent 檢查這個專案的 docs/ 資料夾。</Text>
    </View>
  );
}

export function FlowPanel({ theme, workspaceId }: PluginWorkspacePanelProps) {
  const [read, check, act] = [useRpc(flowRead), useRpc(flowCheck), useRpc(flowAct)];
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const [width, setWidth] = useState(1280);
  const session = useRef<FlowSession | null>(null);
  session.current ??= new FlowSession({
    read: () => read({ workspaceId }),
    check: workflow => check({ workspaceId, workflow }),
    act: action => act({ workspaceId, action }),
  }, redraw);
  useEffect(() => { void session.current?.load(); }, []);
  return (
    <View style={{ flex: 1, minHeight: 0 }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <FlowView theme={theme} width={width} session={session.current} />
    </View>
  );
}
