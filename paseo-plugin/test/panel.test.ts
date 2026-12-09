import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { Fragment, type ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import * as events from '../client/events.ts';
import * as messages from '../client/messages.ts';
import * as scope from '../client/scope.ts';
import { legacyScope } from './legacy-scope.ts';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';
import { watchTime } from '../client/time.ts';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { activityPage, recent } from '../shared/recent.ts';
import { demoDay, seedWorkflowDemo } from '../preview/council-fixture.ts';

type Element = ReactElement<Record<string, unknown>>;
function findElements(node: unknown, matches: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => findElements(child, matches));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return matches(element) ? [element] : findElements(element.props.children, matches);
}

function byId(node: unknown, id: string): Element {
  const [element] = findElements(node, candidate => candidate.props.testID === id);
  assert.ok(element, `Expected visible ${id}`);
  return element;
}

function activate(element: Element, event = 'onPress') {
  const handler = element.props[event];
  assert.equal(typeof handler, 'function', `Expected ${event} on ${element.props.testID}`);
  (handler as () => void)();
}

function renderedText(node: unknown): string {
  if (Array.isArray(node)) return node.map(renderedText).filter(Boolean).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? renderedText((node as Element).props.children) : '';
}

function visibleText(node: unknown): string {
  if (Array.isArray(node)) return node.map(visibleText).filter(Boolean).join(' ');
  if (!node || typeof node !== 'object' || !('props' in node)) return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  return (node as Element).props['aria-hidden'] ? '' : visibleText((node as Element).props.children);
}

function rowId(event: events.Event) {
  return 'watcher-row-' + (typeof event.id === 'number' ? event.id : 'journal-' + event.id);
}

async function loadFixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'watcher-panel-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixtures = join(root, 'fixtures');
  execFileSync(process.execPath, [fileURLToPath(new URL('../preview/fixtures.mjs', import.meta.url)), fixtures], {
    env: { ...process.env, PREVIEW_SCENARIO: 'journal', PREVIEW_AGENT_IDS: '' },
  });
  const lifecycleFile = join(fixtures, 'agent-lifecycle.json');
  const lifecycleSeed = await readFile(lifecycleFile, 'utf8');
  const [archivedAgent, closedAgent] = JSON.parse(lifecycleSeed) as [
    { id: string; status: string; archivedAt: string }, { id: string; status: string; archivedAt: null },
  ];
  assert.equal(archivedAgent.status, 'closed');
  assert.ok(archivedAgent.archivedAt);
  assert.equal(closedAgent.status, 'closed');
  assert.equal(closedAgent.archivedAt, null);
  process.env.PASEO_HOME = root;
  t.after(() => { delete process.env.PASEO_HOME; });
  const previousRoot = process.env.WATCHER_PREVIEW_FIXTURES;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES;
    else process.env.WATCHER_PREVIEW_FIXTURES = previousRoot;
  });
  const connect = (root: string) => {
    process.env.WATCHER_PREVIEW_FIXTURES = root;
    let handler: () => Promise<unknown> = async () => assert.fail('No watcher RPC registered');
    contribute({
      handle(contract: unknown, run: typeof handler) {
        if (contract === recent) handler = run;
      },
    } as PluginServerContext);
    return async () => recent.output.parse(await handler());
  };
  const read = connect(fixtures);
  const files = ['alerts.log', 'service-notices.jsonl', ...(await readdir(join(fixtures, 'watches')))
    .map(name => join('watches', name))].map(name => join(fixtures, name));
  const before = await Promise.all(files.map(file => readFile(file)));
  const snapshot = await read();

  return { snapshot, read, files, before, fixtures, root, connect, lifecycleFile, lifecycleSeed, archivedAgent, closedAgent };
}

type ScopeLookups = { lookups: Map<string, scope.Lookup>; ready: boolean; projectOf: (id: string) => string | undefined;
  own?: { projectId: string; name: string; project: string }; repoReady: boolean; retry: () => void };

async function mountPanel(t: TestContext, fixture: Pick<Awaited<ReturnType<typeof loadFixture>>, 'snapshot'>,
  locale?: 'en' | 'zh-Hant', enableViews: boolean | string = false,
  withScope?: { agents: { id: string; host: string }[]; lookups: Partial<ScopeLookups> }) {
  let snapshot = fixture.snapshot;
  let queryError = false;
  let updatedAt = Date.parse('2026-12-02T16:03:00Z');
  const now = Date.parse('2026-12-02T16:05:00Z');
  const runtime = locale && new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  if (runtime) t.after(() => runtime.dispose());
  const translate = runtime ? runtime.t.bind(runtime) as (
    resource: typeof messages.messages, key: string, args?: Record<string, unknown>
  ) => string : undefined;
  let lookup: { agent: { id: string; status: string; archivedAt: string | null } } | null = null;
  let request: (() => unknown) | undefined;
  let pageFetch: (() => unknown) | undefined;
  const connection = { serverId: 'isolated', label: 'demo-desk.invalid', status: 'online' };
  const fetched: [string, string][] = [];
  const jumps: { agentId: string; serverId: string }[] = [];
  const state = new Map<number, unknown>();
  let position = 0;
  let effect: (() => (() => void) | undefined) | undefined;
  const everyRender: (() => unknown)[] = [];
  const reads: Record<string, unknown>[] = [];
  let activityFails = false;
  const scopeLookups: ScopeLookups = { lookups: new Map(), ready: true, projectOf: () => undefined, repoReady: true, retry: () => {},
    own: { projectId: 'proj-a', name: 'Workspace A1', project: 'Project A' }, ...withScope?.lookups };
  let motionChanged: (() => void) | undefined;
  let pulses = 0;
  let stops = 0;
  const fades: number[] = [];
  const media = {
    matches: true,
    addEventListener: (_: string, changed: () => void) => { motionChanged = changed; },
    removeEventListener: () => { motionChanged = undefined; },
  };
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useEffect: (start: typeof effect, deps?: unknown[]) => { effect = start; if (!deps && start) everyRender.push(start); },
      useMemo: (calculate: () => unknown) => calculate(),
      useRef: (current: unknown) => ({ current }),
      useState: (initial: unknown) => {
        const index = position++;
        if (!state.has(index)) state.set(index, typeof initial === 'function' ? initial() : initial);
        return [state.get(index), (value: unknown) => {
          const next = typeof value === 'function' ? value(state.get(index)) : value;
          state.set(index, next);
        }];
      },
    },
    'react-native': {
      Platform: { OS: 'web' },
      Animated: {
        Value: class { setValue() {} }, View: 'Animated.View',
        timing: (_: unknown, { toValue }: { toValue: number }) => { fades.push(toValue); return {}; },
        sequence: (steps: unknown[]) => steps,
        loop: () => ({ start: () => { pulses++; }, stop: () => { stops++; } }),
      },
      Easing: { inOut: (fn: unknown) => fn, sin: () => undefined },
      Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View',
    },
    '@tanstack/react-query': {
      useQuery: (options: { queryKey: string[]; queryFn: () => unknown; enabled: boolean }) => {
        if (options.queryKey[0] === 'watcher-preview-schedules') return { data: snapshot };
        if (options.queryKey[0] === 'watcher-preview-page') { pageFetch = options.queryFn; return { data: { ...snapshot, total: snapshot.events.length }, dataUpdatedAt: updatedAt, isError: queryError, refetch: async () => ({}) }; }
        request = options.enabled ? options.queryFn : undefined;
        return { data: lookup };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: () => (input: Record<string, unknown>) => {
        reads.push(input);
        if (activityFails && input.kind !== undefined) throw new Error('activity read failed');
        return withScope ? { ...snapshot, agents: withScope.agents } : snapshot;
      },
      useHosts: () => withScope ? [connection, { serverId: 'preview', label: 'Preview', status: 'online' }] : [connection],
      getPaseoClient: (serverId: string) => ({
        agents: {
          ref: (id: string) => ({
            refresh: () => { fetched.push([serverId, id]); return lookup; },
          }),
        },
      }),
      useTranslation: () => ({
        locale,
        t: (key: string, args?: Record<string, unknown>) => translate
          ? translate(messages.messages, key, args)
          : args?.host || args?.what ? key + ' ' + (args.host ?? args.what) : key,
      }),
    },
    '../shared/recent': { recent },
    '../shared/day-key': await import('../shared/day-key.ts'),
    '../shared/scope': await import('../shared/scope.ts'),
    './scope': withScope ? scope : legacyScope,
    './scope-lookup': { useScopeLookups: ({ identities }: { identities?: unknown }) => ({ ...scopeLookups, ready: scopeLookups.ready && identities !== undefined }) },
    './council': { CouncilPanel: () => null },
    './bridge': { BridgePanel: () => null },
    './council-rows': await import('../client/council-rows.ts'),
    './schedules': { Schedules: () => null },
    './events': events,
    './messages': messages,
  };
  const timeModule = new URL('../client/time.ts', import.meta.url);
  if (existsSync(timeModule)) modules['./time'] = await import(timeModule.href);
  const componentsFile = fileURLToPath(new URL('../client/components.tsx', import.meta.url));
  const componentsCode = ts.transpileModule(await readFile(componentsFile, 'utf8'), {
    fileName: componentsFile,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const components = {};
  compileFunction(componentsCode, ['exports', 'require'], { filename: componentsFile, contextExtensions: [{ requestAnimationFrame: (run: () => void) => run() }] })(components, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected shared import: ${name}`);
    return modules[name];
  });
  modules['./components'] = components;
  modules['./live-agents'] = { LiveAgentNames: () => null };
  const filename = fileURLToPath(new URL('../client/panel.tsx', import.meta.url));
  const { outputText } = ts.transpileModule((await readFile(filename, 'utf8')).replace("useState<PanelView>('cards')", "useState<PanelView>('activity')"), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {} as { panelViews: { key: string; hasContent: boolean }[]; WatcherPanel: (props: object) => { type: (props: object) => unknown; props: object } };
  compileFunction(outputText, ['exports', 'require'], {
    filename,
    contextExtensions: [{
      Date: class extends Date { static now() { return now; } },
      globalThis: { matchMedia: () => media }, requestAnimationFrame: (run: () => void) => run(),
    }],
  })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected panel import: ${name}`);
    return modules[name];
  });
  if (enableViews) for (const view of exports.panelViews) if (enableViews === true || view.key === enableViews) view.hasContent = true;
  const panel = exports.WatcherPanel({
    theme: { colors: { statusSuccess: '#2a9d4b', statusWarning: '#d98a00', foregroundMuted: '#888888', border: '#333333', surface1: '#111111' } }, layout: { compact: true }, workspaceId: 'preview',
    host: { id: 'preview', label: 'Preview' },
    navigation: { openAgent: (destination: typeof jumps[number]) => jumps.push(destination) },
  });
  const render = () => {
    position = 0;
    return panel.type(panel.props);
  };
  const renderChild = (element: Element) => {
    position = 1000;
    return (element.type as (props: object) => unknown)(element.props);
  };
  const bindMeasurement = (element: Element, box: [number, number, number, number]) => {
    const ref = element.props.ref as { current: unknown };
    ref.current = { measureInWindow: (callback: (...bounds: typeof box) => void) => callback(...box) };
  };
  const bindSurface = (tree: unknown) =>
    bindMeasurement(byId(tree, 'watcher-tooltip-surface'), [30, 10, 350, 580]);
  const tooltipText = (element: Element) => (element.props.tip as { text?: string } | undefined)?.text;

  return {
    render, renderChild, connection, fetched, jumps, media, bindMeasurement, bindSurface, tooltipText,
    motion: () => ({ effect, motionChanged, pulses, stops, fades }),
    request: () => request, reads, scopeLookups,
    settle: () => { everyRender.length = 0; render(); everyRender.splice(0).forEach(run => run()); return render(); },
    loadPage: async () => { render(); await pageFetch?.(); },
    lookup: (value: typeof lookup) => { lookup = value; },
    updateSnapshot: (value: typeof snapshot) => { snapshot = value; },
    setQueryError: (value: boolean) => { queryError = value; },
    failActivityRead: (value: boolean) => { activityFails = value; },
    updateRefreshTime: (value: number) => { updatedAt = value; },
  };
}

