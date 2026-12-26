import * as scope from '../client/scope.ts';

export const legacyScope = {
  ...scope,
  scheduleScope: () => ({ looking: false, failed: 0, inScope: () => true }),
  scheduleInScope: () => true,
  agentLookup: () => ({ state: 'found', workspaceId: 'none', archived: false }),
};
export const legacyLookups = {
  useScopeLookups: () => ({
    lookups: new Map(),
    ready: true,
    projectOf: () => undefined,
    repoReady: true,
    retry() {},
    own: undefined,
  }),
};
