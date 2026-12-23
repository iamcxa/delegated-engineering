// Generate edit sequences without depending on installed workflows or user pages.
const action = (kind, fields = {}) => ({ workflow: 'trial', stage: 'check', kind, ...fields });
function make(fields = '', header = '') {
  return (
    '---\n' +
    header +
    'stages:\n  states:\n    - name: start\n    - name: check\n' +
    fields +
    '---\n### `start`\n\n### `check`\n'
  );
}

function* mixedFields() {
  for (let mask = 0; mask < 16; mask++)
    for (const quoted of [false, true]) {
      const scalar = quoted ? '"other"' : 'other';
      const fields = [
        '      calls: ' + scalar,
        '      wait: true',
        '      on-result: ["OK=start"]',
        '      with:\n        item: ' + scalar,
      ].filter((_, i) => (mask >> i) & 1);
      const text = make(fields.length ? fields.join('\n') + '\n' : '');
      const call = (fields) => action('call', fields);
      for (const x of [
        { to: 'other' },
        { to: 'new-flow', wait: false, noWith: true },
        { to: 'new-flow', wait: true, on: ['OK=start'], with: { item: 'other' } },
        { none: true },
        { to: 'other', wait: true, with: { item: 'new' } },
        { to: 'other', on: ['OK=next'] },
      ])
        yield sequence(
          text,
          [
            call(x),
            action('io', { from: ['outside: demo'], results: ['OK'], handsBack: 'yes' }),
            call({ none: true }),
          ],
          `mask ${mask} quoted ${quoted}`,
        );
    }
  for (const eol of ['\n', '\r\n'])
    for (const eof of [false, true]) {
      const page = make().trimEnd().replaceAll('\n', eol) + (eof ? eol : '');
      yield sequence(
        page,
        [
          action('back-to', { to: 'start' }),
          action('rounds', { rounds: '2' }),
          action('on-limit', { value: 'ask' }),
          action('tell', { text: 'again' }),
          action('no-loop'),
        ],
        'loop eof ' + eof,
      );
    }
  for (const word of [
    'true',
    'yes',
    'no',
    'on',
    'off',
    'false',
    'null',
    '123',
    'foo bar',
    '01step',
    'normal',
  ])
    yield sequence(
      make(),
      [action('stage', { stage: word }), action('skills', { skills: [{ name: word }] })],
      'name ' + word,
    );
  for (const field of [
    '      title: one\n      # interior\n\n      gate: true\n',
    '      x-extra: strange\n',
    '      title: "true"\n',
    '      title: yes\n',
    '      title: "has spaces"\n',
  ])
    yield sequence(
      make(field),
      [
        action('gate', { on: false }),
        action('describe', { text: 'two' }),
        action('call', { to: 'other', wait: true }),
      ],
      'entry ' + field.trim(),
    );
  for (const name of ['person', 'any', 'outside: demo', 'trial/start'])
    yield sequence(
      make(),
      [
        action('io', { from: [name, name] }),
        action('skills', { skills: [{ name: 'ok' }, { name: 'ok', if: 'yes' }] }),
      ],
      'duplicates',
    );
  for (const text of [null, '']) yield sequence(text, [action('add'), action('add')], 'missing/empty');
}

function* crossedFields() {
  for (let mask = 0; mask < 16; mask++)
    for (let ioMask = 0; ioMask < 16; ioMask++) {
      const fields = [
        '      calls: other',
        '      wait: false',
        '      on-result: ["OK=start"]',
        '      with:\n        item: "old"',
      ].filter((_, i) => (mask >> i) & 1);
      const header = [
        'input-carries: ["old"]',
        'input-from: ["person"]',
        'output-results: ["OLD"]',
        'output-hands-back: "old"',
      ].filter((_, i) => (ioMask >> i) & 1);
      const text = make(
        fields.length ? fields.join('\n') + '\n' : '',
        header.length ? header.join('\n') + '\n' : '',
      );
      yield sequence(
        text,
        [
          action('io', { carries: ['item'], from: ['trial/start'], results: ['OK'], handsBack: 'new' }),
          action('call', { to: 'learn', wait: true, on: ['OK=start'], with: { item: 'new' } }),
          action('io', { results: [], handsBack: 'closed' }),
        ],
        'call/IO masks ' + mask + '/' + ioMask,
      );
    }
}

function sequence(page, actions, label) {
  return { page, actions, label };
}

