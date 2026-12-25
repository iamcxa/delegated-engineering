// Frozen v5 client fixture for compatibility checks of the v5 RPC. Never imported by a plugin entry.
import { ScrollView, Text, TextInput, View } from 'react-native';
import type { ReactNode } from 'react';
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { FlowReadResult, FlowWorkflow } from '../shared/flow.ts';
import { boardOf, flowHasName, flowName, flowSummary, pageOf } from '../shared/workflow-core/model.ts';
import type { FlowSession } from '../shared/workflow-core/session.ts';
import { tokensOf, viewerOf } from '../shared/workflow-core/viewer.tsx';

type PluginTheme = PluginWorkspacePanelProps['theme'];

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
export function FlowView({ theme, session }: { theme: PluginTheme; session: FlowSession }) {
  const t = tokensOf(theme.colors);
  const view = viewerOf({
    t,
    session,
    // biome-ignore lint/correctness/noComponentHookFactories: only passes its values on and holds no state
    Icon: ({ name, size, color }) => <Icon name={name} size={size} color={color} />,
  });
  const read = session.read as FlowReadResult | undefined;
  const {
    ui,
    locked,
    abs,
    btn,
    canvas,
    dot,
    draftBar,
    empty,
    flow,
    flows,
    graph,
    hint,
    icon,
    iconBtn,
    line,
    link,
    mono,
    muted,
    narrow,
    note,
    overview,
    press,
    raw,
    row,
    sheet,
    sheetOpen,
    small,
    text,
  } = view;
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
  const frame = (children: ReactNode) => (
    <View
      testID="flow-screen"
      onLayout={event => session.setWidth(event.nativeEvent.layout.width)}
      style={{ flex: 1, minHeight: 0, backgroundColor: t.bg }}
    >
      {children}
    </View>
  );
  if (!read)
    return frame(
      centred(
        'flow-loading',
        session.failed ? '讀不到流程' : '正在讀流程…',
        session.failed ? '沒有讀到這個專案的流程頁。' : '',
        session.failed ? btn('flow-retry', '再讀一次', () => session.load()) : undefined,
      ),
    );
  if (read.state === 'no-workspace')
    return frame(
      centred(
        'flow-no-workspace',
        '這個工作區沒有專案資料夾',
        '流程頁放在專案的 docs/ 底下；這個工作區沒有對應的資料夾，所以沒有東西可以畫。',
      ),
    );
  if (read.state === 'no-tool') {
    return frame(
      centred(
        'flow-no-tool',
        '找不到讀寫流程頁的工具',
        read.why === 'absent'
          ? '外掛資料夾旁邊沒有它的工具。這個外掛要連同整個套件一起安裝。'
          : read.why === 'unusable'
            ? '工具在，但不能執行。請檢查它的執行權限。'
            : '從 Paseo 的外掛清單認不出這個外掛裝在哪裡，所以找不到工具。',
      ),
    );
  }
  if (read.state === 'refused')
    return frame(
      centred(
        'flow-refused',
        '讀不到這個專案的流程',
        'docs/ 底下的流程頁現在讀不出來。頁面修好後再讀一次。',
        btn('flow-retry', '再讀一次', () => session.load()),
      ),
    );

  /* ---------- top bar and rail ---------- */
  const troubleSwitch = press(
    'trouble-toggle',
    () => session.toggleTrouble(),
    <View style={{ ...row, gap: 8 }}>
      <View style={{ width: 28, height: 16, borderRadius: 8, backgroundColor: ui.trouble ? t.accent : t.line }}>
        <View
          style={{
            ...abs,
            top: 2,
            left: ui.trouble ? 14 : 2,
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: ui.trouble ? t.onAccent : t.card,
          }}
        />
      </View>
      <Text style={small}>{narrow ? '出問題時' : '顯示出問題時的處理'}</Text>
    </View>,
    {
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 999,
      paddingVertical: 5,
      paddingLeft: 6,
      paddingRight: 10,
      opacity: flows.length ? 1 : 0.45,
    },
    !flows.length,
  );
  const current = empty ? '還沒有流程' : overview ? '整體' : flowName(ui.flow);
  const top = (
    <View
      testID="flow-top"
      style={{
        ...row,
        height: 48,
        gap: narrow ? 8 : 12,
        paddingHorizontal: 16,
        backgroundColor: t.rail,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
      }}
    >
      {narrow ? (
        press(
          'flow-menu-button',
          () => session.toggleFlowMenu(),
          <View style={{ ...row, gap: 6 }}>
            <Text style={{ ...text, fontWeight: '600' }}>{current}</Text>
            {icon('chev', t.muted, 12)}
          </View>,
          {
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.card,
            borderRadius: 8,
            paddingVertical: 4,
            paddingHorizontal: 10,
          },
        )
      ) : (
        <>
          <Text style={{ ...text, fontSize: 15, fontWeight: '600' }}>流程</Text>
          <Text style={muted}>{read.project}</Text>
        </>
      )}
      <View style={{ flex: 1 }} />
      {troubleSwitch}
      {narrow && iconBtn('legend-button', 'info', '圖例', () => session.toggleLegend())}
    </View>
  );
  const warnRow = (name: string, value: string, fix?: () => unknown) => (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
      <View style={{ marginTop: 2 }}>{icon('warn', t.warn, 13)}</View>
      <Text style={{ ...small, color: t.warn, flex: 1 }}>
        {value}
        {fix ? ' ' : ''}
        {fix && (
          <Text testID={`fix-${name}`} onPress={() => fix()} style={{ textDecorationLine: 'underline' }}>
            去補
          </Text>
        )}
      </Text>
    </View>
  );
  const flowRow = (item: FlowWorkflow) => {
    const itemGraph = session.graph(item),
      on = ui.flow === item.name;
    return press(
      `rail-${item.name}`,
      () => session.openFlow(item.name),
      <View>
        {on && (
          <View style={{ ...abs, left: -10, top: 1, bottom: 1, width: 3, borderRadius: 2, backgroundColor: t.fg }} />
        )}
        <View style={{ ...row, gap: 8 }}>
          <Text style={{ ...text, fontSize: 14, fontWeight: '600', flex: 1, ...(flowHasName(item.name) ? {} : mono) }}>
            {flowName(item.name)}
          </Text>
          {flowHasName(item.name) && <Text style={raw}>{item.name}</Text>}
        </View>
        <View style={{ ...row, gap: 6 }}>
          <Text style={muted}>{itemGraph.counts}</Text>
          {session.dirty(item.name) && (
            <>
              <Text style={muted}>·</Text>
              {dot(`rail-${item.name}-unsaved`, 7)}
              <Text style={muted}>未存</Text>
            </>
          )}
        </View>
        {itemGraph.warn &&
          warnRow(item.name, itemGraph.warn.text, () => session.openFlow(item.name, itemGraph.warn?.step.id))}
      </View>,
      { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: on ? t.field : 'transparent' },
    );
  };
  const addFlow = ui.adding ? (
    <View
      testID="add-flow-form"
      style={{
        margin: 8,
        gap: 6,
        borderWidth: 1,
        borderColor: t.strong,
        borderRadius: 8,
        backgroundColor: t.card,
        padding: 10,
      }}
    >
      <Text style={muted}>新流程的英文代號（流程頁的資料夾名）</Text>
      <TextInput
        testID="add-flow-name"
        value={ui.adding.name}
        autoFocus
        placeholder="例如 release"
        placeholderTextColor={t.muted}
        onChangeText={value => session.typeAdding(value)}
        onSubmitEditing={() => session.addFlow()}
        style={{
          ...small,
          ...mono,
          borderWidth: 1,
          borderColor: ui.adding.error ? t.warn : t.line,
          backgroundColor: t.field,
          borderRadius: 6,
          paddingVertical: 5,
          paddingHorizontal: 8,
        }}
      />
      {!!ui.adding.error && (
        <Text testID="add-flow-error" style={{ ...small, color: t.warn }}>
          {ui.adding.error}
        </Text>
      )}
      {hint(`儲存後才建立流程頁 ${pageOf(ui.adding.name.trim() || '…')}；新流程先有開頭和結尾兩步。`)}
      <View style={{ ...row, gap: 8, justifyContent: 'flex-end' }}>
        {btn('add-flow-cancel', '取消', () => session.closeAdding())}
        {btn('add-flow-make', '加進草稿', () => session.addFlow(), 'primary')}
      </View>
    </View>
  ) : (
    press(
      'add-flow',
      () => session.openAdding(),
      <View style={{ ...row, gap: 6 }}>
        {icon('plus', t.muted, 13)}
        <Text style={{ ...text, color: t.muted }}>新增流程</Text>
      </View>,
      {
        margin: 8,
        borderWidth: 1,
        borderColor: t.border,
        borderRadius: 8,
        backgroundColor: t.card,
        paddingVertical: 8,
        paddingHorizontal: 10,
      },
      locked,
    )
  );
  const railList = (
    <>
      <Text style={{ ...muted, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 6 }}>這個專案的流程</Text>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 8 }}>
        {empty ? (
          <Text style={{ ...muted, paddingVertical: 8, paddingHorizontal: 10 }}>還沒有流程</Text>
        ) : (
          <>
            {press(
              'rail-overview',
              () => session.openFlow('overview'),
              <View>
                {overview && (
                  <View
                    style={{ ...abs, left: -10, top: 1, bottom: 1, width: 3, borderRadius: 2, backgroundColor: t.fg }}
                  />
                )}
                <View style={{ ...row, gap: 6 }}>
                  {icon('layers', t.fg, 14)}
                  <Text style={{ ...text, fontSize: 14, fontWeight: '600' }}>整體</Text>
                </View>
                <Text style={muted}>流程之間怎麼交接</Text>
              </View>,
              {
                borderRadius: 8,
                paddingVertical: 8,
                paddingHorizontal: 10,
                backgroundColor: overview ? t.field : 'transparent',
              },
            )}
            <View style={{ height: 1, backgroundColor: t.border, marginVertical: 6, marginHorizontal: 10 }} />
            {flows.map(flowRow)}
            {session.unreadable.map(page => {
              const name = page.path.split('/')[1],
                on = ui.flow === name;
              return press(
                `rail-${name}`,
                () => session.openFlow(name),
                <View>
                  <Text style={{ ...text, fontSize: 14, fontWeight: '600' }}>{flowName(name)}</Text>
                  {warnRow(name, `${page.path} 的設定讀不懂`)}
                </View>,
                {
                  borderRadius: 8,
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                  backgroundColor: on ? t.field : 'transparent',
                },
              );
            })}
          </>
        )}
      </ScrollView>
      {!empty && addFlow}
    </>
  );
  const board = (size: { cw: number; ch: number; gx: number; gy: number }) => boardOf(flows, size);
  const mini = () => {
    const laid = board({ cw: 76, ch: 24, gx: 56, gy: 22 });
    return (
      <View
        testID="minimap"
        style={{
          marginTop: 'auto',
          marginHorizontal: 12,
          marginBottom: 12,
          borderWidth: 1,
          borderColor: t.border,
          borderRadius: 10,
          padding: 10,
          backgroundColor: t.bg,
        }}
      >
        <View style={{ ...row, justifyContent: 'space-between', marginBottom: 6 }}>
          <Text style={muted}>整體</Text>
          {iconBtn('minimap-open', null, '展開', () => session.openFlow('overview'))}
        </View>
        <View style={{ width: laid.width, height: laid.height, alignSelf: 'center' }}>
          {laid.lines.flatMap((item, index) =>
            line(
              `mini-${index}`,
              item.pts,
              item.kind === 'back' ? 'loop' : 'handoff',
              false,
              item.kind === 'wait' ? 2.5 : 1.3,
            ),
          )}
          {laid.cards.map(card =>
            press(
              `mini-${card.name}`,
              () => session.openFlow(card.name),
              <Text
                numberOfLines={1}
                style={{
                  ...small,
                  textAlign: 'center',
                  lineHeight: 22,
                  color: ui.flow === card.name ? t.bg : t.fg,
                  fontWeight: ui.flow === card.name ? '600' : '400',
                }}
              >
                {flowName(card.name)}
              </Text>,
              {
                ...abs,
                left: card.x,
                top: card.y,
                width: card.w,
                height: card.h,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: ui.flow === card.name ? t.fg : t.strong,
                backgroundColor: ui.flow === card.name ? t.fg : t.card,
              },
            ),
          )}
        </View>
      </View>
    );
  };
  const rail = (
    <View
      testID="flow-rail"
      style={{ width: 264, backgroundColor: t.rail, borderRightWidth: 1, borderRightColor: t.border }}
    >
      {railList}
      {!empty && !overview && flows.length > 1 && mini()}
    </View>
  );

  let main: ReactNode;
  if (empty) {
    main = centred(
      'empty-state',
      '這個專案還沒有流程',
      '流程說的是一件工作怎麼走：收到什麼、經過哪幾步、不過時回到哪、最後交出什麼。',
      ui.adding ? (
        <View style={{ width: 320 }}>{addFlow}</View>
      ) : (
        press(
          'empty-new',
          () => session.openAdding(),
          <View style={{ ...row, gap: 6 }}>
            {icon('plus', t.onAccent, 13)}
            <Text style={{ ...text, fontWeight: '600', color: t.onAccent }}>新增第一個流程</Text>
          </View>,
          { borderRadius: 8, paddingVertical: 6, paddingHorizontal: 14, backgroundColor: t.accent, marginTop: 8 },
        )
      ),
      <View style={{ ...row, gap: 8 }}>
        <View
          style={{
            borderWidth: 1,
            borderColor: t.strong,
            borderRadius: 999,
            paddingVertical: 3,
            paddingHorizontal: 12,
          }}
        >
          <Text style={muted}>開始</Text>
        </View>
        {icon('arrowR', t.muted, 13)}
        <View
          style={{ borderWidth: 1, borderColor: t.strong, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 14 }}
        >
          <Text style={muted}>？</Text>
        </View>
        {icon('arrowR', t.muted, 13)}
        <View
          style={{
            borderWidth: 1,
            borderColor: t.strong,
            borderRadius: 999,
            paddingVertical: 3,
            paddingHorizontal: 12,
          }}
        >
          <Text style={muted}>結束</Text>
        </View>
      </View>,
    );
  } else if (overview) {
    const laid = board(narrow ? { cw: 200, ch: 96, gx: 150, gy: 96 } : { cw: 210, ch: 96, gx: 230, gy: 114 });
    main = (
      <View testID="overview" style={{ flex: 1, minWidth: 0 }}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 16,
            paddingTop: 16,
            paddingHorizontal: narrow ? 16 : 24,
            paddingBottom: 8,
          }}
        >
          <View>
            <Text style={{ ...text, fontSize: 20, lineHeight: 26, fontWeight: '600' }}>整體</Text>
            <Text style={{ ...text, color: t.muted }}>流程之間怎麼交接。點一個流程進去。</Text>
          </View>
          <View style={{ ...row, gap: 16, marginLeft: narrow ? 0 : 'auto', flexWrap: 'wrap' }}>
            <View style={{ ...row, gap: 6 }}>
              <View style={{ width: 24, borderTopWidth: 1.5, borderColor: t.handoff }} />
              <Text style={muted}>交出去，不等</Text>
            </View>
            <View style={{ ...row, gap: 6 }}>
              <View style={{ width: 24, borderTopWidth: 3, borderColor: t.handoff }} />
              <Text style={muted}>等結果</Text>
            </View>
            <View style={{ ...row, gap: 6 }}>
              <View style={{ width: 24, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: t.loop }} />
              <Text style={muted}>結果回來</Text>
            </View>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 24, paddingTop: 8 }}>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View testID="overview-board" style={{ width: laid.width, height: laid.height + 8 }}>
              {laid.lines.flatMap((item, index) =>
                line(
                  `o${index}`,
                  item.pts,
                  item.kind === 'back' ? 'loop' : 'handoff',
                  false,
                  item.kind === 'wait' ? 3 : 1.5,
                ),
              )}
              {laid.cards.map(card => {
                const item = flows.find(found => found.name === card.name) as FlowWorkflow,
                  cardGraph = session.graph(item);
                return press(
                  `ov-${card.name}`,
                  () => session.openFlow(card.name),
                  <View>
                    <View style={{ ...row, gap: 6 }}>
                      <Text
                        style={{ ...text, fontSize: 14, fontWeight: '600', ...(flowHasName(card.name) ? {} : mono) }}
                      >
                        {flowName(card.name)}
                      </Text>
                      {flowHasName(card.name) && <Text style={raw}>{card.name}</Text>}
                    </View>
                    <Text numberOfLines={1} style={muted}>
                      {flowSummary(item)}
                    </Text>
                    <Text style={muted}>{cardGraph.counts}</Text>
                    {cardGraph.warn && (
                      <Text numberOfLines={1} style={{ ...small, color: t.warn }}>
                        {cardGraph.warn.text}
                      </Text>
                    )}
                    {(laid.far[card.name] ?? []).map(hand => (
                      <Text key={`${hand.stage}-${hand.to}`} numberOfLines={1} style={{ ...small, color: t.handoff }}>
                        → {flowName(hand.to)} · {hand.wait ? '等結果' : '不等'}
                      </Text>
                    ))}
                  </View>,
                  {
                    ...abs,
                    left: card.x,
                    top: card.y,
                    width: card.w,
                    minHeight: card.h,
                    borderWidth: 1,
                    borderColor: t.border,
                    borderRadius: 10,
                    backgroundColor: t.card,
                    paddingVertical: 10,
                    paddingHorizontal: 12,
                  },
                );
              })}
              {laid.lines.map((item, index) => (
                <View
                  key={`ol${
                    // biome-ignore lint/suspicious/noArrayIndexKey: the lines have no state and are drawn anew each time
                    index
                  }`}
                  pointerEvents="none"
                  style={{ ...abs, left: item.at[0], top: item.at[1], backgroundColor: t.bg, paddingHorizontal: 4 }}
                >
                  <Text numberOfLines={1} style={{ ...small, lineHeight: 18 }}>
                    {item.label}
                    {item.note ? <Text style={{ color: t.muted }}> · {item.note}</Text> : null}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </ScrollView>
        {flows.some(item => item['input-from']?.includes('any')) &&
          note(
            'gate',
            `任何流程要問你之前，都可以先交給${flows
              .filter(item => item['input-from']?.includes('any'))
              .map(item => flowName(item.name))
              .join('、')}（它收「任何流程」的問題）。`,
            'overview-note',
          )}
        {draftBar(true)}
      </View>
    );
  } else if (session.unreadablePage) {
    const page = session.unreadablePage;
    main = (
      <View testID="unreadable" style={{ flex: 1, minWidth: 0 }}>
        <View style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 8 }}>
          <Text style={{ ...text, fontSize: 20, lineHeight: 26, fontWeight: '600' }}>{flowName(ui.flow)}</Text>
          <Text style={{ ...text, color: t.muted }}>流程頁 {page.path}</Text>
        </View>
        <View
          testID="unreadable-banner"
          style={{
            ...row,
            gap: 8,
            marginHorizontal: 24,
            borderWidth: 1,
            borderColor: t.warn,
            backgroundColor: t.tintWarn,
            borderRadius: 8,
            paddingVertical: 8,
            paddingHorizontal: 12,
          }}
        >
          {icon('warn', t.warn, 14)}
          <Text style={{ ...small, flex: 1 }}>
            讀不懂 <Text style={mono}>{page.path}</Text> 開頭的流程設定{page.row ? `（第 ${page.row} 行）` : ''}
            ，所以這裡先不畫圖，也不能改。頁面修好後，再讀一次就會出現。
          </Text>
        </View>
        {centred(
          'unreadable-body',
          '這一頁現在讀不懂',
          '可能是有人手改時打錯了格式。其他流程不受影響。',
          btn('flow-retry', '再讀一次', () => session.load()),
          icon('file', t.muted, 28),
        )}
      </View>
    );
  } else if (flow && graph) {
    main = canvas();
  } else {
    main = centred('flow-none', '選一個流程', '從左邊的清單選一個流程。');
  }

  return frame(
    <>
      {top}
      {ui.stale && (
        <View
          testID="flow-stale"
          style={{ ...row, gap: 8, paddingVertical: 6, paddingHorizontal: 16, backgroundColor: t.tintWarn }}
        >
          {icon('warn', t.warn, 13)}
          <Text style={{ ...small, flex: 1 }}>沒有重新讀到流程頁；畫面上是上一次讀到的樣子，現在不能改。</Text>
          {link('flow-retry', '再讀一次', () => session.load())}
        </View>
      )}
      <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
        {!narrow && rail}
        <View testID="flow-main" style={{ flex: 1, minWidth: 0, minHeight: 0, flexDirection: 'row' }}>
          {main}
          {!narrow && sheet}
        </View>
      </View>
      {narrow && ui.flowMenu && (
        <>
          {press('flow-menu-scrim', () => session.toggleFlowMenu(), null, {
            ...abs,
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: t.scrim,
            zIndex: 25,
          })}
          <View
            testID="flow-menu"
            style={{
              ...abs,
              left: 12,
              top: 52,
              width: 300,
              maxHeight: '80%',
              zIndex: 30,
              backgroundColor: t.rail,
              borderWidth: 1,
              borderColor: t.strong,
              borderRadius: 12,
              paddingBottom: 4,
            }}
          >
            {railList}
          </View>
        </>
      )}
      {narrow && sheetOpen && (
        <>
          {press('sheet-scrim', () => session.select(null), null, {
            ...abs,
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: t.scrim,
            zIndex: 25,
          })}
          {sheet}
        </>
      )}
    </>,
  );
}
