import { flowNamePattern, roundsPattern, type FlowAction, type FlowRefusal, type FlowReadResult, type FlowSaveResult, type FlowStage, type FlowWorkflow } from '../shared/flow.ts';
import { K, layout, linksOf, type Box, type Layout } from './flow-layout.ts';

export type FlowRpc = {
  read: () => Promise<FlowReadResult>;
  save: (changes: FlowAction[], digests: Record<string, string>) => Promise<FlowSaveResult>;
};

export const limitWords: Record<string, string> = { ask: '問你', 'close-rejected': '結束，算失敗' };
// What flow.save takes as the digest of a page that is not there yet: sha256 of no bytes.
export const absentDigest = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const pageOf = (workflow: string) => `docs/${workflow}/README.md`;

// The same flows come back when the page already holds it, and a refusal kind when the tool would refuse.
export function applyAction(flows: FlowWorkflow[], action: FlowAction): FlowWorkflow[] | FlowRefusal {
  if (action.kind === 'add') {
    if (flows.some(flow => flow.name === action.workflow)) return 'taken';
    const made: FlowWorkflow = { name: action.workflow, path: pageOf(action.workflow), stages: [{ name: 'start', initial: true }, { name: 'done', terminal: true }], lines: [] };
    return [...flows, made].sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  const flow = flows.find(item => item.name === action.workflow);
  if (!flow) return 'gone';
  // The screen offers no edit of an input, an output or a hand-off, so a draft never holds one.
  if (action.kind === 'io' || action.kind === 'call') return 'other';
  const names = flow.stages.map(stage => stage.name);
  const put = (stages: FlowStage[]) => flows.map(item => (item === flow ? { ...flow, stages } : item));
  if (action.kind === 'stage') {
    if (names.includes(action.stage)) return 'taken';
    const terminal = flow.stages.findIndex(stage => stage.terminal === true);
    const at = terminal < 0 ? names.length : terminal;
    return put([...flow.stages.slice(0, at), { name: action.stage }, ...flow.stages.slice(at)]);
  }
  const at = names.indexOf(action.stage);
  if (at < 0) return 'gone';
  const stage = flow.stages[at];
  const set = (next: FlowStage) => put(flow.stages.map((item, index) => (index === at ? next : item)));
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
  if (action.kind === 'rounds') return stage.rounds === action.rounds ? flows : set({ ...stage, rounds: action.rounds });
  if (action.kind === 'on-limit') return stage['on-limit'] === action.value ? flows : set({ ...stage, 'on-limit': action.value });
  const text = action.text.trim();
  return stage.tell === text ? flows : set({ ...stage, tell: text });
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

export type FlowProblem = { wf: string; stage: string; kind: 'ret' | 'res' };
export function problemsOf(flows: FlowWorkflow[]): FlowProblem[] {
  const links = linksOf(flows);
  return flows.flatMap(flow => flow.stages.flatMap((stage): FlowProblem[] => {
    if (stage['feedback-to'] !== undefined && (stage.rounds === undefined || stage['on-limit'] === undefined)) return [{ wf: flow.name, stage: stage.name, kind: 'ret' }];
    const link = links.find(item => item.wf === flow.name && item.stage === stage.name && item.wait);
    const answered = (stage['on-result'] ?? []).map(pair => pair.split('=')[0]);
    return link && link.results.some(result => !answered.includes(result)) ? [{ wf: flow.name, stage: stage.name, kind: 'res' }] : [];
  }));
}

const fieldOf = { 'back-to': 'ret', rounds: 'max', 'on-limit': 'lim', tell: 'tell' } as const;
export function describe(action: FlowAction) {
  if (action.kind === 'add') return `新增流程：${action.workflow}`;
  if (action.kind === 'stage') return `${action.workflow} 流程新增階段：${action.stage}`;
  if (action.kind === 'back-to') return `${action.stage}：退回哪裡 改成 ${action.to}`;
  if (action.kind === 'rounds') return `${action.stage}：最多幾次 改成 ${action.rounds}`;
  if (action.kind === 'on-limit') return `${action.stage}：重試用完 改成 ${limitWords[action.value]}`;
  if (action.kind === 'tell') return `${action.stage}：告訴工作者 改成 「${action.text}」`;
  return `${action.workflow}：改了設定`;
}
export function marksOf(draft: FlowAction[]) {
  return new Set(draft.map(action => (action.kind === 'add' ? action.workflow
    : action.kind === 'stage' ? `${action.workflow}/${action.stage}`
      : action.kind === 'io' || action.kind === 'call' ? action.workflow : `${action.workflow}/${action.stage}/${fieldOf[action.kind]}`)));
}

export function nameError(name: string, taken: string[], what: '流程' | '階段') {
  if (!name) return `${what}名稱不能空白`;
  if (!/^[a-z0-9-]+$/.test(name)) return '名稱只能用小寫英文字母、數字和連字號（-）';
  if (!flowNamePattern.test(name)) return '名稱至少兩個字，開頭和結尾不能是連字號';
  if (what === '階段' && (!/^[a-z]/.test(name) || ['true', 'false', 'yes', 'no', 'on', 'off', 'null', 'nan', 'inf'].includes(name))) return '階段名稱要用英文字母開頭，而且不能是 true、false、yes、no、on、off、null';
  return taken.includes(name) ? `已經有叫 ${name} 的${what}` : '';
}

function refusalWords(kind: FlowRefusal, action: FlowAction): [string, string] {
  const page = pageOf(action.workflow);
  const stage = 'stage' in action ? action.stage : undefined;
  if (kind === 'no-line') return [`階段 ${stage} 沒有退回線`, '在這個階段的「不過」選要退回哪裡，再儲存一次。'];
  if (kind === 'clauses') return [`階段 ${stage} 的退回線設定，在 ${page} 的說明裡重複了或放錯了位置`, `${page} 要先修好：自己打開檔案改，或請 agent 改，然後再儲存一次。`];
  if (kind === 'taken') return ['這個名字不能用，或已經有了', '取消這一項，換一個名字再加一次。'];
  if (kind === 'gone') return ['檔案裡找不到這個流程或階段', '按「重新讀取」，照檔案現在的樣子再改一次。'];
  if (kind === 'forward') return ['退回線只能指向前面的階段', '在「不過」改選前面的階段。'];
  if (kind === 'locked') return ['docs/ 底下現在不能寫入', '檢查 docs/ 和裡面檔案的寫入權限，或請 agent 處理，然後再儲存一次。'];
  return ['工具拒絕了這一項，這個畫面分不出原因', '取消這一項再儲存；還是不行，就請 agent 在這個專案裡做同一個修改，看工具怎麼說。'];
}

export type FlowSel = { t: 'stage' | 'ret' | 'link'; wf: string; stage: string } | { t: 'in' | 'out' | 'wf'; wf: string } | { t: 'outside'; wf: string; name: string };
export type FlowNote = { kind: 'done' | 'refused' | 'unknown'; text: string; at?: number };
export type FlowDialog = { t: 'flow' | 'stage'; wf: string; name: string; error: string };
export type FlowUi = {
  sel: FlowSel | null; full: boolean; shut: Record<string, boolean>; menu: string | null;
  sheet: false | 'list' | 'save'; confirmDiscard: boolean; dialog: FlowDialog | null; legend: boolean; help: boolean;
  typing: { field: 'rounds' | 'tell'; text: string } | null; rowError: { rounds?: string; tell?: string };
  changed: boolean; compare: boolean; choice: Record<string, 'mine' | 'file'>; confirmReread: boolean;
  k: number; tx: number; ty: number; note: FlowNote | null; busy: boolean; stale: boolean;
};
export type CompareRow = { index: number; key: string; what: string; mine: string; file: string; same: boolean; clash: boolean };

const targetOf = (action: FlowAction) => `${action.kind}/${action.workflow}/${'stage' in action ? action.stage : ''}`;
const stageIn = (flows: FlowWorkflow[], wf: string, stage: string) => flows.find(flow => flow.name === wf)?.stages.find(item => item.name === stage);
function heldBy(flows: FlowWorkflow[], action: FlowAction): string | undefined {
  if (action.kind === 'add') return flows.some(flow => flow.name === action.workflow) ? '有' : undefined;
  if (action.kind === 'io' || action.kind === 'call') return undefined;
  const stage = stageIn(flows, action.workflow, action.stage);
  if (action.kind === 'stage') return stage ? '有' : undefined;
  return action.kind === 'back-to' ? stage?.['feedback-to'] : action.kind === 'rounds' ? stage?.rounds : action.kind === 'on-limit' ? stage?.['on-limit'] : stage?.tell;
}
const tellOf = (flows: FlowWorkflow[], action: FlowAction) => {
  const stage = 'stage' in action ? stageIn(flows, action.workflow, action.stage) : undefined;
  return stage?.['feedback-to'] === undefined ? undefined : `${stage['feedback-to']}\n${stage.tell ?? ''}`;
};
const shownBack = (value: string | undefined) => {
  if (value === undefined) return '未設定';
  const [to, ...tell] = value.split('\n');
  return tell.join('\n') ? `${to}，說明「${tell.join('\n')}」` : `${to}，沒有說明`;
};
const wantedBy = (action: FlowAction) => (action.kind === 'back-to' ? action.to : action.kind === 'rounds' ? action.rounds
  : action.kind === 'on-limit' ? action.value : action.kind === 'tell' ? action.text.trim() : '有');
const shown = (action: FlowAction, value: string | undefined) => (value === undefined ? (action.kind === 'add' || action.kind === 'stage' ? '檔案裡沒有' : '未設定')
  : action.kind === 'on-limit' ? limitWords[value] ?? value : action.kind === 'tell' ? `「${value}」` : action.kind === 'add' || action.kind === 'stage' ? '檔案裡有' : value);

// True when the pages hold every value the draft would leave on what it touched.
function holds(file: FlowWorkflow[], left: FlowWorkflow[], draft: FlowAction[]) {
  return draft.every(action => {
    if (action.kind === 'add') return file.some(flow => flow.name === action.workflow);
    if (!('stage' in action)) return false;
    const want = stageIn(left, action.workflow, action.stage), has = stageIn(file, action.workflow, action.stage);
    return !!has && (['feedback-to', 'rounds', 'on-limit', 'tell'] as const).every(key => want?.[key] === undefined || want[key] === has[key]);
  });
}

export class FlowSession {
  ui: FlowUi = {
    sel: null, full: false, shut: {}, menu: null, sheet: false, confirmDiscard: false, dialog: null, legend: false, help: false,
    typing: null, rowError: {}, changed: false, compare: false, choice: {}, confirmReread: false, k: 1, tx: 12, ty: 12, note: null, busy: false, stale: false,
  };
  read: FlowReadResult | undefined;
  failed = false;
  draft: FlowAction[] = [];
  size = { w: 1120, h: 776 };
  private theirs: Extract<FlowReadResult, { state: 'shown' }> | undefined;
  // The draft a save wrote, or may have written: then `left` is what it would leave in the pages.
  private sent: { draft: FlowAction[]; left?: FlowWorkflow[] } | undefined;
  private settled: { base: FlowWorkflow[]; draft: FlowAction[]; model: FlowWorkflow[] } | undefined;
  private laid: { model: FlowWorkflow[]; shut: Record<string, boolean>; layout: Layout } | undefined;
  private rpc: FlowRpc;
  private changed: () => void;
  private reading = false;
  // A save was refused because a page changed, and the reading after it did not arrive.
  private conflict = false;
  private loads = 0;
  private placed = false;
  private pan: { x: number; y: number; tx: number; ty: number; moved: boolean } | undefined;
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private problemAt = 0;

  constructor(rpc: FlowRpc, changed: () => void = () => {}) {
    this.rpc = rpc;
    this.changed = changed;
  }

  private set(patch: Partial<FlowUi>) {
    this.ui = { ...this.ui, ...patch };
    this.changed();
  }

  get base() { return this.read?.state === 'shown' ? this.read.workflows : []; }
  get unreadable() { return this.read?.state === 'shown' ? this.read.unreadable : []; }
  get ready() { return this.read?.state === 'shown'; }
  get locked() { return this.ui.busy || this.ui.stale; }
  get workflows() {
    if (this.settled?.base !== this.base || this.settled.draft !== this.draft) this.settled = { base: this.base, draft: this.draft, model: settle(this.base, this.draft).model };
    return this.settled.model;
  }
  get layout() {
    const model = this.workflows;
    if (this.laid?.model !== model || this.laid.shut !== this.ui.shut) this.laid = { model, shut: this.ui.shut, layout: layout(model, this.ui.shut) };
    return this.laid.layout;
  }
  get links() { return this.layout.links; }
  get problems() { return problemsOf(this.workflows); }
  get marks() { return marksOf(this.draft); }
  get flow() { const sel = this.ui.sel; return sel ? this.workflows.find(flow => flow.name === sel.wf) : undefined; }
  get stage() { const sel = this.ui.sel; return sel && 'stage' in sel ? this.flow?.stages.find(stage => stage.name === sel.stage) : undefined; }
  // The stage as the file holds it: a field the file has cannot be cleared from the screen.
  get fileStage() { const sel = this.ui.sel; return sel && 'stage' in sel ? stageIn(this.base, sel.wf, sel.stage) : undefined; }
  get panelOpen() { return !!this.ui.sel && !this.ui.full; }

  // The digests flow.save needs for the pages this draft touches, or undefined when the reading gave none for a page that exists.
  get digests(): Record<string, string> | undefined {
    const read = this.read?.state === 'shown' ? this.read : undefined;
    const out: Record<string, string> = {};
    for (const workflow of new Set(this.draft.map(action => action.workflow))) {
      const path = pageOf(workflow);
      const digest = read?.digests?.[path] ?? (this.base.some(flow => flow.name === workflow) ? undefined : absentDigest);
      if (!digest) return undefined;
      out[path] = digest;
    }
    return out;
  }
  get canSave() { return this.ready && !this.locked && this.draft.length > 0 && !this.ui.changed && this.digests !== undefined; }

  private setDraft(draft: FlowAction[], patch: Partial<FlowUi> = {}) {
    this.draft = settle(this.base, draft).kept;
    this.ui = { ...this.ui, confirmDiscard: false, rowError: {}, ...patch };
    if (this.ui.note?.kind !== 'done') this.ui.note = null;
    if (!this.draft.length) this.ui.sheet = false;
    this.fixSel();
    this.changed();
  }
  private fixSel() {
    const sel = this.ui.sel;
    if (!sel) return;
    const flow = this.workflows.find(item => item.name === sel.wf);
    const stage = 'stage' in sel ? flow?.stages.find(item => item.name === sel.stage) : undefined;
    const gone = !flow || ('stage' in sel && !stage) || (sel.t === 'link' && !this.links.some(link => link.wf === sel.wf && link.stage === sel.stage));
    if (gone) this.ui = { ...this.ui, sel: null, full: false };
    else if (sel.t === 'ret' && stage?.['feedback-to'] === undefined) this.ui = { ...this.ui, sel: { t: 'stage', wf: sel.wf, stage: sel.stage } };
  }
  private say(note: FlowNote) {
    clearTimeout(this.noteTimer);
    if (note.kind === 'done') {
      this.noteTimer = setTimeout(() => { if (this.ui.note === note) this.set({ note: null }); }, 2500);
      (this.noteTimer as { unref?: () => void }).unref?.();
    }
    return note;
  }

  // False when the pages could not be read again, or the listing came back refused where one was
  // shown before: the screen then holds an old reading, and nothing may be changed from it until
  // a reading succeeds. A reading overtaken by a save or by a later reading changes nothing.
  async load() {
    const mine = ++this.loads;
    try {
      const read = await this.rpc.read();
      if (this.read?.state === 'shown' && read.state !== 'shown') throw new Error('no listing');
      if (mine !== this.loads) return false;
      if (this.conflict && read.state === 'shown' && this.read?.state === 'shown') {
        this.conflict = false;
        this.theirs = read;
        this.failed = false;
        this.ui = { ...this.ui, stale: false, busy: false, changed: true, compare: false, choice: {}, confirmReread: false, help: false, ...(this.ui.note?.kind === 'unknown' ? { note: null } : {}) };
        this.changed();
        return true;
      }
      this.read = read;
      this.theirs = undefined;
      this.failed = false;
      // A written draft is not replayed over the pages: it would bring back the values it passed through.
      const sent = this.sent;
      if (sent?.draft === this.draft && (!sent.left || holds(this.base, sent.left, this.draft))) this.draft = [];
      this.sent = undefined;
      this.draft = settle(this.base, this.draft).kept;
      this.ui = { ...this.ui, stale: false, changed: false, compare: false, choice: {}, confirmReread: false, help: false,
        ...(this.ui.note?.kind === 'unknown' && this.ui.stale ? { note: null } : {}) };
      this.fixSel();
      if (read.state === 'shown' && !this.placed) {
        this.placed = true;
        const left = Math.min(K.LX, ...this.links.map(link => link.fpts[2][0]));
        this.ui = { ...this.ui, k: 1, tx: 8 - (left - 6), ty: 12 };
      }
    } catch {
      if (mine !== this.loads) return false;
      this.failed = true;
      if (this.read) this.ui = { ...this.ui, stale: true };
    }
    this.changed();
    return !this.failed;
  }

  async reread() {
    if (this.ui.busy || this.reading) return;
    this.reading = true;
    try { if (await this.load()) this.set({ note: this.say({ kind: 'done', text: '已重新讀取' }) }); } finally { this.reading = false; }
  }

  // One unsaved change. A typed field edited twice in a row is one item of the list; each pick of a
  // picker is its own item, so undo takes back one pick.
  private change(action: FlowAction, patch: Partial<FlowUi> = {}) {
    if (!this.ready || this.locked) return false;
    const last = this.draft.at(-1);
    const before = this.draft.length;
    this.setDraft([...(last && action.kind !== 'back-to' && action.kind !== 'on-limit' && targetOf(last) === targetOf(action) ? this.draft.slice(0, -1) : this.draft), action], { menu: null, ...patch });
    return this.draft.length >= before && this.draft.at(-1) === action;
  }
  private drop(kinds: FlowAction['kind'][]) {
    const sel = this.ui.sel;
    if (!sel || !('stage' in sel) || this.locked) return;
    this.setDraft(this.draft.filter(action => !(kinds.includes(action.kind) && action.workflow === sel.wf && 'stage' in action && action.stage === sel.stage)), { menu: null });
  }

  select(sel: FlowSel | null) {
    this.set({ sel, full: false, menu: null, typing: null, rowError: {}, legend: false });
    if (sel) this.reveal(sel);
  }
  expand() { if (this.ui.sel?.t === 'stage') this.set({ full: true, menu: null }); }
  closeFull() { this.set({ full: false, menu: null }); }
  toggle(wf: string) {
    const shut = { ...this.ui.shut, [wf]: !this.ui.shut[wf] };
    const sel = this.ui.sel;
    this.set({ shut, ...(sel && 'stage' in sel && sel.wf === wf && shut[wf] ? { sel: null, full: false } : {}) });
  }
  toggleMenu(id: string) { if (!this.locked) this.set({ menu: this.ui.menu === id ? null : id }); }
  toggleLegend() { this.set({ legend: !this.ui.legend }); }
  setHelp(help: boolean) { this.set({ help }); }

  pickReturn(to: string) {
    const sel = this.ui.sel;
    if (!sel || !('stage' in sel)) return;
    if (to) this.change({ kind: 'back-to', workflow: sel.wf, stage: sel.stage, to });
    else if (this.fileStage?.['feedback-to'] === undefined) this.drop(['back-to', 'rounds', 'on-limit', 'tell']);
  }
  pickLimit(value: '' | 'ask' | 'close-rejected') {
    const sel = this.ui.sel;
    if (!sel || !('stage' in sel)) return;
    if (value) this.change({ kind: 'on-limit', workflow: sel.wf, stage: sel.stage, value });
    else if (this.fileStage?.['on-limit'] === undefined) this.drop(['on-limit']);
  }
  setTyping(field: 'rounds' | 'tell', text: string) { if (!this.locked) this.set({ typing: { field, text } }); }
  commitTyping() {
    const { sel, typing } = this.ui;
    const stage = this.stage;
    if (!typing || !sel || !('stage' in sel) || !stage || this.locked) return;
    const text = typing.text.trim();
    const file = this.fileStage?.[typing.field === 'rounds' ? 'rounds' : 'tell'];
    const kind = typing.field;
    if (text === '') {
      this.drop([kind]);
      return this.set({ typing: null, rowError: file === undefined ? {} : { [kind]: kind === 'rounds' ? `這裡還不能清空。檔案裡還是 ${file}` : `這裡還不能清空。檔案裡還是「${file}」` } });
    }
    if (kind === 'rounds' && !roundsPattern.test(text)) return this.set({ typing: null, rowError: { rounds: '要 1 以上的整數' } });
    if (kind === 'tell' && /[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/.test(text)) return this.set({ rowError: { tell: '只能寫一行' } });
    this.change(kind === 'rounds' ? { kind: 'rounds', workflow: sel.wf, stage: sel.stage, rounds: text } : { kind: 'tell', workflow: sel.wf, stage: sel.stage, text }, { typing: null });
    if (this.ui.typing) this.set({ typing: null });
  }

  undo() { if (!this.locked && this.draft.length) this.setDraft(this.draft.slice(0, -1)); }
  cancelItem(index: number) { if (!this.locked) this.setDraft(this.draft.filter((_, at) => at !== index)); }
  askDiscard() { if (this.draft.length && !this.locked) this.set({ confirmDiscard: true }); }
  keep() { this.set({ confirmDiscard: false }); }
  discard() { if (!this.locked) this.setDraft([], { sheet: false }); }
  toggleList() { if (this.draft.length) this.set({ sheet: this.ui.sheet === 'list' ? false : 'list', confirmDiscard: false }); }
  askSave() { if (this.canSave) this.set({ sheet: 'save', confirmDiscard: false }); }
  closeSheet() { this.set({ sheet: false }); }

  private go(sel: FlowSel) {
    this.ui = { ...this.ui, shut: { ...this.ui.shut, [sel.wf]: false }, sheet: false };
    this.select(sel);
  }
  gotoChange(index: number) {
    const action = this.draft[index];
    if (action) this.go('stage' in action ? { t: 'stage', wf: action.workflow, stage: action.stage } : { t: 'wf', wf: action.workflow });
  }
  gotoProblem(index: number) {
    const problems = this.problems;
    const found = problems[((index % problems.length) + problems.length) % problems.length];
    if (found) this.go({ t: found.kind === 'ret' ? 'ret' : 'stage', wf: found.wf, stage: found.stage });
  }
  nextProblem() { this.gotoProblem(this.problemAt++); }

  openDialog(t: 'flow' | 'stage', wf = '') { if (this.ready && !this.locked) this.set({ dialog: { t, wf, name: '', error: '' }, menu: null }); }
  setDialogName(name: string) { if (this.ui.dialog) this.set({ dialog: { ...this.ui.dialog, name } }); }
  cancelDialog() { this.set({ dialog: null }); }
  submitDialog() {
    const dialog = this.ui.dialog;
    if (!dialog || this.locked) return;
    const name = dialog.name.trim();
    const flow = this.workflows.find(item => item.name === dialog.wf);
    const error = dialog.t === 'flow' ? nameError(name, [...this.workflows, ...this.unreadable].map(page => page.path.split('/').at(-2) ?? ''), '流程')
      : nameError(name, flow?.stages.map(stage => stage.name) ?? [], '階段');
    if (error) return this.set({ dialog: { ...dialog, error } });
    const made = dialog.t === 'flow' ? this.change({ kind: 'add', workflow: name }, { dialog: null })
      : this.change({ kind: 'stage', workflow: dialog.wf, stage: name }, { dialog: null });
    if (made) this.go(dialog.t === 'flow' ? { t: 'wf', wf: name } : { t: 'stage', wf: dialog.wf, stage: name });
  }

  // The one write of this screen. Each answer of flow.save is read for what it says and no more:
  // an answer that never arrives proves neither a save nor a refusal, so the pages are read again.
  async save() {
    const digests = this.digests;
    if (!this.canSave || !digests) return;
    const changes = this.draft;
    this.loads += 1;
    this.set({ busy: true, sheet: false, confirmDiscard: false, note: null, menu: null, typing: null });
    const done = await this.rpc.save(changes, digests).catch(() => undefined);
    if (done?.state === 'refused-problem') {
      const [reason, step] = refusalWords(done.refusal, changes[done.index]);
      return this.set({ busy: false, sheet: 'list', note: this.say({ kind: 'refused', at: done.index, text: `第 ${done.index + 1} 項沒有存進去：${reason}。檔案都沒有變。下一步：${step}` }) });
    }
    if (done?.state === 'refused-changed') {
      const theirs = await this.rpc.read().catch(() => undefined);
      if (theirs?.state !== 'shown') {
        this.conflict = true;
        return this.set({ busy: false, stale: true });
      }
      this.theirs = theirs;
      return this.set({ busy: false, changed: true, choice: {}, confirmReread: false });
    }
    if (done?.state === 'saved') this.sent = { draft: changes };
    else if (!done) this.sent = { draft: changes, left: settle(this.base, changes).model };
    const fresh = await this.load();
    this.set({ busy: false, note: this.say(done?.state === 'saved' ? { kind: 'done', text: `已儲存 ${changes.length} 項修改` }
      : { kind: 'unknown', text: fresh ? '這次儲存沒有收到回覆，不確定有沒有寫進去。畫面上是剛才重新讀到的檔案，還沒進檔案的修改留在清單裡。'
        : '這次儲存沒有收到回覆，不確定有沒有寫進去。也沒有重新讀到檔案。' }) });
  }

  get compareRows(): CompareRow[] {
    const theirs = this.theirs?.workflows;
    if (!theirs) return [];
    return this.draft.map((action, index) => {
      // Drawing a return line to another stage also clears its message, so the message is part of what is compared.
      const withTell = action.kind === 'back-to';
      const state = (flows: FlowWorkflow[]) => (withTell ? tellOf(flows, action) : heldBy(flows, action));
      const was = state(this.base), file = state(theirs);
      const left = applyAction(theirs, action);
      const mine = withTell ? (typeof left === 'string' ? file : tellOf(left, action)) : wantedBy(action);
      const show = (value: string | undefined) => (withTell ? shownBack(value) : shown(action, value));
      return { index, key: `${targetOf(action)}|${was}|${mine}|${file}`, what: describe(action).replace(/ 改成 .*$/, ''), mine: show(mine), file: show(file), same: file === was, clash: file !== was && file !== mine };
    });
  }
  openCompare() { if (this.theirs) this.set({ compare: true }); }
  closeCompare() { this.set({ compare: false }); }
  choice(row: CompareRow) { return this.ui.choice[row.key]; }
  choose(index: number, pick: 'mine' | 'file') {
    const row = this.compareRows[index];
    if (row) this.set({ choice: { ...this.ui.choice, [row.key]: pick } });
  }
  private takeTheirs(draft: FlowAction[]) {
    if (!this.theirs) return;
    this.read = this.theirs;
    this.theirs = undefined;
    this.setDraft(draft, { changed: false, compare: false, choice: {}, confirmReread: false, sheet: false });
  }
  async applyCompare() {
    const rows = this.compareRows;
    if (rows.some(row => row.clash && !this.choice(row))) return;
    this.takeTheirs(this.draft.filter((_, index) => !rows[index] || this.choice(rows[index]) !== 'file'));
    await this.save();
  }
  askReread() { if (this.draft.length) this.set({ confirmReread: true }); else this.takeFile(); }
  keepMine() { this.set({ confirmReread: false }); }
  takeFile() {
    this.takeTheirs([]);
    this.set({ note: this.say({ kind: 'done', text: '已重新讀取' }) });
  }

  setSize(w: number, h: number) { if (w !== this.size.w || h !== this.size.h) { this.size = { w, h }; this.changed(); } }
  private get clear() { return this.panelOpen ? this.size.w - K.PANEL : this.size.w; }
  zoomTo(k: number) {
    const next = Math.max(0.3, Math.min(1.6, k)), cx = this.clear / 2, cy = this.size.h / 2;
    const wx = (cx - this.ui.tx) / this.ui.k, wy = (cy - this.ui.ty) / this.ui.k;
    this.set({ k: next, tx: cx - wx * next, ty: cy - wy * next });
  }
  fit() {
    const { w, h } = this.layout.world;
    const k = Math.max(0.3, Math.min(1, (this.size.w - 28) / w, (this.size.h - 20) / h));
    this.set({ k, tx: Math.round((this.size.w - w * k) / 2), ty: Math.round(Math.max(8, (this.size.h - h * k) / 2)) });
  }
  centerOn(wx: number, wy: number) { this.set({ tx: this.clear / 2 - wx * this.ui.k, ty: this.size.h / 2 - wy * this.ui.k }); }
  panStart(x: number, y: number) { this.pan = { x, y, tx: this.ui.tx, ty: this.ui.ty, moved: false }; }
  panMove(x: number, y: number) {
    const pan = this.pan;
    if (!pan) return;
    const dx = x - pan.x, dy = y - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true;
    this.set({ tx: pan.tx + dx, ty: pan.ty + dy });
  }
  panEnd() {
    const pan = this.pan;
    this.pan = undefined;
    if (pan && !pan.moved && (this.ui.sel || this.ui.menu || this.ui.legend)) this.set({ sel: null, full: false, menu: null, legend: false, typing: null });
  }

  private boxOf(sel: FlowSel): Box | undefined {
    const lane = this.layout.lanes.find(item => item.flow.name === sel.wf);
    if (!lane) return undefined;
    const head = { x: K.LX, y: lane.T, w: lane.open ? K.HW : K.HEADW, h: lane.H };
    if (!lane.open) return head;
    if (sel.t === 'out') return lane.chip;
    if (!('stage' in sel)) return head;
    const port = sel.t === 'link' ? lane.out.find(link => link.stage === sel.stage)?.port : undefined;
    return port ?? lane.pos[lane.flow.stages.findIndex(stage => stage.name === sel.stage)];
  }
  private reveal(sel: FlowSel) {
    const box = this.boxOf(sel);
    if (!box) return;
    let { k, tx, ty } = this.ui;
    if (k < 1) { tx = box.x * k + tx - box.x; ty = box.y * k + ty - box.y; k = 1; }
    const right = this.panelOpen ? this.size.w - K.PANEL - 90 : this.size.w - 16, bottom = this.size.h - 86;
    const x1 = box.x * k + tx, x2 = (box.x + box.w) * k + tx, y1 = box.y * k + ty, y2 = (box.y + box.h) * k + ty;
    let dx = x2 > right ? right - x2 : 0, dy = y2 > bottom ? bottom - y2 : 0;
    if (x1 + dx < 16) dx = 16 - x1;
    if (y1 + dy < 16) dy = 16 - y1;
    if (k !== this.ui.k || dx || dy) this.set({ k, tx: tx + dx, ty: ty + dy });
  }

  escape() {
    const ui = this.ui;
    if (ui.help) return this.set({ help: false });
    if (ui.legend) return this.set({ legend: false });
    if (ui.confirmDiscard) return this.set({ confirmDiscard: false });
    if (ui.dialog) return this.set({ dialog: null });
    if (ui.compare) return this.set({ compare: false });
    if (ui.menu) return this.set({ menu: null });
    if (ui.sheet) return this.set({ sheet: false });
    if (ui.full) return this.set({ full: false });
    if (ui.sel) return this.set({ sel: null, typing: null });
  }
}
