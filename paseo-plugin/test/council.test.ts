import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import { z } from 'zod';
import { councilRead } from './fleet-harness.ts';
import { cardEvent, councilCard, type CardEvent } from './timeline.ts';
import { demoDay, seedCouncilDemo, seedGateDemo } from './council-fixture.ts';

async function scratch(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-cards-'));
  t.after(() => rm(folder, { force: true, recursive: true }));
  return folder;
}

const cli = fileURLToPath(new URL('../../bin/timeline.py', import.meta.url));
const day = (root: string, on = demoDay) =>
  JSON.parse(execFileSync('python3', [cli, root, '--day', on, '--json'], { encoding: 'utf8' })) as {
    adopted: boolean;
    unreadable: number;
    events: CardEvent[];
  };

async function councilHistory(t: TestContext) {
  const root = await scratch(t);
  const folder = join(root, 'docs/council');
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, 'README.md'),
    [
      '---',
      'entity-type: demo',
      'id-style: slug',
      'trunk: main',
      'stages:',
      '  states:',
      '    - name: frame',
      '      initial: true',
      '    - name: done',
      '      terminal: true',
      '---',
      '',
    ].join('\n'),
  );
  const git = (args: string[], env?: Record<string, string>) =>
    execFileSync('git', ['-C', root, ...args], { env: { ...process.env, ...env }, stdio: 'pipe', encoding: 'utf8' });
  git(['init', '-b', 'main']);
  const dated = (time: string, ...args: string[]) =>
    git(['-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], {
      GIT_AUTHOR_DATE: time,
      GIT_COMMITTER_DATE: time,
    });
  async function record(slug: string, body: string, time: string) {
    await writeFile(join(folder, slug + '.md'), body);
    git(['add', '.']);
    dated(time, 'commit', '-m', 'Record demo card');
  }
  return { root, record, git, dated };
}

const demoCard = (...fields: string[]) => ['---', ...fields, '---', ''].join('\n');

for (const [name, read] of [
  [
    'timeline.py --council',
    async (root: string) => {
      const council = await councilRead(root);
      return [{ events: council.cards[0]?.steps ?? [] }, council] as const;
    },
  ],
  [
    'Python CLI',
    async (root: string) => {
      const cliRead = (...args: string[]) =>
        JSON.parse(execFileSync('python3', [cli, root, ...args, '--json'], { encoding: 'utf8' }));
      return [
        z.object({ events: z.array(cardEvent) }).parse(cliRead('--day', demoDay)),
        z.object({ cards: z.array(councilCard) }).parse(cliRead('--council')),
      ] as const;
    },
  ],
] as const) {
  test(`${name} attributes merged council changes to the original branch commit`, async t => {
    const { root, record, git, dated } = await councilHistory(t);
    const at = (minute: string) => `${demoDay}T09:${minute}:00+08:00`;
    await record('q1', demoCard('status: frame'), at('00'));
    const opened = git(['rev-parse', 'HEAD']).trim();
    git(['switch', '-c', 'rule-q1']);
    await record('q1', demoCard('status: done', 'verdict: ruled', 'choice: B'), at('10'));
    const ruled = git(['rev-parse', 'HEAD']).trim();
    git(['switch', 'main']);
    await writeFile(join(root, 'unrelated.txt'), 'Synthetic main change\n');
    git(['add', 'unrelated.txt']);
    dated(at('15'), 'commit', '-m', 'Record unrelated change');
    dated(at('20'), 'merge', '--no-ff', '-m', 'Merge demo ruling', 'rule-q1');

    const [{ events }, { cards }] = await read(root);
    assert.deepEqual(
      events.map(({ event, ref, time }) => [event, ref, time]),
      [
        ['opened', opened, at('00')],
        ['stage', ruled, at('10')],
        ['council-ruled', ruled, at('10')],
      ],
    );
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].steps, events);
  });
}

test('committed council cards preserve quotes, omit unset fields and strip trailing comments', async t => {
  const { root, record } = await councilHistory(t);
  const now = '2026-02-03T09:00:00+08:00';
  await record(
    'quotes',
    demoCard('title: "A: quoted # title"', "verdict: 'ruled'", 'applied_to: Demo change # trailing comment'),
    now,
  );
  await record('unset', demoCard('title: # comment-only', 'asked_by: null', 'applied_to: ~', 'choice: '), now);
  const { cards } = await councilRead(root);
  const quotes = cards.find(card => card.slug === 'quotes')!;
  const unset = cards.find(card => card.slug === 'unset')!;
  assert.deepEqual([quotes.title, quotes.verdict, quotes.appliedTo], ['A: quoted # title', 'ruled', 'Demo change']);
  assert.deepEqual(
    [unset.title, unset.askedBy, unset.appliedTo, unset.choice],
    [undefined, undefined, undefined, undefined],
  );
});

