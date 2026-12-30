import { View } from 'react-native';
import { nameOfNeed, type Told } from '../../shared/need.ts';
import { IconButton } from './acts.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { calledOf, dayTime } from './model.ts';
import { useNeeding, type InNeed } from './needing.tsx';
import { Words, useScreen, type Pop } from './parts.tsx';
import { Small } from './rows.tsx';
import type { Word } from './words.ts';

const whyNot: Partial<Record<Told['state'], Word>> = { gone: 'askMeGone', closed: 'askMeMoved' };

// The button that has the agent ask him. It says on hover what goes out, word for word.
export function AskMe({ inNeed: { need, said }, row }: { inNeed: InNeed; row?: boolean }) {
  const { say } = useScreen();
  const { tell } = useNeeding();
  return (
    <IconButton
      act="askMe"
      look="end"
      side={row ? 'left' : undefined}
      testID="work-ask-me"
      word={say('askMeDoes', { said })}
      short={say('askMe')}
      onPress={() => tell(need, said)}
    />
  );
}

export const nameOfTold = (told: Told) => `need ${nameOfNeed(told)}`;
// The row of a piece of work while he can take back that he told its agent to ask.
export function NeedCount({
  told,
  id,
  title,
  by,
  pop,
}: {
  told: Told;
  id: string;
  title: string;
  by: string | null;
  pop: Pop;
}) {
  const { open, popped, say, work } = useScreen();
  const { leftOf, takeBack } = useNeeding();
  return (
    <Counting
      testID="work-count-need"
      name={nameOfTold(told)}
      counts={{ left: leftOf(told.due) }}
      back={{ word: say('takeBack'), press: () => takeBack(told.id) }}
      line={soon => (
        <NumberedLine id={id} title={title} lines={popped ? undefined : 3} onPress={() => open(pop)}>
          <Small lines={2} bits={[soon, calledOf(work, by, say), told.said]} />
        </NumberedLine>
      )}
    />
  );
}

// On the page of a piece of work or a step: what it needs of him, and what he can do about it.
export function NeedPart({ inNeed }: { inNeed: InNeed }) {
  const { say, work } = useScreen();
  const { leftOf, lostOf, mayTell, of, pressedOf, takeBack } = useNeeding();
  const { away, need, said, what } = inNeed;
  const [told, pressed] = [of(need), pressedOf(need)];
  const line = (text: string) => <Words tone="soft">{text}</Words>;
  const open = mayTell(need);
  const went = open || told?.state === 'unsure' ? undefined : told;
  return (
    <View testID="work-need" style={{ marginTop: 6, gap: 2 }}>
      {what && <Words bold>{what}</Words>}
      {pressed && line(say(pressed.unheard ? 'unheard' : 'taking'))}
      {went?.state === 'held' ? (
        <Counting
          testID="work-count-need"
          name={nameOfTold(went)}
          counts={{ left: leftOf(went.due) }}
          back={{ word: say('takeBack'), press: () => takeBack(went.id) }}
          alone
          line={soon => (
            <View style={{ flex: 1, minWidth: 0, paddingVertical: 6 }}>
              <Small as="note" bits={[soon, went.said]} />
            </View>
          )}
        />
      ) : (
        went && line(say('toldAt', { time: dayTime(went.at, work.at, say), said: went.said }))
      )}
      {told?.state === 'unsure' && <Words tone="danger">{say('unsure')}</Words>}
      {open && (lostOf(need) || told) && (
        <Words tone="danger">{say((told && whyNot[told.state]) ?? 'askMeLost')}</Words>
      )}
      {open && line(away ? say('askMeAway') : say('willSend', { said }))}
      {open && !away && (
        <View style={{ alignSelf: 'flex-start', marginTop: 6 }}>
          <AskMe inNeed={inNeed} />
        </View>
      )}
    </View>
  );
}