test('journal notices retain their kind and original detail alongside legacy events, with no invented agent', async (t) => {
  // Identical legacy and journal messages must keep separate identities, and service delivery fields must stay out of detail.
  const { snapshot, files, before } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot });
  const notices = snapshot.events.filter(event => event.action === 'JOURNAL');
  assert.equal(snapshot.events.length, 464);
  assert.equal(notices.length, 133);
  assert.equal(snapshot.incomplete, false);
  assert.ok(notices.every(event => !event.subject && !event.registrar && !event.watchId));
  assert.equal(snapshot.events.filter(event => event.message === notices[0].message).length > 1, true);
  assert.deepEqual(notices.reduce<Record<string, number>>((counts, event) => {
    const kind = event.condition!;
    counts[kind] = (counts[kind] ?? 0) + 1;
    return counts;
  }, {}), { idle: 93, waiting: 16, 'ends-soon': 10, 'continuity-note-request': 7, expired: 4, context: 3 });

  const timeView = panel.render();
  for (const event of snapshot.events) byId(timeView, rowId(event));
  const event = notices.find(notice => notice.condition === 'continuity-note-request')!;
  const notice = byId(timeView, rowId(event));
  assert.match(String(notice.props.accessibilityLabel), /^continuity · journalSource · recipient /u);
  assert.ok(String(notice.props.accessibilityLabel).endsWith(' · ' + watchTime(event.time!, 0)!.exact));
  activate(notice);
  const detail = byId(panel.render(), 'watcher-dialog');
  assert.match(renderedText(detail), /source journalSource/u);
  assert.doesNotMatch(renderedText(detail), /registrar|agent |unknownSubject/u);
  assert.match(renderedText(detail), /type continuity-note-request/u);
  assert.match(renderedText(detail), /recipientId demo-/u);
  assert.match(renderedText(byId(detail, 'watcher-detail-message')), /請整理續接筆記/u);
  assert.doesNotMatch(renderedText(detail), /notified|acknowledged/iu);
  assert.deepEqual(await Promise.all(files.map(file => readFile(file))), before);
});

test('agent view nests registrars with watcher relationships and files notices under the recipient', async (t) => {
  // Watch-derived descendants without parent labels and notices without a registrar both need a real location.
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  activate(byId(panel.render(), 'watcher-by-agent'));
  const tree = panel.render();
  const intakeHeader = findElements(tree, el => el.props.testID === 'watcher-group')
    .find(header => renderedText(header).includes('Intake coordinator'));
  const descendant = fixture.snapshot.events.find(event => event.registrar?.id === 'demo-agent-2');
  assert.ok(intakeHeader && descendant, 'Expected an intake group and a watch-derived descendant event');
  byId(tree, rowId(descendant));
  activate(intakeHeader);
  assert.equal(findElements(panel.render(), el => el.props.testID === rowId(descendant)).length, 0,
    'Collapsing intake should also hide the child registrar’s events');
  activate(intakeHeader);

  const group = (node: unknown, name: string) => {
    const groups = findElements(node, el => el.props.testID === 'watcher-agent-group');
    const match = groups.find(el =>
      renderedText(byId((el.props.children as Element[])[0], 'watcher-group-name')) === name);
    assert.ok(match, `Expected group for ${name}`);
    return match;
  };
  const harbor = group(panel.render(), 'Harbor coordinator');
  const intake = group((harbor.props.children as Element[])[1], 'Intake coordinator');
  group((intake.props.children as Element[])[1], 'Demo agent 2');
  const [notice] = fixture.snapshot.events.filter(event => event.action === 'JOURNAL'
    && event.recipient?.id === 'demo-intake');
  assert.ok(notice, 'Expected a journal notice addressed to intake');
  const direct = (intake.props.children as Element[])[1].props.children as Element[][];
  assert.match(renderedText(byId(direct[0], rowId(notice))), /receivedNotice/u);
});

test('detail distinguishes current measured watch and wait data from the original event', async (t) => {
  // A capped context alert and a current watch with zero looks must show the measurement and zero, not the threshold.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot });
  const context = snapshot.events.find(event => event.watchId === 'w-000001' && event.condition === 'context'
    && event.message.includes('81%'));
  assert.ok(context, 'Expected the legacy context event');
  activate(byId(panel.render(), rowId(context)));
  const detail = byId(panel.render(), 'watcher-dialog');
  const text = renderedText(detail);
  assert.match(text, /currentWatch watchHost demo-coast\.invalid/u);
  assert.match(text, /intendedRecipient Harbor coordinator · demo-desk\.invalid/u);
  assert.match(text, /watchConditions idle, waiting, context/u);
  assert.match(text, /watchExpiry/u);
  assert.match(text, /lastObservation waiting pending=0/u);
  assert.match(text, /lastTick/u);
  assert.match(text, /measuredContext 68% · 68000 tokens/u);
  assert.match(text, /currentWait waitFor 資料匯入回覆/u);
  assert.match(text, /boxEnd/u);
  assert.match(text, /nextLook/u);
  assert.match(text, /looks 0/u);
  assert.match(renderedText(byId(detail, 'watcher-detail-message')), /81%/u);

  const tokenOnly = snapshot.events.find(event => event.watchId === 'w-000003');
  assert.ok(tokenOnly, 'Expected a watch with token usage and no measured percentage');
  activate(byId(panel.render(), rowId(tokenOnly)));
  const tokenText = renderedText(byId(panel.render(), 'watcher-dialog'));
  assert.match(tokenText, /measuredContext 12800 tokens/u);
  assert.doesNotMatch(tokenText, /measuredContext [0-9]+%/u);
});

