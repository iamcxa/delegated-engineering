import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'

// The box itself, run by React in a page that is only as real as React asks for.
const on = (more) => Object.assign(new EventTarget(), more)
const { register } = await import('tsx/esm/api')
register()
const { AskPanel, useAsking } = await import('../server/client/AskPanel.tsx')
const { stands } = await import('../server/client/talks.ts')
const { htmlOf } = await import('../server/client/markdown.ts')
// After it: what it brings along looks for a whole browser as soon as there is a window.
const page = on({ nodeType: 9, visibilityState: 'visible' }), view = on({ document: page, HTMLIFrameElement: class {}, setTimeout: (...given) => setTimeout(...given), clearTimeout: (timer) => clearTimeout(timer) })
Object.assign(globalThis, { window: view, document: page, IS_REACT_ACT_ENVIRONMENT: true })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { renderToStaticMarkup } = await import('react-dom/server')

const first = { board: 'one', key: 'a', cards: ['a'], chosen: ['a', 'more'], what: 'this', kind: 'Slice', name: 'A', where: '', rows: [{ name: 'A' }] }
const other = { ...first, key: 'b', cards: ['b'], chosen: ['b'], name: 'B', rows: [{ name: 'B' }] }
let leave = () => {}
afterEach(() => { leave(); mock.timers.reset() })

// `here`: what is selected. `kept`: what the service has stored. `answers`: what the service says to the next questions, or a promise of it.
async function openBox() {
  mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot(on({ nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }))
  const box = { here: first, sent: [], answers: [], kept: [], opened: [], drawnMarks: [] }
  globalThis.fetch = async (url, { body, headers, keepalive }) => {
    if (url.endsWith('/asks')) return Response.json({ id: 'main', name: 'Main' })
    if (url.endsWith('/questions')) return Response.json({ questions: box.kept })
    if (url.endsWith('/asked-agents')) return Response.json({})
    if (url.endsWith('/opened')) { for (const { id, version } of JSON.parse(body).opened) box.opened.push(version === box.kept.find((one) => one.id === id).version ? id : `another answer to ${id}`); return Response.json({}) }
    box.sent.push({ ...JSON.parse(body), map: headers['x-blueprint-map'], keepalive })
    return await box.answers.shift() ?? Response.json({ id: 'main', name: 'Main' })
  }
  function Box() { box.now = useAsking(() => box.here, () => box.here.name, 'loaded'); box.drawnMarks.push(box.now.marks); return null }
  const draw = () => act(() => root.render(createElement(Box)))
  leave = () => act(() => root.unmount())
  Object.assign(box, {
    act: (run) => act(async () => run()),
    pass: (ms) => act(async () => mock.timers.tick(ms)),
    select: (about) => { box.here = about; return draw() },
    ask: async (words) => { await act(async () => box.now.write(words)); await act(async () => box.now.send()) },
    questions: () => box.sent.map(({ question, look }) => [question, look]),
    drawn: () => renderToStaticMarkup(createElement(AskPanel, { asking: box.now, about: box.here, onClose() {} })),
  })
  await draw()
  await box.act(() => box.now.show())
  return box
}
const leaves = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return !event.defaultPrevented }

test('a second question can be written but not sent while the first can be taken back', async () => {
  const box = await openBox()
  await box.ask('first')
  await box.pass(1000)
  await box.ask('second')
  assert.deepEqual([box.sent.length, box.now.held.words, box.now.words, /type="submit"[^>]*disabled/.test(box.drawn()) || /disabled[^>]*type="submit"/.test(box.drawn())], [0, 'first', 'second', true])
  await box.pass(4000)
  assert.deepEqual([box.questions(), box.now.words], [[['first', 'A']], 'second'])
  await box.act(() => box.now.send())
  await box.pass(5000)
  assert.deepEqual(box.questions(), [['first', 'A'], ['second', 'A']])
  assert.deepEqual(box.sent[0].cards, first.chosen)
})

test('words that come back stand apart from a draft about something else, and go out only about their own', async () => {
  const box = await openBox()
  let answer
  box.answers.push(new Promise((done) => { answer = done }))
  await box.ask('about A')
  await box.pass(5000)
  await box.select(other)
  await box.act(() => box.now.write('about B'))
  await box.act(() => answer(new Response('', { status: 403 })))
  assert.deepEqual([box.now.words, box.now.kept.name, box.now.aside.map(({ words, about, failed }) => [words, about.name, failed.why])], ['about B', 'B', [['about A', 'A', 'not-sent']]])
  await box.act(() => box.now.resume(0))
  assert.deepEqual([box.now.words, box.now.kept.name, box.now.aside.map(({ words, about }) => [words, about.name])], ['about A', 'A', [['about B', 'B']]])
  await box.act(() => box.now.send())
  // Taken back while the box is empty: they are in it again.
  await box.act(() => box.now.takeBack())
  assert.deepEqual([box.now.words, box.now.aside.length], ['about A', 1])
  await box.act(() => box.now.send())
  await box.pass(5000)
  assert.deepEqual(box.questions(), [['about A', 'A'], ['about A', 'A']])
})

