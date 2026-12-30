import { View } from 'react-native';
import type { Step } from '../../shared/work.ts';
import { missed, sameStop, onWork, roundsHere, type Round, type Location } from '../../shared/work-talks.ts';
import { IconButton } from './acts.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { useFollowing } from './following.tsx';
import { blockedStep, byProgram, wordsOf } from './halts.ts';
import { dayTime, nameOf } from './model.ts';
import { useScreen, Words } from './parts.tsx';
import type { Bit } from './rows.tsx';
import type { Piece } from './view.ts';
import type { Say } from './words.ts';
import { useWorkAsk } from './work-box.tsx';

function sentence(say: Say, quiet: boolean, piece: Piece) {
  const { unit } = piece;
  if (unit.kind === 'purpose') return say(quiet ? 'wholeHow' : 'wholeWhy');
  return say(quiet ? 'howFar' : 'whyStuck', { id: unit.row.id });
}

// A follow-up in the same talk has its own answer. Find the original question in either language,
// for this stop, signer and run only. The board alone decides whether the work is still stuck.
function sentFor(rows: Round[], where: Location, step: Step) {
  return roundsHere(rows, where)
    .reverse()
    .find(r => r.where.step === where.step && sameStop(r, step) && !missed(r));
}

function sentStatus(sent: Round, now: string, say: Say): Bit {
  if (sent.reply) return { text: say('itReplied', { time: dayTime(sent.reply.at, now, say) }), tone: 'his' };
  if (sent.unsure) return say('unsure');
  return sent.state === 'sent' ? say('askedIt', { time: dayTime(sent.at, now, say) }) : say('onItsWay');
}

// The hold belongs to the press. A board refresh can change the step before the five seconds end.
export function usePresetHold() {
  const { open, say, work } = useScreen();
  const { tied } = useFollowing();
  const held = tied.rows.filter(r => r.preset && r.state === 'held');
  return (piece: Piece, kind?: Round['preset']) => {
    if (!held.length) return;
    const { unit } = piece;
    const { row } = unit;
    const sent = roundsHere(held, onWork(work, row)).find(r => !kind || kind === r.preset);
    if (!sent) return;
    const page = !kind;
    const pop = { kind: 'work', id: unit.id } as const;
    const id = unit.kind === 'purpose' ? say('whole') : row.id;
    const line = (soon: Bit) => {
      const time = soon && typeof soon === 'object' ? soon.text : '';
      const text = (
        <Words as="note" style={{ flexShrink: 1 }}>
          {[time, say('sendingPreset', { said: sent.said })].filter(Boolean).join('　')}
        </Words>
      );
      if (page) return <View style={{ flex: 1, minWidth: 0 }}>{text}</View>;
      return (
        <NumberedLine id={id} title={nameOf(row)} lines={3} onPress={() => open(pop)}>
          {sent.preset === 'stuck' && piece.state === 'stuck' && <Words as="note">{say('noWords')}</Words>}
          {text}
        </NumberedLine>
      );
    };
    return (
      <Counting
        key={sent.press}
        name={`work ${sent.press}`}
        testID="work-piece-held"
        alone={page}
        counts={{ left: tied.left(sent) }}
        back={{ word: say('takeBack'), press: () => tied.undo(sent.press) }}
        line={line}
      />
    );
  };
}

function failure(failed: boolean, preparing: boolean, say: Say): Bit {
  return failed && !preparing && { text: say('talkFailed'), tone: 'danger' };
}

export function usePieceAsk(piece: Piece, lead = false) {
  const { open, say, work } = useScreen();
  const { tied } = useFollowing();
  const { unit, state, steps } = piece;
  const { row } = unit;
  const quiet = state === 'silent';
  const step = quiet ? steps.find(s => s.state === 'silent') : blockedStep(piece);
  const part = unit.kind === 'purpose' ? step : undefined;
  const said = sentence(say, quiet, piece);
  const { failed, send, preparing, last } = useWorkAsk(row, part, said);
  if (!step || (!quiet && byProgram(step))) return {};
  const pop = { kind: 'work', id: unit.id } as const;
  const look = lead ? 'lead' : 'end';
  if (!quiet && wordsOf(step)) {
    const word = say('askIt');
    return {
      act: (
        <IconButton
          act="askMe"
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
  const sent = sentFor(tied.rows, where, step);
  if (sent) return { status: sentStatus(sent, work.at, say) };
  if (last?.state === 'held' && !last.preset) return { status: say('typedHeld'), typedHeld: true };
  const status = failure(failed, preparing, say);
  const act = (send || preparing) && (
    <IconButton
      act="askMe"
      off={preparing}
      look={look}
      side="left"
      testID="work-ask-preset"
      word={say('askMeDoes', { said })}
      short={say(quiet ? 'askProgress' : 'askWhy')}
      onPress={() => send?.(said)}
    />
  );
  return { status, act, said, failed: !!status };
}

// A preset counts down under Now before it enters the timeline.
export function PiecePrompt({ piece }: { piece: Piece }) {
  const { say } = useScreen();
  const held = usePresetHold()(piece);
  const { act, said, failed, typedHeld } = usePieceAsk(piece);
  if (held) return held;
  if (piece.state !== 'silent' && piece.state !== 'stuck') return null;
  if (typedHeld) return <Words as="note">{say('typedHeld')}</Words>;
  if (!act || !said) return null;
  return (
    <View style={{ alignItems: 'flex-start', marginTop: 6, gap: 4 }}>
      {failed && (
        <Words as="note" tone="danger">
          {say('talkFailed')}
        </Words>
      )}
      <Words as="note">{say('willSend', { said })}</Words>
      {act}
    </View>
  );
}
