import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import { Looks } from '../client/work/looks.ts';
import * as model from '../client/work/model.ts';
import type { Pop } from '../client/work/parts.tsx';
import type { Entry, opened as Opened, turnedTo as TurnedTo, wentOn as WentOn } from '../client/work/stack.tsx';
import * as talking from '../client/work/talking.ts';
import { sayIn } from '../client/work/words.ts';
import { compiled, textReader, paneHooks } from './compiled.ts';
import { agent, at, loneOf, question, workOf } from './work-harness.ts';

const react = { createContext: () => ({}) };

test('a page leads back to the two before it, never to one twice, and to the list he left it from', async () => {
  const keyOf = (pop: Pop) => ('id' in pop ? `${pop.kind} ${pop.id}` : pop.kind);
  const { opened, turnedTo, wentOn } = (await compiled('stack.tsx', { react, './parts.tsx': { keyOf } })) as {
    opened: typeof Opened;
    turnedTo: typeof TurnedTo;
    wentOn: typeof WentOn;
  };
  const work = (id: string): Pop => ({ kind: 'work', id });
  const names = (entries: Entry[]) => entries.map(({ pop }) => keyOf(pop));
  const open = (...pops: Pop[]) => pops.reduce<Entry[]>((entries, pop) => opened(entries, pop, 7), []);
  assert.deepEqual(names(open(work('a'), work('b'), work('c'), work('d'))), ['work b', 'work c', 'work d']);
  assert.deepEqual(names(open(work('a'), work('b'), work('c'), work('a'))), ['work a']);
  assert.equal(open(work('a'), work('b'))[0].kept.y, 7);
  // After an answer the next question stands there; without one the list has nothing more to show.
  const list: Pop = { kind: 'asks' };
  assert.deepEqual(names(wentOn(open(work('a'), list, work('q')), work('r'))), ['work a', 'asks', 'work r']);
  assert.deepEqual(names(wentOn(open(work('a'), list, work('q')), null)), ['work a']);
  assert.deepEqual(
    names(wentOn(open(work('a'), list, work('q')), null, true)),
    ['work a', 'asks'],
    'others wait there',
  );
  // The next one may be the page he came from: he is back on it, as he left it.
  for (const next of [wentOn, turnedTo]) {
    const back: Entry[] = next(open(work('q'), list, work('r')), work('q'));
    assert.deepEqual([names(back), back[0].kept.y], [['work q'], 7]);
  }
});

test('turning past the twentieth answer keeps the fetched range and drops the previous page state', async () => {
  const keyOf = (pop: Pop) => (pop.kind === 'question' ? pop.question.key : pop.kind);
  const { turnedTo } = (await compiled('stack.tsx', { react, './parts.tsx': { keyOf } })) as {
    turnedTo: typeof TurnedTo;
  };
  const among = { find: 'bread' };
  const page = (n: number): Pop => ({ kind: 'question', question: question({ key: String(n), waits: false }), among });
  const current: Entry = { id: 1, pop: page(20), kept: { limit: 70, y: 128, handing: true } };
  const [next] = turnedTo([current], page(21));
  assert.deepEqual(next.kept, { limit: 70 });
  assert.deepEqual(turnedTo([next], page(20))[0].kept, { limit: 70 });
  assert.deepEqual(turnedTo([next], { kind: 'question', question: question() })[0].kept, {});
});

test('what was done since he last looked is told apart for as long as that look lasts, and never at the first', () => {
  const looks = new Looks();
  const see = (...done: string[]) => looks.since('shed', done);
  assert.deepEqual(see('T1'), []);
  looks.begin('shed');
  // Done under his eyes.
  assert.deepEqual(see('T1', 'T2'), ['T2']);
  looks.end('shed');
  assert.deepEqual(see('T1', 'T2', 'T3'), ['T2', 'T3']);
  looks.begin('shed');
  assert.deepEqual(see('T1', 'T2', 'T3'), ['T3']);
  // The same piece in a pop-up over the page is no new look.
  looks.begin('shed');
  looks.end('shed');
  assert.deepEqual(see('T1', 'T2', 'T3', 'T4'), ['T3', 'T4']);
  looks.end('shed');
  looks.begin('shed');
  assert.deepEqual(see('T1', 'T2', 'T3', 'T4'), []);
});

test('Enter sends, but not with Shift, not while an input method composes, and once for one press', async () => {
  const { isSending } = (await compiled('writing.tsx', { react, 'react/jsx-runtime': jsx })) as {
    isSending: (key: object) => boolean;
  };
  assert.equal(isSending({ key: 'Enter' }), true);
  for (const more of [
    { shiftKey: true },
    { isComposing: true },
    // How some browsers tell the Enter that takes a word.
    { keyCode: 229 },
    { repeat: true },
    { key: 'a' },
  ])
    assert.equal(isSending({ key: 'Enter', ...more }), false, JSON.stringify(more));
});

