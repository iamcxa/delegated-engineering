import { flowNamePattern, type FlowAction, type FlowReadResult, type FlowWorkflow } from '../shared/flow.ts';

export type FlowRpc = {
  read: () => Promise<FlowReadResult>;
  check: (workflow: string) => Promise<{ exit: number; lines: string[] }>;
  act: (action: FlowAction) => Promise<{ exit: number; line: string }>;
};

export type FlowLoop = { from: string; to: string; rounds?: number; limit?: string; tell?: string };
export const limitWords: Record<string, string> = { ask: '問你', 'close-rejected': '直接結束為失敗' };

export function loopsOf(flow: FlowWorkflow): FlowLoop[] {
  return flow.stages.flatMap(stage => stage['feedback-to'] === undefined ? []
    : [{ from: stage.name, to: stage['feedback-to'], rounds: stage.rounds, limit: stage['on-limit'], tell: stage.tell }]);
}

export function missingOf(loop: FlowLoop) {
  return [...(loop.rounds === undefined ? ['最多修幾輪'] : []), ...(loop.limit === undefined ? ['到上限怎麼辦'] : [])];
}

export const incomplete = (flow: FlowWorkflow) => loopsOf(flow).some(loop => missingOf(loop).length > 0);

export function nameError(name: string, taken: string[], what: '流程' | '階段') {
  if (!name) return `${what}名稱不能空白`;
  if (!/^[a-z0-9-]+$/.test(name)) return '名稱只能用小寫英文字母、數字和連字號（-）';
  if (!flowNamePattern.test(name)) return '名稱至少兩個字，開頭和結尾不能是連字號';
  return taken.includes(name) ? `已經有叫 ${name} 的${what}` : '';
}

const fieldOf: Record<string, string> = {
  '--back-to': '「退回哪裡」', '--rounds': '「最多修幾輪」', '--on-limit': '「到上限怎麼辦」', '--tell': '「告訴工作者」', '--after': '「階段的位置」',
};
const commandText = /\bde\s+flow\b|--[a-z]/;

// The tool words its lines for someone typing commands. A person at the screen gets the same
// reason with each option named as the field that sets it, and never a command to type.
export function screenLine(line: string) {
  if (line.startsWith('usage:')) return '這個動作的內容不完整';
  const said = line.replace(/: give --back-to$/, '').replace(/--[a-z][a-z-]*/g, option => fieldOf[option] ?? option);
  return commandText.test(said) ? '工具回的這一行是給打指令的人看的，這裡不顯示' : said;
}

function nextStep(line: string | undefined, workflow: string) {
  if (line === undefined) return '再做一次；還是不行，就關掉這個分頁再開一次。';
  if (line.includes(' has no feedback-to')) return '這條退回線已經不在檔案裡了：選那個階段，按「拉退回線」重新拉一次。';
  if (/ exists( in |$)| does not match | is not text the reader takes unquoted/.test(line)) return '換一個名字再試一次。';
  if (/^no (stage|workflow) /.test(line)) return '檔案已經和剛才不一樣了，畫面現在顯示的是檔案最新的內容：照現在的畫面再做一次。';
  if (line.includes(' is not earlier than ')) return '退回線只能指向前面的階段：重新拉一次，選前面的階段。';
  if (line.includes('README.md')) return `docs/${workflow}/README.md 要先修好，這個畫面才能再寫入：自己打開檔案改，或請 agent 改，然後再做一次。`;
  return '再做一次；還是不行，就把上面這一行交給 agent 看。';
}

const slot = (action: { kind: string; workflow: string; stage?: string | null }) => [action.kind, action.workflow, action.stage ?? ''].join(' ');

export type FlowNote = { kind: 'written' | 'refused'; text: string; line?: string };
export type FlowUi = {
  view: string | null;
  naming: boolean; name: string; nameError: string;
  slot: boolean; stageName: string; stageError: string;
  draw: string | null; drawError: string;
  selStage: string | null; selLoop: string | null;
  rounds: string | null; tell: string | null;
  rowError: { rounds?: string; tell?: string };
  note: FlowNote | null;
  busy: boolean; writing: string[];
};

const closed = {
  naming: false, name: '', nameError: '', slot: false, stageName: '', stageError: '', draw: null, drawError: '',
  selStage: null, selLoop: null, rounds: null, tell: null, rowError: {},
} satisfies Partial<FlowUi>;

export class FlowSession {
  ui: FlowUi = { view: null, ...closed, note: null, busy: false, writing: [] };
  read: FlowReadResult | undefined;
  failed = false;
  problems: string[] = [];
  private rpc: FlowRpc;
  private changed: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: FlowAction | undefined;
  private waiting = new Map<string, { action: FlowAction; what: string | (() => string); done: (ok: boolean) => void }>();

  constructor(rpc: FlowRpc, changed: () => void = () => {}) {
    this.rpc = rpc;
    this.changed = changed;
  }