test('only an open wait has a breathing dot and hover explanation', async (t) => {
  // Historical waits can belong to active watches, and the same row loses the dot when its wait closes.
  const fixture = await loadFixture(t);
  const { snapshot, fixtures, read } = fixture;
  const panel = await mountPanel(t, fixture);
  const ongoing = snapshot.events.filter(event => event.inProgress);
  assert.ok(ongoing.length > 0 && ongoing.every(event => event.action === 'WAIT'),
    'Expected active WAIT events after joining watch files with history');
  for (const view of ['time', 'agent']) {
    activate(byId(panel.render(), 'watcher-by-' + view));
    const tree = panel.render();
    const marked = findElements(tree, element => /^watcher-row-/u.test(String(element.props.testID)))
      .filter(element => {
        const rail = byId(element, 'watcher-time-rail');
        const children = (rail.props.children as Element[]).filter(Boolean);
        if (children[0].props.testID !== 'watcher-in-progress') return false;
        assert.equal(children[1].props.testID, 'watcher-time');
        return true;
      }).map(element => element.props.testID);
    assert.deepEqual(marked.sort(), ongoing.map(rowId).sort());
  }

  const { effect, pulses } = panel.motion();
  assert.ok(effect);
  const cleanup = effect();
  t.after(() => cleanup?.());
  assert.equal(pulses, 0);
  const { motionChanged } = panel.motion();
  assert.ok(motionChanged);
  panel.media.matches = false;
  motionChanged();
  assert.equal(panel.motion().pulses, 1);
  assert.equal(panel.motion().fades.length, 2);
  assert.ok(panel.motion().fades[0] > panel.motion().fades[1], 'Expected the halo to fade from bright to dim');
  panel.media.matches = true;
  motionChanged();
  assert.equal(panel.motion().stops, 1);

  const tree = panel.render();
  panel.bindSurface(tree);
  const indicator = byId(tree, 'watcher-in-progress');
  const dot = byId(panel.renderChild(indicator), 'watcher-in-progress');
  assert.equal(typeof dot.props.onLongPress, 'function');
  const [halo] = findElements(dot, el => el.type === 'Animated.View');
  assert.ok(halo, 'Expected the progress dot to have an animated halo');
  panel.bindMeasurement(dot, [342, 190, 16, 16]);
  activate(dot, 'onHoverIn');
  const withWaitTip = panel.render();
  const hasWaitTip = (element: Element) => panel.tooltipText(element) === 'waitStillFor ' + indicator.props.waitingFor;
  assert.equal(findElements(withWaitTip, hasWaitTip).length, 1);
  assert.equal(findElements(byId(withWaitTip, 'watcher-list'), hasWaitTip).length, 0);
  activate(dot, 'onHoverOut');
  const waitFile = join(fixtures, 'watches', 'w-000004.json');
  const watch = JSON.parse(await readFile(waitFile, 'utf8'));
  const wait = snapshot.events.find(event => event.watchId === watch.id && event.action === 'WAIT' && event.inProgress);
  assert.ok(wait);
  delete watch.wait;
  await writeFile(waitFile, JSON.stringify(watch));
  const afterWait = await read();
  assert.equal(afterWait.events.find(event => event.id === wait.id)?.inProgress, false);
  panel.updateSnapshot(afterWait);
  assert.equal(findElements(byId(panel.render(), rowId(wait)), el => el.props.testID === 'watcher-in-progress').length, 0);
  watch.wait = { id: 'current-3', registered_at: wait.time };
  watch.status = 'stopped';
  await writeFile(waitFile, JSON.stringify(watch));
  const ended = (await read()).events.find(event => event.id === wait.id);
  assert.equal(ended?.currentWatch?.wait, undefined);
  assert.equal(ended?.inProgress, undefined);
});

test('Open is compact and leads each agent value in the event detail', async (t) => {
  // A long agent value should truncate after the compact navigation action, leaving the action usable.
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  const event = fixture.snapshot.events.find(row => row.watchId === 'w-000001' && row.condition === 'context')!;
  activate(byId(panel.render(), rowId(event)));
  const detail = byId(panel.render(), 'watcher-detail-fields');
  const actions = findElements(detail, element => Boolean(element.props.field));
  assert.deepEqual(actions.map(element => [element.props.field, element.props.identity]), [
    ['registrar', event.registrar], ['subject', event.subject], ['recipient', event.recipient],
  ]);
  for (const action of actions) {
    const [cell] = findElements(detail, element => Array.isArray(element.props.children)
      && element.props.children[0] === action);
    const button = byId(panel.renderChild(action), 'watcher-open-agent-' + action.props.field);
    assert.match(renderedText(button), /^openAction ↗$/u);
    const style = (button.props.style as (input: { pressed: boolean }) => { minHeight: number })({ pressed: false });
    assert.equal(style.minHeight, 24);
    assert.equal((cell.props.children as Element[])[1].props.numberOfLines, 1);
  }
});

test('Open distinguishes archived, closed and unavailable agents by full host and ID', async (t) => {
  // Two closed records differ by archive state. Offline and missing identities must never dispatch navigation.
  const fixture = await loadFixture(t);
  const { snapshot, archivedAgent, closedAgent, lifecycleFile, lifecycleSeed } = fixture;
  const panel = await mountPanel(t, fixture);
  const { render, renderChild, bindSurface, bindMeasurement, tooltipText, jumps, fetched, connection } = panel;
  activate(byId(render(), 'watcher-by-agent'));
  const renderGroupAction = (id: string | null) => {
    const panelTree = render();
    const buttons = findElements(panelTree, element =>
      typeof element.type === 'function' && (id === null
        ? element.props.identity === null
        : (element.props.identity as { id: string } | undefined)?.id === id));
    assert.equal(buttons.length, 1, 'Expected one Open action for ' + (id ?? 'an unknown agent'));
    bindSurface(panelTree);
    const element = buttons[0];
    assert.equal(typeof element.type, 'function');
    const tree = renderChild(element);
    return { tree, request: panel.request(), button: byId(tree, 'watcher-open-agent') };
  };
  const id = 'demo-harbor';
  const missing = renderGroupAction(null);
  assert.equal(missing.button.props.onPress, undefined);
  assert.equal(missing.request, undefined);
  assert.equal(missing.button.props.accessibilityHint, 'unknownAgent');
  bindMeasurement(missing.button, [275, 106, 80, 24]);
  activate(missing.button, 'onHoverIn');
  assert.equal(findElements(render(), el => tooltipText(el) === 'unknownAgent').length, 1);
  activate(missing.button, 'onHoverOut');
  const unknown = renderGroupAction(id).button.props;
  assert.equal(unknown.accessibilityHint, 'unknownAgent');
  assert.deepEqual(unknown.accessibilityState, { disabled: true });
  assert.equal(unknown.onPress, undefined);
  const query = panel.request();
  assert.ok(query);
  query();
  assert.deepEqual(fetched, [[connection.serverId, id]]);
  panel.lookup({ agent: archivedAgent });
  const archivedBefore = { status: archivedAgent.status, archivedAt: archivedAgent.archivedAt };
  const archived = renderGroupAction(id);
  assert.ok(findElements(archived.tree, element => element.props.testID === 'watcher-agent-archived').length);
  assert.deepEqual(archived.button.props.accessibilityState, { disabled: false });
  activate(archived.button);
  assert.deepEqual({ status: archivedAgent.status, archivedAt: archivedAgent.archivedAt }, archivedBefore);
  assert.equal(await readFile(lifecycleFile, 'utf8'), lifecycleSeed);
  assert.deepEqual(jumps, [{ agentId: id, serverId: connection.serverId }]);

  const closedRow = snapshot.events.find(event => event.subject?.id === closedAgent.id);
  assert.ok(closedRow);
  activate(byId(render(), rowId(closedRow)));
  const closedDetail = render();
  bindMeasurement(byId(closedDetail, 'watcher-dialog'), [16, 10, 345, 570]);
  const [closedAction] = findElements(closedDetail, element => element.props.field === 'subject');
  panel.lookup({ agent: closedAgent });
  const closedTree = renderChild(closedAction);
  const [closed] = findElements(closedTree, element => element.props.testID === 'watcher-open-agent-subject');
  assert.ok(findElements(closedTree, element => element.props.testID === 'watcher-agent-restart').length);
  assert.equal(closed.props.accessibilityHint, 'closedAgent');
  assert.deepEqual(closed.props.accessibilityState, { disabled: false });
  bindMeasurement(closed, [153, 100, 72, 24]);
  activate(closed, 'onHoverIn');
  const warned = render();
  const [dialog] = findElements(warned, element => element.props.testID === 'watcher-dialog');
  assert.equal(findElements(dialog, element => tooltipText(element) === 'closedAgent').length, 1);
  assert.equal(jumps.length, 1);
  activate(closed);
  assert.deepEqual(jumps[1], { agentId: closedAgent.id, serverId: 'preview' });
  panel.lookup({ agent: archivedAgent });
  connection.status = 'offline';
  const offline = renderGroupAction(id);
  assert.equal(offline.button.props.accessibilityHint, 'unreachableHost demo-desk.invalid');
  assert.equal(offline.button.props.onPress, undefined);
  assert.equal(typeof offline.button.props.onLongPress, 'function');
  const showingReason = (tree: unknown) =>
    findElements(tree, element => tooltipText(element) === 'unreachableHost demo-desk.invalid').length > 0;
  assert.equal(showingReason(render()), false);
  bindMeasurement(offline.button, [275, 106, 80, 24]);
  activate(offline.button, 'onHoverIn');
  assert.equal(showingReason(render()), true);
  activate(offline.button, 'onHoverOut');
  activate(offline.button, 'onLongPress');
  assert.equal(showingReason(render()), true);
  assert.equal(panel.request(), undefined);
});