test('what counts down stands at the foot only while less than half of its row is in sight', async () => {
  const { isSeen } = (await compiled('sight.tsx', { react })) as {
    isSeen: (row: { top: number; bottom: number }, room: { top: number; bottom: number }) => boolean;
  };
  const room = { top: 100, bottom: 500 };
  const seen = (top: number) => isSeen({ top, bottom: top + 50 }, room);
  assert.deepEqual([seen(200), seen(76), seen(74), seen(474), seen(476)], [true, true, false, true, false]);
  assert.equal(isSeen({ top: 0, bottom: 0 }, { top: 0, bottom: 0 }), false, 'a row that is not drawn');
});

test('the drawer edge reveals the first hidden row or the new question farther down', async () => {
  const { nextRows } = (await compiled('card.tsx', {})) as typeof import('../client/work/card.tsx');
  const ends = [47, 94, 141, 188, 235];
  assert.deepEqual(nextRows(ends, 0, 141, -1), { remaining: 2, hidden: false, top: 141 });
  assert.deepEqual(nextRows(ends, 0, 141, 4), { remaining: 2, hidden: true, top: 188 });
  assert.deepEqual(nextRows(ends, 94, 141, 4), { remaining: 0, hidden: false, top: 0 });
  assert.deepEqual(nextRows(ends, 94, 141, 1), { remaining: 0, hidden: true, top: 47 });
});

test('the handle pulls in either direction and skips the high rest for a short list', async () => {
  const { restAfter, wholeRows } = (await compiled('card.tsx', {})) as typeof import('../client/work/card.tsx');
  assert.equal(wholeRows([48, 102, 150], 127), 102);
  assert.equal(wholeRows([120], 100), 100);
  assert.equal(restAfter('shut', true, 1), 'open');
  assert.equal(restAfter('open', true, 1), 'full');
  assert.equal(restAfter('full', true, -1), 'open');
  assert.equal(restAfter('open', false, 0), 'shut');
  assert.equal(restAfter('open', false, 1), 'open');
  assert.equal(restAfter('open', true, -1), 'shut');
});

test('up to four files stand open; of more a beginning stands there, and pictures come before other files', async () => {
  const { shownOf } = (await compiled('files-part.tsx', { react, 'react/jsx-runtime': jsx })) as {
    shownOf: (pictures: number[], others: number[], open: boolean) => { pictures: number[]; others: number[] };
  };
  const count = (pictures: number, others: number, open = false) => {
    const shown = shownOf(Array(pictures).fill(0), Array(others).fill(0), open);
    return [shown.pictures.length, shown.others.length];
  };
  assert.deepEqual(
    [count(2, 2), count(2, 2, true)],
    [
      [0, 0],
      [2, 2],
    ],
  );
  assert.deepEqual(
    [count(6, 1), count(0, 7), count(6, 1, true)],
    [
      [4, 0],
      [0, 2],
      [6, 1],
    ],
  );
});

test('the conversation title comes before a registered name or a seat', () => {
  const say = (word: string, args: object = {}) => [word, ...Object.values(args)].join(' ');
  const title = 'Please paint the shed as dark as you can';
  const called = (seat: string | null, names = {}) =>
    model.calledOf({ ...workOf({ people: { [agent]: { name: title, seat } } }), names }, agent, say);
  const work = workOf({ people: { [agent]: { name: null, seat: 'painter' } } });
  assert.equal(model.calledOf(work, agent, say), undefined);
  work.names[agent] = 'The painter';
  assert.equal(model.calledOf(work, agent, say), 'The painter');
  const titled = title;
  assert.deepEqual([called(null), called('painter')], [titled, titled]);
  assert.deepEqual([called(null, { [agent]: 'The painter' }), called('painter', { painter: 'Ari' })], [titled, titled]);
});

