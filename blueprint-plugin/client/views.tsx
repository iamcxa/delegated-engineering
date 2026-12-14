import type { PluginTheme } from '@getpaseo/plugin';
import type { ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { Listed, Shown } from '../shared/card.ts';
import { STATUS, STUCK, summary } from './model.ts';

export type Ui = { theme: PluginTheme; compact: boolean };
type Tone = 'plain' | 'good' | 'warn' | 'bad' | 'accent';

const size = (ui: Ui, name: 'sm' | 'base' | 'lg') => ui.theme.fontSize?.[name] ?? { sm: 12, base: 14, lg: 16 }[name];
const toneColor = (ui: Ui, tone: Tone) => ({
  plain: ui.theme.colors.foregroundMuted, good: ui.theme.colors.statusSuccess, warn: ui.theme.colors.statusWarning,
  bad: ui.theme.colors.statusDanger, accent: ui.theme.colors.accent,
}[tone]);

export const words = (ui: Ui, text: ReactNode, options: { muted?: boolean; bold?: boolean; small?: boolean; tone?: Tone; id?: string } = {}) => (
  <Text testID={options.id} selectable style={{
    color: options.tone ? toneColor(ui, options.tone) : options.muted ? ui.theme.colors.foregroundMuted : ui.theme.colors.foreground,
    fontSize: size(ui, options.small ? 'sm' : 'base'), fontWeight: options.bold ? '600' : '400', flexShrink: 1,
  }}>{text}</Text>
);

export const chip = (ui: Ui, text: string, tone: Tone = 'plain', id?: string) => (
  <View testID={id} style={{ borderWidth: 1, borderColor: toneColor(ui, tone), borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, alignSelf: 'flex-start' }}>
    <Text style={{ color: toneColor(ui, tone), fontSize: size(ui, 'sm') }}>{text}</Text>
  </View>
);

export const button = (ui: Ui, id: string, label: string, onPress: () => void, options: { primary?: boolean; disabled?: boolean } = {}) => (
  <Pressable testID={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!options.disabled }}
    disabled={!!options.disabled} onPress={onPress}
    style={{
      borderWidth: 1, borderColor: options.primary ? ui.theme.colors.accent : ui.theme.colors.border, borderRadius: 6,
      backgroundColor: options.primary ? ui.theme.colors.accent : ui.theme.colors.surface1,
      paddingHorizontal: 10, paddingVertical: 6, opacity: options.disabled ? 0.45 : 1, alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center',
    }}>
    <Text style={{ color: options.primary ? ui.theme.colors.accentForeground : ui.theme.colors.foreground, fontSize: size(ui, 'sm') }}>{label}</Text>
  </Pressable>
);

