import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { useNext } from './answering.tsx';
import { IconButton } from './acts.tsx';
import { Blocks } from './blocks.tsx';
import { PopView, besideOf } from './frame.tsx';
import { servedBy } from './served.ts';
import {
  ago,
  clock,
  counted,
  isOver,
  lastOf,
  nameOf,
  overWord,
  stageName,
  stepAt,
  unitWord,
  whenOf,
  type Unit,
} from './model.ts';
import { Words, useScreen, type Tone } from './parts.tsx';
import { pieceAsPop, useDoing, usePieces } from './progress.tsx';
import { Pulse } from './pulse.tsx';
import { StepRow, Why } from './purpose.tsx';
import { Fact, Group } from './rows.tsx';
import { AskedOf, Facts, Known, StepBody } from './step.tsx';
import { askedBy, inTurn, movesOf, piecesOf, type Piece, type State } from './view.ts';
import { AskBlock, useAsked } from './waiting-list.tsx';
import { Way, Who } from './who.tsx';
import type { Word } from './words.ts';

// Its state in the first line under the name, with its mark and what goes with it.
function Standing({ mark, text, tone, more }: { mark?: ReactNode; text: string; tone?: Tone; more?: string | false }) {
  return (
    <View testID="work-state" style={{ flexDirection: 'row', gap: 8 }}>
      {mark && <View style={{ height: 23, justifyContent: 'center' }}>{mark}</View>}
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
        <Words as="title" tone={tone} bold>
          {text}
        </Words>
        {more && (
          <Words tone="soft" style={{ lineHeight: 23 }}>
            {more}
          </Words>
        )}
      </View>
    </View>
  );
}

// What is stuck, since when, and who or what moves it. `named`: it is one step of several.
function Stuck({ step, named }: { step: Step; named: boolean }) {
  const { chinese, say, work } = useScreen();
  const { by, stage, waits_for } = step;
  const time = ago(step.state_since ?? step.updated, work.at, say);
  const said = stage && say('stageSaid', { stage: stageName(stage, chinese) });
  const note = (text: string) => (
    <Words as="note" tone="soft">
      {text}
    </Words>
  );
  return (
    <View>
      <Standing
        mark={<Pulse state="stuck" size={14} />}
        text={say('stuckFor', { time })}
        tone="danger"
        more={named && nameOf(step)}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, marginTop: 4 }}>
        {waits_for ? (
          note(say('behind', { name: waits_for }))
        ) : (
          <>
            {by && note(say('moverFirst'))}
            <Who by={by} gone={say(by ? 'moverGone' : 'noMover')} />
          </>
        )}
        {said && note(said)}
      </View>
    </View>
  );
}

const plain: Record<Exclude<State, 'announced' | 'paused' | 'noting' | 'done' | 'next'>, Word> = {
  moving: 'working',
  stuck: 'stuck',
  his: 'waiting',
  told: 'youAnswered',
  lost: 'askedGone',
  old: 'untouched',
};
function usePlain() {
  const { say } = useScreen();
  const { notedIn } = useAsked();
  return ({ unit, state, steps }: Piece) => {
    if (state === 'announced') {
      const eta = steps.find(step => step.state === 'announced')?.eta;
      return say('announced', { time: clock(eta ?? lastOf(unit)) });
    }
    if (state === 'paused')
      return say('paused', { name: steps.find(step => step.state === 'paused')?.waits_for ?? '' });
    if (state === 'noting') return say(notedIn(steps) ?? 'taking');
    if (state === 'done') return say(overWord(unit));
    return say(state === 'next' ? unitWord(unit) : plain[state]);
  };
}

