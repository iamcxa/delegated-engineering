import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { join } from 'node:path';
import { compileFunction } from 'node:vm';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import type { ReactElement } from 'react';
import type { ScheduleResult } from '../shared/schedules.ts';
import { nextRelative, scheduleTime, watchTime } from '../client/time.ts';
import { connectedServer } from '../client/catalog.ts';

type El = ReactElement<Record<string, unknown>>;
function find(node: unknown, id: string): El[] {
  if (Array.isArray(node)) return node.flatMap(child => find(child, id));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as El;
  return [...(el.props.testID === id ? [el] : []), ...find(el.props.children, id)];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? text((node as El).props.children) : '';
}

test('AC-1 and AC-2: paused has no next run, ended is folded, and detail uses host time', async () => {
  const filename = join(import.meta.dirname, '../client/schedules.tsx');
  const code = ts.transpileModule(await readFile(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const hooks = new Map<number, unknown>();
  let position = 0;
  const react = {
    useEffect: () => {},
    useMemo: (fn: () => unknown) => fn(),
    useRef: (value: unknown) => {
      const i = position++;
      if (!hooks.has(i)) hooks.set(i, { current: value });
      return hooks.get(i);
    },
    useState: (initial: unknown) => {
      const i = position++;
      if (!hooks.has(i)) hooks.set(i, typeof initial === 'function' ? initial() : initial);
      return [hooks.get(i), (v: unknown) => hooks.set(i, typeof v === 'function' ? v(hooks.get(i)) : v)];
    },
  };
  const jumps: unknown[] = [];
  let lookup: unknown = null;
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsx,
    react,
    'react-native': {
      AccessibilityInfo: {},
      Platform: { OS: 'web' },
      ActivityIndicator: 'ActivityIndicator',
      Modal: 'Modal',
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      View: 'View',
    },
    '@tanstack/react-query': { useQuery: () => ({ data: lookup }) },
    '@getpaseo/plugin/client': {
      useHosts: () => [{ serverId: 'preview', label: 'Preview', status: 'online' }],
      getPaseoClient: () => ({}),
      useTranslation: () => ({
        locale: 'en',
        t: (key: string, args?: { count?: number }) => key + (args?.count ?? ''),
      }),
    },
    './messages': { messages: {}, language: () => 'en' },
  };
  modules['./time'] = { nextRelative, scheduleTime, watchTime };
  modules['./catalog'] = { connectedServer };
  const sharedFile = join(import.meta.dirname, '../client/components.tsx');
  const sharedCode = ts.transpileModule(await readFile(sharedFile, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const shared = {} as { OpenAgent: (props: object) => unknown };
  compileFunction(sharedCode, ['exports', 'require'])(shared, (key: string) => {
    assert.ok(key in modules, key);
    return modules[key];
  });
  modules['./components'] = shared;
  const output = {} as {
    Schedules: (props: unknown) => unknown;
    compareUpcoming: (a: ScheduleResult['items'][number], b: ScheduleResult['items'][number]) => number;
  };
  compileFunction(code, ['exports', 'require'], {
    contextExtensions: [{ requestAnimationFrame: (fn: () => void) => fn() }],
  })(output, (key: string) => {
    assert.ok(key in modules, key);
    return modules[key];
  });
  const base = {
    name: 'Example',
    prompt: 'Synthetic prompt',
    target: { type: 'agent' as const, agentId: randomUUID() },
    cadence: { type: 'cron' as const, expression: '0 0 * * *' },
    nextRunAt: '2099-01-01T00:00:00Z',
    maxRuns: null,
    runs: [],
    incompleteRuns: false,
  };
  const data: ScheduleResult = {
    state: 'complete',
    source: 'configured',
    zone: 'Asia/Singapore',
    incomplete: false,
    items: [
      { ...base, id: 'paused', status: 'paused' },
      { ...base, id: 'ended', status: 'completed', lastRunAt: '2026-01-01T00:00:00Z' },
    ],
  };
  const render = () => {
    position = 0;
    return output.Schedules({
      data,
      catalog: [],
      loading: false,
      error: false,
      theme: { colors: { accent: 'synthetic-accent' } },
      layout: { compact: true },
      host: { id: 'preview', label: 'Preview' },
      navigation: { openAgent: (value: unknown) => jumps.push(value) },
    });
  };
  let tree = render();
  const paused = find(tree, 'schedule-row-paused')[0];
  assert.ok(paused);
  assert.match(text(paused), /schedulePaused/);
  assert.doesNotMatch(text(paused), /scheduleNext|2099/);
  assert.equal(find(tree, 'schedule-row-ended').length, 0);
  (find(tree, 'schedule-ended')[0].props.onPress as () => void)();
  tree = render();
  const ended = find(tree, 'schedule-row-ended')[0];
  assert.match(text(ended), /scheduleLast/);
  assert.match(text(ended), /08:00/);
  assert.doesNotMatch(text(ended), /scheduleNext|2099/);
  (ended.props.onPress as () => void)();
  tree = render();
  assert.match(text(tree), /Synthetic prompt/);
  assert.match(text(tree), /Asia\/Singapore/);
  assert.equal(find(tree, 'schedule-list')[0].props.pointerEvents, 'none');
  assert.ok(find(tree, 'schedule-detail-time').length);
  const now = Date.parse('2026-12-04T00:00:00Z');
  const at = (m: number) => new Date(now + m * 60000).toISOString();
  assert.match(nextRelative(at(55), now, 'en')!, /55 minutes/);
  assert.match(nextRelative(at(150), now, 'en')!, /3 hours/);
  assert.match(nextRelative(at(3 * 1440), now, 'en')!, /3 days/);
  assert.equal(nextRelative(at(8 * 1440), now, 'en'), undefined);
  const start = { ...base, id: 'late', status: 'active' as const, nextRunAt: at(150) };
  const middle = { ...base, id: 'paused-middle', status: 'paused' as const, nextRunAt: at(120) };
  const early = { ...base, id: 'early', status: 'active' as const, nextRunAt: at(55) };
  assert.deepEqual(
    [start, middle, early].sort(output.compareUpcoming).map(item => item.id),
    ['early', 'paused-middle', 'late'],
  );
  data.items = [start, middle, early];
  tree = render();
  const displayed = find(tree, 'schedule-group')[0] as El;
  assert.ok(displayed);
  const rows = (node: unknown): string[] => {
    if (Array.isArray(node)) return node.flatMap(rows);
    if (!node || typeof node !== 'object' || !('props' in node)) return [];
    const el = node as El;
    return [
      ...(String(el.props.testID ?? '').startsWith('schedule-row-') ? [String(el.props.testID)] : []),
      ...rows(el.props.children),
    ];
  };
  assert.deepEqual(rows(tree), ['schedule-row-early', 'schedule-row-paused-middle', 'schedule-row-late']);
  const activityLike = find(tree, 'schedule-row-early')[0];
  const icon = find(activityLike, 'schedule-icon-slot')[0];
  assert.equal((icon.props.style as { width: number }).width, 20);
  assert.equal((icon.props.style as { height: number }).height, 20);
  const waveform = icon.props.children as El;
  const pulse = (waveform.type as (props: object) => unknown)(waveform.props) as El;
  assert.equal(pulse.props.testID, 'schedule-pulse-icon');
  assert.equal((pulse.props.children as El[]).length, 6);
  assert.equal(waveform.props.color, 'synthetic-accent');
  assert.ok(
    (pulse.props.children as El[]).every(
      segment => (segment.props.style as { backgroundColor: unknown }).backgroundColor === 'synthetic-accent',
    ),
  );

  assert.ok(find(activityLike, 'schedule-time-rail').length);
  let hoverText = '';
  const layer = {
    show: (_anchor: unknown, value: string) => {
      hoverText = value;
    },
    hide: () => {},
  };
  const relativeTime = find(tree, 'schedule-time-early')[0];
  position = 1200;
  const relativeHint = (relativeTime.type as (props: object) => unknown)({ ...relativeTime.props, now, layer }) as El;
  assert.match(text(relativeHint), /55 minutes/);
  assert.match(String(relativeHint.props.tooltip), /Asia\/Singapore/);
  const hover = (relativeHint.type as (props: object) => unknown)(relativeHint.props) as El;
  (hover.props.ref as { current: unknown }).current = {};
  (hover.props.onHoverIn as () => void)();
  assert.match(hoverText, /Asia\/Singapore/);

  for (const [id, expression, expected] of [
    ['minutes', '*/30 * * * *', 'scheduleIntervalMinutes30'],
    ['hours', '0 */2 * * *', 'scheduleIntervalHours2'],
    ['daily', '0 9 * * *', 'scheduleDaily'],
    ['weekly', '0 9 * * 1', 'scheduleWeekly'],
    ['custom', '0 0 1 1 *', 'scheduleCustom · 0 0 1 1 *'],
  ] as const) {
    data.items = [{ ...start, id, cadence: { type: 'cron', expression, timezone: 'Asia/Singapore' } }];
    tree = render();
    const rendered = text(find(tree, `schedule-row-${id}`)[0]);
    assert.ok(rendered.includes(expected), rendered);
    if (id === 'daily' || id === 'weekly') assert.ok(rendered.includes('09:00'), rendered);
  }
  data.items = [{ ...start, id: 'foreign', cadence: { type: 'cron', expression: '0 9 * * *', timezone: 'UTC' } }];
  tree = render();
  assert.doesNotMatch(text(find(tree, 'schedule-row-foreign')[0]), /09:00/);
  data.items = [{ ...start, id: 'far', nextRunAt: '2099-01-01T00:00:00Z' }];
  tree = render();
  const timeElement = find(tree, 'schedule-time-far')[0];
  position = 1000;
  const hint = (timeElement.type as (props: object) => unknown)(timeElement.props) as El;
  assert.match(text(hint), /2099/);
  assert.doesNotMatch(text(hint), /minutes|hours|days/);
  assert.match(String(hint.props.tooltip), /Asia\/Singapore/);
  (find(tree, 'schedule-detail-close')[0].props.onPress as () => void)();
  const agentId = randomUUID();
  const catalog = [
    { host: 'local', id: agentId, title: { en: 'Known coordinator', 'zh-Hant': '示範代理' }, labels: {} },
    { host: 'other-host', id: base.target.agentId, title: { en: 'Wrong host', 'zh-Hant': '其他主機' }, labels: {} },
  ];
  data.items = [
    { ...early, id: 'known', target: { type: 'agent', agentId } },
    { ...early, id: 'unknown', target: { type: 'agent', agentId: base.target.agentId } },
  ];
  position = 0;
  tree = output.Schedules({
    data,
    catalog,
    loading: false,
    error: false,
    theme: { colors: { accent: 'synthetic-accent' } },
    layout: { compact: true },
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent: (value: unknown) => jumps.push(value) },
  });
  const groupNames = find(tree, 'schedule-group-name').map(text);
  assert.ok(groupNames.some(name => name.includes('Known coordinator (1)')));
  assert.ok(groupNames.some(name => name.includes(base.target.agentId)));
  const action = find(tree, 'schedule-open-agent')[0];
  assert.ok(action);
  assert.deepEqual(action.props.identity, { host: 'local', id: agentId });
  lookup = { agent: { id: agentId, status: 'active', archivedAt: null } };
  position = 2000;
  const button = find(shared.OpenAgent(action.props), 'schedule-open-agent')[0];
  (button.props.onPress as () => void)();
  assert.deepEqual(jumps, [{ agentId, serverId: 'preview' }]);
  let retries = 0;
  data.items = [];
  position = 0;
  tree = output.Schedules({
    data,
    catalog: [],
    loading: false,
    error: false,
    scoped: true,
    lookupFailed: 2,
    retry: () => {
      retries++;
    },
    theme: { colors: { accent: 'synthetic-accent' } },
    layout: { compact: true },
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent: () => {} },
  });
  assert.match(text(find(tree, 'schedule-scope-note')[0]), /scopeLookupFailed/);
  assert.doesNotMatch(text(tree), /scopeScheduleEmpty/);
  (find(tree, 'schedule-scope-retry')[0].props.onPress as () => void)();
  assert.equal(retries, 1);
});
