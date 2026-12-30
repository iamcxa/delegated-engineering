import type { ReactNode } from 'react';
import type { Outcome, Piece } from '../../shared/work.ts';
import { PopView, besideOf } from './frame.tsx';
import { SeeMap } from './map.tsx';
import { clock, daysBetween, finished, nameOf, placed, stageName, stepsOf } from './model.ts';
import { Mark, Words, useScreen, type Pop } from './parts.tsx';
import { Fact, Group, Row } from './rows.tsx';
import { Section } from './section.tsx';
import { Why } from './purpose.tsx';

// Where a piece of work is, in a few words, with its pull request.
export function usePieceState() {
  const { say, chinese, work } = useScreen();
  return ({ stage: at, state, moved, pr }: Piece) => {
    const stage = at ? stageName(at, chinese) : '';
    const said = {
      done: () => say('done'),
      untried: () => say('untried'),
      moving: () => (stage ? say('stageNow', { stage }) : say('working')),
      stopped: () => say('stoppedAt', { stage, count: moved ? daysBetween(moved, work.at) : 0 }),
      todo: () => say('todo'),
    }[state]();
    return [said, pr && `PR ${pr}`];
  };
}

// One piece of work under a bet. Its row opens its steps when a record ties them to it, and says so when none does.
function PieceLine({ piece }: { piece: Piece }) {
  const { say, work } = useScreen();
  const state = usePieceState();
  const way = stepsOf(work, piece.key);
  const pop: Pop | undefined =
    way && (way.step ? { kind: 'step', board: way.purpose.board, id: way.step } : { kind: 'work', id: way.purpose.id });
  return (
    <Row
      testID={`work-piece-${piece.key}`}
      lead={<Mark state={piece.state} />}
      title={nameOf(piece)}
      bits={[...state(piece), !way && say('stepsMissing')]}
      pop={pop}
    />
  );
}

export const outcomeAsPop = ({ id }: Outcome): Pop => ({ kind: 'outcome', id });
export function OutcomeView({ outcome }: { outcome: Outcome }) {
  const { say, work } = useScreen();
  const { bets, moved, pieces, state } = outcome;
  const rows = placed(work.outcomes).map(row => row.outcome);
  const at = rows.findIndex(row => row.id === outcome.id);
  const why = outcome.why ?? bets.find(bet => bet.why)?.why;
  const all = new Map([...pieces, ...bets.flatMap(b => b.pieces)].map(p => [p.key, p]));
  const done = [...all.values()].filter(piece => finished(piece.state)).length;
  const under = new Set(bets.flatMap(bet => bet.pieces.map(piece => piece.key)));
  const lines = (list: Piece[]): ReactNode => list.map(piece => <PieceLine key={piece.key} piece={piece} />);
  const direct = pieces.filter(piece => !under.has(piece.key));
  const still = state === 'stopped' && moved ? say('still', { count: daysBetween(moved, work.at) }) : undefined;
  return (
    <PopView
      title={nameOf(outcome)}
      bits={[
        all.size > 0 && say('piecesDone', { done, all: all.size }),
        still ? `${still}${say('noReason')}` : moved && say('lastMove', { time: clock(moved) }),
      ]}
      foot={{ act: <SeeMap />, unit: 'unitOutcome', beside: besideOf(rows, at, outcomeAsPop) }}
    >
      <Section name={say('reached')}>
        <Words>{say('reachedUnknown')}</Words>
      </Section>
      {why && (
        <Fact label={say('whyTitle')}>
          <Why why={why} />
        </Fact>
      )}
      {!!bets.length && (
        <Section name={say('bet')} count={bets.length}>
          {bets.map(bet => (
            <Group key={bet.id} text={nameOf(bet)}>
              {bet.pieces.length ? lines(bet.pieces) : <Words tone="muted">{say('noPieces')}</Words>}
            </Group>
          ))}
        </Section>
      )}
      {direct.length > 0 && <Group text={say('directPieces')}>{lines(direct)}</Group>}
    </PopView>
  );
}
