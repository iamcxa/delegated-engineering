import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

// The bytes of one picture that a question attaches, by its place among the files.
export const pictureRead = defineRpc({
  name: 'work.picture.read',
  input: z.object({ workspaceId: z.string(), key: z.string(), asked: z.string(), index: z.number().int().min(0) }),
  output: z.instanceof(Uint8Array),
});