test('event rows reserve a square centred icon and vertically align time and chevron', async (t) => {
  // A taller neighbouring label should leave the icon and trailing controls on the row centreline.
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  const tree = panel.render();
  const row = byId(tree, rowId(fixture.snapshot.events[0]));
  const slot = byId(row, 'watcher-icon-slot');
  assert.deepEqual(slot.props.style, { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' });
  const rowStyle = (row.props.style as (input: { pressed: boolean }) => { alignItems: string })({ pressed: false });
  assert.equal(rowStyle.alignItems, 'center');
  const rail = byId(row, 'watcher-time-rail');
  assert.equal((rail.props.style as { alignItems: string }).alignItems, 'center');
  byId(rail, 'watcher-time');
  assert.equal(findElements(rail, el => el.props['aria-hidden'] === true && el.props.children === '›').length, 1);
});

test('row times cross midnight, switch units after 24 hours and show the exact time on hover', async (t) => {
  // The local date can change before 24 hours elapse, and old rows should keep their exact timestamp accessible.
  const snapshot = {
    catalog: [], incomplete: false,
    events: ['2026-12-02T15:59:00Z', '2026-12-01T16:06:00Z', '2026-12-01T16:05:00Z', '2026-12-01T13:05:00Z']
      .map((time, id) => ({ id, time, message: '', raw: '', registrar: null, subject: null, recipient: null })),
  };
  const panel = await mountPanel(t, { snapshot }, 'en');
  for (const view of ['time', 'agent']) {
    activate(byId(panel.render(), 'watcher-by-' + view));
    const tree = panel.render();
    const labels = snapshot.events.map(event => {
      const row = byId(tree, rowId(event));
      const label = byId(row, 'watcher-time');
      return byId(panel.renderChild(panel.renderChild(label) as Element), 'watcher-time');
    });
    assert.deepEqual(labels.map(renderedText), ['6m', '23h 59m', '1d', '1d 3h']);
    panel.bindSurface(tree);
    panel.bindMeasurement(labels[0], [275, 106, 55, 24]);
    activate(labels[0], 'onHoverIn');
    assert.equal(findElements(panel.render(), el => panel.tooltipText(el) === '2026-12-02 23:59:00 UTC+8').length, 1);
    activate(labels[0], 'onHoverOut');
  }
  activate(byId(panel.render(), rowId(snapshot.events[0])));
  const dialog = byId(panel.render(), 'watcher-dialog');
  panel.bindMeasurement(dialog, [16, 10, 345, 570]);
  const label = byId(dialog, 'watcher-detail-time');
  const detailTime = byId(panel.renderChild(panel.renderChild(label) as Element), 'watcher-detail-time');
  assert.equal(renderedText(detailTime), '6m');
  panel.bindMeasurement(detailTime, [45, 50, 55, 24]);
  activate(detailTime, 'onHoverIn');
  assert.equal(findElements(byId(panel.render(), 'watcher-dialog'),
    el => panel.tooltipText(el) === '2026-12-02 23:59:00 UTC+8').length, 1);
});

test('the refresh header uses natural English and Traditional Chinese relative wording', async (t) => {
  // A timestamp shown in the right locale can still use the absolute-time header incorrectly.
  const snapshot = { events: [], catalog: [], incomplete: false };
  for (const [locale, ago, now] of [
    ['en', 'Refreshed 2m ago', 'Refreshed just now'],
    ['zh-Hant', '2 分前更新', '剛剛更新'],
  ] as const) {
    const panel = await mountPanel(t, { snapshot }, locale);
    activate(byId(panel.render(), 'watcher-health'));
    const header = () => {
      const element = byId(panel.render(), 'watcher-refreshed-at');
      if (typeof element.type !== 'function') return renderedText(element);
      return renderedText(panel.renderChild(element) as Element);
    };
    assert.equal(header(), ago);
    panel.updateRefreshTime(Date.parse('2026-12-02T16:05:00Z'));
    assert.equal(header(), now);
  }
});

test('journal and legacy history each remain readable when the other source disappears', async (t) => {
  // An unreadable legacy source should still surface journal rows, and a bad fixture root must not fall back.
  const { read, fixtures, connect, root } = await loadFixture(t);
  for (const [name, count] of [['alerts.log', 133], ['service-notices.jsonl', 331]] as const) {
    const file = join(fixtures, name);
    await rename(file, file + '.disabled');
    try {
      const partial = await read();
      assert.equal(partial.events.length, count);
      assert.equal(partial.incomplete, name === 'alerts.log');
    } finally {
      await rename(file + '.disabled', file);
    }
  }
  await assert.rejects(connect(root));
});


test('health strip displays source, degraded truth, outage and failed refresh while activity remains usable', async t => {
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  const finished = '2026-12-02T16:04:00Z';
  panel.updateSnapshot({ ...fixture.snapshot, health: { state: 'complete', finished, result: 'error',
    gap: { from: '2026-12-02T15:00:00Z', to: '2026-12-02T15:19:00Z', minutes: 19 } } });
  activate(byId(panel.render(), 'watcher-health'));
  let view = panel.render();
  assert.match(renderedText(byId(view, 'watcher-health-details')), /healthDegraded.*healthFinished.*healthUnknownSuccess.*healthSource.*healthGap/s);
  byId(view, 'watcher-health-time');
  byId(view, rowId(fixture.snapshot.events[0]));
  panel.setQueryError(true);
  assert.match(renderedText(byId(panel.render(), 'watcher-health-details')), /healthRefreshFailed/);
  for (const state of ['missing', 'unreadable'] as const) {
    panel.updateSnapshot({ ...fixture.snapshot, health: { state } });
    view = panel.render();
    assert.match(renderedText(byId(view, 'watcher-health-details')), new RegExp(state === 'missing' ? 'healthMissing' : 'healthUnreadable'));
    byId(view, rowId(fixture.snapshot.events[0]));
  }
});

test('only matched stopped snapshots show a localized or wrapping literal reason', async t => {
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  const row = fixture.snapshot.events.find(event => event.currentWatch && event.watchId)!;
  const set = (status: 'active' | 'stopped', reason?: string) => panel.updateSnapshot({ ...fixture.snapshot,
    events: fixture.snapshot.events.map(event => event.id === row.id ? { ...event, currentWatch: { ...event.currentWatch!, status, stop_reason: reason } } : event) });
  set('stopped', 'expired');
  activate(byId(panel.render(), rowId(row)));
  assert.match(renderedText(byId(panel.render(), 'watcher-stop-reason')), /reasonExpired/);
  set('stopped', '<plain>\nlong reason');
  let reason = byId(panel.render(), 'watcher-stop-reason');
  assert.match(renderedText(reason), /<plain>\nlong reason/);
  const literal = findElements(reason, el => el.props.selectable === true)[0];
  assert.equal(literal.props.numberOfLines, undefined);
  set('stopped');
  assert.match(renderedText(byId(panel.render(), 'watcher-stop-reason')), /unknown/);
  set('active', 'expired');
  reason = panel.render() as Element;
  assert.equal(findElements(reason, el => el.props.testID === 'watcher-stop-reason').length, 0);
});

test('seven synthetic picture scenarios contain the intended health and stopped-watch data', async t => {
  const root = await mkdtemp(join(tmpdir(), 'watcher-pictures-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { readHealth } = await import('../server/reader.ts');
  for (const scenario of ['fresh', 'stale', 'degraded', 'missing', 'unreadable', 'reason', 'unknown']) {
    const folder = join(root, scenario);
    execFileSync(process.execPath, [fileURLToPath(new URL('../preview/fixtures.mjs', import.meta.url)), folder], {
      env: { ...process.env, PREVIEW_SCENARIO: 'journal', PREVIEW_AGENT_IDS: '', PREVIEW_HEALTH_SCENARIO: scenario },
    });
    const health = await readHealth(folder);
    assert.equal(health.state, scenario === 'missing' ? 'missing' : scenario === 'unreadable' ? 'unreadable' : 'complete');
    assert.equal(health.gap?.minutes, 19);
    if (scenario === 'degraded') assert.equal(health.result, 'error');
    if (scenario === 'stale') assert.ok(Date.now() - Date.parse(health.finished!) > 8 * 60_000);
    const watch = JSON.parse(await readFile(join(folder, 'watches', 'w-00001a.json'), 'utf8'));
    assert.equal(watch.status, 'stopped');
    assert.equal(watch.stop_reason, scenario === 'unknown' ? undefined : 'expired');
  }
});


test('a STOP without a matching snapshot shows unknown and journal notices do not invent a reason', async t => {
  const fixture = await loadFixture(t);
  const stopped = fixture.snapshot.events.find(event => event.action === 'STOP' && event.watchId)!;
  const journal = fixture.snapshot.events.find(event => event.action === 'JOURNAL')!;
  assert.ok(stopped && journal);
  const panel = await mountPanel(t, { snapshot: { ...fixture.snapshot, events: fixture.snapshot.events.map(event =>
    event.id === stopped.id ? { ...event, currentWatch: undefined } : event) } });
  activate(byId(panel.render(), rowId(stopped)));
  assert.match(renderedText(byId(panel.render(), 'watcher-stop-reason')), /unknown/);
  const journalPanel = await mountPanel(t, fixture);
  activate(byId(journalPanel.render(), rowId(journal)));
  assert.equal(findElements(journalPanel.render(), el => el.props.testID === 'watcher-stop-reason').length, 0);
});

test('a journal notice detail shows only what the notice carries', async t => {
  const fixture = await loadFixture(t);
  const journal = fixture.snapshot.events.find(event => event.action === 'JOURNAL' && event.recipient)!;
  assert.ok(journal);
  const panel = await mountPanel(t, fixture);
  activate(byId(panel.render(), rowId(journal)));
  const text = renderedText(byId(panel.render(), 'watcher-detail-fields'));
  for (const absent of ['registrar', 'agent ', 'watchHost', 'watchId', 'unknown']) assert.doesNotMatch(text, new RegExp(absent, 'u'));
  assert.match(text, /source journalSource/u);
  assert.match(text, new RegExp('type ' + journal.condition, 'u'));
  assert.match(text, new RegExp('recipientId ' + journal.recipient!.id, 'u'));
});

test('health age keeps parentheses tight in both locales and exposes the exact time on hover', async t => {
  // Separate siblings in the flex row add gap inside the parentheses.
  const snapshot = { events: [], catalog: [], incomplete: false,
    health: { state: 'complete' as const, finished: '2026-12-02T16:03:00Z', result: 'ok' } };
  for (const [locale, expected] of [['en', '(2 min)'], ['zh-Hant', '(2 分)']] as const) {
    const panel = await mountPanel(t, { snapshot }, locale);
    activate(byId(panel.render(), 'watcher-health'));
    const tree = panel.render();
    const age = byId(tree, 'watcher-health-time');
    const rendered = byId(panel.renderChild(panel.renderChild(age) as Element), 'watcher-health-time');
    assert.equal(renderedText(rendered), expected);
    panel.bindSurface(tree);
    panel.bindMeasurement(rendered, [275, 106, 55, 24]);
    activate(rendered, 'onHoverIn');
    assert.equal(findElements(panel.render(), el => panel.tooltipText(el) === '2026-12-03 00:03:00 UTC+8').length, 1);
    activate(rendered, 'onHoverOut');
  }
});

test('health strip names heartbeat at the exact stale boundary and only shows a recorded outage', async t => {
  // Eight minutes is still recent; treating it as overdue misstates watcher liveness.
  const snapshot = { events: [], catalog: [], incomplete: false,
    health: { state: 'complete' as const, finished: '2026-12-02T15:57:00Z', result: 'ok' } };
  const panel = await mountPanel(t, { snapshot }, 'en');
  activate(byId(panel.render(), 'watcher-health'));
  let view = panel.render();
  assert.match(renderedText(byId(view, 'watcher-health-details')), /Recent.*heartbeat\.json/s);
  assert.equal(findElements(view, el => el.props.testID === 'watcher-health-gap').length, 0);
  panel.updateSnapshot({ ...snapshot, health: { ...snapshot.health, finished: '2026-12-02T15:56:59.999Z' } });
  view = panel.render();
  assert.match(renderedText(byId(view, 'watcher-health-details')), /Overdue.*heartbeat\.json/s);
});


test('AC-1: two available views preserve the heading and Activity', async (t) => {
  // The delivered views must not hide Activity.
  const fixture = await loadFixture(t);
  for (const [locale, expected] of [['en', 'Watcher'], ['zh-Hant', '值班']] as const) {
    const panel = await mountPanel(t, fixture, locale);
    const tree = panel.render();
    assert.equal(findElements(tree, el => el.props.testID === 'watcher-views').length, 1);
    assert.deepEqual(findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-')).map(el => el.props.testID), ['watcher-tab-cards', 'watcher-tab-activity', 'watcher-tab-schedules', 'watcher-tab-council']);
    assert.equal(findElements(tree, el => el.props.testID === 'watcher-purpose').length, 0);
    assert.ok(findElements(tree, el => el.props.accessibilityRole === 'header').some(el => renderedText(el) === expected));
    byId(tree, 'watcher-health');
    byId(tree, 'watcher-by-time');
    byId(tree, 'watcher-by-agent');
    byId(tree, 'watcher-list');
  }
});

test('the only workspace panel is the watcher, with its bilingual title', async () => {
  // A separate or hard-coded registration title would diverge from the panel heading.
  const filename = fileURLToPath(new URL('../index.client.tsx', import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = {} as { default: (client: object) => () => void };
  compileFunction(outputText, ['exports', 'require'], { filename })(module, (name: string) => {
    if (name === './client/messages') return messages;
    if (name === './client/panel') return { WatcherPanel: () => null };
    throw new Error(`Unexpected import ${name}`);
  });
  const titles = new Map<string, Parameters<PluginTranslationRuntime['resolve']>[0]>();
  let removed = 0;
  const stop = module.default({
    addWorkspacePanel: (registration: { id: string; title: Parameters<PluginTranslationRuntime['resolve']>[0] }) => {
      titles.set(registration.id, registration.title); return () => { removed++; };
    },
    paseo: { workspaces: { list: async () => ({ entries: [], pageInfo: { hasMore: false } }), subscribe: () => () => {} } },
  });
  assert.deepEqual([...titles.keys()], ['activity']);
  for (const [locale, watcher] of [['en', 'Watcher'], ['zh-Hant', '值班']] as const) {
    const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
    assert.equal(runtime.resolve(titles.get('activity')!), watcher);
    runtime.dispose();
  }
  stop();
  assert.equal(removed, 1);
});


test('component with available views retains choices across a tab round trip', async (t) => {
  // Resetting any choice or collapsed group on navigation changes the user's working context.
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture, 'en', true);
  let tree = panel.render();
  assert.deepEqual(findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-')).map(renderedText),
    ['Cards', 'Overview', 'Activity', 'Schedules', 'Council', 'Metrics']);
  activate(byId(tree, 'watcher-by-agent'));
  tree = panel.render();
  const getFilter = (node: unknown, id: string) => findElements(node, el => el.props.id === id && typeof el.props.choose === 'function')[0];
  const options = getFilter(tree, 'agent').props.options as [string, string][];
  const event = fixture.snapshot.events.find(item => item.subject && events.eventType(item) === 'idle');
  assert.ok(event);
  const option = options.find(([key]) => key === events.identityKey(event.subject));
  assert.ok(option);
  (getFilter(tree, 'agent').props.choose as (value: string) => void)(option[0]);
  tree = panel.render();
  (getFilter(tree, 'type').props.choose as (value: string) => void)('idle');
  tree = panel.render();
  (byId(tree, 'watcher-search').props.onChangeText as (text: string) => void)(option[1]);
  tree = panel.render();
  const groups = findElements(tree, el => el.props.testID === 'watcher-group');
  assert.ok(groups.length, 'Expected a group with both filters and search applied');
  activate(groups[0]);
  tree = panel.render();
  const state = (node: unknown) => ({
    mode: byId(node, 'watcher-by-agent').props['aria-selected'],
    search: byId(node, 'watcher-search').props.value,
    type: getFilter(node, 'type').props.value,
    agent: getFilter(node, 'agent').props.value,
    groups: findElements(node, el => el.props.testID === 'watcher-group').map(el => [renderedText(el), el.props['aria-expanded']]),
  });
  const before = state(tree);
  assert.equal(before.groups[0][1], false);
  for (const tab of ['overview', 'schedules', 'metrics', 'activity']) {
    activate(byId(tree, 'watcher-tab-' + tab));
    tree = panel.render();
  }
  assert.deepEqual(state(tree), before);
});


test('switching from Council to Activity closes the scope dropdown', async t => {
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture);
  const dropdown = (id: string) => {
    const [element] = findElements(panel.render(), el => el.props.id === id);
    assert.ok(element);
    return element;
  };
  activate(byId(panel.render(), 'watcher-tab-council'));
  activate(dropdown('council-scope'), 'toggle');
  assert.equal(dropdown('council-scope').props.expanded, true);

  activate(byId(panel.render(), 'watcher-tab-activity'));
  assert.equal(dropdown('scope').props.expanded, false);
});

test('enabling one future view reveals only that tab and preserves Activity search', async t => {
  // A single delivered view must not expose other empty views or reset the user's search.
  const fixture = await loadFixture(t);
  for (const enabled of ['overview', 'schedules', 'metrics']) {
    const panel = await mountPanel(t, fixture, 'en', enabled);
    let tree = panel.render();
    const tabs = findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-'));
    assert.deepEqual(tabs.map(el => el.props.testID),
      ['cards', 'overview', 'activity', 'schedules', 'metrics'].filter(key => key === enabled || key === 'cards' || key === 'activity' || key === 'schedules').map(key => 'watcher-tab-' + key).flatMap(id => id === 'watcher-tab-schedules' ? [id, 'watcher-tab-council'] : [id]));
    assert.equal(byId(tree, 'watcher-tab-activity').props['aria-selected'], true);
    (byId(tree, 'watcher-search').props.onChangeText as (value: string) => void)('retained search');
    tree = panel.render();
    activate(byId(tree, 'watcher-tab-' + enabled));
    tree = panel.render();
    assert.equal(byId(tree, 'watcher-tab-' + enabled).props['aria-selected'], true);
    activate(byId(tree, 'watcher-tab-activity'));
    assert.equal(byId(panel.render(), 'watcher-search').props.value, 'retained search');
  }
});

test('views regression: heading reads 值班 in Traditional Chinese and Watcher in English', async t => {
  const fixture = await loadFixture(t);
  const zh = await mountPanel(t, fixture, 'zh-Hant');
  assert.equal(findElements(zh.render(), el => el.props.accessibilityRole === 'header' && renderedText(el) === '值班').length, 1);
  const en = await mountPanel(t, fixture, 'en');
  assert.equal(findElements(en.render(), el => el.props.accessibilityRole === 'header' && renderedText(el) === 'Watcher').length, 1);
});

test('AC-1: Activity and Schedules tabs appear without reserved tabs', async t => {
  const fixture = await loadFixture(t);
  const tree = (await mountPanel(t, fixture, 'en')).render();
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-views').length, 1);
  byId(tree, 'watcher-tab-activity');
  byId(tree, 'watcher-tab-schedules');
  for (const key of ['overview', 'metrics']) {
    assert.equal(findElements(tree, el => el.props.testID === 'watcher-tab-' + key).length, 0, key);
  }
  byId(tree, 'watcher-by-time');
  byId(tree, 'watcher-filter-area');
});

test('views regression: Traditional Chinese health heading reads 巡檢狀態 and English keeps Watcher checks', async () => {
  const keys = ['healthRecent', 'healthOverdue', 'healthDegraded', 'healthMissing', 'healthUnreadable'] as const;
  for (const locale of ['zh-Hant', 'zh-TW'] as const) {
    const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
    try {
      for (const key of keys) assert.ok(runtime.t(messages.messages, key).startsWith('巡檢狀態｜'), `${locale} ${key}`);
      assert.equal(runtime.t(messages.messages, 'healthLoading'), '正在讀取巡檢狀態…');
    } finally {
      runtime.dispose();
    }
  }
  const en = new PluginTranslationRuntime({ getLocale: () => 'en', subscribe: () => () => {} });
  try {
    for (const key of keys) assert.ok(en.t(messages.messages, key).startsWith('Watcher checks'), key);
  } finally {
    en.dispose();
  }
});

test('views regression: Activity keeps its health strip, grouping, search and list with only Activity delivered', async t => {
  const fixture = await loadFixture(t);
  const panel = await mountPanel(t, fixture, 'en');
  const tree = panel.render();
  byId(tree, 'watcher-health');
  byId(tree, 'watcher-by-time');
  activate(byId(tree, 'watcher-by-agent'));
  byId(panel.render(), 'watcher-agent-group');
  byId(panel.render(), 'watcher-filter-area');
  assert.ok(findElements(panel.render(), el => String(el.props.testID ?? '').startsWith('watcher-row-')).length > 0);
});

test('views regression: enabling a hidden view shows its tab row and keeps Activity search and grouping across a round trip', async t => {
  const fixture = await loadFixture(t);
  for (const enabled of ['overview', 'schedules', 'metrics']) {
    const panel = await mountPanel(t, fixture, 'en', enabled);
    let tree = panel.render();
    const tabs = findElements(tree, el => String(el.props.testID ?? '').startsWith('watcher-tab-')).map(el => el.props.testID);
    assert.deepEqual(tabs, ['cards', 'overview', 'activity', 'schedules', 'metrics']
      .filter(key => key === enabled || key === 'cards' || key === 'activity' || key === 'schedules').map(key => 'watcher-tab-' + key).flatMap(id => id === 'watcher-tab-schedules' ? [id, 'watcher-tab-council'] : [id]));
    (byId(tree, 'watcher-search').props.onChangeText as (value: string) => void)('retained search');
    activate(byId(panel.render(), 'watcher-by-agent'));
    activate(byId(panel.render(), 'watcher-tab-' + enabled));
    tree = panel.render();
    assert.equal(byId(tree, 'watcher-tab-' + enabled).props['aria-selected'], true);
    activate(byId(tree, 'watcher-tab-activity'));
    tree = panel.render();
    assert.equal(byId(tree, 'watcher-search').props.value, 'retained search');
    assert.equal(byId(tree, 'watcher-by-agent').props['aria-selected'], true);
  }
});

test('missing fixed source shows the localized install guide on both views and hides the list', async t => {
  const expectedPath = '~/.local/state/delegated-engineering/watcher';
  const snapshot = recent.output.parse({ source: 'not-found', expectedPath, events: [], catalog: [], incomplete: false });
  for (const [locale, title] of [['en', 'Watcher data not found'], ['zh-Hant', '看守資料找不到']] as const) {
    const panel = await mountPanel(t, { snapshot }, locale, 'schedules');
    const check = () => {
      const tree = panel.render();
      const text = renderedText(byId(tree, 'watcher-not-found'));
      for (const part of [title, expectedPath, 'watcher/README.md', 'Delegated Engineering', '/delegated-engineering/', '看守活動']) assert.ok(text.includes(part), `${locale}: ${part}`);
      assert.deepEqual(findElements(tree, candidate => candidate.props.testID === 'watcher-tooltip-surface'), []);
    };
    check();
    activate(byId(panel.render(), 'watcher-tab-schedules'));
    check();
    activate(byId(panel.render(), 'watcher-tab-activity'));
    check();
  }
});

const dayPage = (snapshot: Awaited<ReturnType<typeof loadFixture>>['snapshot']) => ({
  ...snapshot, total: 5500, generation: 'g', replace: true, seq: 1, timeZone: 'Asia/Singapore',
  days: [{ day: '2026-12-06', count: 55 }, { day: '2026-12-05', count: 812 }, { day: '2026-11-27', count: 630 }],
});

test('committed build → verify → build shows exactly one 退回 on the activity timeline', async t => {
  const { root, fixtures } = await loadFixture(t);
  const projectRootPath = join(root, 'demo-project');
  await seedWorkflowDemo(projectRootPath);
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({ handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn) } as unknown as PluginServerContext);
  process.env.WATCHER_PREVIEW_FIXTURES = fixtures;
  const page = activityPage.output.parse(await handlers.get(activityPage)!({
    kind: 'newest', day: demoDay, scope: { choice: 'workspace', workspaceId: 'preview', archived: true, self: [] },
  }, { paseo: {
    workspaces: { list: async () => ({ entries: [{ id: 'preview', projectRootPath }] }) },
    agents: { list: async () => ({ entries: [], pageInfo: {} }) },
  } }));
  const panel = await mountPanel(t, { snapshot: page }, 'zh-Hant');
  await panel.loadPage();
  const tree = panel.render();
  const cards = page.events.filter(event => event.cardEvent);
  assert.equal(cards.length, 3);
  const rows = cards.map(event => renderedText(byId(tree, 'watcher-row-' + event.id)));
  assert.equal(rows.filter(row => row.includes('退回')).length, 1);
  assert.match(rows[0], /退回.*verify → build/);
  assert.match(rows[1], /dev.*build → verify/);
});

test('AC-6: the header is three rows and the old refresh row, count line and check block are gone', async t => {
  // Blocks: a leftover standalone refresh row or always-visible check block, or controls landing in the wrong row.
  const { snapshot } = await loadFixture(t);
  const health = { state: 'complete' as const, finished: '2026-12-02T16:04:00Z', result: 'ok' };
  const panel = await mountPanel(t, { snapshot: { ...dayPage(snapshot), health } }, 'zh-Hant');
  await panel.loadPage();
  const tree = panel.render();
  const within = (owner: string, child: string) => findElements(byId(tree, owner), el => el.props.testID === child).length === 1;
  assert.ok(within('watcher-title-row', 'watcher-health') && within('watcher-title-row', 'watcher-refresh'));
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-refreshed-at').length, 0);
  assert.ok(within('watcher-navigation-row', 'watcher-views') && within('watcher-navigation-row', 'watcher-grouping'));
  assert.ok(within('watcher-filter-area', 'watcher-search') && within('watcher-filter-area', 'watcher-filter-row'));
  const filters = findElements(byId(tree, 'watcher-filter-row'), el => typeof el.props.id === 'string').map(el => el.props.id);
  assert.deepEqual(filters, ['type', 'agent', 'date']);
  for (const gone of ['watcher-loaded-count', 'watcher-health-details']) {
    assert.equal(findElements(tree, el => el.props.testID === gone).length, 0, gone);
  }
  assert.equal(visibleText(byId(tree, 'watcher-health')), '');
});

test('AC-8: the status capsule opens and closes the check details and the details never call an abnormal check successful', async t => {
  // Blocks: details that stay open after a second press, or a degraded or unreadable check shown as the last success.
  const { snapshot } = await loadFixture(t);
  const finished = '2026-12-02T16:04:00Z';
  const panel = await mountPanel(t, { snapshot: { ...dayPage(snapshot), health: { state: 'complete', finished, result: 'error' } } }, 'en');
  await panel.loadPage();
  activate(byId(panel.render(), 'watcher-health'));
  const opened = byId(panel.render(), 'watcher-health-details');
  assert.match(renderedText(opened), /healthDegraded|Completed with an issue/);
  assert.match(renderedText(opened), /Last completed check/);
  assert.match(renderedText(opened), /Last success unknown/);
  assert.doesNotMatch(renderedText(opened), /Last successful check/);
  assert.equal(renderedText(byId(panel.render(), 'watcher-health-state')), 'Degraded');
  activate(byId(panel.render(), 'watcher-health'));
  assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length, 0);
});

test('AC-1: the resting status is a dot and one word; hover shows the refresh time and check details and leaving closes them', async t => {
  // Blocks: a refresh time left inline at rest, details that need a press, or hover details that stay after the pointer leaves.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot: { ...dayPage(snapshot), health: { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' } } }, 'en');
  await panel.loadPage();
  const has = (id: string) => findElements(panel.render(), el => el.props.testID === id).length === 1;
  assert.equal(visibleText(byId(panel.render(), 'watcher-health')), '');
  assert.ok(!has('watcher-refreshed-at') && !has('watcher-health-details'));
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(has('watcher-health-details') && has('watcher-refreshed-at'));
  assert.equal(byId(panel.render(), 'watcher-health').props['aria-expanded'], true);
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  assert.ok(!has('watcher-health-details') && !has('watcher-refreshed-at'));
});

test('AC-1: a press holds hover-opened details until the status is pressed again, and Escape closes them even while hovered', async t => {
  // Blocks: a press during hover that toggles the details shut, or an Escape that the still-present pointer reopens.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot: { ...dayPage(snapshot), health: { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' } } }, 'en');
  await panel.loadPage();
  const open = () => findElements(panel.render(), el => el.props.testID === 'watcher-health-details').length === 1;
  const escape = () => (byId(panel.render(), 'watcher-title-row').props.onKeyDown as (event: { key: string }) => void)({ key: 'Escape' });
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  activate(byId(panel.render(), 'watcher-health'));
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  assert.ok(open(), 'pressed details stay after the pointer leaves');
  activate(byId(panel.render(), 'watcher-health'));
  assert.ok(!open());
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(open());
  escape();
  assert.ok(!open(), 'Escape closes hover details');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerEnter');
  assert.ok(open(), 'a new hover opens them again');
  activate(byId(panel.render(), 'watcher-health-box'), 'onPointerLeave');
  activate(byId(panel.render(), 'watcher-health'));
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  assert.ok(!open(), 'changing view closes pressed details');
});

const chipStates = [
  ['recent', { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'ok' }, 'Normal', '正常'],
  ['overdue', { state: 'complete', finished: '2026-12-02T15:50:00Z', result: 'ok' }, 'Overdue', '逾時'],
  ['degraded', { state: 'complete', finished: '2026-12-02T16:04:00Z', result: 'error' }, 'Degraded', '異常'],
  ['missing', { state: 'missing' }, 'Missing', '缺資料'],
  ['unreadable', { state: 'unreadable' }, 'Unreadable', '讀取失敗'],
  ['loading', undefined, 'Loading', '讀取中'],
] as const;

async function chipFor(t: TestContext, health: (typeof chipStates)[number][1], locale: 'en' | 'zh-Hant') {
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot: { ...dayPage(snapshot), health } }, locale);
  await panel.loadPage();
  return panel;
}

test('status chip: Normal face is one success-colored dot in the outline and no visible word, in both locales', async t => {
  // Blocks: a Normal word painted or exposed again, a dot in the wrong color, or the outline dropped.
  for (const [locale, index] of [['en', 2], ['zh-Hant', 3]] as const) {
    const panel = await chipFor(t, chipStates[0][1], locale);
    const chip = byId(panel.render(), 'watcher-health');
    assert.equal(visibleText(chip), '');
    assert.ok(renderedText(byId(chip, 'watcher-health-reserve')).includes(chipStates[0][index]), 'width reserved by the localized word');
    const face = byId(chip, 'watcher-health-face');
    assert.equal((byId(face, 'watcher-health-dot').props.style as { backgroundColor: string }).backgroundColor, '#2a9d4b');
    assert.equal((face.props.style as { borderColor: string }).borderColor, '#333333');
    assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-health-details' || el.props.testID === 'watcher-refreshed-at').length, 0);
  }
});

test('status chip: other state faces keep their localized word, dot style and layout, in both locales', async t => {
  // Blocks: a word removed from an abnormal state, a face shrunk like Normal's, or one state mapped to Normal.
  for (const [locale, index] of [['en', 2], ['zh-Hant', 3]] as const) {
    for (const [state, health, ...words] of chipStates.slice(1)) {
      const chip = byId((await chipFor(t, health, locale)).render(), 'watcher-health');
      assert.equal(visibleText(chip), words[index - 2], state);
      const dot = byId(chip, 'watcher-health-dot').props.style as { backgroundColor: string };
      assert.equal(dot.backgroundColor, state === 'loading' ? '#888888' : '#d98a00', state);
      assert.equal(findElements(chip, el => ['watcher-health-reserve', 'watcher-health-face'].includes(String(el.props.testID))).length, 0, state);
    }
  }
});

test('status chip: existing disclosure opens by hover and press from Normal and an abnormal state', async t => {
  // Blocks: the compact Normal face losing an opener, the refresh time or the check description.
  for (const [, health] of [chipStates[0], chipStates[2]]) {
    const panel = await chipFor(t, health, 'en');
    const view = () => panel.render();
    const open = () => findElements(view(), el => el.props.testID === 'watcher-health-details').length === 1;
    activate(byId(view(), 'watcher-health-box'), 'onPointerEnter');
    assert.ok(open());
    assert.notEqual(renderedText(byId(view(), 'watcher-refreshed-at')), renderedText(byId(view(), 'watcher-health-description')));
    activate(byId(view(), 'watcher-health-box'), 'onPointerLeave');
    assert.ok(!open());
    activate(byId(view(), 'watcher-health'));
    assert.ok(open() && byId(view(), 'watcher-health').props['aria-expanded'] === true);
    activate(byId(view(), 'watcher-health'));
    assert.ok(!open());
  }
});

test('status chip: accessible state names the button in every state and locale and hides the layout-only word', async t => {
  // Blocks: a Normal button left unnamed, or the reserved-width word exposed to assistive technology.
  for (const [locale, index] of [['en', 2], ['zh-Hant', 3]] as const) {
    for (const [state, health, ...words] of chipStates) {
      const chip = byId((await chipFor(t, health, locale)).render(), 'watcher-health');
      assert.equal(chip.props.accessibilityLabel, words[index - 2], state);
      const exposedWords = findElements(chip, el => typeof el.props.children === 'string' && !el.props['aria-hidden']
        && findElements(chip, parent => parent.props['aria-hidden'] === true && findElements(parent, e => e === el).length > 0).length === 0);
      assert.equal(exposedWords.length, state === 'recent' ? 0 : 1, state);
    }
  }
});

test('status chip: retained target keeps the 44-unit press area and the pre-change face width contributors for Normal', async t => {
  // Blocks: a Normal press or hover area that collapses to the 22-unit dot, or a reserved row that no longer matches today's face.
  for (const [locale, index] of [['en', 2], ['zh-Hant', 3]] as const) {
    const normal = byId((await chipFor(t, chipStates[0][1], locale)).render(), 'watcher-health');
    const degraded = byId((await chipFor(t, chipStates[2][1], locale)).render(), 'watcher-health');
    assert.equal((normal.props.style as { minHeight: number }).minHeight, 44);
    assert.deepEqual(normal.props.style, degraded.props.style);
    const { opacity, ...reserve } = byId(normal, 'watcher-health-reserve').props.style as Record<string, unknown>;
    const { opacity: shown, ...today } = (findElements(degraded, el => Boolean(el.props.style) && (el.props.style as { borderRadius?: number }).borderRadius === 24)[0].props.style) as Record<string, unknown>;
    assert.equal(opacity, 0);
    assert.equal(shown, 1);
    assert.deepEqual(reserve, today);
    assert.equal(renderedText(byId(normal, 'watcher-health-reserve')), chipStates[0][index]);
    const face = byId(normal, 'watcher-health-face').props.style as { position: string; right: number; height: number };
    assert.deepEqual([face.position, face.right, face.height], ['absolute', 0, 22]);
  }
});

test('AC-1/2: the date filter lists all dates first then the days newest first with counts, and a chosen day names itself and its totals', async t => {
  // Blocks: a day list missing the all-dates entry, a count dropped from an option, or a search placeholder and hint that keep the all-dates totals.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot: dayPage(snapshot) }, 'zh-Hant');
  await panel.loadPage();
  const dateFilter = () => findElements(panel.render(), el => el.props.id === 'date')[0];
  const search = () => byId(panel.render(), 'watcher-search');
  assert.deepEqual(dateFilter().props.options, [['', '全部日期'], ['2026-12-06', '2026/12/06', '55 筆'],
    ['2026-12-05', '2026/12/05', '812 筆'], ['2026-11-27', '2026/11/27', '630 筆']]);
  assert.equal(dateFilter().props.label, '日期');
  assert.match(String(search().props.placeholder), /^搜尋 \d+ \/ 5,500 筆$/);
  assert.match(String(search().props.accessibilityHint), /共 5500 筆（全部日期）/);
  (dateFilter().props.choose as (day: string) => void)('2026-12-05');
  assert.equal(dateFilter().props.label, '日期：12/05');
  assert.equal(dateFilter().props.value, '2026-12-05');
  assert.equal(findElements(panel.render(), el => el.props.testID === 'watcher-empty' || el.props.testID === 'watcher-list').length > 0, true);
});

const scopeRequestOf = (choice: 'workspace' | 'all', archived = false) => ({ choice, archived, workspaceId: 'preview', self: ['local', 'preview', 'Preview'] });
const scopeAgents = ['scope-a1', 'scope-a1-old', 'scope-b'].map(id => ({ id, host: 'local' }));
const scopeFound = new Map<string, scope.Lookup>([
  ['preview/scope-a1', { state: 'found', workspaceId: 'preview', archived: false }],
  ['preview/scope-a1-old', { state: 'found', workspaceId: 'preview', archived: true }],
  ['preview/scope-b', { state: 'found', workspaceId: 'B', archived: false }],
]);

test('the panel opens on this workspace without archived agents, and the page request follows the lookups', async (t) => {
  // Blocks: opening on every workspace, or asking for events before membership is known (an empty list mistaken for an empty scope).
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot }, undefined, false, { agents: scopeAgents, lookups: { lookups: scopeFound, ready: false } });
  await panel.loadPage();
  assert.deepEqual(panel.reads.map(read => read.scope), [{ pending: true }]);
  const looking = panel.render();
  assert.match(renderedText(byId(looking, 'watcher-scope-looking')), /scopeLookingUp/u);
  assert.equal(findElements(looking, el => el.props.testID === 'watcher-empty').length, 0);

  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  await panel.loadPage();
  assert.deepEqual(panel.reads.at(-1)?.scope, scopeRequestOf('workspace'));
  assert.equal(panel.reads.at(-1)?.kind, 'newest');
  const button = findElements(panel.render(), el => el.props.id === 'scope')[0];
  assert.deepEqual([button.props.label, button.props.value, button.props.expanded], ['scopeWorkspace', 'workspace', false]);
});

