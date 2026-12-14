import { homedir } from 'node:os';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { Cards, installedTool, type Machine } from './server/cards.ts';
import { DEFAULT_MAP, cardList, cardRecord, cardUnbind, cardUse, questionAnswer, settings } from './shared/card.ts';

export default function contribute(server: PluginServerContext, machine?: Machine) {
  const stored = machine ? undefined : server.registerSettings(settings);
  const cards = new Cards(machine ?? {
    home: homedir(),
    path: process.env.PATH ?? '',
    paseo: Object.fromEntries(['PASEO_BIN', 'PASEO_CLI'].flatMap(name => (process.env[name] ? [[name, process.env[name]!]] : []))),
    tool: () => installedTool(),
    mapPath: async () => {
      const state = await stored!.read();
      return state.status === 'ready' ? state.values.mapPath : DEFAULT_MAP;
    },
  });
  server.handle(cardRecord, ({ agentId, cardId }, { paseo }) => cards.record(paseo, agentId, cardId));
  server.handle(cardList, ({ agentId }, { paseo }) => cards.list(paseo, agentId));
  server.handle(cardUse, ({ agentId, cardId }, { paseo }) => cards.use(paseo, agentId, cardId));
  server.handle(cardUnbind, ({ agentId }, { paseo }) => cards.unbind(paseo, agentId));
  server.handle(questionAnswer, ({ agentId, questionId, choice, words }, { paseo }) => cards.answer(paseo, agentId, questionId, choice, words));
  server.addHook('agent.create.after', async ({ agent }, { paseo }) => {
    await cards.mark(paseo, agent);
  });
  return () => {};
}
