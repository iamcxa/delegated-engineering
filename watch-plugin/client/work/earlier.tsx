import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { askedRead } from '../../shared/asked.ts';
import type { Question } from '../../shared/work.ts';
import { answerText } from './model.ts';
import { useScreen, Press, Words } from './parts.tsx';

// The place where a question was talked about before, when the agent that asks named one.
export function Earlier({ question }: { question: Question }) {
  const { say, workspaceId, colors, open, wide } = useScreen();
  const read = useRpc(askedRead);
  const id = question.earlier?.split('#').at(-1);
  const found = useQuery({
    networkMode: 'always',
    queryKey: ['work-earlier', workspaceId, question.earlier],
    queryFn: () => read({ workspaceId, of: null, by: null, find: id ?? '', limit: 1000 }),
    enabled: !!id,
  }).data?.rows.find(row => row.key === question.earlier);
  const answer = found && answerText(found);
  if (!question.earlier || !found || !answer) return null;
  const choice = found.answer?.choice;
  const said =
    choice && answer.picked
      ? say('youChoseIt', { letter: choice, label: answer.picked })
      : say('youSaid', { answer: answer.picked || answer.words || '' });
  return (
    <Press
      testID={`work-question-${found.id}`}
      onPress={() => open({ kind: 'question', question: found })}
      hover={colors.surface2}
      style={{ paddingVertical: 6 }}
    >
      <Words as="small" tone="muted" lines={wide ? 1 : 2}>
        {say('earlierLabel')}{' '}
        <Words as="small" tone="muted" bold>
          {found.id}
        </Words>{' '}
        {found.title} {said}
      </Words>
    </Press>
  );
}