test('the 範圍 menu lists the three scopes, keeps its archived checkbox open, and greys the repo when its project is unreadable', async (t) => {
  // Blocks: a menu that closes on the checkbox, shows the repo choice without its reason, or lets a scope change skip the page request.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot }, undefined, false, { agents: scopeAgents, lookups: { lookups: scopeFound, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  panel.scopeLookups.repoReady = false;
  await panel.loadPage();
  panel.settle();
  const dropdown = () => findElements(panel.render(), el => el.props.id === 'scope')[0];

  (dropdown().props.toggle as () => void)();
  const open = dropdown();
  assert.equal(open.props.expanded, true);
  assert.deepEqual((open.props.options as string[][]).map(([key, , , reason]) => [key, Boolean(reason)]), [['workspace', false], ['repo', true], ['all', false]]);
  const menu = panel.renderChild(open);
  assert.match(renderedText(byId(menu, 'watcher-scope-reason')), /scopeRepoUnavailable/u);
  byId(menu, 'watcher-scope-retry');
  assert.equal(byId(open.props.extra, 'watcher-scope-archived').props['aria-checked'], false);

  (open.props.choose as (key: string) => void)('all');
  panel.settle();
  await panel.loadPage();
  assert.deepEqual(panel.reads.at(-1)?.scope, scopeRequestOf('all'));

  (dropdown().props.toggle as () => void)();
  activate(byId(dropdown().props.extra, 'watcher-scope-archived'));
  const ticked = dropdown();
  assert.equal(ticked.props.expanded, true, 'ticking archived leaves the menu open');
  assert.equal(byId(ticked.props.extra, 'watcher-scope-archived').props['aria-checked'], true);
  assert.equal(ticked.props.label, 'all scopeArchivedMark');
  panel.settle();
  await panel.loadPage();
  assert.deepEqual(panel.reads.at(-1)?.scope, scopeRequestOf('all', true));
});

