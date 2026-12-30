// The fields of `talk` in paseo-plugin/shared/discussion.ts, and what the board needs beside them.
export type Question = {
  id: string; agent: string; asked: string; sent: string | null; settled: string | null; said: string; answer: string | null
  state: 'asking' | 'answered'; via: 'board'; about: string | null; before: string | null; error: string | null
  cards: string[]; board: string; opened: boolean
}
export function questionsFile(map: string): string
export function readQuestions(map: string): Question[]
export function changeQuestions<T>(map: string, change: (entries: Question[]) => T, lies?: string[]): Promise<T>