test('a chosen option comes from the question, not either kind of fence or the ruling', async ctx => {
  const { root, record } = await councilHistory(ctx);
  await record(
    'choice',
    demoCard('status: done', 'verdict: ruled', 'choice: A') +
      [
        '',
        '## Question',
        '',
        '```',
        '- A. Backtick decoy',
        '```',
        '',
        '~~~',
        '- A. Tilde decoy',
        '~~~',
        '',
        '- **A.** Keep the file',
        '- B. Replace it',
        '',
        '## Ruling',
        '',
        '- A. Ruling decoy',
        '',
      ].join('\n'),
    '2026-02-03T09:00:00+08:00',
  );
  const {
    cards: [card],
  } = await councilRead(root);
  assert.deepEqual(card.options, [
    ['A', 'Keep the file'],
    ['B', 'Replace it'],
  ]);
});

test('reader uses the boot entity directory and recorded statuses in inline and split-root commits', async t => {
  const { local, other } = await seedCouncilDemo(await scratch(t));
  const [{ events }, fallback] = [day(local), day(other)];
  assert.equal(
    events.some(event => event.card === 'stale' || event.detail === 'Uncommitted edit'),
    false,
  );
  assert.deepEqual(
    events.filter(e => e.card === 'cache').map(e => [e.event, e.from, e.to, e.verdict]),
    [
      ['opened', undefined, undefined, undefined],
      ['stage', 'frame', 'done', undefined],
      ['council-ruled', undefined, undefined, 'ruled'],
      ['stage', 'done', 'deliberate', undefined],
      ['stage', 'deliberate', 'done', undefined],
      ['council-ruled', undefined, undefined, 'his'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.returned).map(e => [e.from, e.to]),
    [['done', 'deliberate']],
  );
  assert.deepEqual(
    fallback.events.map(e => e.event),
    ['opened', 'stage', 'council-ruled', 'closed'],
  );
  assert.equal(new Set(events.map(e => e.id)).size, events.length);
  for (const e of events) assert.match(e.id, new RegExp(`^${e.workflow}/${e.card}/${e.ref}(?:/\\d+)?$`));
  assert.deepEqual(day(local).events, events);
  assert.deepEqual(day(local, '2026-02-04'), { adopted: true, unreadable: 0, events: [] });
  assert.deepEqual(day(await scratch(t)), { adopted: false, unreadable: 0, events: [] });
});

test('reader gives each added attempt its own or enclosing stage, never status, and distinguishes deletion from archive', async t => {
  const folder = await scratch(t);
  await seedGateDemo(folder);
  const { events } = day(folder);
  assert.deepEqual(
    events.filter(e => e.event === 'asked').map(e => [e.card, e.gate]),
    [
      ['missing', undefined],
      ['record', 'scope'],
      ['record', 'build'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.event === 'answered').map(e => [e.gate, e.decision]),
    [
      [undefined, 'approve'],
      ['scope', 'approve'],
      ['build', 'approve'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.event === 'removed').map(e => e.card),
    ['remove'],
  );
  assert.ok(!Object.hasOwn(events.find(e => e.event === 'asked' && e.card === 'missing')!, 'gate'));
});

test('a removed council keeps its committed detail without becoming a current list row', async t => {
  const { other } = await seedCouncilDemo(await scratch(t));
  await rm(join(other, 'docs/council/_archive/split.md'));
  execFileSync('git', ['-C', other, 'add', '-u']);
  execFileSync('git', ['-C', other, 'commit', '-m', 'Remove demo card'], {
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: '2026-02-04T08:00:00+08:00',
      GIT_COMMITTER_DATE: '2026-02-04T08:00:00+08:00',
    },
  });
  const [removed] = (await councilRead(other)).cards;
  assert.equal(removed.removed, true);
  assert.equal(removed.verdict, 'unavailable');
  assert.equal(removed.options.length, 2);
  assert.deepEqual(
    removed.steps.map(e => e.event),
    ['opened', 'stage', 'council-ruled', 'closed', 'removed'],
  );
});