// Vary the first, middle and terminal stage, with and without existing fields,
// transitions, step instructions, and an end-of-file newline.
function example(n) {
  const name = 'sample-' + n;
  const names = ['start', 'prepare', 'inspect', 'decide', 'done'].filter((_, i) => i !== 1 || n % 2);
  const states = names.map((step, i) => {
    const rows = ['    - name: ' + step];
    if (!i) rows.push('      initial: true');
    if (step === 'done') rows.push('      terminal: true');
    if (n % 3 && step === 'inspect') rows.push('      feedback-to: start', '      rounds: 2');
    if (n % 4 && step === 'prepare') rows.push('      gate: true');
    if (n % 3 === 2) rows.push('      description: "Ready"');
    return rows.join('\n');
  });
  const stage = names[0],
    to = names[1];
  const transition = '  transitions:\n    - from: ' + stage + '\n      to: ' + to;
  const header = [
    '---',
    'entity-type: task',
    ...(n % 2 ? ['input-from: ["person"]'] : []),
    'stages:',
    '  states:',
    ...states,
  ].join('\n');
  const body = '\n---\n# Example\n\n' + names.map((step) => '### `' + step + '`\n\nMeasure.\n').join('\n');
  const original = header + (n % 3 ? '\n' + transition + '\n      label: READY' : '') + body;
  return {
    name,
    names,
    stage,
    to,
    original,
    bare: header + '\n' + transition + body,
    loop: n % 3 ? 'inspect' : to,
  };
}
function* single({ name: w, names: n, stage: s, loop, original }) {
  const data = [
    ['add', {}, {}],
    ['stage', { stage: 'trial-stage', after: s }, { stage: s }],
    ['io', { handsBack: 'Trial' }, { from: ['?'] }],
    ['call', { to: 'plan', wait: true }, { to: 'plan', on: ['X=next'] }],
    ['describe', { text: 'Quoted "試" text' }, { text: 'bad\nline' }],
    ['gate', { on: true }, { stage: 'missing', on: true }],
    ['if', { text: 'when ready' }, { text: ' ' }],
    [
      'skills',
      { skills: [{ name: 'a' }, { name: 'b', if: 'ready' }] },
      { skills: [{ name: 'x' }, { name: 'x' }] },
    ],
    ['branch', { stage: s, to: n[1], text: 'Ready now' }, { to: 'missing', text: 'no path' }],
    ['back-to', { stage: n[1], to: s }, { to: s }],
    ['rounds', { stage: loop, rounds: '7' }, { stage: loop, rounds: '0' }],
    ['on-limit', { stage: loop, value: 'ask' }, { stage: 'missing', value: 'ask' }],
    ['tell', { stage: loop, text: 'Try again.' }, { text: '\n' }],
    ['no-loop', { stage: loop }, { stage: 'missing' }],
  ];

  for (const [kind, yes, no] of data)
    for (const [i, fields] of [yes, no].entries()) {
      const fresh = kind === 'add' && !i;
      const op = {
        kind,
        workflow: fresh ? 'created-' + w : w,
        ...(!['add', 'io'].includes(kind) ? { stage: s } : {}),
        ...fields,
      };
      yield sequence(fresh ? null : original, [op], kind);
    }
}
function* edgeCases({ name, stage, to, bare }) {
  const seq = [
    { kind: 'describe', text: '新 "#": \\ title' },
    { kind: 'branch', to, text: '新 "#": \\ label' },
    { kind: 'branch', to, text: 'changed' },
    { kind: 'stage', stage: 'true' },
    { kind: 'stage', stage: 'normal-stage' },
    { kind: 'io', from: ['person', 'person'] },
    { kind: 'skills', skills: [{ name: 'bad space' }] },
  ];

  for (const page of [bare, bare.replaceAll('\n', '\r\n'), bare.trimEnd()])
    yield sequence(
      page,
      seq.map((fields) => ({ workflow: name, stage, ...fields })),
      'entry edges',
    );
}
function* sequences({ name, names, original }) {
  const text = 'One "quote" \\ path: # 測試';
  for (const format of ['lf', 'crlf', 'no-eof'])
    for (const [index, stage] of [...new Set([0, Math.floor(names.length / 2), names.length - 1])].map(
      (i) => [i, names[i]],
    )) {
      const page =
        format === 'crlf'
          ? original.replaceAll('\n', '\r\n')
          : format === 'no-eof'
            ? original.trimEnd()
            : original;
      const v = (kind, p = {}) => ({ kind, workflow: name, stage, ...p }),
        to = names[0],
        next = names[(index + 1) % names.length],
        branch = next;
      const sequences = [
        [v('add'), v('add')],
        [
          v('stage', { stage: 'new-step', after: stage }),
          v('stage', { stage: 'later-step', after: 'new-step' }),
          v('stage', { stage: 'new-step' }),
        ],
        [
          v('io', { from: ['person'], carries: ['title', 'note'], results: ['OK'], handsBack: text }),
          v('io', { results: [], carries: [], handsBack: text + '2' }),
        ],
        [
          v('call', { to: 'plan', wait: true, on: ['OK=next'], with: { foo: text } }),
          v('call', { to: 'learn', noWith: true }),
          v('call', { none: true }),
        ],
        [v('describe', { text }), v('describe', { text }), v('describe', { text: text + '2' })],
        [v('gate', { on: true }), v('gate', { on: false }), v('gate', { on: false })],
        [v('if', { text }), v('if', { text: text + '2' }), v('if'), v('if')],
        [
          v('skills', { skills: [{ name: 'demo', if: text }, { name: 'foo' }] }),
          v('skills', { skills: [{ name: 'foo' }] }),
          v('skills', { skills: [] }),
          v('skills', { skills: [] }),
        ],
        [v('branch', { to: branch, text }), v('branch', { to: branch, text: text + '2' })],
        [
          v('back-to', { to }),
          v('rounds', { rounds: '4' }),
          v('rounds', { rounds: '3' }),
          v('on-limit', { value: 'ask' }),
          v('on-limit', { value: 'close-rejected' }),
          v('tell', { text }),
          v('tell', { text: text + '2' }),
          v('no-loop'),
          v('no-loop'),
        ],
      ];

      for (const seq of sequences) yield sequence(seq[0].kind === 'add' ? null : page, seq, seq[0].kind);
    }
}
export function* legacyCases() {
  yield ['mixed fields', mixedFields()];
  yield ['call and io', crossedFields()];
  for (let i = 0; i < 9; i++) {
    const flow = example(i);
    for (const family of [single, edgeCases, sequences]) yield [family.name + '-' + i, family(flow)];
  }
}
