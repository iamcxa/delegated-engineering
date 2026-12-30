import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { standingOf } from '../client/work/reach.ts';
import { alone } from '../server/alone.ts';
import { Resting } from '../server/resting.ts';
import { holdFor } from '../shared/answer.ts';
import { offersAt, restOf, type AllRests } from '../shared/resting.ts';
import { compiled } from './compiled.ts';
import { at, question, workOf } from './work-harness.ts';

const row = question();
const time = (at: string) => new Date(`2026-12-31T${at}:00`).getTime();
test('one hour and the next two mornings or evenings strictly beyond it', t => {
  t.mock.timers.enable({ apis: ['Date'] });
  for (const [now, ...expected] of [
    ['10:20', '11:20', '20:00', '09:00'],
    ['19:30', '20:30', '09:00', '20:00'],
    ['07:30', '08:30', '09:00', '20:00'],
    ['08:00', '09:00', '20:00', '09:00'],
    ['19:00', '20:00', '09:00', '20:00'],
    ['23:45', '00:45', '09:00', '20:00'],
  ]) {
    t.mock.timers.setTime(time(now));
    const offers = offersAt(Date.now());
    assert.deepEqual(
      offers.map(({ until }) => new Date(until).toTimeString().slice(0, 5)),
      expected,
    );
    assert.equal(offers[0].until, Date.now() + 3600000);
    assert.ok(offers[0].until < offers[1].until && offers[1].until < offers[2].until);
    for (const { until, name } of offers.slice(1))
      assert.equal(name.startsWith('next'), new Date(until).getFullYear() === 2027);
  }
});
function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: time('10:20') });
  const dir = mkdtempSync(join(tmpdir(), 'demo-later-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'resting.json');
  const store = new Resting(path);
  const until = offersAt(Date.now())[0].until;
  const current = () => store.all().rows[0];
  const state = () => standingOf(row, { reach: 'open', rest: current() && restOf(current(), at => at - Date.now()) });
  return { path, dir, store, until, current, state };
}
test('only the question identity and deadline survive a restart, with serialized writers', t => {
  const { path, store, until, current, state } = setup(t);
  store.put(row, until);
  assert.equal(state(), 'putOff');
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const saved = { key: row.key, asked: row.asked, until };
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { version: 1, rows: [saved] });
  const other = new Resting(path);
  assert.deepEqual(other.all().rows, [saved]);
  alone(path, () => assert.throws(() => other.end(saved)));
  const second = { ...row, asked: at(5) };
  other.put(second, until);
  t.mock.timers.tick(holdFor);
  assert.equal(state(), 'rests');
  store.end(current());
  assert.deepEqual(
    store.all().rows.map(r => r.asked),
    [second.asked],
  );
});
test('an undo restores the previous return time, and a late undo cannot recall a new choice', t => {
  const { store, until, current, state } = setup(t);
  store.put(row, until);
  const first = current();
  store.end(first);
  assert.equal(current(), undefined);
  store.put(row, until);
  t.mock.timers.setTime(until);
  assert.equal(state(), 'open');
  store.put(row, until + 3600000);
  store.end(first);
  assert.equal(state(), 'putOff');
  store.end(current());
  assert.equal(current().until, until);
  assert.equal(state(), 'open');
});
test('a closed pane, restart and sleep past the deadline need no timer callback', async t => {
  const { path, store, until } = setup(t);
  const { clockOf } = (await compiled('resting.ts', {
    '../../shared/resting.ts': await import('../shared/resting.ts'),
    '../../shared/answer.ts': await import('../shared/answer.ts'),
  })) as typeof import('../client/work/resting.ts');
  store.put(row, until);
  const restart = new Resting(path);
  const read = (data: AllRests) => ({ ...data, since: Date.now() });
  const before = read(restart.all());
  assert.equal(clockOf(before).of(row)?.state, 'rests');
  t.mock.timers.setTime(until + 3600000);
  for (const data of [before, read(new Resting(path).all())]) {
    assert.deepEqual(clockOf(data).of(row), { state: 'back', until });
    assert.equal(clockOf(data).of({ ...row, asked: at(2) }), undefined);
  }
});
test('a missing board is not closure, but a withdrawal, answer, replacement or new run ends a reminder', t => {
  const { store, until, current } = setup(t);
  for (const boards of [
    { closed: [row.key] },
    { questions: [{ ...row, waits: false }] },
    { questions: [{ ...row, asked: at(4) }] },
    { runs: { [row.board]: at(5) } },
  ]) {
    store.put(row, until);
    store.settle(workOf().boards);
    assert.equal(current().until, until);
    store.settle(workOf(boards).boards);
    assert.equal(current(), undefined);
  }
});
test('unreadable bytes or a failed read leave the question waiting and preserve the original', t => {
  const { store, path, dir, until, state } = setup(t);
  store.put(row, until);
  writeFileSync(path, 'broken');
  assert.equal(state(), 'open');
  store.put(row, until);
  const old = readdirSync(dir).find(name => name.includes('unreadable'));
  assert.ok(old);
  assert.equal(readFileSync(join(dir, old), 'utf8'), 'broken');
  rmSync(path);
  mkdirSync(path);
  assert.equal(state(), 'open');
  assert.throws(() => store.put(row, until));
});
