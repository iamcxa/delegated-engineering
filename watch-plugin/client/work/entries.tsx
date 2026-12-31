import type { ReactNode } from 'react';
import { View } from 'react-native';
import { WorkTalkRow } from './work-conversation.tsx';
import { talksHere, onWork } from '../../shared/work-talks.ts';
import { boxOf } from '../../shared/answer.ts';
import { textOf } from '../../shared/asked.ts';
import { refusedThird } from './record-words.ts';
import type { Question, Step, Work, Registered } from '../../shared/work.ts';
import { useReach } from './answering.tsx';
import { askedIn, useAskedOf } from './asked.tsx';
import { useFollowing } from './following.tsx';
import { ActivityRow, OutputRow } from './lists.tsx';
import { clock, dayTime, nameOf, everyUnit, calledOf, pieceTitle, stageName, stepAt } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { AskedRow, useSaidOf } from './question.tsx';
import { Dot, Row, Small, numberWidth, rowStyle } from './rows.tsx';
import { useCalled, useNumbered } from './stands.tsx';
import { pieceThing } from '../../shared/away.ts';
import { useTaking } from './taking.tsx';
import { TalkRow, useSaid, useTalks } from './talks.tsx';
import {
  belongsTo,
  madeIn,
  moveFor,
  noteLines,
  moveTimes,
  movesIn,
  movesOfStep,
  type Move,
  type Place,
} from './view.ts';
import { useRound } from './waiting-list.tsx';

// Whose timeline it is. `step`: that of one step alone, which stands in the piece of work of `place`.
export type Of = { place: Place; step?: Step };
export type Kind = 'question' | 'output' | 'talk' | 'move';
// `at`: when. Its row is drawn only when it is one of those shown.
export type Entry = { step?: Step; held?: boolean; kind: Kind; at: string; row: () => ReactNode };

