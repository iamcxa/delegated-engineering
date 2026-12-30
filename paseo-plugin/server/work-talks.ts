import { isAbsolute } from 'node:path';

export function workPrompt(said: string, context: string, de: string, press: string) {
  if (!isAbsolute(de) || /[\r\n]/.test(de) || !/^[a-f0-9]{32}$/.test(press)) throw new Error('Invalid reply command');
  const command = `'${de.replaceAll("'", "'\\''")}' fleet reply ${press}`;
  return [
    said,
    '',
    context,
    '',
    'Send your answer to Bridge on stdin with this command:',
    command,
    'If the command cannot run, answer in this chat as usual.',
  ].join('\n');
}
