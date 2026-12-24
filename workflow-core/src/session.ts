import { fieldNamePattern, flowNamePattern, lineBreaks, roundsPattern, skillNamePattern, type FlowAction, type FlowReadResult, type FlowRefusal, type FlowSaveResult, type FlowSkill, type FlowStage, type FlowWorkflow } from './types.ts';
import { LIMITS, flowName, graphOf, ordered, pageOf, skillTitle, skillsOf, stageName, type Graph } from './model.ts';

export type FlowRpc = {
  read: () => Promise<FlowReadResult>;
  save: (changes: FlowAction[], digests: Record<string, string>) => Promise<FlowSaveResult>;
};

// What flow.save takes as the digest of a page that is not there yet: sha256 of no bytes.
export const absentDigest = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The same flows come back when the page already holds it, and a refusal kind when the tool would refuse.
export function applyAction(flows: FlowWorkflow[], action: FlowAction): FlowWorkflow[] | FlowRefusal {
  if (action.kind === 'add') {
    if (flows.some(flow => flow.name === action.workflow)) return 'taken';
    const made: FlowWorkflow = { name: action.workflow, path: pageOf(action.workflow), stages: [{ name: 'start', initial: true }, { name: 'done', terminal: true }], lines: [] };
    return [...flows, made].sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  const flow = flows.find(item => item.name === action.workflow);
  if (!flow) return 'gone';
  // The screen offers no edit of a workflow's input and output, so a draft never holds one.
  if (action.kind === 'io') return 'other';
  const names = flow.stages.map(stage => stage.name);
  const put = (patch: Partial<FlowWorkflow>) => flows.map(item => (item === flow ? { ...flow, ...patch } : item));
  if (action.kind === 'stage') {
    if (names.includes(action.stage)) return 'taken';
    const terminal = flow.stages.findIndex(stage => stage.terminal === true);
    let at = terminal < 0 ? names.length : terminal;
    if (action.after !== undefined) {
      const after = names.indexOf(action.after);
      if (after < 0) return 'gone';
      if (after === terminal) return 'other';
      at = after + 1;
    }
    return put({ stages: [...flow.stages.slice(0, at), { name: action.stage }, ...flow.stages.slice(at)] });
  }
  const at = names.indexOf(action.stage);
  if (at < 0) return 'gone';
  const stage = flow.stages[at];
  const set = (next: FlowStage) => (same(next, stage) ? flows : put({ stages: flow.stages.map((item, index) => (index === at ? next : item)) }));
  if (action.kind === 'describe') return set({ ...stage, description: action.text.trim() });
  if (action.kind === 'gate') {
    const { gate: _, ...kept } = stage;
    return action.on ? set({ ...stage, gate: true }) : stage.gate === true ? set(kept) : flows;
  }
  if (action.kind === 'if') {
    const { if: _, ...kept } = stage;
    const text = action.text?.trim();
    return text ? set({ ...stage, if: text }) : stage.if === undefined ? flows : set(kept);
  }
  if (action.kind === 'skills') {
    const { skills: _, ...kept } = stage;
    return set(action.skills.length ? { ...stage, skills: action.skills.map(skill => (skill.if === undefined ? skill.name : { skill: skill.name, if: skill.if })) } : kept);
  }
  if (action.kind === 'branch') {
    const line = flow.lines.find(item => item.kind === 'transition' && item.from === action.stage && item.to === action.to);
    if (!line) return 'gone';
    if (line.label === action.text.trim()) return flows;
    return put({ lines: flow.lines.map(item => (item === line ? { ...line, label: action.text.trim() } : item)) });
  }
  if (action.kind === 'call') {
    const { calls: _c, wait: _w, 'on-result': _o, ...kept } = stage;
    if (action.none) { const { with: _, ...bare } = kept; return set(bare); }
    if (!action.to) return 'other';
    for (const pair of action.on ?? []) {
      const target = pair.split('=')[1];
      if (target !== 'next' && !names.slice(0, at).includes(target)) return 'forward';
    }
    const next: FlowStage = { ...kept, calls: action.to, wait: action.wait === true, ...(action.on ? { 'on-result': action.on } : {}) };
    if (action.with) next.with = action.with;
    else if (action.noWith) delete next.with;
    return set(next);
  }
  if (action.kind === 'no-loop') {
    const { 'feedback-to': _f, rounds: _r, 'on-limit': _l, tell: _t, ...kept } = stage;
    return set(kept);
  }
  if (action.kind === 'back-to') {
    const to = names.indexOf(action.to);
    if (to < 0) return 'gone';
    if (to >= at) return 'forward';
    if (stage['feedback-to'] === action.to) return flows;
    // A line drawn to another stage gets the tool's own sentence again, so the message is gone.
    const { tell: _, ...kept } = stage;
    return set({ ...kept, 'feedback-to': action.to });
  }
  if (typeof stage['feedback-to'] !== 'string') return 'no-line';
  if (action.kind === 'rounds') return set({ ...stage, rounds: action.rounds });
  if (action.kind === 'on-limit') return set({ ...stage, 'on-limit': action.value });
  return set({ ...stage, tell: action.text.trim() });
}

// The draft over a reading: a change the pages already hold, or one the tool would refuse there, is dropped.
export function settle(base: FlowWorkflow[], draft: FlowAction[]) {
  const kept: FlowAction[] = [];
  let model = base;
  for (const action of draft) {
    const next = applyAction(model, action);
    if (typeof next === 'string' || next === model) continue;
    kept.push(action);
    model = next;
  }
  return { model, kept };
}

export function describe(action: FlowAction, page?: FlowWorkflow) {
  if (action.kind === 'add') return `新增流程 ${action.workflow}`;
  if (action.kind === 'io') return `${flowName(action.workflow)}：改了流程的進出設定`;
  const name = stageName(action.workflow, action.stage, page);
  if (action.kind === 'stage') return `加一步 ${action.stage}${action.after ? `，在${stageName(action.workflow, action.after, page)}之後` : '，在最後'}`;
  if (action.kind === 'gate') return `${name}：走下一步前${action.on ? '要先問你' : '不用問你'}`;
  if (action.kind === 'if') return action.text?.trim() ? `${name}：只在「${action.text.trim()}」時才跑` : `${name}：不再有條件，每次都跑`;
  if (action.kind === 'describe') return `${name}：說明改成「${action.text}」`;
  if (action.kind === 'skills') return `${name}：做法改成 ${action.skills.length ? action.skills.map(skill => skillTitle(skill.name) + (skill.if ? `（有條件）` : '')).join('、') : '不指定'}`;
  if (action.kind === 'back-to') return `${name}：不過時回到${stageName(action.workflow, action.to, page)}`;
  if (action.kind === 'no-loop') return `${name}：不過時不回頭`;
  if (action.kind === 'rounds') return `${name}：最多重做 ${action.rounds} 次`;
  if (action.kind === 'on-limit') return `${name}：次數用完時${LIMITS[action.value]}`;
  if (action.kind === 'tell') return `${name}：退回時告訴工作者「${action.text}」`;
  if (action.kind === 'branch') return `${name}：往${stageName(action.workflow, action.to, page)}的條件改成「${action.text}」`;
  return action.none ? `${name}：不再交給別的流程` : `${name}：交給「${flowName(action.to ?? '')}」流程 · ${action.wait ? '等結果' : '不等'}`;
}

export function nameError(name: string, taken: string[], what: '流程' | '步驟') {
  if (!name) return `${what}的英文代號不能空白`;
  if (!/^[a-z0-9-]+$/.test(name)) return '代號只能用小寫英文字母、數字和連字號（-）';
  if (!flowNamePattern.test(name)) return '代號至少兩個字，開頭和結尾不能是連字號';
  if (what === '步驟' && (!/^[a-z]/.test(name) || ['true', 'false', 'yes', 'no', 'on', 'off', 'null', 'nan', 'inf'].includes(name))) return '步驟代號要用英文字母開頭，而且不能是 true、false、yes、no、on、off、null';
  return taken.includes(name) ? `已經有叫 ${name} 的${what}` : '';
}

function refusalWords(kind: FlowRefusal, action: FlowAction): string {
  const page = pageOf(action.workflow);
  if (kind === 'node') return '存檔需要 Node.js 20.19.6 或更新版本。';
  if (kind === 'no-line') return '這一步沒有回頭的線。先選不過時回到哪，再存一次。';
  if (kind === 'clauses') return `${page} 裡這一步的回頭規則寫重複了或放錯了位置。頁面要先修好，再存一次。`;
  if (kind === 'taken') return '這個代號不能用，或已經有了。復原這一項，換一個代號。';
  if (kind === 'gone') return '頁面裡找不到這個流程或步驟。重新載入，照頁面現在的樣子再改。';
  if (kind === 'forward') return '只能回到前面的步驟。';
  if (kind === 'locked') return `寫不進 ${page}：沒有寫入權限。`;
  return '工具不接受這一項，這個畫面分不出原因。復原這一項再存；還是不行，請 agent 在這個專案裡做同一個修改。';
}

export type FlowSel = { t: 'step'; stage: string } | { t: 'flow' };
export type SaveNote =
  | { state: 'saved'; lines: string[]; pages: string[]; problems: string[] }
  | { state: 'failed'; at: number; text: string }
  | { state: 'stale'; pages: string[] }
  | { state: 'unknown'; text: string };
export type FlowUi = {
  flow: string; sel: FlowSel | null; trouble: boolean; legend: boolean; flowMenu: boolean; menu: string | null;
  pop: { after: string; name: string; cond: string; error: string } | null; adding: { name: string; error: string } | null;
  edit: { key: string; text: string } | null; errors: Record<string, string>; draftOpen: boolean; confirmDiscard: boolean;
  save: SaveNote | null; busy: boolean; stale: boolean; highlight: string | null;
};

function affectedValues(flow: FlowWorkflow | undefined, action: FlowAction): unknown {
  if (!flow || action.kind === 'add') return flow;
  if (action.kind === 'io') return [flow['input-carries'], flow['input-from'], flow['output-results'], flow['output-hands-back']];
  const stage = flow.stages.find(item => item.name === action.stage);
  if (!stage || action.kind === 'stage') return stage;
  switch (action.kind) {
    case 'back-to': return [stage['feedback-to'], stage.tell];
    case 'no-loop': return [stage['feedback-to'], stage.tell, stage.rounds, stage['on-limit']];
    case 'call': return [stage.calls, stage.wait, stage['on-result'], stage.with];
    case 'describe': return stage.description;
    case 'branch': return flow.lines.find(line => line.kind === 'transition' && line.from === action.stage && line.to === action.to)?.label;
    default: return stage[action.kind];
  }
}

export class FlowSession {
  ui: FlowUi = {
    flow: '', sel: null, trouble: false, legend: false, flowMenu: false, menu: null, pop: null, adding: null, edit: null, errors: {},
    draftOpen: false, confirmDiscard: false, save: null, busy: false, stale: false, highlight: null,
  };
  read: FlowReadResult | undefined;
  failed = false;
  draft: FlowAction[] = [];
  width = 1280;
  private settled: { base: FlowWorkflow[]; draft: FlowAction[]; model: FlowWorkflow[] } | undefined;
  private graphs = new Map<FlowWorkflow, Graph>();
  private rpc: FlowRpc;
  private changed: () => void;
  private loads = 0;
  private conflicts = new WeakMap<FlowAction, string>();
  private beforeConflict?: FlowWorkflow[];
  private refreshBeforeSave?: FlowWorkflow[];

  conflict(index: number) { return this.conflicts.get(this.draft[index]); }
  keepEdit(index: number) {
    if (!this.locked && this.conflicts.delete(this.draft[index])) this.changed();
  }

  constructor(rpc: FlowRpc, changed: () => void = () => {}) {
    this.rpc = rpc;
    this.changed = changed;
  }

  private set(patch: Partial<FlowUi>) {
    this.ui = { ...this.ui, ...patch };
    this.changed();
  }

  get shown() { return this.read && 'workflows' in this.read ? this.read : undefined; }
  get base() { return this.shown?.workflows ?? []; }
  get unreadable() { return this.shown?.unreadable ?? []; }
  get ready() { return !!this.shown; }
  get locked() { return this.ui.busy || this.ui.stale; }
  get narrow() { return this.width < 760; }
  get workflows() {
    if (this.settled?.base !== this.base || this.settled.draft !== this.draft) this.settled = { base: this.base, draft: this.draft, model: ordered(settle(this.base, this.draft).model) };
    return this.settled.model;
  }
  get flow() { return this.workflows.find(flow => flow.name === this.ui.flow); }
  get unreadablePage() { return this.unreadable.find(page => page.path === pageOf(this.ui.flow)); }
  graph(flow: FlowWorkflow) {
    let graph = this.graphs.get(flow);
    if (!graph) { graph = graphOf(flow); this.graphs.set(flow, graph); }
    return graph;
  }
  get stage() {
    const sel = this.ui.sel;
    return sel?.t === 'step' ? this.flow?.stages.find(stage => stage.name === sel.stage) : undefined;
  }
  get fileStage() {
    const sel = this.ui.sel;
    return sel?.t === 'step' ? this.base.find(flow => flow.name === this.ui.flow)?.stages.find(stage => stage.name === sel.stage) : undefined;
  }
  // The extensions the project turns on for a workflow, or undefined when the project has no settings file.
  extensionsOn(workflow: string) { return this.shown?.extensions ? this.shown.extensions[workflow] ?? [] : undefined; }
  get skillChoices() {
    const used = this.workflows.flatMap(flow => flow.stages.flatMap(stage => skillsOf(stage).map(skill => skill.name)));
    return [...new Set([...(this.shown?.skills ?? []), ...used])].sort();
  }
  dirty(workflow: string) { return this.draft.some(action => action.workflow === workflow); }
  isNewFlow(workflow: string) { return !this.base.some(flow => flow.name === workflow); }
  isNew(stage: string) { return !this.base.find(flow => flow.name === this.ui.flow)?.stages.some(item => item.name === stage); }
  touched(stage: string) { return this.draft.some(action => action.workflow === this.ui.flow && 'stage' in action && action.stage === stage); }
  touchedBy(stage: string, kinds: FlowAction['kind'][]) {
    return this.draft.some(action => action.workflow === this.ui.flow && 'stage' in action && action.stage === stage && kinds.includes(action.kind));
  }
  get lines() { return this.draft.map((action, index) => ({ index, workflow: action.workflow, text: describe(action, this.workflows.find(f => f.name === action.workflow)) })); }
  get draftPages() { return [...new Set(this.draft.map(action => pageOf(action.workflow)))]; }

  // The digests flow.save needs for the pages this draft touches, or undefined when the reading gave none for a page that exists.
  get digests(): Record<string, string> | undefined {
    const out: Record<string, string> = {};
    for (const workflow of new Set(this.draft.map(action => action.workflow))) {
      const path = pageOf(workflow);
      const digest = this.shown?.digests?.[path] ?? (this.base.some(flow => flow.name === workflow) ? undefined : absentDigest);
      if (!digest) return undefined;
      out[path] = digest;
    }
    return out;
  }
  get canSave() { return this.ready && !this.locked && this.draft.length > 0 && !this.beforeConflict && !this.draft.some(action => this.conflicts.has(action)) && this.ui.save?.state !== 'stale' && this.digests !== undefined; }

  private fix() {
    const flows = this.workflows;
    let { flow, sel } = this.ui;
    const known = flow === 'overview' || flows.some(item => item.name === flow) || this.unreadable.some(page => page.path === pageOf(flow));
    if (!known) { flow = flows.find(item => item.name === 'dev')?.name ?? flows[0]?.name ?? this.unreadable[0]?.path.split('/')[1] ?? ''; sel = null; }
    if (sel?.t === 'step' && !flows.find(item => item.name === flow)?.stages.some(stage => stage.name === (sel as { stage: string }).stage)) sel = null;
    if (sel && !flows.some(item => item.name === flow)) sel = null;
    if (flow !== this.ui.flow || sel !== this.ui.sel) this.ui = { ...this.ui, flow, sel };
  }
  private setDraft(draft: FlowAction[], patch: Partial<FlowUi> = {}) {
    this.draft = settle(this.base, draft).kept;
    this.ui = { ...this.ui, confirmDiscard: false, ...patch, save: this.beforeConflict && this.ui.save?.state === 'stale' ? this.ui.save : null };
    if (!this.draft.length) this.ui = { ...this.ui, draftOpen: false };
    this.fix();
    this.changed();
  }

  // False when the pages could not be read again, or the listing came back refused where one was
  // shown before: the screen then holds an old reading, and nothing may be changed from it until
  // a reading succeeds. A reading overtaken by a later one changes nothing.
  async load() {
    const mine = ++this.loads;
    try {
      const read = await this.rpc.read();
      if (this.read?.state === 'shown' && read.state !== 'shown') throw new Error('no listing');
      if (mine !== this.loads) return false;
      const previous = this.beforeConflict ?? this.refreshBeforeSave;
      this.read = read;
      this.failed = false;
      this.refreshBeforeSave = undefined;
      const { kept, model } = settle(this.base, this.draft);
      // A draft that leaves the pages as they are was written already, by this screen or by someone else.
      this.draft = same(model, this.base) ? [] : kept;
      if (previous) {
        this.conflicts = new WeakMap();
        for (const action of this.draft) {
          const before = affectedValues(previous.find(flow => flow.name === action.workflow), action);
          const file = affectedValues(this.base.find(flow => flow.name === action.workflow), action);
          if (!same(before, file)) this.conflicts.set(action, JSON.stringify(file) ?? '—');
        }
        this.beforeConflict = undefined;
      }
      this.ui = { ...this.ui, stale: false, ...(previous ? { save: null, draftOpen: true } : {}) };
      this.fix();
    } catch {
      if (mine !== this.loads) return false;
      this.failed = true;
      if (this.read) this.ui = { ...this.ui, stale: true };
    }
    this.changed();
    return !this.failed;
  }


  private change(action: FlowAction, patch: Partial<FlowUi> = {}) {
    if (!this.ready || this.locked) return false;
    this.setDraft([...this.draft, action], { menu: null, ...patch });
    return this.draft.includes(action);
  }
  private dropWhere(match: (action: FlowAction) => boolean) { this.setDraft(this.draft.filter(action => !match(action)), { menu: null }); }
  private here(kinds: FlowAction['kind'][]) {
    const sel = this.ui.sel, wf = this.ui.flow;
    return (action: FlowAction) => sel?.t === 'step' && action.workflow === wf && 'stage' in action && action.stage === sel.stage && kinds.includes(action.kind);
  }
  private target() {
    const sel = this.ui.sel;
    return sel?.t === 'step' && this.stage ? { workflow: this.ui.flow, stage: sel.stage } : undefined;
  }

  setWidth(width: number) { if (width > 0 && width !== this.width) { this.width = width; this.changed(); } }
  openFlow(flow: string, stage?: string) {
    this.set({ flow, sel: stage ? { t: 'step', stage } : null, pop: null, menu: null, flowMenu: false, edit: null, errors: {}, adding: null, highlight: stage ? 'rounds' : null,
      ...(this.ui.save?.state === 'saved' ? { save: null } : {}) });
  }
  select(sel: FlowSel | null) { this.set({ sel, pop: null, menu: null, edit: null, errors: {}, highlight: null }); }
  toggleTrouble() { if (this.workflows.length) this.set({ trouble: !this.ui.trouble }); }
  toggleLegend() { this.set({ legend: !this.ui.legend }); }
  toggleFlowMenu() { this.set({ flowMenu: !this.ui.flowMenu, pop: null }); }
  toggleMenu(id: string) { if (!this.locked) this.set({ menu: this.ui.menu === id ? null : id }); }
  toggleDraft() { this.set({ draftOpen: !this.ui.draftOpen, confirmDiscard: false }); }
  fixWarning() {
    const flow = this.flow;
    const warn = flow && this.graph(flow).warn;
    if (warn) this.set({ sel: { t: 'step', stage: warn.step.id }, highlight: 'rounds' });
  }

  type(key: string, text: string) { if (!this.locked) this.set({ edit: { key, text } }); }
  typed(key: string, current: string) { return this.ui.edit?.key === key ? this.ui.edit.text : current; }
  private taken(key: string) {
    const edit = this.ui.edit;
    if (edit?.key !== key) return undefined;
    this.ui = { ...this.ui, edit: null };
    return edit.text.trim();
  }
  private fail(key: string, text: string) { this.set({ errors: { ...this.ui.errors, [key]: text } }); }
  private clear(key: string) { if (key in this.ui.errors) { const { [key]: _, ...errors } = this.ui.errors; this.ui = { ...this.ui, errors }; } }

  commitDescription() {
    const target = this.target(), text = this.taken('description');
    if (!target || text === undefined) return this.changed();
    this.clear('description');
    if (lineBreaks.test(text)) return this.fail('description', '只能寫一行');
    if (text === '') {
      const held = this.fileStage?.description;
      this.dropWhere(this.here(['describe']));
      return held === undefined ? undefined : this.fail('description', '說明不能清空；頁面上還是原來那一句');
    }
    if (text === (this.stage?.description ?? '')) return this.changed();
    this.change({ kind: 'describe', ...target, text });
  }
  commitIf() {
    const target = this.target(), text = this.taken('if');
    if (!target || text === undefined) return this.changed();
    this.clear('if');
    if (lineBreaks.test(text)) return this.fail('if', '只能寫一行');
    const next = text.trim();
    if (next === (this.stage?.if ?? '')) return this.changed();
    this.change({ kind: 'if', ...target, ...(next ? { text: next } : {}) });
  }
  private putSkills(skills: FlowSkill[]) {
    const target = this.target();
    if (target) this.change({ kind: 'skills', ...target, skills });
  }
  addSkill(name: string) {
    const stage = this.stage;
    if (!stage || skillsOf(stage).some(skill => skill.name === name)) return;
    this.putSkills([...skillsOf(stage), { name }]);
  }
  commitSkillName() {
    const text = this.taken('skill-name');
    if (text === undefined || text === '') return this.changed();
    this.clear('skill-name');
    if (!skillNamePattern.test(text)) return this.fail('skill-name', '做法的名字只能用英文字母、數字和 _ . : -');
    if (this.stage && skillsOf(this.stage).some(skill => skill.name === text)) return this.fail('skill-name', '這一步已經有這個做法');
    this.addSkill(text);
  }
  removeSkill(name: string) { if (this.stage) this.putSkills(skillsOf(this.stage).filter(skill => skill.name !== name)); }
  commitSkillIf(name: string) {
    const key = `skill-if/${name}`, text = this.taken(key);
    if (text === undefined || !this.stage) return this.changed();
    this.clear(key);
    if (lineBreaks.test(text)) return this.fail(key, '只能寫一行');
    this.putSkills(skillsOf(this.stage).map(skill => (skill.name !== name ? skill : text ? { name, if: text } : { name })));
  }
  setGate(on: boolean) {
    const target = this.target();
    if (!target || this.locked || (this.stage?.gate === true) === on) return;
    const last = this.draft.at(-1);
    if (last?.kind === 'gate' && last.workflow === target.workflow && last.stage === target.stage) {
      this.revert(this.draft.length - 1);
    } else {
      this.change({ kind: 'gate', ...target, on });
    }
  }
  setBackTo(to: string) {
    const target = this.target();
    if (!target) return;
    if (to) return void this.change({ kind: 'back-to', ...target, to });
    const loopKinds: FlowAction['kind'][] = ['back-to', 'rounds', 'on-limit', 'tell', 'no-loop'];
    const rest = this.draft.filter(action => !this.here(loopKinds)(action));
    this.setDraft(this.fileStage?.['feedback-to'] === undefined ? rest : [...rest, { kind: 'no-loop', ...target }], { menu: null });
  }
  setRounds(rounds: string) {
    const target = this.target();
    if (target && roundsPattern.test(rounds)) this.change({ kind: 'rounds', ...target, rounds }, { highlight: null });
  }
  setOnLimit(value: string) {
    const target = this.target();
    if (target && (value === 'ask' || value === 'rethink' || value === 'close-rejected')) this.change({ kind: 'on-limit', ...target, value });
  }

  // A hand-off is stated whole each time, as the tool takes it: the target, whether it waits, what each result does, and what it passes.
  private putCall(patch: { to?: string; wait?: boolean; on?: Record<string, string>; with?: Record<string, string> }) {
    const target = this.target(), stage = this.stage;
    if (!target || !stage) return;
    const to = patch.to ?? stage.calls;
    if (!to) return;
    const callee = this.workflows.find(flow => flow.name === to);
    const wait = patch.wait ?? stage.wait === true;
    const answered = Object.fromEntries((stage['on-result'] ?? []).map(pair => pair.split('=') as [string, string]));
    const results = callee?.['output-results'] ?? Object.keys(answered);
    const on = wait ? results.map(result => `${result}=${patch.on?.[result] ?? answered[result] ?? 'next'}`) : undefined;
    const held = Object.fromEntries(Object.entries(stage.with ?? {}).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
    const inputs = callee?.inputs ? Object.keys(callee.inputs).filter(key => fieldNamePattern.test(key)) : Object.keys(held);
    const passed = Object.fromEntries(inputs.map(key => [key, patch.with?.[key] ?? held[key] ?? `the ${key} of this card`]));
    this.change({ kind: 'call', ...target, to, wait, ...(on?.length ? { on } : {}), ...(Object.keys(passed).length ? { with: passed } : stage.with ? { noWith: true } : {}) });
  }
  setCallTo(to: string) {
    const target = this.target();
    if (!target) return;
    if (to) return this.putCall({ to });
    const rest = this.draft.filter(action => !this.here(['call'])(action));
    this.setDraft(this.fileStage?.calls === undefined ? rest : [...rest, { kind: 'call', ...target, none: true }], { menu: null });
  }
  setWait(wait: boolean) { if (this.stage?.calls && (this.stage.wait === true) !== wait) this.putCall({ wait }); }
  setAnswer(result: string, to: string) { this.putCall({ on: { [result]: to } }); }
  commitWith(field: string) {
    const key = `with/${field}`, text = this.taken(key);
    if (text === undefined) return this.changed();
    this.clear(key);
    if (text === '' || lineBreaks.test(text)) return this.fail(key, '要寫一行字，不能空白');
    if (this.stage?.with?.[field] === text) return this.changed();
    this.putCall({ with: { [field]: text } });
  }
  commitBranch(to: string) {
    const key = `branch/${to}`, text = this.taken(key), target = this.target();
    if (text === undefined || !target) return this.changed();
    this.clear(key);
    if (text === '' || lineBreaks.test(text)) return this.fail(key, '條件要寫一行字，不能空白');
    this.change({ kind: 'branch', ...target, to, text });
  }

  openInsert(after: string) { if (this.ready && !this.locked) this.set({ pop: this.ui.pop?.after === after ? null : { after, name: '', cond: '', error: '' }, menu: null }); }
  typeInsert(name: string) { if (this.ui.pop) this.set({ pop: { ...this.ui.pop, name, error: '' } }); }
  typeCond(cond: string) { if (this.ui.pop) this.set({ pop: { ...this.ui.pop, cond, error: '' } }); }
  closeInsert() { this.set({ pop: null }); }
  addStep(gate: boolean, branch = false) {
    const pop = this.ui.pop, flow = this.flow;
    if (!pop || !flow || this.locked) return;
    const name = pop.name.trim();
    const error = nameError(name, flow.stages.map(stage => stage.name), '步驟');
    if (error) return this.set({ pop: { ...pop, error } });
    const cond = pop.cond.trim();
    if (branch && !cond) return this.set({ pop: { ...pop, error: '寫一句條件，例如「方向還沒定」' } });
    const made: FlowAction[] = [{ kind: 'stage', workflow: flow.name, stage: name, after: pop.after }];
    if (branch) made.push({ kind: 'if', workflow: flow.name, stage: name, text: cond });
    if (gate) made.push({ kind: 'gate', workflow: flow.name, stage: name, on: true });
    this.setDraft([...this.draft, ...made], { pop: null, sel: { t: 'step', stage: name }, highlight: null });
  }
  openAdding() { if (this.ready && !this.locked) this.set({ adding: { name: '', error: '' }, flowMenu: this.narrow && this.workflows.length + this.unreadable.length > 0, menu: null }); }
  typeAdding(name: string) { if (this.ui.adding) this.set({ adding: { name, error: '' } }); }
  closeAdding() { this.set({ adding: null }); }
  addFlow() {
    const adding = this.ui.adding;
    if (!adding || this.locked) return;
    const name = adding.name.trim();
    const error = nameError(name, [...this.workflows.map(flow => flow.name), ...this.unreadable.map(page => page.path.split('/')[1])], '流程');
    if (error) return this.set({ adding: { name: adding.name, error } });
    if (this.change({ kind: 'add', workflow: name }, { adding: null, flowMenu: false })) this.set({ flow: name, sel: null });
  }

  revert(index: number) { if (!this.locked) this.setDraft(this.draft.filter((_, at) => at !== index)); }
  askDiscard() { if (this.draft.length && !this.locked) this.set({ confirmDiscard: true, draftOpen: true }); }
  keep() { this.set({ confirmDiscard: false }); }
  discard() {
    if (this.locked) return;
    if (this.beforeConflict) {
      this.refreshBeforeSave = this.beforeConflict;
      this.beforeConflict = undefined;
    }
    this.setDraft([], { sel: null });
  }
  dismiss() { if (!this.beforeConflict) this.set({ save: null }); }

  // The one write of this screen. All of a draft is written or none of it: the server puts every
  // page back when the tool refuses one change. An answer that never arrives proves neither, so
  // the pages are read again.
  async save() {
    if (this.refreshBeforeSave && this.canSave) {
      this.beforeConflict = this.refreshBeforeSave;
      this.set({ busy: true });
      const fresh = await this.load();
      this.set({ busy: false });
      if (!fresh) return;
    }
    const digests = this.digests;
    if (!this.canSave || !digests) return;
    const changes = this.draft, lines = this.lines.map(line => line.text), pages = this.draftPages;
    this.loads += 1;
    this.set({ busy: true, confirmDiscard: false, save: null, menu: null, pop: null, edit: null });
    const done = await this.rpc.save(changes, digests).catch(() => undefined);
    if (done?.state === 'refused-problem') {
      return this.set({ busy: false, draftOpen: true, save: { state: 'failed', at: done.index, text: refusalWords(done.refusal, changes[done.index]) } });
    }
    if (done?.state === 'refused-changed') {
      this.beforeConflict = this.base;
      return this.set({ busy: false, draftOpen: true, save: { state: 'stale', pages: done.pages.map(page => page.path) } });
    }
    if (done?.state === 'saved') this.draft = [];
    const fresh = await this.load();
    this.set({ busy: false, draftOpen: false, save: done?.state === 'saved'
      ? { state: 'saved', lines, pages, problems: done.problems.flatMap(problem => problem.lines.map(() => pageOf(problem.workflow))) }
      : { state: 'unknown', text: fresh ? '這次儲存沒有收到回覆，不確定有沒有寫進去。畫面上是剛才重新讀到的頁面，還沒進頁面的改動留在草稿裡。' : '這次儲存沒有收到回覆，不確定有沒有寫進去，也沒有重新讀到頁面。' } });
  }
  // After a page changed under the draft: read it again and keep what still applies.
  async takeFile() {
    if (this.locked) return;
    if (await this.load()) this.setDraft([]);
  }

  async reload() {
    if (this.ui.busy) return;
    this.set({ busy: true });
    const fresh = await this.load();
    this.set({ busy: false, ...(fresh ? { save: null } : {}) });
  }

  escape() {
    const ui = this.ui;
    if (ui.menu) return this.set({ menu: null });
    if (ui.pop) return this.set({ pop: null });
    if (ui.adding) return this.set({ adding: null });
    if (ui.flowMenu) return this.set({ flowMenu: false });
    if (ui.confirmDiscard) return this.set({ confirmDiscard: false });
    if (ui.sel) return this.set({ sel: null, edit: null });
  }
}
