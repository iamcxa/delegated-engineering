import type { FlowAction, Pages } from '../writer/actions.mjs';
export type UnreadablePage = {
    path: string;
    reason: 'encoding' | 'unreadable' | 'parse';
};
export type Snapshot = {
    pages: Pages;
    version: string;
    versionNumber?: number;
    unreadable?: UnreadablePage[];
    skipped?: string[];
    extensions?: Record<string, string[]>;
};
export type Feedback = {
    workflow: string;
    stage?: string;
    text: string;
    version: string;
    author?: string;
};
export type SaveRequest = {
    base: Snapshot;
    actions: FlowAction[];
    pages: Record<string, string>;
};
export type SaveReply = {
    status: 'saved';
    current: Snapshot;
} | {
    status: 'stale';
    current: Snapshot;
    changedPaths?: string[];
} | {
    status: 'refused';
    kind?: string;
    reason: string;
    path?: string;
    actionIndex?: number;
};
export type AvailableSkill = {
    name: string;
    description: string;
    source: 'project' | 'user' | 'plugin';
};
export type SkillCatalog = {
    skills: AvailableSkill[];
    complete: boolean;
    uncertainNames?: string[];
};
export interface EditorHost {
    loadSkills?(): Promise<SkillCatalog>;
    allowSkillImport?: boolean;
    writerUnavailable?: boolean;
    versionNumber?: number;
    feedbackInRoom?: boolean;
    draftKey?: string;
    kind: 'paseo' | 'review';
    snapshot: Snapshot;
    language: string;
    canEdit: boolean;
    initialWorkflow?: string;
    runMarks?: Record<string, Record<string, {
        total: number;
        blocked?: number;
        cards?: {
            slug: string;
            title?: string;
            blocked: boolean;
        }[];
    }>>;
    previous?: Snapshot;
    feedback?: Feedback[];
    onFeedback?(entry: Feedback): Promise<void>;
    save(request: SaveRequest): Promise<SaveReply>;
    reload(): Promise<Snapshot>;
}
export type MountWorkflowEditor = (element: HTMLElement, host: EditorHost) => {
    openStep(workflow: string, stage?: string): boolean;
    pending(): boolean;
    destroy(): void;
};
