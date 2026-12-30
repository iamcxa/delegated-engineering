import { View } from 'react-native';
import type { Step } from '../../shared/work.ts';
import { missed, onWork, roundsHere, type Round, type Location } from '../../shared/work-talks.ts';
import { IconButton } from './acts.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { useFollowing } from './following.tsx';
import { blockedStep, byProgram, wordsOf } from './halts.ts';
import { dayTime, nameOf } from './model.ts';
import { useScreen, Words } from './parts.tsx';
import { Small, type Bit } from './rows.tsx';
import type { Piece } from './view.ts';
import { sayIn, type Say } from './words.ts';
import { useWorkAsk } from './work-box.tsx';

const sentence = (say: Say, quiet: boolean, step?: Step) => say(quiet ? 'howFar' : 'whyStuck', { id: step?.id ?? '' });

// A follow-up in the same talk has its own answer. Find the original question in either language,
// for this stop, signer and run only. The board alone decides whether the work is still stuck.
function sentFor(rows: Round[], where: Location, step: Step, quiet: boolean) {
  const since = Date.parse(step.state_since ?? step.updated);
  const matches = [true, false].map(zh => sentence(sayIn(zh), quiet, step));
  return roundsHere(rows, where)
    .reverse()
    .find(
      r =>
        r.where.step === where.step &&
        r.agent === step.by &&
        Date.parse(r.at) >= since &&
        matches.includes(r.said) &&
        !missed(r),
    );
}

function sentStatus(sent: Round, now: string, say: Say): Bit {
  if (sent.reply) return { text: say('itReplied', { time: dayTime(sent.reply.at, now, say) }), tone: 'his' };
  if (sent.unsure) return say('unsure');
  return sent.state === 'sent' ? say('askedIt', { time: dayTime(sent.at, now, say) }) : say('onItsWay');
}

export function usePieceAsk(piece: Piece, lead = false) {
  const { open, say, work } = useScreen();
  const { tied } = useFollowing();
  const { unit, state, steps } = piece;
  const { row } = unit;
  const quiet = state === 'silent';
  const step = quiet ? steps.find(s => s.state === 'silent') : blockedStep(piece);
  const part = unit.kind === 'purpose' ? step : undefined;
  const said = sentence(say, quiet, step);
  const { failed, send } = useWorkAsk(row, part, said);
  if (!step || (!quiet && byProgram(step))) return {};
  const pop = { kind: 'work', id: unit.id } as const;
  const look = lead ? 'lead' : 'end';
  if (!quiet && wordsOf(step)) {
    const word = say('askIt');
    return {
      act: (
        <IconButton
          act="ask"
          look={look}
          testID="work-ask-it"
          word={word}
          short={word}
          onPress={() => open({ ...pop, write: part?.id ?? true })}
        />
      ),
    };
  }
  const where = onWork(work, row, part);
  const sent = sentFor(tied.rows, where, step, quiet);
  if (sent?.state === 'held') {
    const id = part ? say('whole') : row.id;
    return {
      count: (
        <Counting
          key={sent.press}
          name={`work ${sent.press}`}
          testID="work-piece-held"
          counts={{ left: tied.left(sent) }}
          back={{ word: say('takeBack'), press: () => tied.undo(sent.press) }}
          line={soon => (
            <NumberedLine id={id} title={nameOf(row)} lines={3} onPress={() => open(pop)}>
              {!quiet && <Words as="note">{say('noWords')}</Words>}
              <Small bits={[soon, sent.said]} />
            </NumberedLine>
          )}
        />
      ),
    };
  }
  if (sent) return { status: sentStatus(sent, work.at, say) };
  const status: Bit = failed && { text: say('missedRow'), tone: 'danger' };
  const act = send && (
    <IconButton
      act="askMe"
      look={look}
      side="left"
      testID="work-ask-preset"
      word={say('askMeDoes', { said })}
      short={say(quiet ? 'askProgress' : 'askWhy')}
      onPress={() => send?.(said)}
    />
  );
  return { status, act, said };
}

// On the page the talk in the timeline already carries the one countdown and the reply.
export function PiecePrompt({ piece }: { piece: Piece }) {
  const { say } = useScreen();
  const { act, said } = usePieceAsk(piece);
  if (!act || !said) return null;
  return (
    <View style={{ alignItems: 'flex-start', marginTop: 6, gap: 4 }}>
      <Words as="note">{say('willSend', { said })}</Words>
      {act}
    </View>
  );
}
