import type { ReactNode } from 'react';
import type { Outcome, Piece } from '../../shared/work.ts';
import { PopView, besideOf } from './frame.tsx';
import { SeeMap } from './map.tsx';
import { daysBetween, nameOf, placed, stageName, stepsOf } from './model.ts';
import { usePieces } from './pieces.ts';
import { lineOfPiece } from './view.ts';
import { lineNames } from './progress.tsx';
import { pieceNumber, stepLine, calledOf, signersOf, underWay } from './model.ts';
import { Words, useScreen, type Pop } from './parts.tsx';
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
function pieceTo(way: NonNullable<ReturnType<typeof stepsOf>>): Pop {
  if (way.step) return { kind: 'step', board: way.purpose.board, id: way.step };
  return { kind: 'work', id: way.lone ? `${way.purpose.board}#${way.purpose.id}` : way.purpose.id };
}
function PieceLine({ piece }: { piece: Piece }) {
  const { say, work } = useScreen();
  const fallback = usePieceState();
  const way = stepsOf(work, piece.key);
  const { open, today } = usePieces({ kind: 'all', missing: false });
  const linked = [...open, ...today].find(p => p.unit.row === way?.purpose);
  const line = linked && lineOfPiece(work, linked)?.line;
  const row = way?.purpose;
  const current = linked && underWay(linked.steps)[0];
  const what =
    current && linked?.unit.kind === 'purpose'
      ? stepLine(linked.steps, current, say)
      : row && calledOf(work, signersOf(row).holds ?? null, say);
  const pop = way && pieceTo(way);
  const state = line ? say(line === 'today' ? 'done' : lineNames[line]) : fallback(piece)[0];
  return (
    <Row
      testID={`work-piece-${piece.key}`}
      id={row ? (pieceNumber(row) ?? say('whole')) : ''}
      title={nameOf(piece)}
      bits={[state, what, piece.pr && `PR ${piece.pr}`]}
      pop={pop}
    />
  );
}

export const outcomeAsPop = ({ id }: Outcome): Pop => ({ kind: 'outcome', id });
export function OutcomeView({ outcome }: { outcome: Outcome }) {
  const { say, work, incomplete } = useScreen();
  const { bets, pieces } = outcome;
  const rows = placed(work.outcomes).map(row => row.outcome);
  const at = rows.findIndex(row => row.id === outcome.id);
  const why = outcome.why ?? bets.find(bet => bet.why)?.why;
  const under = new Set(bets.flatMap(bet => bet.pieces.map(piece => piece.key)));
  const lines = (list: Piece[]): ReactNode => list.map(piece => <PieceLine key={piece.key} piece={piece} />);
  const direct = pieces.filter(piece => !under.has(piece.key));
  return (
    <PopView
      title={nameOf(outcome)}
      foot={{ act: <SeeMap />, unit: 'unitOutcome', beside: besideOf(rows, at, outcomeAsPop) }}
    >
      <Section name={say('reached')}>
        <Words bold>{say('reachedUnknown')}</Words>
      </Section>
      {why && (
        <Fact label={say('whyTitle')}>
          <Why why={why} />
        </Fact>
      )}
      {!!bets.length && (
        <Section name={say('bet')} count={bets.length}>
          {bets.map((bet, index) => (
            <Group gap={index ? 16 : 0} key={bet.id} text={nameOf(bet)}>
              {bet.pieces.length ? (
                lines(bet.pieces)
              ) : (
                <Words tone="muted">{say(incomplete ? 'partialRead' : 'noPieces')}</Words>
              )}
            </Group>
          ))}
        </Section>
      )}
      {direct.length > 0 && <Group text={say('directPieces')}>{lines(direct)}</Group>}
    </PopView>
  );
}
