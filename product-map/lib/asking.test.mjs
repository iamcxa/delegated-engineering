import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'

// The box itself, run by React in a page that is only as real as React asks for.
const on = (more) => Object.assign(new EventTarget(), more)
const { register } = await import('tsx/esm/api')
register()
const { AskPanel, useAsking } = await import('../server/client/AskPanel.tsx')
// After it: what it brings along looks for a whole browser as soon as there is a window.
const page = on({ nodeType: 9 }), view = on({ document: page, HTMLIFrameElement: class {}, setTimeout: (...given) => setTimeout(...given), clearTimeout: (timer) => clearTimeout(timer) })
Object.assign(globalThis, { window: view, document: page, IS_REACT_ACT_ENVIRONMENT: true })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { renderToStaticMarkup } = await import('react-dom/server')

const first = { board: 'one', key: 'a', what: 'this', kind: 'Slice', name: 'A', where: '', rows: [{ name: 'A' }] }
const other = { ...first, key: 'b', name: 'B', rows: [{ name: 'B' }] }
let leave = () => {}
afterEach(() => { leave(); mock.timers.reset() })

// `here`: what is selected. `answers`: what the service says to the next questions, or a promise of it.
async function openBox() {
  mock.timers.enable({ apis: ['setTimeout'] })
  const root = createRoot(on({ nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page }))
  const box = { here: first, sent: [], answers: [] }
  globalThis.fetch = async (url, { body, headers, keepalive }) => {
    if (url.endsWith('/asks')) return Response.json({ id: 'main', name: 'Main' })
    box.sent.push({ ...JSON.parse(body), map: headers['x-blueprint-map'], keepalive })
    return await box.answers.shift() ?? Response.json({ id: 'main', name: 'Main' })
  }
  function Box() { box.now = useAsking(() => box.here, () => box.here.name, 'loaded'); return null }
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