test('another board with nothing selected is another subject, and a question names the map the page has loaded', async () => {
  const box = await openBox(), screen = { ...first, key: '', name: 'Board one', rows: [] }
  await box.select(screen)
  await box.act(() => box.now.write('why'))
  await box.select({ ...screen, board: 'two', name: 'Board two' })
  await box.act(() => box.now.send())
  await box.pass(5000)
  assert.deepEqual([box.questions(), box.sent[0].map], [[['why', 'Board one']], 'loaded'])
  box.answers.push(new Response('', { status: 409 }))
  await box.ask('and now')
  await box.pass(5000)
  assert.deepEqual([box.now.words, box.now.failed.why], ['and now', 'other-map'])
})

test('the page asks before it is left while there are words or a question without an answer, and a question goes out all the same', async () => {
  const box = await openBox()
  assert.equal(leaves(), true)
  await box.act(() => box.now.write('a draft'))
  assert.equal(leaves(), false)
  await box.act(() => box.now.send())
  assert.equal(leaves(), false)
  await box.act(() => window.dispatchEvent(new Event('pagehide')))
  assert.deepEqual(box.sent.map(({ question, keepalive }) => [question, keepalive]), [['a draft', true]])
  assert.equal(leaves(), true)
  let answer
  box.answers.push(new Promise((done) => { answer = done }))
  await box.ask('on its way')
  await box.pass(5000)
  assert.deepEqual([box.sent.length, leaves()], [2, false])
  await box.act(() => answer(Response.json({ id: 'main', name: 'Main' })))
  assert.equal(leaves(), true)
})

// `before`: the box as it was drawn last when the answer came in.
for (const [does, run, stays] of [
  ['closes the box', ({ before }) => before.close(), ['why', 'A', 'unsure']],
  ['moves the words', ({ before }) => before.move(), ['why', 'B', undefined]],
  ['writes on', ({ now }) => now.write(`${now.words} now`), ['why now', 'A', 'unsure']],
]) {
  test(`words that come back are not lost when the person ${does} at that moment`, async () => {
    const box = await openBox()
    let answer
    box.answers.push(new Promise((done) => { answer = done }))
    await box.ask('why')
    await box.pass(5000)
    await box.select(other)
    box.before = box.now
    await box.act(async () => { answer(new Response('', { status: 502 })); await new Promise(setImmediate); run(box) })
    await box.act(() => box.now.show())
    assert.deepEqual([box.now.words, box.now.kept.name, box.now.failed?.why], stays)
  })
}

test('the warning that a question may have gone out stays with its words until they are sent again or emptied', async () => {
  const box = await openBox(), failed = () => box.now.failed?.why
  box.answers.push(new Response('', { status: 502 }))
  await box.ask('why')
  await box.pass(5000)
  await box.act(() => box.now.close())
  await box.act(() => box.now.show())
  assert.deepEqual([box.now.words, failed()], ['why', 'unsure'])
  await box.act(() => box.now.send())
  assert.equal(failed(), undefined)
  // Taken back, they were not sent again.
  await box.act(() => box.now.takeBack())
  assert.deepEqual([box.now.words, failed()], ['why', 'unsure'])
  await box.act(() => box.now.write(''))
  assert.equal(failed(), undefined)
})

test('a question taken back beside words with a warning does not take the warning away', async () => {
  const box = await openBox()
  let answer
  box.answers.push(new Promise((done) => { answer = done }))
  await box.ask('why')
  await box.pass(5000)
  await box.select(other)
  await box.act(() => box.now.write('about B'))
  await box.act(() => answer(new Response('', { status: 502 })))
  await box.act(() => box.now.write(''))
  await box.select(first)
  await box.ask('and how')
  await box.act(() => box.now.resume(0))
  await box.act(() => box.now.takeBack())
  assert.deepEqual([box.now.words, box.now.failed?.why, box.now.aside.map(({ words }) => words)], ['why', 'unsure', ['and how']])
})

test('only a known refusal is headed as not sent', async () => {
  const box = await openBox()
  const heading = async (answer) => {
    box.answers.push(answer)
    if (!box.now.words) await box.act(() => box.now.write('why'))
    await box.act(() => box.now.send())
    await box.pass(5000)
    return [box.now.failed.why, box.drawn().match(/<b>(.*?)<\/b>/)[1]]
  }
  const [refused, notSent] = await heading(new Response('', { status: 403 }))
  const unknown = [Response.json({ why: 'unsure' }), new Response('', { status: 502 }), new Response('half')]
  assert.equal(refused, 'not-sent')
  for (const answer of unknown) {
    const [why, said] = await heading(answer)
    assert.equal(why, 'unsure')
    assert.notEqual(said, notSent)
  }
})

