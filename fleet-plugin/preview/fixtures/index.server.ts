import type { PluginServerContext } from '@getpaseo/plugin/server';
import type { ProviderEvent } from '@getpaseo/plugin/server/provider';

export default function contribute(server: PluginServerContext) {
  server.registerProvider({
    id: 'fleet-fixtures',
    label: 'Fixture',
    async connect() {
      let listener: (event: ProviderEvent) => void = () => {};
      let waits = false;
      const capabilities = ['prompt.message', 'permission'];
      return {
        version: 1,
        capabilities,
        onEvent(next) { listener = next; return () => {}; },
        async close() {},
        async send(input) {
          if (input.type === 'catalog') {
            listener({ type: 'catalog', requestId: input.requestId, catalog: {
              models: [{ id: 'demo', label: 'Demo', isDefault: true }], modes: [],
            } });
          } else if (input.type === 'session.open') {
            waits = input.config.cwd.endsWith('/finish');
            const { requestId, sessionId } = input;
            listener({ type: 'session.opened', requestId, sessionId, cwd: input.config.cwd, capabilities, restoration: 'core' });
            listener({ type: 'session.ready', requestId, sessionId });
          } else if (input.type === 'session.prompt') {
            const { sessionId } = input;
            const turnId = input.prompt.clientMessageId;
            listener({ type: 'session.prompt_result', sessionId, clientMessageId: turnId, result: { type: 'turn', turnId } });
            listener({ type: 'session.turn', sessionId, turnId, state: 'started' });
            if (waits) {
              listener({ type: 'session.permission', sessionId, request: {
                id: 'fixture-permission', kind: 'tool', name: 'sample', title: '核對尺寸',
              } });
            } else if (input.prompt.input.type === 'message' && input.prompt.input.content.some(part =>
              part.type === 'text' && part.text === 'Complete the synthetic recovery.')) {
              listener({ type: 'session.turn', sessionId, turnId, state: 'completed' });
            } else {
              listener({ type: 'session.turn', sessionId, turnId, state: 'failed', error: { message: '樣品測試中止' } });
            }
          } else if ('requestId' in input) {
            listener({ type: 'request.completed', requestId: input.requestId });
          }
        },
      };
    },
  });
  return () => {};
}