test('a failed lookup is its own state with Retry and 看全部, even when it empties the list', async (t) => {
  // Blocks: reporting "nothing in this scope" when the real cause is that the agents could not be looked up.
  const { snapshot } = await loadFixture(t);
  const failed = new Map(scopeAgents.map((agent): [string, scope.Lookup] => ['preview/' + agent.id, { state: 'failed' }]));
  const panel = await mountPanel(t, { snapshot: { ...snapshot, events: [] } }, undefined, false, { agents: scopeAgents, lookups: { lookups: failed, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  const tree = panel.render();
  assert.match(renderedText(byId(tree, 'watcher-scope-note')), /scopeLookupFailed/u);
  activate(byId(tree, 'watcher-scope-all-note'));
  byId(tree, 'watcher-scope-retry');
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-empty').length, 0);
});

test('schedules are scoped by their target agent without changing the Activity request', async (t) => {
  // Blocks: opening Schedules adding its targets to the page request, which would reload the loaded Activity page.
  const { snapshot } = await loadFixture(t);
  const target = (id: string) => ({ id, name: id, prompt: 'p', target: { type: 'agent' as const, agentId: id }, cadence: { type: 'interval', everyMs: 60000 },
    status: 'active' as const, runs: [], incompleteRuns: false });
  const withSchedules = { ...snapshot, schedules: { state: 'complete' as const, source: 'default' as const, zone: 'UTC', incomplete: false,
    items: [target('sched-here'), target('sched-b'), { ...target('job'), target: { type: 'new-agent' as const } }] } };
  const lookups = new Map(scopeFound).set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-b', { state: 'found', workspaceId: 'B', archived: false });
  const panel = await mountPanel(t, { snapshot: withSchedules }, undefined, 'schedules', { agents: scopeAgents, lookups: { lookups, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  await panel.loadPage();
  const before = JSON.stringify(panel.reads.at(-1)?.scope);
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  const shown = findElements(panel.render(), el => 'scoped' in el.props)[0];
  assert.deepEqual((shown.props.data as { items: { id: string }[] }).items.map(item => item.id), ['sched-here']);
  await panel.loadPage();
  assert.equal(JSON.stringify(panel.reads.at(-1)?.scope), before);
  assert.deepEqual(JSON.parse(before), scopeRequestOf('workspace'));
});

const scheduleTarget = (id: string) => ({ id, name: id, prompt: 'p', target: { type: 'agent' as const, agentId: id }, cadence: { type: 'interval', everyMs: 60000 },
  status: 'active' as const, runs: [], incompleteRuns: false });

test('AC-7: a scope change shows no old rows on the first render after it, only the lookup message', async (t) => {
  // Blocks: the render between a scope change and the effect that clears the page, which holds the old scope's rows beside the lookup message.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot }, undefined, false, { agents: scopeAgents, lookups: { lookups: scopeFound, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  await panel.loadPage();
  assert.ok(findElements(panel.render(), el => String(el.props.testID).startsWith('watcher-row-')).length > 0, 'the scope shows rows before the change');
  const dropdown = findElements(panel.render(), el => el.props.id === 'scope')[0];
  (dropdown.props.choose as (key: string) => void)('all');
  const first = panel.render();
  assert.equal(findElements(first, el => String(el.props.testID).startsWith('watcher-row-')).length, 0, 'no row of the old scope renders');
  assert.equal(findElements(first, el => el.props.testID === 'watcher-history-end').length, 0);
  byId(first, 'watcher-scope-looking');
});

test('AC-7: a selected day with no events in the scope says the filter emptied the list and Clear filters brings the day back', async (t) => {
  // Blocks: the scope-empty message and no Clear filters when the chosen day, not the scope, has no events.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot }, 'en', false, { agents: scopeAgents, lookups: { lookups: scopeFound, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  const dateFilter = () => findElements(panel.render(), el => el.props.id === 'date')[0];
  panel.updateSnapshot({ ...snapshot, events: [], total: 0, generation: 'g', replace: true, seq: 1, hasOlder: false, timeZone: 'Asia/Singapore',
    days: [{ day: '2026-12-06', count: 4 }] } as typeof snapshot);
  (dateFilter().props.choose as (day: string) => void)('2026-12-05');
  panel.settle();
  await panel.loadPage();
  const tree = panel.render();
  assert.doesNotMatch(renderedText(byId(tree, 'watcher-empty')), /No activity in this scope/u, 'the day is not a scope-empty case');
  assert.match(renderedText(byId(tree, 'watcher-empty')), /No matching activity/u);
  assert.equal(findElements(tree, el => el.props.testID === 'watcher-scope-all').length, 0, 'no scope widening for a day-empty list');
  activate(byId(tree, 'watcher-clear-filters'));
  assert.equal(dateFilter().props.value, '', 'Clear filters clears the day');
});

test('AC-4: Schedules resolves its own targets and leaves the spinner when the Activity read fails', async (t) => {
  // Blocks: the lookups waiting on the Activity read's agents, which leaves Schedules loading forever when that read fails.
  const { snapshot } = await loadFixture(t);
  const withSchedules = { ...snapshot, schedules: { state: 'complete' as const, source: 'default' as const, zone: 'UTC', incomplete: false,
    items: [scheduleTarget('sched-here'), scheduleTarget('sched-b')] } };
  const lookups = new Map(scopeFound).set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-b', { state: 'found', workspaceId: 'B', archived: false });
  const panel = await mountPanel(t, { snapshot: withSchedules }, undefined, 'schedules', { agents: scopeAgents, lookups: { lookups, ready: true } });
  panel.failActivityRead(true);
  await assert.rejects(panel.loadPage(), /activity read failed/u);
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  const shown = findElements(panel.render(), el => 'scoped' in el.props)[0];
  assert.equal(shown.props.loading, false);
  assert.deepEqual((shown.props.data as { items: { id: string }[] }).items.map(item => item.id), ['sched-here']);
  panel.failActivityRead(false);
  await panel.loadPage();
  assert.deepEqual(panel.reads.at(-1)?.scope, { pending: true }, 'Activity still asks for its agents before it filters by any');
});

test('sf-1: Schedules shows the lookup-failed note and Retry when a target\'s membership read failed', async (t) => {
  // Blocks: a schedule whose target read failed vanishing from a scope as if it were known to be outside it, with no note and no Retry.
  const { snapshot } = await loadFixture(t);
  const withSchedules = { ...snapshot, schedules: { state: 'complete' as const, source: 'default' as const, zone: 'UTC', incomplete: false,
    items: [scheduleTarget('sched-here'), scheduleTarget('sched-broken')] } };
  const lookups = new Map(scopeFound).set('preview/sched-here', { state: 'found', workspaceId: 'preview', archived: false })
    .set('preview/sched-broken', { state: 'failed' });
  const panel = await mountPanel(t, { snapshot: withSchedules }, undefined, 'schedules', { agents: scopeAgents, lookups: { lookups, ready: true } });
  await panel.loadPage();
  activate(byId(panel.render(), 'watcher-tab-schedules'));
  panel.settle();
  const shown = () => findElements(panel.render(), el => 'scoped' in el.props)[0];
  assert.deepEqual((shown().props.data as { items: { id: string }[] }).items.map(item => item.id), ['sched-here']);
  assert.equal(shown().props.lookupFailed, 1);
  assert.equal(shown().props.retry, panel.scopeLookups.retry);
  activate(findElements(panel.render(), el => el.props.id === 'scope')[0], 'toggle');
  (findElements(panel.render(), el => el.props.id === 'scope')[0].props.choose as (key: string) => void)('all');
  panel.settle();
  assert.equal(shown().props.lookupFailed, 0, 'under All a failed target stays listed, so there is nothing to explain');
});

test('sf-2: choosing another scope empties the 日期 menu and the search count until the new scope\'s days arrive', async (t) => {
  // Blocks: the menu offering dates and counts of the previous scope while the replacement page is still being read.
  const { snapshot } = await loadFixture(t);
  const panel = await mountPanel(t, { snapshot: dayPage(snapshot) }, 'en', false, { agents: scopeAgents, lookups: { lookups: scopeFound, ready: false } });
  await panel.loadPage();
  panel.scopeLookups.ready = true;
  await panel.loadPage();
  panel.settle();
  await panel.loadPage();
  const dateFilter = () => findElements(panel.render(), el => el.props.id === 'date')[0];
  assert.equal((dateFilter().props.options as unknown[]).length, 4, 'the scope\'s days are listed before the change');
  (findElements(panel.render(), el => el.props.id === 'scope')[0].props.choose as (key: string) => void)('all');
  assert.equal((dateFilter().props.options as unknown[]).length, 1, 'the render after the change keeps no old day');
  assert.equal(byId(panel.render(), 'watcher-search').props.accessibilityHint, undefined);
  panel.settle();
  assert.equal((dateFilter().props.options as unknown[]).length, 1, 'with the new request sent and its reply not yet landed, no old day returns');
  await panel.loadPage();
  assert.equal((dateFilter().props.options as unknown[]).length, 4, 'the new scope\'s own days arrive with its reply');
});

test('server code imports no Paseo package a GitHub install leaves out', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = ['index.server.ts', ...(await readdir(join(root, 'server'))).map(name => join('server', name)), ...(await readdir(join(root, 'shared'))).map(name => join('shared', name))];
  for (const file of files.filter(name => /\.tsx?$/u.test(name))) {
    assert.doesNotMatch(await readFile(join(root, file), 'utf8'), /from ['"]@getpaseo\/client['"]/u, file);
  }
});
