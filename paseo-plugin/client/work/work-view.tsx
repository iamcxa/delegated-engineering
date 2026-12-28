import type { Step } from '../../shared/work.ts';
import { Close, FootBar, PopView, besideOf } from './frame.tsx';
import { servedBy } from './served.ts';
import { ago, clock, counted, isOver, lastOf, nameOf, overWord, stepAt, unitWord, whenOf, type Unit } from './model.ts';
import { useScreen } from './parts.tsx';
import { pieceAsPop, useDoing, useMover, usePieces } from './progress.tsx';
import { Bar, StepRow, Why } from './purpose.tsx';
import { Fact, Group, Row, type Bit } from './rows.tsx';
import { StepBody } from './step.tsx';
import { askedBy, inTurn, movesOf, piecesOf, type Piece, type State } from './view.ts';
import { WaitingRow, useAsked } from './waiting-list.tsx';
import type { Word } from './words.ts';
import { Button } from './writing.tsx';

const words: Record<Exclude<State, 'announced' | 'paused' | 'done'>, Word> = {
  moving: 'working',
  stuck: 'stuck',
  his: 'waiting',
  told: 'youAnswered',
  lost: 'askedGone',
  next: 'todo',
  old: 'untouched',
};
function useStateBit({ unit, state, steps }: Piece): Bit {
  const { say, work } = useScreen();
  const { stuck } = movesOf(steps, new Set());
  if (state === 'stuck' && stuck) {
    const time = ago(stuck.state_since ?? stuck.updated, work.at, say);
    return { text: say('stuckFor', { time }), tone: 'danger' };
  }
  if (state === 'announced') {
    const eta = steps.find(step => step.state === 'announced')?.eta;
    return say('announced', { time: clock(eta ?? lastOf(unit)) });
  }
  if (state === 'paused') return say('paused', { name: steps.find(step => step.state === 'paused')?.waits_for ?? '' });
  if (state === 'done') return say(overWord(unit));
  if (state === 'next') return say(unitWord(unit));
  const tone = { stuck: 'danger', his: 'his' } as const;
  return { text: say(words[state]), tone: tone[state as 'stuck'] ?? 'muted' };
}

// The outcome a piece of work is for, and the bet it stands under.
function Serves({ piece }: { piece: Piece }) {
  const { say, work } = useScreen();
  const { outcome, bet } = servedBy(work, piece.unit.row);
  if (!outcome) return null;
  return (
    <Group text={say('servesOutcome')}>
      <Row
        testID="work-serves"
        title={nameOf(outcome)}
        bits={[bet && say('betNamed', { name: nameOf(bet) })]}
        pop={{ kind: 'outcome', id: outcome.id }}
      />
    </Group>
  );
}

function Steps({ piece, stuck }: { piece: Piece; stuck?: Step }) {
  const { say, work } = useScreen();
  const { unit } = piece;
  if (unit.kind === 'lone') {
    const found = stepAt(work, unit.row.board, unit.row.id);
    return found && <StepBody found={found} />;
  }
  return (
    <Group text={say('stepsTitle')}>
      {inTurn(unit.row.steps).map(step => (
        <StepRow key={step.id} purpose={unit.row} step={step} told={step === stuck} />
      ))}
    </Group>
  );
}

// Everything about one piece of work, from any page: what it does now, why, what it waits for, and its steps.
export function WorkView({ whole }: { whole: Unit }) {
  const { id } = whole;
  const { open, place, say, show, work } = useScreen();
  const asked = useAsked();
  const { asks } = asked;
  const { now } = usePieces();
  const [doing, mover] = [useDoing(), useMover()];
  const [piece] = piecesOf(work, { kind: 'work', unit: whole }, asked);
  const state = useStateBit(piece);
  const { unit, steps } = piece;
  const { row } = unit;
  const { all, done } = counted(steps);
  const { stuck } = movesOf(steps, asks);
  const waits = askedBy(steps, asks).flatMap(key => work.boards.questions.find(entry => entry.key === key) ?? []);
  const what = doing(piece, asks);
  const alone = place.kind === 'work' && place.unit.id === id;
  const goThere = () => {
    open(null);
    show(id);
  };
  return (
    <PopView
      title={nameOf(row)}
      bits={[
        state,
        unit.kind === 'purpose' && say('stepsOfDone', { all, done }),
        say('lastMove', { time: whenOf(lastOf(unit), work.at, say) }),
      ]}
      foot={
        <FootBar
          unit="unitWork"
          beside={besideOf(
            now,
            now.findIndex(entry => entry.unit.id === id),
            pieceAsPop,
          )}
        >
          {alone ? <Close /> : <Button testID="work-only-this" label={say('only')} onPress={goThere} />}
        </FootBar>
      }
    >
      {unit.kind === 'purpose' && all > 1 && <Bar steps={steps} />}
      {unit.kind === 'purpose' && stuck && <Fact label={say('stuck')}>{[nameOf(stuck), mover(stuck)].join('　')}</Fact>}
      {unit.kind === 'purpose' && !isOver(unit.state) && <Fact label={say('nowDoing')}>{what ?? say('noDoing')}</Fact>}
      <Fact label={say('whyTitle')}>
        <Why why={row.why} />
      </Fact>
      {!servedBy(work, row).outcome && <Fact label={say('outcome')}>{say('off')}</Fact>}
      <Serves piece={piece} />
      {waits.length > 0 && (
        <Group text={say('waiting')}>
          {waits.map(question => (
            <WaitingRow key={question.key} question={question} lead={question === waits[0]} inWork />
          ))}
        </Group>
      )}
      <Steps piece={piece} stuck={stuck} />
    </PopView>
  );
}