export const row = (children: ReactNode, id?: string) => (
  <View testID={id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>{children}</View>
);

export const box = (ui: Ui, children: ReactNode, options: { id?: string; tone?: Tone; alert?: boolean } = {}) => (
  <View testID={options.id} accessibilityRole={options.alert ? 'alert' : undefined} style={{
    borderWidth: 1, borderColor: options.tone ? toneColor(ui, options.tone) : ui.theme.colors.border, borderRadius: 8,
    backgroundColor: ui.theme.colors.surface1, padding: 10, gap: 6,
  }}>{children}</View>
);

const section = (ui: Ui, id: string, title: string, count: string | number, children: ReactNode) => (
  <View testID={`section-${id}`} style={{ gap: 6, borderTopWidth: 1, borderTopColor: ui.theme.colors.border, paddingTop: 10 }}>
    {row(<>{words(ui, title, { bold: true })}{words(ui, String(count), { muted: true, small: true })}</>)}
    {children}
  </View>
);

const none = (ui: Ui) => words(ui, '沒有', { muted: true, small: true });

export type Answering = {
  picked: (question: string) => string | undefined;
  typed: (question: string) => string;
  pick: (question: string, letter: string) => void;
  type: (question: string, text: string) => void;
  send: (question: string) => void;
  sending: string | null;
  refused: { question: string; error: string } | null;
};

function questionView(ui: Ui, question: Shown['questions'][number], answering: Answering) {
  const heading = `${question.id}　${question.title ?? ''}`;
  if (question.answer) {
    const { choice, label, words: said } = question.answer;
    return box(ui, <>
      {row(<>{words(ui, heading, { bold: true })}{chip(ui, '已回答', 'good')}</>)}
      {words(ui, `${choice}${label ? `（${label}）` : ''}${said ? `・「${said}」` : ''}`, { muted: true })}
    </>, { id: `question-${question.id}-answered` });
  }
  const options = question.options ?? [];
  const picked = answering.picked(question.id);
  const recommended = options.find(option => option.letter === question.recommend);
  return box(ui, <>
    {row(<>{words(ui, heading, { bold: true })}{chip(ui, '等你回答', 'warn')}</>)}
    {question.question ? words(ui, question.question) : null}
    {question.recommend ? box(ui, words(ui, `建議 ${question.recommend}${recommended?.label ? `（${recommended.label}）` : ''}：只是建議，不會預選。`, { small: true }), { id: `question-${question.id}-recommend` }) : null}
    {options.length ? (
      <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
        {options.map(option => (
          <Pressable key={option.letter} testID={`question-${question.id}-option-${option.letter}`} accessibilityRole="radio"
            accessibilityState={{ checked: picked === option.letter }} onPress={() => answering.pick(question.id, option.letter)}
            style={{ flexDirection: 'row', gap: 8, alignItems: 'center', borderWidth: 1, borderRadius: 6, padding: 8, minHeight: 36,
              borderColor: picked === option.letter ? ui.theme.colors.accent : ui.theme.colors.border }}>
            <View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: ui.theme.colors.foregroundMuted,
              backgroundColor: picked === option.letter ? ui.theme.colors.accent : 'transparent' }} />
            {words(ui, `${option.letter}　${option.label ?? ''}`)}
          </Pressable>
        ))}
      </View>
    ) : words(ui, '這題沒有選項，請在對話裡回答。', { muted: true, small: true })}
    {options.length ? <>
      <TextInput testID={`question-${question.id}-words`} accessibilityLabel="自己的話（可空白）" placeholder="自己的話（可空白）"
        placeholderTextColor={ui.theme.colors.foregroundMuted} value={answering.typed(question.id)} multiline
        onChangeText={text => answering.type(question.id, text)}
        style={{ color: ui.theme.colors.foreground, borderWidth: 1, borderColor: ui.theme.colors.border, borderRadius: 6, padding: 8, minHeight: 36, fontSize: size(ui, 'base') }} />
      {row(<>
        {button(ui, `question-${question.id}-send`, answering.sending === question.id ? '送出中…' : '送出回答', () => answering.send(question.id),
          { primary: true, disabled: !picked || answering.sending !== null })}
        {picked ? null : words(ui, '先選一項，才能送出', { muted: true, small: true })}
      </>)}
    </> : null}
    {answering.refused?.question === question.id ? words(ui, `沒有送出：${answering.refused.error}`, { tone: 'bad', small: true, id: `question-${question.id}-refused` }) : null}
  </>, { id: `question-${question.id}-open`, tone: 'warn' });
}

// One card's record: the tickets, questions, stuck items, activity and deliverables the Blueprint command printed.
export function cardView(ui: Ui, record: Shown, answering: Answering) {
  const { name, done, total, skipped, open, stuck, waiting } = summary(record);
  const stuckOn = new Set(stuck.map(item => item.ticket));
  return (
    <View testID={`card-${record.card.id}`} style={{ gap: 10 }}>
      <Text testID="card-title" selectable style={{ color: ui.theme.colors.foreground, fontSize: size(ui, 'lg'), fontWeight: '600' }}>{name}</Text>
      {row(<>
        {chip(ui, `完成 ${done}/${total} 項${skipped ? `・略過 ${skipped}` : ''}`, 'plain', 'card-count')}
        {stuck.length ? chip(ui, `▲ 卡住 ${stuck.length}`, 'bad', 'card-stuck-count') : null}
        {open.length ? chip(ui, `？等你回答 ${open.length}`, 'warn', 'card-open-count') : null}
        {waiting.length ? chip(ui, `等待 ${waiting.length}（不算卡住）`, 'accent', 'card-waiting-count') : null}
      </>)}
      {section(ui, 'stuck', '卡住', stuck.length, stuck.length ? stuck.map((item, index) => (
        <View key={index} testID={`stuck-${item.ticket ?? index}`}>{words(ui, `${item.ticket ?? ''} ${STUCK[item.kind] ?? item.kind}${item.reason ? `：${item.reason}` : ''}`, { tone: 'bad' })}</View>
      )) : none(ui))}
      {section(ui, 'questions', '提問', open.length ? `？${open.length}` : record.questions.length,
        record.questions.length ? [...open, ...record.questions.filter(question => question.answer)].map(question => (
          <View key={question.id}>{questionView(ui, question, answering)}</View>
        )) : none(ui))}
      {section(ui, 'tickets', '步驟', `${done}/${total}`, record.tickets.length ? record.tickets.map(ticket => (
        <View key={ticket.id} testID={`ticket-${ticket.id}`} style={{ gap: 2 }}>
          {row(<>
            {words(ui, ticket.id, { muted: true, small: true })}
            {words(ui, ticket.title ?? '')}
          </>)}
          {row(<>
            {chip(ui, STATUS[ticket.status] ?? ticket.status, stuckOn.has(ticket.id) ? 'bad' : ticket.status === 'done' ? 'good' : ticket.status === 'working' ? 'warn' : 'plain')}
            {ticket.stage ? words(ui, ticket.stage, { muted: true, small: true }) : null}
            {ticket.estimateMin !== undefined ? words(ui, `${ticket.estimateMin}m`, { muted: true, small: true }) : null}
            {ticket.waitsFor ? words(ui, `等 ${ticket.waitsFor}`, { tone: 'accent', small: true }) : null}
          </>)}
        </View>
      )) : none(ui))}
      {section(ui, 'activity', '活動', record.activity.length, record.activity.length ? record.activity.map(item => (
        <View key={item.id}>{words(ui, `${item.ticket ? `${item.ticket}　` : ''}${item.text}`)}</View>
      )) : none(ui))}
      {section(ui, 'deliverables', '成果檔', record.deliverables.length, record.deliverables.length ? record.deliverables.map(item => (
        <View key={item.id}>{words(ui, `${item.title ?? item.id}　${item.path ?? item.url ?? ''}`)}</View>
      )) : none(ui))}
    </View>
  );
}

