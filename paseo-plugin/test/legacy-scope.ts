import * as scope from '../client/scope.ts';

export const legacyScope = { ...scope, scopeRequest: () => ({ request: { pending: true }, looking: false, failed: 0, archivedHidden: 0, inScope: () => true }), scheduleInScope: () => true, agentLookup: () => ({ state: 'found', workspaceId: 'none', archived: false }) };
export const legacyLookups = { useScopeLookups: () => ({ lookups: new Map(), ready: true, projectOf: () => undefined, repoReady: true, retry() {}, own: undefined }) };
