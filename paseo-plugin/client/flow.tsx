import { useEffect, useRef, useState } from 'react';
import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import { readEditor, applyEditor, readSkills } from '../shared/editor.ts';
import { bridgeCards } from '../shared/bridge.ts';
import { mountWorkflowEditor } from '../shared/editor.mjs';

export function FlowPanel({ workspaceId }: PluginWorkspacePanelProps) {
  const skills = useRpc(readSkills),
    read = useRpc(readEditor),
    apply = useRpc(applyEditor),
    marks = useRpc(bridgeCards);
  const rpc = useRef({ read, apply, marks, skills });
  rpc.current = { read, apply, marks, skills };
  const holder = useRef<HTMLDivElement>(null);
  const zh = /^zh/i.test(navigator.language);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt starts a new read; the language is taken as it is then
  useEffect(() => {
    let active = true,
      editor: { destroy(): void } | undefined;
    const reload = () => rpc.current.read({ workspaceId });
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
    const load = async () => {
      const [snapshot, cards] = await Promise.all([
        reload(),
        rpc.current.marks({ workspaceId }).catch(() => undefined),
      ]);
      if (!active || !holder.current) return;
      setLoading(false);
      if (snapshot.availability === 'no-project') {
        setError(zh ? '這個工作區沒有專案資料夾。' : 'This workspace has no project folder.');
        return;
      }
      const runMarks: Record<
        string,
        Record<string, { total: number; blocked: number; cards: { slug: string; title?: string; blocked: boolean }[] }>
      > = Object.create(null);
      for (const card of cards?.cards ?? []) {
        if (!card.stage) continue;
        // biome-ignore lint/suspicious/noAssignInExpressions: adds the workflow at its first card
        const flow = (runMarks[card.workflow] ??= Object.create(null));
        // biome-ignore lint/suspicious/noAssignInExpressions: adds the stage at its first card
        const mark = (flow[card.stage] ??= { total: 0, blocked: 0, cards: [] });
        mark.cards.push({ slug: card.slug, title: card.title, blocked: card.stalled === true });
        mark.total++;
        if (card.stalled) mark.blocked++;
      }
      editor = mountWorkflowEditor(holder.current, {
        snapshot,
        draftKey: snapshot.projectKey,
        kind: 'paseo',
        language: navigator.language,
        canEdit: snapshot.availability !== 'no-writer',
        writerUnavailable: snapshot.availability === 'no-writer',
        initialWorkflow: snapshot.pages['docs/dev/README.md'] ? 'dev' : undefined,
        runMarks,
        reload,
        loadSkills: () => rpc.current.skills({ workspaceId }),
        save: ({ base, actions }: { base: typeof snapshot; actions: Record<string, unknown>[] }) =>
          rpc.current.apply({ workspaceId, base: base.pages, actions }),
      });
    };
    setLoading(true);
    setError('');
    void load().catch(() => {
      if (active) {
        setLoading(false);
        setError(zh ? '目前無法讀取工作流程。' : 'The workflows could not be read.');
      }
    });
    return () => {
      active = false;
      editor?.destroy();
    };
  }, [workspaceId, attempt]);
  return (
    <div style={{ flex: 1, minHeight: 0, height: '100%', display: 'flex', flexDirection: 'column' }}>
      {loading && <p role="status">{zh ? '正在讀取流程。' : 'Loading workflows.'}</p>}
      {error && (
        <p role="status">
          {/* biome-ignore lint/correctness/noReactNativeRawText: this panel draws HTML, not React Native */}
          {/* biome-ignore lint/a11y/useButtonType: there is no form for it to submit */}
          {error} <button onClick={() => setAttempt(n => n + 1)}>{zh ? '重新讀取' : 'Read again'}</button>
        </p>
      )}
      <div ref={holder} style={{ flex: 1, minHeight: 0 }} />
    </div>
  );
}
