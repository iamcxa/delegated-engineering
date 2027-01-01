import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { agentText, titleOfPractice, type Practice } from '../../shared/practices.ts';
import type { Work } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useRemoval } from './away.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { besideOf, PopView } from './frame.tsx';
import { calledOf, cardsOf, clock, dayTime, nameOf } from './model.ts';
import { useScreen, Words, type Pop } from './parts.tsx';
import type { PracticeBook } from './practice-book.ts';
import { Empty, Row, Small, type Bit } from './rows.tsx';
import { Section } from './section.tsx';
import { Mild, Quiet, useConversation } from './who.tsx';
import { OwnBox } from './writing.tsx';

const page = ({ id }: Practice): Pop => ({ kind: 'practice', id });
function closedWork({ tickets, purposes }: Work['boards'], slug: string) {
  const card = `dev/${slug}`;
  const matches = [
    ...tickets.filter(row => row.card === card || row.root === card),
    ...purposes.flatMap(row => row.steps.filter(step => cardsOf(row, step).includes(card))),
  ];
  if (matches.length !== 1) return;
  const [step] = matches;
  const name = nameOf(step).trim();
  if (name && name !== slug && !name.includes(card) && !name.includes(`${slug}.md`)) return { id: step.id, name };
}

function useOrigin(row: Practice) {
  const { say, work } = useScreen();
  const source = row.source;
  const correction = source?.kind === 'correction' ? source : null;
  const agent = correction?.agent;
  const name = correction?.name || (agent && calledOf(work, agent, say));
  const at = correction ? correction.at : row.versions[0].at;
  let from = name && say('practiceFrom', { name });
  if (source?.kind === 'close') {
    const task = closedWork(work.boards, source.slug);
    from = task ? say('practiceClose', task) : say('practiceCompleted');
  }
  return { from, agent, name, quote: correction?.quote, time: at && dayTime(at, work.at, say) };
}

export function PracticeCount({
  row,
  alone,
  undoEdit,
}: {
  row: Practice;
  alone?: boolean;
  undoEdit?: (text: string) => void;
}) {
  const { practices: book, open, say } = useScreen();
  const held = book?.held(row.id);
  if (!book || !held?.press) return null;
  const { said, words, press } = held;
  const act = say(said === 'rewrite' ? 'practiceReplacing' : said === 'restore' ? 'putBack' : 'tookAway');
  const back = () => book.cancel(row.id, press, words, undoEdit);
  return (
    <Counting
      key={press}
      name={`practice ${row.id}`}
      testID="practice-count"
      alone={alone}
      counts={{ left: book.left(held.due) }}
      back={{ word: say('takeBackOne', { id: row.id }), press: back }}
      line={soon =>
        alone ? (
          <View style={{ flex: 1 }}>
            <Small as="note" bits={[soon, act]} />
          </View>
        ) : (
          <NumberedLine id={row.id} title={words ?? titleOfPractice(row)} onPress={() => open(page(row))}>
            <Small bits={[soon, act]} />
          </NumberedLine>
        )
      }
    />
  );
}

function Restore({ row }: { row: Practice }) {
  const { practices: book, say } = useScreen();
  return (
    <IconButton
      act="putBack"
      testID="practice-restore"
      word={say('putBackOne', { name: row.id })}
      short={say('putBackShort')}
      off={book?.busy(row.id)}
      onPress={() => book?.edit(row, 'restore')}
    />
  );
}

export function PracticeRow({ row, removed = false }: { row: Practice; removed?: boolean }) {
  const { practices: book, say, work } = useScreen();
  const { from, quote, time } = useOrigin(row);
  const held = book?.held(row.id);
  if (held) return <PracticeCount row={row} />;
  const latest = row.versions.at(-1);
  const edited = row.versions.length > 1;
  const bits: Bit[] = removed
    ? [say('tookAway'), row.removedAt ? dayTime(row.removedAt, work.at, say) : say('practiceUnknown')]
    : edited
      ? [say('practiceEdited'), latest?.at && dayTime(latest.at, work.at, say)]
      : [from, time];
  if (!removed && !latest?.en) bits.unshift({ text: say('practicePending'), tone: 'warning' });
  if (book?.lost(row.id)) bits.push({ text: say('practiceLost'), tone: 'danger' });
  return (
    <Row
      testID={`practice-row-${row.id}`}
      id={row.id}
      quiet={removed}
      title={titleOfPractice(row)}
      bits={bits}
      under={[!removed && !edited && quote && say('practiceQuote', { quote })]}
      pop={page(row)}
      act={removed && <Restore row={row} />}
    />
  );
}