// What a step came to: the stage in the words of the workflow, or its state.
function useCame() {
  const { chinese, say } = useScreen();
  const states = {
    not_started: 'todo',
    working: 'working',
    blocked: 'stuck',
    done: 'done',
    skipped: 'skipped',
  } as const;
  return ({ first, stage }: Move) => {
    if (first) return say('started');
    const label = stageName(stage, chinese);
    if (!Object.hasOwn(states, stage) && stageName(stage, true) === stage && /^[a-z][a-z0-9_.:-]*$/i.test(stage))
      return say('workChanged');
    return Object.hasOwn(states, stage) ? say(states[stage as keyof typeof states]) : label;
  };
}
// A move of a step. On the page of that step it opens nothing, and the notes the agent wrote with it stand under it.
function MoveRow({ move, own }: { move: Move; own: boolean }) {
  const { say, work, popped, latestInset } = useScreen();
  const came = useCame()(move);
  const called = useCalled();
  const { at, by, first, notes, step, unit } = move;
  const time = moveTimes(move, say);
  if (!own) {
    const pop =
      unit.kind === 'lone'
        ? ({ kind: 'work', id: unit.id } as const)
        : ({ kind: 'step', board: unit.row.board, id: step.id } as const);
    const label = popped ? nameOf(step) : pieceTitle(unit.row, unit.record);

    return (
      <Row
        testID="work-move"
        id=""
        title={
          !popped && first && unit.kind === 'purpose'
            ? say('startedStep', { n: unit.row.steps.indexOf(step) + 1, name: nameOf(step) })
            : came
        }
        bits={[label, ...time]}
        under={first ? noteLines(move) : notes.slice(-1).map(note => note.text)}
        pop={pop}
      />
    );
  }
  return (
    <View testID="work-move" style={[rowStyle, { paddingRight: latestInset ? 8 : 80 }]}>
      <View style={{ width: numberWidth }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words bold style={{ paddingRight: latestInset }}>
          {came}
        </Words>
        <Small bits={[by !== step.by && called(by), ...time]} lines={2} />
        {notes.map(note => (
          <Words key={note.at + note.text} as="note" tone="soft" style={{ marginTop: 4 }}>
            {note.text}
            {clock(note.at) !== clock(at) && (
              <Words as="small" tone="muted">{`  ${dayTime(note.at, work.at, say)}`}</Words>
            )}
          </Words>
        ))}
      </View>
    </View>
  );
}
function useStepLine({ place, step }: Of) {
  const { popped, work } = useScreen();
  const numbered = useNumbered();
  const own = ownStep({ place, step });
  return (board: string, ticket?: string | null) => {
    const found = !(popped && ticket === own) && stepAt(work, board, ticket);
    if (!popped) {
      const row = found ? found.at.row : work.boards.purposes.find(p => p.board === board && p.own_board);
      if (row) return pieceTitle(row);
    }
    return found ? `${numbered(found.at.whole, found.step.id, board)} ${nameOf(found.step)}` : undefined;
  };
}
// A page of one step, or of a piece of work that has none, need not say of an entry which one it is about.
const ownStep = ({ place, step }: Of) =>
  step?.id ?? (place.kind === 'work' && place.unit.kind === 'lone' ? place.unit.row.id : undefined);

// Whether a search finds a question that stands here by itself: also by what he sent, before the record has that.
function useFinds(find: string) {
  const reachOf = useReach();
  const wanted = find.trim().toLowerCase();
  return (question: Question) => {
    const { said, words } = reachOf(question).given ?? {};
    return [textOf(question), said, words].join(' ').toLowerCase().includes(wanted);
  };
}
type Part = { entries: Entry[]; count?: number };
// What he was asked and has answered, here or on record. Of what the host has, the newest `limit`.
function useQuestions(of: Of, limit: number, find: string): Part {
  const { work } = useScreen();
  const { place, step } = of;
  const { sent, waits = [] } = useRound();
  const line = useStepLine(of);
  const among = { ...askedIn(place), find, limit };
  const asked = useAskedOf(among, !step);
  const has = belongsTo(place);
  const known = new Set(asked?.rows.map(({ key }) => key));
  const here = (
    step
      ? work.boards.questions.filter(({ key }) => step.questions.includes(key))
      : [...new Set([...waits, ...sent])].filter(row => has(row) && !known.has(row.key))
  ).filter(useFinds(find));
  const found = asked && (find.trim() ? asked.found : asked.all);
  return {
    count: step ? here.length : found === undefined ? undefined : here.length + found,
    entries: [...here, ...((!step && asked?.rows) || [])].map(question => ({
      ...{ kind: 'question', at: question.answer?.at ?? question.asked },
      row: () => (
        <AskedRow
          key={question.key}
          question={question}
          among={step ? undefined : among}
          step={line(question.board, question.ticket)}
        />
      ),
    })),
  };
}

// The talks of the agents the page shows. An agent that he asked nothing gets everybody's from the host; it has none.
function usePageTalks(place: Place, limit: number, wanted: boolean, find: string) {
  const read = useTalks(limit, wanted, find);
  if (!wanted || !read) return undefined;
  if (place.kind !== 'mine' || read.why !== null || read.of === place.whose.id) return read;
  return { ...read, rows: [], found: 0 };
}

// What he talked over: with the agents of the page, or, on the page of a piece of work or a step, from the questions of
// that. `unread`: the record of it cannot be read, and only what the panel kept itself stands here.
function isPartial(talks: ReturnType<typeof useTalks>) {
  return !!talks && (talks.why !== null || !!talks.failed?.length);
}
function useTalked(
  { place, step }: Of,
  limit: number,
  find: string,
): Part & { unread: boolean; since?: string | null } {
  const { popped, work } = useScreen();
  const onPage = !popped && place.kind !== 'work';
  const talks = usePageTalks(place, limit, onPage, find);
  const said = useSaid(talks?.agents);
  const saidOf = useSaidOf();
  const { of, tied } = useFollowing();
  const matches = (...texts: unknown[]) => texts.join(' ').toLowerCase().includes(find.trim().toLowerCase());
  const groups =
    place.kind === 'work'
      ? talksHere(tied.rows, onWork(work, place.unit.row, step)).filter(rs =>
          matches(`C${rs[0].number}`, ...rs.flatMap(r => [r.said, r.reply?.answer])),
        )
      : [];
  const has = step ? ({ key }: { key: string }) => step.questions.includes(key) : belongsTo(place);
  const threads = work.boards.questions
    .filter(row => has(row) && of(boxOf(row)).length > 0)
    .flatMap(row => saidOf(row) ?? []);
  const unread = isPartial(talks);
  const rows = (!onPage ? threads : !talks ? [] : (talks.why === null ? talks.rows : talks.kept).map(said)).filter(
    t => talks?.why === null || matches(t.id, t.said, t.answer),
  );
  return {
    unread,
    since: talks?.why === null ? talks.since : null,
    count: onPage && !talks ? undefined : talks?.why === null ? talks.found : rows.length + groups.length,
    entries: [
      ...groups.map(rounds => ({
        kind: 'talk' as const,
        at: new Date(Math.max(...rounds.map(r => Math.max(r.due, r.reply ? Date.parse(r.reply.at) : 0)))).toISOString(),
        held: rounds.some(r => r.state === 'held'),
        row: () => <WorkTalkRow key={rounds[0].talk} rows={rounds} />,
      })),
      ...rows.map(talk => ({
        ...{ kind: 'talk' as const, at: of(talk.key).at(-1)?.sent ?? talk.at },
        row: () => <TalkRow full key={talk.key} talk={talk} />,
      })),
    ],
  };
}

// On the page of a piece of work: the last time he took it away, or put it back.
function useDid({ place, step }: Of): Entry[] {
  const { say, work } = useScreen();
  const { of } = useTaking();
  const last = !step && place.kind === 'work' ? of(pieceThing(place.unit.id)) : undefined;
  // One that did not get through changed nothing.
  if (!last || ['held', 'failed', 'closed'].includes(last.state)) return [];
  const word = say(last.act === 'away' ? 'youTookIt' : 'youPutBack');
  const row = () => <Row key="did" lead={<Dot />} title={word} bits={[dayTime(last.at, work.at, say)]} />;
  return [{ kind: 'move', at: last.at, row }];
}

// What was made, what was noted, and each move of the steps.
type RecordedEvent = NonNullable<Work['register']>['events'][number];
function changeOf(work: Work, row: Registered, event: RecordedEvent, say: ReturnType<typeof useScreen>['say']) {
  switch (event.kind) {
    case 'first':
      return say('didFirst');
    case 'request':
      return say('askedHand');
    case 'hand':
      return event.to && say('handed', { name: calledOf(work, event.to, say) ?? event.to });
    case 'refused':
      return say(refusedThird(work, row, event) ? 'pendingThird' : 'refusedMove');
    case 'pause':
      return say('linePause');
    case 'wait':
      return say('barWaits');
    case 'done':
      return say('done');
    case 'start':
      return say('started');
  }
}
function addition(
  unit: ReturnType<typeof everyUnit>[number],
  events: RecordedEvent[],
  { work, say, popped }: ReturnType<typeof useScreen>,
): Entry | undefined {
  const { row, id } = unit;
  const add = events.find(e => e.kind === 'add');
  const at = unit.kind === 'purpose' ? unit.row.started : (unit.row.line[0]?.at ?? unit.row.since);
  const by = add?.by ?? (unit.kind === 'purpose' ? unit.row.by : unit.row.line[0]?.by);
  const who = by && calledOf(work, by, say);
  const source = by === 'person' ? say('youAdded') : who && say('addedBy', { name: who });
  if (!row.board && !add) return;
  return {
    kind: 'move',
    at: row.board ? at : (add?.at ?? at),
    row: () => (
      <Row
        key={`added ${id}`}
        id=""
        title={say('workAdded')}
        under={unit.kind === 'lone' && unit.row.line[0] ? noteLines({ at, notes: unit.row.line[0].notes }) : []}
        bits={[!popped && pieceTitle(row, unit.record), source]}
        pop={popped ? undefined : { kind: 'work', id }}
      />
    ),
  };
}
function changes(unit: ReturnType<typeof everyUnit>[number], screen: ReturnType<typeof useScreen>, handedBy?: string) {
  const { work, popped, say } = screen;
  const entries: Entry[] = [];
  const { row, id, record } = unit;

  const pop = popped ? undefined : { kind: 'work' as const, id };
  const title = !popped && pieceTitle(row, unit.record);
  const events = record
    ? (work.register?.events.filter(e => e.id === record.id || e.ids?.includes(record.id)) ?? [])
    : [];
  const added = !handedBy && addition(unit, events, screen);
  if (added) entries.push(added);
  if (!record) return entries;
  for (const e of events) {
    if (handedBy && (e.kind !== 'hand' || e.by !== handedBy)) continue;
    const label = changeOf(work, record, e, say);
    if (label)
      entries.push({
        kind: 'move',
        at: e.at,
        row: () => (
          <Row
            key={`${e.kind} ${id} ${e.at}`}
            id=""
            title={label}
            bits={[
              title,
              e.kind === 'refused' && (e.by === 'person' ? say('you') : (calledOf(work, e.by, say) ?? say('unnamed'))),
            ]}
            pop={pop}
          />
        ),
      });
  }
  return entries;
}
function useAdditions({ place, step }: Of): Entry[] {
  const screen = useScreen();
  const { work } = screen;
  if (step) return [];
  const units = place.kind === 'work' ? [place.unit] : everyUnit(work).filter(unit => !unit.row.same_as);
  const mine = place.kind === 'mine' ? new Set([...place.whose.units.map(u => u.id), ...place.whose.over]) : undefined;
  const entries: Entry[] = [];
  for (const unit of units) {
    const outside = place.kind === 'mine' && !mine?.has(unit.id);
    if (!outside || unit.record) entries.push(...changes(unit, screen, outside ? place.whose.id : undefined));
  }
  return entries;
}
function useMade(of: Of): Record<'outputs' | 'moves', Entry[]> {
  const { popped, work } = useScreen();
  const { place, step } = of;
  const line = useStepLine(of);
  const { activity, outputs } = madeIn(work, place);
  const has = <Made extends { row: { ticket?: string | null } }>(made: Made) => !step || made.row.ticket === step.id;
  const moves = step && place.kind === 'work' ? movesOfStep(place.unit, step) : movesIn(work, place);
  const own = popped ? ownStep(of) : undefined;
  const did = useDid(of);
  const added = useAdditions(of);
  const covered = new Set([...outputs, ...activity].map(m => moveFor(moves, m)));

  return {
    outputs: outputs.filter(has).map(made => ({
      ...{ kind: 'output', at: made.row.at },
      row: () => (
        <OutputRow
          move={moveFor(moves, made)}
          key={`output ${made.board}#${made.row.id}`}
          {...made}
          step={line(made.board, made.row.ticket)}
        />
      ),
    })),
    moves: [
      ...did,
      ...added,
      ...activity.filter(has).map(
        (made): Entry => ({
          ...{ kind: 'move', at: made.row.at, step: stepAt(work, made.board, made.row.ticket)?.step },
          row: () => (
            <ActivityRow
              move={moveFor(moves, made)}
              owner={step?.by}
              key={`noted ${made.board}#${made.row.id}`}
              {...made}
              step={line(made.board, made.row.ticket)}
            />
          ),
        }),
      ),
      ...moves
        .filter(
          m =>
            !covered.has(m) &&
            (!m.first || (m.unit.kind !== 'lone' && (m.stage !== 'not_started' || m.notes.length > 0))),
        )
        .map(
          (move): Entry => ({
            ...{ kind: 'move', step: move.step.updated === move.at ? move.step : undefined, at: move.at },
            row: () => (
              <MoveRow
                key={`${move.unit.id} ${move.step.id} ${move.at} ${move.stage}`}
                move={move}
                own={move.step.id === own}
              />
            ),
          }),
        ),
    ],
  };
}

// Everything there is to tell, the newest first, and how many of each kind there are; no number while one is still being
// read. `limit`: how many of them are wanted at most.
export function useEntries(of: Of, limit: number, find: string, talkFind = '') {
  const questions = useQuestions(of, limit, find);
  const talked = useTalked(of, limit, talkFind);
  const { moves, outputs } = useMade(of);
  const counts: Record<Kind, number | undefined> = {
    ...{ question: questions.count, output: outputs.length, talk: talked.count, move: moves.length },
  };
  const entries = [...questions.entries, ...outputs, ...talked.entries, ...moves];
  return {
    counts,
    since: talked.since,
    unread: talked.unread,
    entries: entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  };
}