test('the talks and their filter name an agent as a question does', async () => {
  const say = (word: string, args: object = {}) => [word, ...Object.values(args)].join(' ');
  const [title, away] = ['Please paint the shed as dark as you can', '3'.repeat(8)];
  const nameIn = async (seat: string | null, name: string | null = title) => {
    const work = workOf({ people: { [agent]: { name, seat } } });
    const { useTalker } = (await compiled('talks.tsx', {
      ...{ react, 'react/jsx-runtime': jsx, './model.ts': model },
      './parts.tsx': { useScreen: () => ({ say, work }) },
    })) as { useTalker: (agents: object) => (id: string) => string };
    const named = useTalker({ [agent]: { name, closed: false }, [away]: { name: title, closed: true } });
    return [named(agent), named(away), named('4')];
  };
  const titled = title;
  assert.deepEqual(await nameIn(null), [titled, titled, 'anAgent']);
  assert.deepEqual(await nameIn('painter'), [titled, titled, 'anAgent']);
  assert.deepEqual(await nameIn('painter', null), ['titled untitled', titled, 'anAgent']);
});

test('in the discussion a talk says in one line what came of it and has the way to go on, unless its agent is gone', async () => {
  const opened: object[] = [];
  const talk = { kind: 'talk', key: 'c', said: 'Why red?', answer: 'It lasts longest.', closed: false };
  const rowOf = async (more: object, rounds: object[], full = true) => {
    const { TalkRow } = (await compiled('talks.tsx', {
      ...{ react, 'react/jsx-runtime': jsx, './talking.ts': talking },
      './parts.tsx': { useScreen: () => ({ say: (word: string) => word, open: (pop: object) => opened.push(pop) }) },
      './following.tsx': { useFollowing: () => ({ of: () => rounds }) },
      './talk-count.tsx': { useTalkBack: () => undefined },
      './taking.tsx': { useTaking: () => ({ of: () => undefined }) },
      '../../shared/away.ts': { talkThing: () => undefined },
      './talk.tsx': { useTalkBits: () => () => [] },
    })) as {
      TalkRow: (props: object) => {
        props: { under: string[]; beside: { props: { act: string; onPress: () => void } } };
      };
    };
    return TalkRow({ full, talk: { ...talk, ...more } }).props;
  };
  const plain = await rowOf({}, []);
  assert.deepEqual(plain.under, ['It lasts longest.']);
  const { icons } = (await compiled('acts.tsx', { 'react/jsx-runtime': jsx })) as { icons: Record<string, string> };
  assert.equal(icons[plain.beside.props.act], 'CornerDownRight');
  plain.beside.props.onPress();
  assert.deepEqual(opened, [{ kind: 'talk', talk, write: true }]);
  assert.deepEqual((await rowOf({}, [{ said: 'And blue?', answer: null, state: 'sent' }])).under, ['newestRound']);
  assert.ok(!(await rowOf({ closed: true }, [])).beside);
  const listed = await rowOf({}, [], false);
  assert.deepEqual([listed.under, !!listed.beside], [[], false]);
});

test('the goal page keeps the way to the map beside previous and next', async () => {
  const outcome = { id: 'shed', title: 'A dry shed', bets: [], pieces: [] };
  const { OutcomeView } = (await compiled('outcome.tsx', {
    'react/jsx-runtime': jsx,
    './parts.tsx': { useScreen: () => ({ work: { outcomes: [outcome] }, say: (key: string) => key }) },
    './model.ts': model,
    './frame.tsx': { besideOf: () => ({ after: 'garden' }) },
    './map.tsx': { SeeMap: 'SeeMap' },
    './pieces.ts': { usePieces: () => ({ open: [], today: [] }) },
  })) as { OutcomeView: (props: object) => { props: { foot: { act: { type: string }; beside: object } } } };
  const { foot } = OutcomeView({ outcome }).props;
  assert.equal(foot.act.type, 'SeeMap');
  assert.deepEqual(foot.beside, { after: 'garden' });
});

test('only web addresses in the question open outside, leaving words and punctuation in place', async () => {
  const opened: string[] = [];
  type Link = { props: { accessibilityRole: string; children: string; onPress: () => void } };
  const { withAddresses } = (await compiled('addresses.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { Text: 'Text' },
    '@getpaseo/plugin/client': { openExternalUrl: (url: string) => opened.push(url) },
  })) as { withAddresses: (text: string) => string | (string | Link)[] };
  const plain =
    'file:///tmp/demo data:text/plain,blue javascript:void(0) ftp://example.invalid //example.invalid http:// https:///x http://[bad';
  assert.equal(withAddresses(plain), plain);
  const first = 'https://example.invalid/paint_(red)?a=1&b=2#swatch';
  const next = 'HTTP://[::1]:8080/';
  const local = 'http://localhost:3000';
  const path = 'https://example.invalid/a/b';
  const text = `見 ${path}的第二段，打開 ${local}看看版面。${path}》${path}…${path}～${path}|${path}** 看「${first}」，還是（${next}）？\nSee (${first}). ${plain}`;
  const parts = withAddresses(text);
  assert.ok(Array.isArray(parts));
  const kept = parts.map(part => {
    if (typeof part === 'string') return part;
    assert.equal(part.props.accessibilityRole, 'link');
    part.props.onPress();
    return part.props.children;
  });
  assert.equal(kept.join(''), text);
  assert.deepEqual(opened, [path, local, path, path, path, path, path, first, next, first]);
});

