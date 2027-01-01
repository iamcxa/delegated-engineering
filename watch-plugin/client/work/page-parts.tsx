import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Step } from '../../shared/work.ts';
import { clock, lasted, nameOf, ownersOf, stepsIn, stageName, stagesOf, type Unit } from './model.ts';
import { Words, useScreen } from './parts.tsx';
import { Fact, Small, type Bit } from './rows.tsx';
import { Section } from './section.tsx';
import { servedBy } from './served.ts';
import { historyStatus } from './notices.ts';
import { useSigners, type Stands } from './stands.tsx';
import { Why } from './purpose.tsx';
import { Mild, Way, Who } from './who.tsx';

// What the page of a piece of work and that of a step have in common, in the same words and order.

// Who holds it.
export function HeldBy({ by }: { by: string | null }) {
  const { say } = useScreen();
  return <Who by={by} as="heldBy" gone={say(by ? 'moverGone' : 'noMover')} style={{ maxWidth: 262 }} />;
}
// Who holds a piece of work, or, where nobody alone does, who was at it.
export function HolderOf({ unit }: { unit: Unit }) {
  const { say, work } = useScreen();
  const { holds, signers } = ownersOf(work, unit.row);
  const name = useSigners()(unit) ?? '';
  if (unit.record && (!unit.record.legacy || !stepsIn(unit).some(step => step.mirror_owner !== undefined)))
    return <HeldBy by={unit.record.owner} />;
  const [one, more] = signers;
  if (holds || !one) return <HeldBy by={holds ?? null} />;
  const style = { maxWidth: 262 };
  if (more) return <Mild mark="agent" name={say('workedOn', { name })} style={style} />;
  return <Who by={one} as="workedOn" gone={say('moverGone')} style={style} />;
}
// How long it took, or takes until now; nothing for what has not begun.
export function Took({
  from,
  to,
  over,
  since,
}: {
  since?: boolean;
  from?: string | null;
  to?: string | null;
  over: boolean;
}) {
  const { say, work } = useScreen();
  if (!from || (over && !to)) return null;
  const time = lasted(from, to ?? work.at, say);
  return (
    <Mild
      mark="clock"
      after={
        since
          ? say('startedOn', { date: clock(from).split(' ')[0] })
          : over
            ? say('stageTook', { time })
            : say('tookSoFar', { used: time })
      }
      style={{ flexShrink: 0 }}
    />
  );
}

// How it stands, in one line, and under it what is known of that.
export function NowPart({
  stands,
  placement,
  blocked,
  step,
  sign,
  done,
  more = [],
  children,
}: {
  stands: Stands;
  placement?: string;
  blocked: boolean;
  step?: string;
  sign: ReactNode;
  done: boolean;
  more?: Bit[];
  children?: ReactNode;
}) {
  const { colors, say, wide } = useScreen();
  const { state, when } = stands;
  const [text, tone] = state && typeof state === 'object' ? [state.text, state.tone] : [state || '', undefined];
  const mark = done ? <Icon name="Check" size={16} color={colors.foreground} /> : sign;
  return (
    <Section name={say('nowDoing')}>
      <View testID="work-state" style={{ flexDirection: 'row', gap: 8 }}>
        {mark && <View style={{ height: 23, justifyContent: 'center' }}>{mark}</View>}
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: blocked ? 'nowrap' : 'wrap', columnGap: 8 }}>
          <Words tone={tone} bold>
            {placement ?? text}
          </Words>
          {placement && placement !== text && text !== step && <Words tone={tone ?? 'muted'}>{text}</Words>}
          {step && step !== (placement ?? text) && (
            <Words lines={wide ? undefined : 1} style={blocked ? { flexShrink: 1 } : { flexGrow: 1, flexBasis: 104 }}>
              {step}
            </Words>
          )}
          {when && (
            <Words tone="muted" style={{ lineHeight: 21 }}>
              {blocked ? `· ${when}` : when}
            </Words>
          )}
        </View>
      </View>
      <Small as="body" tone="muted" bits={[...stands.more, ...more]} />
      {children}
    </Section>
  );
}

// Where the card of a step is among the stages of its workflow: those behind it, where it is, and what comes.
function useFlow() {
  const { chinese, say, work } = useScreen();
  return ({ card, stage_of_card: at }: Step) => {
    if (!at) return undefined;
    const stages = stagesOf(work, card);
    const here = stages.indexOf(at);
    const line = here < 0 ? [at] : stages;
    if (line.length < 2) return say('flowAt', { at: stageName(at, chinese) });
    const name = (stage: string) =>
      chinese && (stage === 'build' || stage === 'verify')
        ? say(stage === 'build' ? 'flowBuild' : 'flowVerify')
        : stageName(stage, chinese);
    return line.map((stage, index) => ({ name: name(stage), done: index < here, now: index === here }));
  };
}

// Why it is done, and the outcome and the bet it stands under; nothing where none of that is recorded.
export function WhyPart({
  row,
  step,
}: {
  step?: Step;
  row: Parameters<typeof servedBy>[1] & { why: Parameters<typeof Why>[0]['why'] | null };
}) {
  const screen = useScreen();
  const { open, say, work, colors } = screen;
  const { outcome, bet } = servedBy(work, row, step?.card);
  const flow = useFlow();
  const stages = step && flow(step);
  return (
    <Section name={say('whyTitle')}>
      {row.why && <Why why={row.why} />}
      {outcome && (
        <Fact label={say('outcome')}>
          <Way testID="work-serves" text={nameOf(outcome)} onPress={() => open({ kind: 'outcome', id: outcome.id })} />
        </Fact>
      )}
      <Fact label={say('bet')}>
        {bet ? (
          nameOf(bet)
        ) : (
          <Words as="note" tone="muted">
            {say(historyStatus(screen) ?? 'noBetYet')}
          </Words>
        )}
      </Fact>
      {stages && (
        <Fact label={say('workflowLine')}>
          {typeof stages === 'string' ? (
            stages
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {stages.map(({ name, done, now }, i) => (
                <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {i > 0 && <Words tone="muted">›</Words>}
                  <Words bold={now} tone={now ? 'plain' : 'muted'}>
                    {name}
                  </Words>
                  {done && <Icon name="Check" size={12} color={colors.statusSuccess} />}
                </View>
              ))}
            </View>
          )}
        </Fact>
      )}
    </Section>
  );
}