const minute = (n) => `2026-01-02T03:0${n}:00.000Z`
const asked = (id, n, more) => ({ id, agent: 'main', asked: minute(n), sent: minute(n), settled: null, said: id, answer: null, state: 'asking', via: 'board', about: 'A', before: null, error: null, cards: ['a'], board: 'one', opened: false, ...more })
const answered = (id, n, more) => asked(id, n, { settled: minute(n), answer: 'Yes', state: 'answered', opened: true, version: id, ...more })

test('a card says that a new answer came until the person has it open, and an answer to what is open is never new', async () => {
  const box = await openBox(), says = () => Object.fromEntries(Object.entries(box.now.marks).map(([card, { says, n }]) => [card, `${says} ${n}`]))
  await box.act(() => box.now.close())
  box.kept = [answered('old', 1), asked('two', 2, { cards: ['a', 'b'] }), asked('screen', 3, { cards: [], board: 'c' })]
  await box.pass(5000)
  assert.deepEqual(says(), { a: 'none 2', b: 'none 1', c: 'none 1' })
  box.kept = box.kept.map((one) => ({ ...one, answer: 'Yes', opened: one.id === 'old' }))
  await box.pass(5000)
  assert.deepEqual(says(), { a: 'new 2', b: 'new 1', c: 'new 1' })
  await box.act(() => box.now.show('a'))
  assert.deepEqual([box.now.current.id, box.opened, says()], ['two', ['two'], { a: 'had 2', b: 'had 1', c: 'new 1' }])
  // One more is asked and answered while he reads another.
  await box.act(() => box.now.pick('old'))
  box.kept = box.kept.map((one) => ({ ...one, opened: one.id !== 'screen' })).concat(answered('later', 4, { opened: false }))
  await box.pass(5000)
  assert.deepEqual([box.now.current.id, says().a, box.opened], ['old', 'new 3', ['two']])
  await box.act(() => box.now.pick('later'))
  assert.deepEqual([says().a, box.opened], ['had 3', ['two', 'later']])
  // One more, which is answered while he has it open: not even for a moment.
  box.kept = box.kept.map((one) => ({ ...one, opened: true })).concat(asked('last', 5))
  await box.pass(5000)
  await box.act(() => box.now.pick('last'))
  box.drawnMarks = []
  box.kept[3] = { ...box.kept[3], opened: true }
  box.kept[4] = answered('last', 5, { opened: false })
  await box.pass(5000)
  assert.deepEqual([box.opened.at(-1), box.drawnMarks.length > 0, box.drawnMarks.some(({ a }) => a.says === 'new')], ['last', true, false])
})

test('a card counts and marks only what was asked about it, also when a talk goes on about another card', async () => {
  const box = await openBox(), both = { ...first, key: 'a,b', cards: ['a', 'b'], chosen: ['a', 'b'] }, count = () => box.drawn().match(/<h3>\D*(\d+)/)[1]
  await box.act(() => box.now.close())
  box.kept = [answered('both', 1, { cards: ['a', 'b'] }), asked('only a', 2, { before: 'both' })]
  await box.pass(5000)
  assert.deepEqual(box.now.marks, { a: { says: 'none', n: 2 }, b: { says: 'had', n: 1 } })
  box.kept[1] = answered('only a', 2, { before: 'both', opened: false })
  await box.pass(5000)
  assert.deepEqual(box.now.marks, { a: { says: 'new', n: 2 }, b: { says: 'had', n: 1 } })
  const counts = []
  // Folded: an answer cannot be drawn here.
  for (const about of [first, other, both]) { await box.select(about); await box.act(() => box.now.pick()); counts.push(count()) }
  assert.deepEqual(counts, ['2', '1', '1'])
  // The whole talk stands there, and what he has read of it is new nowhere.
  await box.select(other)
  await box.act(() => box.now.show('b'))
  assert.deepEqual([box.now.current.all.length, box.opened, box.now.marks.a.says], [2, ['only a'], 'had'])
})

test('an answer that took the place of another in the same millisecond is told as seen by itself', async () => {
  const box = await openBox()
  box.kept = [answered('one', 1, { opened: false })]
  await box.pass(5000)
  box.kept = [{ ...box.kept[0], answer: 'No', version: 'other words' }]
  await box.pass(5000)
  assert.deepEqual([box.now.current.all[0].answer, box.opened], ['No', ['one', 'one']])
})