// Where it stands, in this order: what waits for him, with the way to answer; what moves; and what is stuck.
function Now({ piece, stuck }: { piece: Piece; stuck?: Step }) {
  const { colors, phone, say, work } = useScreen();
  const { asks } = useAsked();
  const [doing, next, textOf] = [useDoing(), useNext(), usePlain()];
  const { state, steps, unit } = piece;
  const waits = askedBy(steps, asks).flatMap(key => work.boards.questions.find(entry => entry.key === key) ?? []);
  const [taken] = steps.flatMap(step => next(step) ?? []);
  const check = (color: string) => <Icon name="Check" size={16} color={color} />;
  const goes = {
    moving: { mark: <Pulse state="working" size={14} />, more: doing(piece, asks) },
    told: { mark: check(colors.foreground), more: taken && say('nextIs', { name: taken }) },
    done: { mark: check(colors.statusSuccess), more: undefined },
  }[state as 'moving'] as { mark: ReactNode; more?: string } | undefined;
  // His questions say it themselves.
  const said = (state === 'his' && waits.length > 0) || (state === 'stuck' && !!stuck);
  return (
    <View style={{ gap: 12 }}>
      <AskBlock questions={waits} />
      {!said && <Standing text={textOf(piece)} {...goes} />}
      {stuck && <Stuck step={stuck} named={unit.kind === 'purpose'} />}
      {unit.kind === 'purpose' && counted(steps).all > 1 && (
        // On a phone its place to press is higher than the gap, and a row that he may press can end above.
        <View style={{ marginTop: phone ? 6 : 0 }}>
          <Blocks steps={steps} board={unit.row.board} id={unit.id} />
        </View>
      )}
    </View>
  );
}

// Why it is done, and the outcome and the bet it stands under.
function For({ piece: { unit } }: { piece: Piece }) {
  const { open, say, work } = useScreen();
  const { outcome, bet } = servedBy(work, unit.row);
  return (
    <>
      <Fact label={say('whyTitle')}>
        <Why why={unit.row.why} />
      </Fact>
      <Fact label={say('outcome')}>
        {outcome ? (
          <Way
            testID="work-serves"
            to="right"
            text={nameOf(outcome)}
            onPress={() => open({ kind: 'outcome', id: outcome.id })}
          />
        ) : (
          <Words as="note" tone="muted">
            {say('off')}
          </Words>
        )}
      </Fact>
      {bet && <Fact label={say('bet')}>{nameOf(bet)}</Fact>}
    </>
  );
}

function Whole({ piece, stuck }: { piece: Piece & { unit: { kind: 'purpose' } }; stuck?: Step }) {
  const { say } = useScreen();
  const { asks } = useAsked();
  const doing = useDoing()(piece, asks);
  const { row } = piece.unit;
  // What stands above says it of the rest.
  const now = !['moving', 'noting', 'told', 'done', 'stuck'].includes(piece.state);
  return (
    <>
      <Known>
        {now && (doing || piece.state !== 'his') && <Fact label={say('nowDoing')}>{doing ?? say('noDoing')}</Fact>}
        <For piece={piece} />
        <Fact label={say('who')}>
          <Who side="right" by={row.by} gone={say(row.by ? 'moverGone' : 'notWritten')} />
        </Fact>
      </Known>
      <Group text={say('stepsTitle')}>
        {inTurn(row.steps).map(step => (
          <StepRow key={step.id} purpose={row} step={step} told={step === stuck} />
        ))}
      </Group>
      <AskedOf steps={row.steps} />
    </>
  );
}

// Everything about one piece of work, from any page: where it stands, why it is done, and its steps or its own course.
export function WorkView({ whole }: { whole: Unit }) {
  const { id } = whole;
  const { open, place, say, show, work } = useScreen();
  const asked = useAsked();
  const { now } = usePieces();
  const [piece] = piecesOf(work, { kind: 'work', unit: whole }, asked);
  const { unit, steps } = piece;
  const { all, done } = counted(steps);
  const { stuck } = movesOf(steps, asked.asks);
  const alone = place.kind === 'work' && place.unit.id === id;
  const lone = unit.kind === 'lone' && stepAt(work, unit.row.board, unit.row.id);
  const goThere = () => {
    open(null);
    show(id);
  };
  return (
    <PopView
      title={nameOf(unit.row)}
      bits={[
        unit.kind === 'purpose' && say('stepsOfDone', { all, done }),
        say('lastMove', { time: whenOf(lastOf(unit), work.at, say) }),
      ]}
      foot={{
        unit: 'unitWork',
        beside: besideOf(
          now,
          now.findIndex(entry => entry.unit.id === id),
          pieceAsPop,
        ),
        act: !alone && (
          <IconButton
            shown
            act="only"
            testID="work-only-this"
            word={say('onlyDoes')}
            short={say('only')}
            onPress={goThere}
          />
        ),
      }}
    >
      <Now piece={piece} stuck={stuck} />
      {unit.kind === 'purpose' && <Whole piece={{ ...piece, unit }} stuck={stuck} />}
      {lone && (
        <StepBody found={lone}>
          <Known>
            <For piece={piece} />
            <Facts step={lone.step} stands={!isOver(unit.state)} />
          </Known>
        </StepBody>
      )}
    </PopView>
  );
}