export function PracticesList() {
  const { practices } = useScreen();
  return practices && <PracticesPage book={practices} />;
}
export function PracticesPage({ book }: { book: PracticeBook }) {
  const { say } = useScreen();
  const latest = useRef(book);
  latest.current = book;
  useEffect(() => {
    latest.current.visit();
  }, []);
  const group = (name: string, rows: Practice[]) =>
    rows.length > 0 && (
      <Section name={name} count={rows.length}>
        {rows.map(row => (
          <PracticeRow key={row.id} row={row} />
        ))}
      </Section>
    );
  return (
    <PopView title={say('tabPractices')} bits={[]}>
      {book.failed && <Words tone="danger">{say('practiceReadFailed')}</Words>}
      {book.loading ? (
        !book.failed && <Empty text={say('practiceLoading')} />
      ) : book.active.length ? (
        <Words as="note" tone="muted">
          {say('practiceIntro')}
        </Words>
      ) : (
        !book.failed && <Empty text={say('practiceEmpty')} />
      )}
      {group(say('practiceNew'), book.fresh)}
      {group(say('practiceSeen'), book.seen)}
      {!!book.now && (
        <Words as="small" tone="muted" style={{ marginTop: 20 }}>
          {say('readAt', { time: clock(new Date(book.now).toISOString()) })}
        </Words>
      )}
    </PopView>
  );
}

function Origin({ row }: { row: Practice }) {
  const { say } = useScreen();
  const { agent, name, from, time } = useOrigin(row);
  const { here, press } = useConversation(agent);
  const go = press && name ? { hint: say('goTo', { name }), testID: 'practice-open-chat', press } : undefined;
  return (
    <Quiet>
      {from && (
        <Mild mark="talk" name={from} go={go} after={go || here ? ` · ${here ?? say('goToShort')}` : undefined} />
      )}
      {time && <Mild mark="clock" name={time} />}
    </Quiet>
  );
}

function Versions({ row }: { row: Practice }) {
  const { say, work, colors } = useScreen();
  const { quote, time } = useOrigin(row);
  return (
    <>
      {row.source?.kind !== 'close' && (
        <Section name={say('practiceSaid')}>
          {quote ? (
            <View style={{ alignSelf: 'flex-end', maxWidth: '90%', gap: 4 }}>
              {time && (
                <Words as="small" tone="muted" style={{ alignSelf: 'flex-end' }}>
                  {say('youAt', { time })}
                </Words>
              )}
              <View
                style={{
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  backgroundColor: colors.surface2,
                }}
              >
                <Words>{quote}</Words>
              </View>
            </View>
          ) : (
            <Words as="note" tone="muted">
              {say('practiceUnknown')}
            </Words>
          )}
        </Section>
      )}
      <Section name={say('practiceEnglish')}>
        <Words tone="soft">{agentText(row)}</Words>
      </Section>
      {row.versions.length > 1 && (
        <Section name={say('line')}>
          {row.versions
            .map((v, i) => (
              <Row
                key={v.at ?? 'old'}
                title={say(i ? 'practiceEdited' : 'practiceAdded')}
                bits={[v.at ? dayTime(v.at, work.at, say) : say('practiceUnknown')]}
                under={[i < row.versions.length - 1 && say('practiceWas', { words: v.zh ?? v.en ?? '' })]}
              />
            ))
            .reverse()}
        </Section>
      )}
    </>
  );
}

