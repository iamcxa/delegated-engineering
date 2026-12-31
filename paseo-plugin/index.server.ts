import { skillCatalog } from './server/skill-catalog.ts';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { Membership } from './server/membership.ts';
import { FleetCommand } from './server/fleet.ts';
import { bridgeCards } from './shared/bridge.ts';
import { readEditor, applyEditor, readSkills } from './shared/editor.ts';
import { editorSnapshot, applyPages } from './server/editor.ts';
import { FlowTool } from './server/flow.ts';
import { flowAct, flowCheck, flowRead, flowSave } from './shared/flow.ts';

export default function contribute(server: PluginServerContext) {
  return register(server, skillCatalog);
}
export function register(server: PluginServerContext, loadSkills: typeof skillCatalog) {
  let membership: Membership | undefined;
  const flow = new FlowTool();
  const fleet = new FleetCommand(() => flow.tool());
  const flowRoot = async (workspaceId: string, paseo: PluginHandlerContext['paseo']) =>
    // biome-ignore lint/suspicious/noAssignInExpressions: makes one Membership, at the first call
    (await (membership ??= new Membership(paseo)).projectRoots(workspaceId))[0];
  server.handle(bridgeCards, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    return { cards: root ? await fleet.read(root) : [] };
  });
  server.handle(readSkills, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    return root ? loadSkills(root) : { complete: false, skills: [] };
  });
  server.handle(readEditor, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) return { pages: {}, version: '', projectKey: '', availability: 'no-project' as const };
    const [snapshot, tool] = await Promise.all([editorSnapshot(root), flow.tool()]);
    return 'de' in tool ? snapshot : { ...snapshot, availability: 'no-writer' as const };
  });
  server.handle(applyEditor, async ({ workspaceId, base, actions }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw Error('No project for this workspace');
    const tool = await flow.tool();
    if (!('de' in tool))
      return { status: 'refused' as const, kind: 'tool', reason: 'The workflow writer is unavailable' };
    return applyPages(tool.de, root, base, actions);
  });
  server.handle(flowRead, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    return root ? flow.read(root) : { state: 'no-workspace' as const };
  });
  server.handle(flowCheck, async ({ workspaceId, workflow }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.check(root, workflow);
  });
  server.handle(flowAct, async ({ workspaceId, action }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.act(root, action);
  });
  server.handle(flowSave, async ({ workspaceId, changes, digests }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.save(root, changes, digests);
  });
}
