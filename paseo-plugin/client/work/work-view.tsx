import type { Purpose } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { PopView, besideOf } from './frame.tsx';
import { ahead, doneAt, isOver, nameOf, underWay, type Unit } from './model.ts';
import { HeldBy, NowPart, Took, WhyPart, useFlow } from './page-parts.tsx';
import { Words, useScreen } from './parts.tsx';
import { usePieces } from './pieces.ts';
import { pieceAsPop } from './progress.tsx';
import { CoursePart, StepRow } from './purpose.tsx';
import { Section } from './section.tsx';
import { useKept } from './stack.tsx';
import { signOf, usePieceStands } from './stands.tsx';
import { reportOf } from './step.tsx';
import { TimelinePart } from './timeline.tsx';
import { askedBy, piecesOf } from './view.ts';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { Quiet } from './who.tsx';

// Its steps: the way of them, those under way, and all of them in their order when he wants them.
function StepsPart({ purpose, whole }: { purpose: Purpose; whole: boolean }) {
  const { say } = useScreen();
  const [all, setAll] = useKept('steps', whole);
  const { board, steps } = purpose;
  const now = underWay(steps);
  const first = now.length ? now : ahead(steps).slice(0, 1);
  const shown = all ? steps : steps.filter(step => first.includes(step));
  const left = steps.length - first.length;
  return (
    <Section
      testID="work-steps"
      name={say('stepsTitle')}
      count={steps.length}
      folds={left > 0 ? { open: all, turn: setAll, more: say('moreSteps', { count: left }) } : undefined}
    >
      <CoursePart purpose={purpose} onAll={() => setAll(true)} />
      {shown.map(step => (
        <StepRow key={step.id} board={board} step={step} />
      ))}
    </Section>
  );
}

// Everything about one piece of work, from any page: where it stands, what waits for him, why it is done, its steps and
// what happened. `steps`: he wants to see all of these.
export function WorkView({ whole, steps: opened = false }: { whole: Unit; steps?: boolean }) {
  const { id } = whole;
  const { open, place, say, show, work } = useScreen();
  const asked = useAsked();
  const { open: rows } = usePieces();
  const pieceStands = usePieceStands();
  const flow = useFlow();
  const [piece] = piecesOf(work, { kind: 'work', unit: whole }, asked);
  const { state, steps, unit } = piece;
  const { row } = unit;
  const over = isOver(unit.state);
  const waits = askedBy(steps, asked.asks).flatMap(key => work.boards.questions.find(entry => entry.key === key) ?? []);
  const goThere = () => {
    open(null);
    show(id);
  };
  return (
    <PopView
      title={nameOf(row)}
      quiet={
        <Quiet>
          <HeldBy by={row.by} />
          <Took from={row.started} to={over ? (doneAt(unit) ?? row.finished) : null} over={over} />
        </Quiet>
      }
      tools={
        !(place.kind === 'work' && place.unit.id === id) && (
          <IconButton
            act="only"
            look="small"
            testID="work-only-this"
            word={say('onlyDoes')}
            short={say('only')}
            onPress={goThere}
          />
        )
      }
      foot={{
        unit: 'unitWork',
        beside: besideOf(
          rows,
          rows.findIndex(entry => entry.unit.id === id),
          pieceAsPop,
        ),
      }}
    >
      <NowPart
        stands={pieceStands(piece)}
        sign={signOf(state, 14)}
        done={state === 'done' && unit.state === 'done'}
        more={unit.kind === 'lone' ? [reportOf(unit.row), flow(unit.row)] : []}
      />
      <AskBlock questions={waits} />
      <WhyPart row={row} />
      {unit.kind === 'purpose' ? (
        <StepsPart purpose={unit.row} whole={opened} />
      ) : (
        <Section testID="work-steps" name={say('stepsTitle')}>
          <Words as="note" tone="muted">
            {say('notSplit')}
          </Words>
        </Section>
      )}
      <TimelinePart place={{ kind: 'work', unit }} />
    </PopView>
  );
}
