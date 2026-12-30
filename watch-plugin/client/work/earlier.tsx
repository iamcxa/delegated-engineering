import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { askedRead } from '../../shared/asked.ts';
import type { Question } from '../../shared/work.ts';
import { answerText } from './model.ts';
import { useScreen } from './parts.tsx';
import { QuestionRow } from './rows.tsx';

// The place where a question was talked about before, when the agent that asks named one.
export function Earlier({ question }: { question: Question }) {
  const { say, workspaceId } = useScreen();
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
  return (
    <QuestionRow
      question={found}
      title={say('earlier', { title: found.title ?? found.id })}
      bits={[say('youSaid', { answer: answer.picked || answer.words || '' })]}
    />
  );
}