export type Listing = {
  cards: readonly { card: Listed; depth: number }[];
  search: string;
  selected: string | null;
  current: string | undefined;
  mode: 'map' | 'list';
  setSearch: (text: string) => void;
  setMode: (mode: 'map' | 'list') => void;
  open: (card: string) => void;
};

export function listView(ui: Ui, listing: Listing) {
  const segment = (mode: 'map' | 'list', label: string) => (
    <Pressable testID={`list-mode-${mode}`} accessibilityRole="button" accessibilityState={{ selected: listing.mode === mode }} onPress={() => listing.setMode(mode)}
      style={{ paddingHorizontal: 10, paddingVertical: 5, minHeight: 30, justifyContent: 'center', backgroundColor: listing.mode === mode ? ui.theme.colors.surface2 : 'transparent' }}>
      {words(ui, label, { small: true })}
    </Pressable>
  );
  return (
    <View testID="card-list" style={{ gap: 8 }}>
      {row(<>
        <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: ui.theme.colors.border, borderRadius: 6, overflow: 'hidden' }}>
          {segment('map', '全圖')}{segment('list', '清單')}
        </View>
        {words(ui, `${listing.cards.length} 張`, { muted: true, small: true, id: 'list-count' })}
      </>)}
      <TextInput testID="list-search" accessibilityLabel="搜尋卡片" placeholder="搜尋卡片…" placeholderTextColor={ui.theme.colors.foregroundMuted}
        value={listing.search} onChangeText={listing.setSearch}
        style={{ color: ui.theme.colors.foreground, borderWidth: 1, borderColor: ui.theme.colors.border, borderRadius: 6, padding: 8, minHeight: 36, fontSize: size(ui, 'base') }} />
      {listing.cards.length ? listing.cards.map(({ card, depth }, index) => (
        <Pressable key={`${card.id}-${index}`} testID={`list-row-${card.id}`} accessibilityRole="button" accessibilityState={{ selected: listing.selected === card.id }}
          onPress={() => listing.open(card.id)}
          style={{ marginLeft: depth * 14, borderWidth: 1, borderRadius: 6, padding: 8, gap: 4, minHeight: 40,
            borderColor: listing.selected === card.id ? ui.theme.colors.accent : ui.theme.colors.border,
            backgroundColor: listing.selected === card.id ? ui.theme.colors.surface2 : ui.theme.colors.surface1 }}>
          {words(ui, card.text, { bold: true })}
          {row(<>
            {words(ui, card.level, { muted: true, small: true })}
            {card.status ? words(ui, card.status, { muted: true, small: true }) : null}
            {listing.current === card.id ? chip(ui, '目前的卡片', 'accent', `list-current-${card.id}`) : null}
          </>)}
        </Pressable>
      )) : box(ui, <>
        {words(ui, listing.search.trim() ? `沒有符合「${listing.search.trim()}」的卡片` : '這張地圖還沒有卡片', { bold: true })}
        {listing.search.trim() ? button(ui, 'list-clear', '清除搜尋', () => listing.setSearch('')) : null}
      </>, { id: 'list-empty' })}
    </View>
  );
}