test('a discussion opened by its piece title leads to the original run', async () => {
  const where = { board: 'shed', piece: 'roof', run: at(1), step: null };
  const { useSaid, TalkRow } = (await compiled('talks.tsx', {
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './parts.tsx': { useScreen: () => ({ work: workOf(), say: (word: string) => word }) },
    './following.tsx': { useFollowing: () => ({ of: () => [], tied: { rows: [] } }) },
    './talk-count.tsx': { useTalkBack: () => undefined },
    './talk.tsx': { useTalkBits: () => () => [] },
    './taking.tsx': { useTaking: () => ({ of: () => undefined }) },
    '../../shared/away.ts': { talkThing: () => undefined },
    './talking.ts': talking,
  })) as {
    useSaid: () => (data: object) => object;
    TalkRow: (props: object) => { props: { title: string; pop: { talk: { where: object } } } };
  };
  const talk = useSaid()({ where, agent, asked: at(2), id: 'work-roof', number: 1, said: 'Ready?', about: 'Old roof' });
  const { props } = TalkRow({ talk });
  assert.equal(props.title, 'Old roof');
  assert.deepEqual(props.pop.talk.where, where);
});

test('prepending a stop keeps the measured question without another layout', async () => {
  const { rowEnds, nextRows } = (await compiled('card.tsx', {})) as typeof import('../client/work/card.tsx');
  const heights = new Map([['question', 48]]);
  assert.deepEqual(rowEnds(['question'], heights), [48]);
  heights.set('permission', 48);
  const ends = rowEnds(['permission', 'question'], heights);
  assert.deepEqual(ends, [48, 96]);
  assert.equal(nextRows(ends, 0, 48, -1).remaining, 1);
  assert.deepEqual(rowEnds(['question'], heights), [48]);
});

test('reverse tab from the sheet itself stays inside it', async () => {
  const { sheetKeys } = (await compiled('popups.tsx', { react, 'react/jsx-runtime': jsx })) as {
    sheetKeys: (e: object, close: () => void) => void;
  };
  let focused = -1;
  let trapped = false;
  const dialog = {
    querySelectorAll: () =>
      [0, 1, -1].map(tabIndex => ({
        tabIndex,
        offsetHeight: 24,
        hasAttribute: () => false,
        focus: () => {
          focused = tabIndex;
        },
      })),
  };
  sheetKeys(
    {
      target: dialog,
      currentTarget: dialog,
      key: 'Tab',
      shiftKey: true,
      preventDefault: () => {
        trapped = true;
      },
    },
    () => assert.fail(),
  );
  assert.deepEqual([trapped, focused], [true, 1]);
});

test('a goal links a piece without steps by root or card and leaves unrelated work alone', () => {
  const ticket = loneOf('T3', 'todo', { root: 'dev/roof', card: 'plan/roof' });
  const work = workOf({ tickets: [ticket] });
  for (const key of ['dev/roof', 'plan/roof']) {
    const found = model.stepsOf(work, key);
    assert.equal(found?.purpose.id, 'T3');
    assert.ok(found?.lone);
  }
  assert.equal(model.stepsOf(work, 'dev/fence'), undefined);
});

test('the all agents filter has a distinct dark and light edge', async () => {
  const colors = { surface0: '#111', border: 'faint' };
  const { Filter } = (await compiled('panel.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    './acts.tsx': { IconButton: 'Button' },
    './view.ts': { namedOf: () => ({ name: 'Painter' }) },
    './parts.tsx': {
      isDark: (v: string) => v === '#111',
      useScreen: () => ({ place: { kind: 'all', back: {} }, colors, say: () => '' }),
    },
  })) as { Filter: (props: object) => { props: { children: { props: { style: { borderColor: string } } }[] } } };
  const edge = () => Filter({}).props.children[1].props.style.borderColor;
  assert.equal(edge(), '#5a605e');
  colors.surface0 = '#fff';
  assert.equal(edge(), '#c2c2c8');
});

test('the open drawer takes a third of the pane and the full drawer fits below notices', async () => {
  const { drawerStyle } = (await compiled('card.tsx', {
    './parts.tsx': { isDark: () => false },
  })) as typeof import('../client/work/card.tsx');
  for (const phone of [true, false]) {
    const screen = { phone, colors: {} } as Parameters<typeof drawerStyle>[0];
    const max = (rest: 'full' | 'open') => drawerStyle(screen, rest, () => {}, 1100, 900, 680).limit;
    assert.deepEqual([max('open'), max('full')], [300, 676]);
  }
});

