import type { FlowAction } from '../../workflow-core/writer/actions.mjs';
import type actions from '../../workflow-core/writer/actions.json';

type Fields<A> = {
  // biome-ignore lint/complexity/noBannedTypes: `{} extends Pick<A, K>` is how a type asks whether K is optional
  [K in Exclude<keyof A, 'kind'> & string]-?: {} extends Pick<A, K> ? `${K}?` : K;
}[Exclude<keyof A, 'kind'> & string];

type Writer = {
  [A in FlowAction as A['kind']]: Fields<A>;
};
type Help = {
  [K in keyof typeof actions]: keyof (typeof actions)[K]['fields'];
};

type Same<A extends B, B> = A;
export type AllActionsDocumented = Same<Help, Writer>;
export type AllActionsImplemented = Same<Writer, Help>;
