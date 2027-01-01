import { Fragment, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { average7, sum, type Metrics } from '../shared/github.ts';
import type { AnswerSummary } from '../shared/inventory.ts';
import type { ProductReads } from './products.tsx';
import { noRecord, notRead, Sparkline, type Presentation } from './presentation.tsx';
import { outputSummary } from './flow-summary.ts';

type SeriesKey = 'issues' | 'openedPRs' | 'merges' | 'releases';
type TotalKey = 'releaseBotIssues' | 'failedRuns';

function sumSeries(reads: Metrics[], key: SeriesKey, days: string[]) {
  if (!reads.some(read => read[key] !== null)) return null;
  return days.map((_, index) => reads.reduce((total, read) => total + (read[key]?.[index] ?? 0), 0));
}

function sumMetric(reads: Metrics[], key: TotalKey) {
  const values = reads.flatMap(read => read[key] ?? []);
  return values.length ? sum(values) : null;
}

function waitTime(milliseconds: number) {
  const minutes = Math.round(milliseconds / 60_000);
  return minutes < 60 ? `${minutes} 分鐘` : `${(minutes / 60).toFixed(1)} 小時`;
}

export function Flow({ ui, reads, stacked, pending, incomplete, empty, answers, answersUnread }: {
  ui: Presentation;
  reads: ProductReads;
  stacked: boolean;
  pending: boolean;
  incomplete: boolean;
  empty: boolean;
  answers?: AnswerSummary | null;
  answersUnread: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sources = [...reads.values()];
  const available = sources.flatMap(source => source.metrics ?? []);
  const days = available.map(read => read.days).sort((a, b) => b[13].localeCompare(a[13]))[0] ?? [];
  const sameDay = available.filter(read => read.days[13] === days[13]);
  const issue = sumSeries(sameDay, 'issues', days);
  const opened = sumSeries(sameDay, 'openedPRs', days);
  const merges = sumSeries(sameDay, 'merges', days);
  const releases = sumSeries(sameDay, 'releases', days);
  const bots = sumMetric(sameDay, 'releaseBotIssues');
  const failed = sumMetric(sameDay, 'failedRuns');
  const open = sameDay.flatMap(read => read.openPRs ?? []);
  const issueTotal = issue && sum(issue);
  const openTotal = open.length ? sum(open.map(item => item.total)) : null;
  const todayMerges = merges?.at(-1);
  const todayReleases = releases?.at(-1);
  const fallback = pending || sources.some(source => source.pending) ? '讀取中…' :
    sources.length || incomplete ? notRead : noRecord;
  const partial = incomplete || sources.some(source => source.unread) || sources.length !== sameDay.length ||
    sameDay.some(read => !read.issues || !read.openedPRs || !read.merges || !read.releases || !read.openPRs || read.failedRuns === null);
  const show = (value: number | string | null | undefined) => value ?? fallback;
  const stat = (label: string, value: number | null | undefined, points?: number[] | null) =>
    <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, rowGap: 4 }}>
      <Text style={[ui.text, { fontSize: stacked ? 18 : 28, lineHeight: stacked ? 28 : 34, fontWeight: '600' }]}>
        {show(value)}
      </Text>
      <Text style={ui.small}>{label}</Text>
      {points && <Sparkline values={points} days={days} ui={ui} height={stacked ? 20 : 28} />}
    </View>;

  const cards = empty ? [
    { title: '進', content: <Text style={ui.small}>登記工作區後，這裡會顯示新開的 issue。</Text> },
    { title: '做', content: <Text style={ui.small}>這裡會顯示開著的 PR。</Text> },
    { title: '出', content: <Text style={ui.small}>這裡會顯示合併與發版。</Text> },
  ] : [
    { title: '進', content: <>
      {stat('個 issue／14 天', issueTotal, issue)}
      <Text style={ui.small}>發版機器人開的 issue {show(bots)} · 你交辦的要求：{noRecord}</Text>
    </> },
    { title: '做', content: <>
      {stat('個 PR 開著', openTotal, opened)}
      <Text style={ui.small}>草稿 {show(open.length ? sum(open.map(item => item.draft)) : null)} · 超過 7 天 {show(open.length ? sum(open.map(item => item.older)) : null)}
        {' · CI 失敗 '}{show(failed)} 次／7 天</Text>
      <Text style={ui.small}>長條是每天新開的 PR，今天 {show(opened?.at(-1))} · 審查退回：{noRecord}</Text>
      <Text style={ui.small}>{answers
        ? `Progress 回答中位 ${waitTime(answers.median)} · 第 90 百分位 ${waitTime(answers.p90)}（這台機器，${answers.total} 題）`
        : `Progress 回答時間：${pending ? '讀取中…' : answersUnread ? notRead : noRecord}`}</Text>
    </> },
    { title: '出', content: <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {stat('個合併（今天）', todayMerges, merges)}
        {stat('次發版（今天）', todayReleases, releases)}
      </View>
      <Text style={ui.small}>合併 7 日平均 {show(merges && average7(merges))}／天 · 發版 14 天 {show(releases && sum(releases))} 次</Text>
    </> },
  ];

  const summary = outputSummary({ issues: issueTotal, prs: openTotal, merges: todayMerges, releases: todayReleases }, fallback);
  return <View style={{ gap: 8 }}>
    <View style={ui.group}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={['產出總數', ...summary.map(({ label, clauses }) =>
          label + ' ' + clauses.map(({ count, text }) => (count ?? '') + text).join('，'))].join('，')}
        onPress={() => setExpanded(open => !open)} style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap',
          columnGap: 16, rowGap: 4, minHeight: 44, paddingVertical: 8 }}>
        <Text style={[ui.text, { fontWeight: '600' }]}>{expanded ? '▾' : '▸'} 產出總數</Text>
        {summary.map(({ label, clauses }) => <Text key={label} style={ui.small}>
          {label}{' '}{clauses.map(({ count, text }, index) => <Fragment key={index}>
            {index > 0 && ' · '}
            {count !== null && <Text style={[ui.text, { fontWeight: '600' }]}>{count}</Text>}
            {text}
          </Fragment>)}
        </Text>)}
      </Pressable>
    </View>
    {expanded && <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 16 }}>
      {cards.map((card, index) => <View key={card.title} style={[ui.group, {
        flex: stacked ? undefined : index === 2 ? 1.25 : 1, flexDirection: stacked ? 'row' : 'column',
      }]}>
        {!stacked && index > 0 && <Text style={[ui.small, { position: 'absolute', left: -15, top: 14 }]}>→</Text>}
        <Text accessibilityRole="header" style={ui.heading}>{card.title}</Text>
        <View style={{ flex: stacked ? 1 : undefined, gap: 4, minWidth: 0 }}>{card.content}</View>
      </View>)}
    </View>}
    {!empty && partial && <Text style={ui.small}>{pending || sources.some(source => source.pending)
      ? '部分來源讀取中，數字只含已讀取的資料。' : '有來源未讀取，數字只含已讀取的資料。'}</Text>}
  </View>;
}