  private set(patch: Partial<FlowUi>) {
    this.ui = { ...this.ui, ...patch };
    this.changed();
  }

  get workflows() { return this.read?.state === 'shown' ? this.read.workflows : []; }
  get unreadable() { return this.read?.state === 'shown' ? this.read.unreadable : []; }
  get flow() { return this.workflows.find(flow => flow.name === this.ui.view); }
  get loop() { return this.flow && loopsOf(this.flow).find(loop => loop.from === this.ui.selLoop); }
  get ready() { return this.read?.state === 'shown'; }

  undo(workflow: string) {
    return this.read?.state === 'shown' && this.read.committed.includes(workflow)
      ? '用 git 還原' : `這是新檔案，不要的話刪掉 docs/${workflow}/`;
  }

  panelLine() {
    const { ui, flow } = this;
    if (!flow) {
      if (!(this.workflows.length + this.unreadable.length)) return '先新增一個流程：取個名字，按 Enter 確認';
      return ui.naming ? '替新流程取個名字，按 Enter 確認' : '點一個流程，打開它';
    }
    if (ui.slot) return '替新階段取個名字，按 Enter 確認';
    if (ui.selStage) return '按「拉退回線」，再點前面的一個階段';
    const loops = loopsOf(flow);
    if (loops.some(loop => missingOf(loop).length)) return '點圖上標「！」的退回線，把還缺的答完';
    if (loops.length) return '退回線都答完了；要改就點那條線';
    return flow.stages.length > 2 ? '選一個階段，按「拉退回線」' : '先加一個階段';
  }

  async load() {
    try {
      this.read = await this.rpc.read();
      this.failed = false;
      const flow = this.flow;
      if (this.ui.view && !flow) this.ui = { ...this.ui, view: null, ...closed };
      this.problems = flow ? (await this.rpc.check(flow.name)).lines : [];
    } catch {
      this.failed = true;
    }
    this.changed();
  }

  writes(kind: string, stage = this.ui.selLoop) { return this.ui.writing.includes(slot({ kind, workflow: this.ui.view ?? '', stage })); }

  // One write runs at a time. An action asked for meanwhile waits its turn; only a later value for
  // the same field of the same line replaces one that has not started, so no click is dropped.
  private async act(action: FlowAction, what: string | (() => string), carried?: FlowNote): Promise<boolean> {
    if (!this.ready) return false;
    const key = slot(action);
    if (this.ui.busy) {
      const asked = JSON.stringify(action);
      if (asked === JSON.stringify(this.waiting.get(key)?.action ?? this.running)) return false;
      this.waiting.get(key)?.done(false);
      return new Promise(done => {
        this.waiting.set(key, { action, what, done });
        this.set({ writing: [...new Set([...this.ui.writing, key])] });
      });
    }
    this.running = action;
    this.set({ busy: true, note: carried ?? null, writing: [key, ...this.waiting.keys()] });
    let done: { exit: number; line: string } | undefined;
    try {
      done = await this.rpc.act(action);
    } catch {
      done = undefined;
    }
    await this.load();
    const line = done && screenLine(done.line || '工具沒有說原因');
    const note: FlowNote = done?.exit === 0
      ? carried ?? { kind: 'written', text: `✓ 已寫入 docs/${action.workflow}/README.md：${typeof what === 'string' ? what : what()}　·　${this.undo(action.workflow)}` }
      : { kind: 'refused', line, text: `這次修改沒有寫進去：${line ?? '這個動作沒有送到'}　檔案沒有變，畫面上是檔案裡原本的值。下一步：${nextStep(done?.line, action.workflow)}` };
    const written = (draft: string | null, value: string | false) => (value !== false && draft?.trim() === value ? null : draft);
    this.set({ busy: false, note, rowError: {}, writing: [...this.waiting.keys()],
      rounds: written(this.ui.rounds, action.kind === 'rounds' && String(action.rounds)),
      tell: written(this.ui.tell, action.kind === 'tell' && action.text) });
    const next = this.waiting.values().next().value;
    if (next) {
      this.waiting.delete(slot(next.action));
      void this.act(next.action, next.what, note.kind === 'refused' ? note : undefined).then(next.done);
    }
    return done?.exit === 0;
  }

  openNaming() { this.flush(); if (this.ready) this.set({ naming: true, name: '', nameError: '', note: null }); }
  setName(name: string) { this.set({ name }); }
  async submitName() {
    const name = this.ui.name.trim();
    const error = nameError(name, [...this.workflows, ...this.unreadable].map(page => page.path.split('/').at(-2) ?? ''), '流程');
    if (error) return this.set({ nameError: error, note: null });
    if (await this.act({ kind: 'add', workflow: name }, `新增了流程 ${name}`)) this.set({ naming: false, name: '', nameError: '' });
  }

  private flush() {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.commitRounds();
  }