test('the reason carries only one pair of quotation marks', async () => {
  const { Why } = (await compiled('purpose.tsx', {
    'react/jsx-runtime': jsx,
    './parts.tsx': { Words: 'Words', useScreen: () => ({ say: sayIn(true) }) },
  })) as typeof import('../client/work/purpose.tsx');
  assert.equal(textReader()(Why({ why: { why: '「留住雨水」', said: null, where: null } }))[0], '「留住雨水」');
});
test('one notice translates read issues and leaves skipped lines under More', async () => {
  const { noticeOf, skippedLines } = await import('../client/work/notices.ts');
  const say = sayIn(true);
  const work = workOf({ agents_read: true }, { failed: ['internal'] });
  assert.equal(noticeOf(work, say, true), `讀不到新的紀錄，下面是 ${model.timeOf(work.at)} 的`);
  assert.equal(noticeOf(work, say, false), '讀不到完整的紀錄');
  work.issues = [{ kind: 'lines', name: 'Garden', count: 6 }];
  assert.equal(noticeOf(work, say, false), undefined);
  assert.deepEqual(skippedLines(work, say), ['Garden 有 6 行讀不出來，已略過']);
  work.issues.push({ kind: 'board', name: 'Shed' });
  assert.equal(noticeOf(work, say, false), '有 1 份紀錄讀不到：Shed');
  work.issues.push({ kind: 'register' });
  assert.equal(noticeOf(work, say, false), '有 2 份紀錄讀不到：Shed、工作紀錄');
  work.issues = [];
  work.failed = [];
  work.register = { pieces: [], failed: [], cut: false, events: [], warnings: ['internal'] };
  assert.equal(noticeOf(work, say, false), undefined);
});

test('the way back stands eight pixels below the filter', async () => {
  const { Aside } = (await compiled('popups.tsx', {
    react,
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    './parts.tsx': { useScreen: () => ({ say: sayIn(true), colors: {} }) },
    './waiting-list.tsx': { useRound: () => ({}) },
    './answering.tsx': { useReach: () => null },
  })) as { Aside: (props: object) => { props: { style: { marginTop?: number } } } };
  assert.equal(Aside({ stack: [{ pop: { kind: 'asks' } }] }).props.style.marginTop, 8);
});

test('a late answer receipt cannot close the page opened since the press', async () => {
  const hooks = paneHooks();
  const { useStack } = (await compiled('stack.tsx', {
    react: hooks.react,
    './parts.tsx': { keyOf: (pop: Pop) => pop.kind },
  })) as typeof import('../client/work/stack.tsx');
  const draw = () => {
    hooks.begin();
    return useStack(1, { current: 0 });
  };
  draw().open({ kind: 'asks' });
  const { goOn, open } = draw();
  open({ kind: 'work', id: 'new' });
  goOn(null, false);
  assert.equal(draw().stack.at(-1)?.pop.kind, 'work');
});

test('hovering a timeline time leaves it relative like its neighbours', async () => {
  const hooks = paneHooks();
  const work = workOf();
  const say = sayIn(true);
  const { Moment } = (await compiled('pulse.tsx', {
    react: hooks.react,
    'react/jsx-runtime': jsx,
    'react-native': { Pressable: 'Pressable' },
    './parts.tsx': { Words: 'Words', useScreen: () => ({ work, say }) },
    './model.ts': model,
  })) as { Moment: (props: object) => { props: { onHoverIn?: () => void } } };
  const draw = () => {
    hooks.begin();
    return Moment({ at: at(55) });
  };
  draw().props.onHoverIn?.();
  assert.deepEqual(textReader()(draw()), [model.whenOf(at(55), work.at, say)]);
});

test('a narrow read notice leaves room for the register name beside retry', async () => {
  const work = workOf({}, { issues: [{ kind: 'register' }] });
  const { Notice } = (await compiled('panel.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    './parts.tsx': { Words: 'Words', useScreen: () => ({ work, colors: {}, say: sayIn(true), width: 310 }) },
    './acts.tsx': { IconButton: ({ alone }: { alone: boolean }) => (alone ? 'icon' : 'full') },
    './notices.ts': await import('../client/work/notices.ts'),
  })) as { Notice: (props: object) => unknown };
  assert.deepEqual(textReader()(Notice({})), ['有 1 份紀錄讀不到：工作紀錄', 'icon']);
});