function PracticeState({ row }: { row: Practice }) {
  const { say, practices } = useScreen();
  const current = row.versions.at(-1);
  const failed = current?.translation === 'failed';
  const retrying = practices?.retrying(row.id);
  const state = !row.active ? 'practiceRemoved' : !current?.en ? 'practicePending' : 'practiceRead';
  return (
    <View style={{ gap: 6 }}>
      <Words>
        <Words bold>{say(row.active ? 'practiceActive' : 'tookAway')}</Words>
        {'  '}
        <Words tone="soft">{say(state)}</Words>
        {state === 'practiceRead' && row.rev > 1 && <Words tone="soft"> {say('practiceRestart')}</Words>}
      </Words>
      {failed && current.en && (
        <Words as="note" tone="warning">
          {say('practiceNoChinese')}
        </Words>
      )}
      {row.active && (failed || !current?.en || retrying) && (
        <IconButton
          act="retry"
          look="row"
          testID="practice-retry"
          word={say('practiceRetry')}
          short={say('practiceRetry')}
          off={retrying || practices?.busy(row.id)}
          onPress={() => practices?.retry(row.id)}
        />
      )}
      {!failed && practices?.lost(row.id) && (
        <Words as="note" tone="danger">
          {say('practiceLost')}
        </Words>
      )}
    </View>
  );
}

function RewriteButtons({
  valid,
  busy,
  cancel,
  send,
}: {
  valid: boolean;
  busy: boolean;
  cancel: () => void;
  send: () => void;
}) {
  const { say } = useScreen();
  return (
    <>
      <IconButton
        act="keep"
        testID="practice-cancel"
        word={say('practiceCancel')}
        short={say('practiceCancel')}
        onPress={cancel}
      />
      <IconButton
        act="send"
        testID="practice-replace"
        word={say(valid ? 'practiceReplace' : 'sendNoWords')}
        short={say(valid ? 'practiceReplace' : 'sendNoWords')}
        off={!valid || busy}
        onPress={send}
      />
    </>
  );
}

function PracticeDetail({ row, book }: { row: Practice; book: PracticeBook }) {
  const { say, work } = useScreen();
  const [draft, setDraft] = useState<{ words: string; rev: number }>();
  const held = book.held(row.id);
  const title = titleOfPractice(row);
  const busy = book.busy(row.id);
  const removal = useRemoval(row.id, say('practiceTakeOut'), 'backPractice', !!draft || !row.active || busy, () =>
    book.edit(row, 'remove'),
  );
  const begin = (words: string) => setDraft({ words, rev: row.rev });
  const failed = book.of(row.id);
  const retry = failed?.state === 'failed' && failed.words;
  const discard = () => {
    book.discard(row.id);
    setDraft(undefined);
  };
  const send = () => {
    if (!draft?.words.trim() || busy) return;
    discard();
    if (draft.words !== title) book.edit({ ...row, rev: draft.rev }, 'rewrite', draft.words);
  };
  const beside = !draft && row.active ? besideOf(book.active, book.active.indexOf(row), page) : undefined;
  const editing = draft && (
    <OwnBox
      testID="practice-words"
      label={say('practiceLabel')}
      hint={say('practiceHint')}
      focus
      box={{ value: draft.words, onChange: words => setDraft({ ...draft, words }) }}
      send={send}
    />
  );
  const act = draft ? (
    <RewriteButtons valid={!!draft.words.trim()} busy={busy} cancel={discard} send={send} />
  ) : row.active ? (
    <IconButton
      act="rewrite"
      testID="practice-rewrite"
      word={say('practiceRewrite')}
      short={say('practiceRewrite')}
      off={busy}
      onPress={() => begin(book.draftOf(row.id) || retry || title)}
    />
  ) : (
    <Restore row={row} />
  );
  return (
    <PopView
      title={held?.words ?? title}
      tools={removal.tool}
      quiet={<Origin row={row} />}
      above={editing || removal.box}
      foot={{ unit: 'practiceUnit', beside, act: !held && act }}
    >
      {!row.active && row.removedAt && (
        <Words as="note" tone="muted">
          {say('youTook', { time: dayTime(row.removedAt, work.at, say) })}
        </Words>
      )}
      <Section name={say('nowDoing')}>
        {held ? <PracticeCount row={row} alone undoEdit={begin} /> : <PracticeState row={row} />}
      </Section>
      <Versions row={row} />
    </PopView>
  );
}
export function PracticeView({ id }: { id: string }) {
  const { practices: book } = useScreen();
  const row = book?.rows.find(r => r.id === id);
  const latest = useRef(book);
  latest.current = book;
  const fresh = row?.active && !row.seen;
  useEffect(() => {
    if (fresh) latest.current?.markSeen(id);
  }, [id, fresh]);
  return row && book ? <PracticeDetail row={row} book={book} /> : null;
}