  async open(name: string) {
    if (!this.ready) return;
    this.set({ view: name, ...closed, note: null });
    await this.load();
  }
  async back() {
    this.flush();
    this.set({ view: null, ...closed, note: null });
    await this.load();
  }

  openSlot() { this.flush(); if (this.ready) this.set({ ...closed, slot: true, note: null }); }
  setStageName(stageName: string) { this.set({ stageName }); }
  async submitStage() {
    const flow = this.flow;
    if (!flow) return;
    const name = this.ui.stageName.trim();
    const error = nameError(name, flow.stages.map(stage => stage.name), '階段');
    if (error) return this.set({ stageError: error, note: null });
    if (await this.act({ kind: 'stage', workflow: flow.name, stage: name }, `加了階段 ${name}`)) this.set({ slot: false, stageName: '', stageError: '' });
  }

  async pickStage(name: string) {
    const flow = this.flow;
    if (!flow || !this.ready) return;
    this.flush();
    const names = flow.stages.map(stage => stage.name);
    const at = names.indexOf(name);
    const from = this.ui.draw;
    if (from) {
      if (at >= names.indexOf(from)) return this.set({ drawError: '退回線只能指向前面的階段', note: null });
      const old = loopsOf(flow).find(loop => loop.from === from);
      const what = () => (!old ? `拉了退回線 ${from} → ${name}` : `退回線改成 ${from} → ${name}`
        + (old.tell !== undefined && loopsOf(this.flow ?? flow).find(loop => loop.from === from)?.tell === undefined ? '；「告訴工作者」那句被清掉了，要的話再填一次' : ''));
      if (await this.act({ kind: 'back-to', workflow: flow.name, stage: from, to: name }, what)) this.pickLoop(from);
      else this.set({ draw: null, drawError: '' });
      return;
    }
    if (at <= 0 || at === names.length - 1) return;
    if (flow.stages[at]['feedback-to'] !== undefined) return this.set({ ...closed, selLoop: name, note: null });
    this.set({ ...closed, selStage: name, note: null });
  }
  startDraw(from: string) { this.flush(); if (this.ready) this.set({ ...closed, draw: from, note: null }); }
  pickLoop(from: string) { if (from !== this.ui.selLoop) this.flush(); this.set({ ...closed, selLoop: from }); }

  cancel() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.set({ naming: false, name: '', nameError: '', slot: false, stageName: '', stageError: '', draw: null, drawError: '', rounds: null, rowError: {} });
  }

  setRounds(rounds: string) { this.set({ rounds }); }
  nudgeRounds(by: number) {
    const loop = this.loop;
    if (!loop || !this.ready) return;
    const typed = this.ui.rounds?.trim() ?? '';
    const next = (/^[0-9]+$/.test(typed) ? Number(typed) : loop.rounds ?? 0) + by;
    if (next < 1) return;
    this.set({ rounds: String(next), note: null, rowError: {} });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = undefined; void this.commitRounds(); }, 600);
  }
  async commitRounds() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const { flow, loop } = this;
    if (!flow || !loop || this.ui.rounds === null) return;
    const typed = this.ui.rounds.trim();
    if (typed === '' && loop.rounds === undefined) return this.set({ rounds: null, rowError: {} });
    if (!/^[1-9][0-9]{0,5}$/.test(typed)) {
      return this.set({ rounds: null, note: null,
        rowError: { rounds: '要 1 以上的整數。' + (loop.rounds === undefined ? '檔案裡還沒有輪數' : `檔案裡還是 ${loop.rounds}`) } });
    }
    if (Number(typed) === loop.rounds && !this.writes('rounds')) return this.set({ rounds: null, rowError: {} });
    await this.act({ kind: 'rounds', workflow: flow.name, stage: loop.from, rounds: Number(typed) }, `最多修 ${typed} 輪`);
  }

  async pickLimit(value: 'ask' | 'close-rejected') {
    const { flow, loop } = this;
    if (!flow || !loop || (loop.limit === value && !this.writes('on-limit'))) return;
    await this.act({ kind: 'on-limit', workflow: flow.name, stage: loop.from, value }, `到上限：${limitWords[value]}`);
  }

  setTell(tell: string) { this.set({ tell }); }
  async commitTell() {
    const { flow, loop } = this;
    if (!flow || !loop || this.ui.tell === null) return;
    const text = this.ui.tell.trim();
    if (text === (loop.tell ?? '') && !this.writes('tell')) return this.set({ tell: null, rowError: {} });
    if (text === '') return this.set({ tell: null, note: null, rowError: { tell: `這裡還不能清空。檔案裡還是「${loop.tell}」` } });
    if (/[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/.test(text)) return this.set({ note: null, rowError: { tell: '只能寫一行' } });
    await this.act({ kind: 'tell', workflow: flow.name, stage: loop.from, text }, `告訴工作者：${text}`);
  }
}