test('a question goes on from the one that is open, and another one starts anew', async () => {
  const box = await openBox()
  // Each question counts, also one that goes on from another.
  box.kept = [asked('one', 2), asked('two', 3, { before: 'one' })]
  await box.pass(5000)
  assert.deepEqual([box.now.listed.length, box.now.marks.a.n, box.drawn().match(/<h3>\D*(\d+)/)[1]], [1, 2, '2'])
  box.kept = [answered('old', 1), answered('one', 2), asked('two', 3, { before: 'one' })]
  await box.pass(5000)
  assert.deepEqual([box.now.listed.map(({ all }) => all.map(({ id }) => id)), box.now.current.id], [[['one', 'two'], ['old']], 'one'])
  // The answer to the other one is replaced meanwhile.
  box.kept[0] = { ...box.kept[0], opened: false }
  await box.pass(5000)
  assert.deepEqual([box.now.current.id, box.opened], ['one', []])
  await box.ask('why')
  assert.deepEqual(box.now.current.all.map(({ said }) => said), ['one', 'two', 'why'])
  await box.act(() => box.now.takeBack())
  assert.deepEqual([box.now.words, box.now.current.id], ['why', 'one'])
  await box.act(() => box.now.write(''))
  await box.act(() => box.now.pick('old'))
  await box.ask('and that')
  await box.act(() => box.now.takeBack())
  assert.deepEqual([box.now.words, box.now.current.id], ['and that', 'old'])
  await box.act(() => box.now.write(''))
  await box.act(() => box.now.pick('one'))
  await box.ask('why')
  await box.pass(5000)
  await box.act(() => box.now.pick())
  await box.ask('something else')
  assert.equal(box.now.current.all.length, 1)
  box.answers.push(Response.json({ id: 'main', name: 'Main', question: 'three' }))
  box.kept = [...box.kept, asked('three', 4)]
  await box.pass(5000)
  assert.deepEqual([box.sent.map(({ before }) => before), box.now.current.id, box.now.held], [['two', undefined], 'three', undefined])
})

test('a question that the service has stored but not yet handed over stands once', async () => {
  const box = await openBox()
  let answer
  box.answers.push(new Promise((done) => { answer = done }))
  await box.ask('why')
  await box.pass(5000)
  box.kept = [asked('why', 1, { sent: null })]
  await box.pass(5000)
  assert.deepEqual([box.sent.length, box.now.listed.length], [1, 1])
  await box.act(() => answer(Response.json({ id: 'main', name: 'Main', question: 'why' })))
  assert.deepEqual([box.now.listed.map(({ id }) => id), box.now.current.id], [['why'], 'why'])
})

test('a mark opens the questions of its card, and words about another card wait beside them', async () => {
  const box = await openBox()
  box.kept = [answered('at b', 1, { cards: ['b'] })]
  await box.pass(5000)
  await box.act(() => box.now.write('about A'))
  box.here = other
  await box.act(() => box.now.show('b'))
  assert.deepEqual([box.now.words, box.now.current.id, box.now.aside.map(({ words, about }) => [words, about.name])], ['', 'at b', [['about A', 'A']]])
  await box.act(() => box.now.resume(0))
  assert.deepEqual([box.now.words, box.now.current], ['about A', undefined])
})

for (const [says, more, busy, minutes] of [
  ['stopped', {}, false, 5], ['works', {}, true, 5], [undefined, {}, false, 0], ['unseen', {}, undefined, 5],
  // What an agent does an hour later is hardly this question.
  ['waits', {}, true, 60], ['stopped', {}, false, 60],
  ['unsure', { sent: null, error: 'x' }, true, 5],
]) {
  test(`a question without an answer, ${minutes} minutes old, asked of ${busy ? 'a working' : busy === false ? 'a resting' : 'an unseen'} agent${more.error ? ', not surely taken' : ''}: ${says}`, () => {
    assert.equal(stands(asked('x', 1, more), busy === undefined ? undefined : { name: 'Main', busy }, Date.parse(minute(1)) + minutes * 60_000), says)
  })
}

test('bold in an answer holds between Chinese marks and letters, and code and lone stars stay as they are', () => {
  const bold = (markdown) => [...htmlOf(markdown).matchAll(/<strong>(.*?)<\/strong>/g)].map(([, text]) => text)
  assert.deepEqual(['**好。**第一', '說**「甲」**的', '**`a**b`：**好', '***x***', '**a *b***', 'a **b** c'].map(bold), [['好。'], ['「甲」'], ['<code>a**b</code>：'], ['x'], ['a <em>b</em>'], ['b']])
  assert.deepEqual(['`**好。**第一`', '2 ** 3 ** 4', '\\**好。\\**第一', '```\n**好。**第一\n```'].map(bold), [[], [], [], []])
})
