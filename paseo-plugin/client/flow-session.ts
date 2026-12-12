import { flowNamePattern, roundsPattern, type FlowAction, type FlowRefusal, type FlowReadResult, type FlowWorkflow } from '../shared/flow.ts';

export type FlowRpc = {
  read: () => Promise<FlowReadResult>;
  check: (workflow: string) => Promise<{ exit: number; lines: string[] }>;
  act: (action: FlowAction) => Promise<{ exit: number; refusal?: FlowRefusal }>;
};

export type FlowLoop = { from: string; to: string; rounds?: string; limit?: string; tell?: string };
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

// Used for the tool's check lines only. Each option is named as the field that sets it, and a
// line that still carries a command is not shown.
export function screenLine(line: string) {
  if (line.startsWith('usage:')) return '這個動作的內容不完整';
  const said = line.replace(/--[a-z][a-z-]*/g, option => fieldOf[option] ?? option);
  return commandText.test(said) ? '工具回的這一行是給打指令的人看的，這裡不顯示' : said;
}

function refusalWords(kind: FlowRefusal, action: FlowAction): [string, string] {
  const page = `docs/${action.workflow}/README.md`;
  const stage = 'stage' in action ? action.stage : undefined;
  const repair = `${page} 要先修好，這個畫面才能再寫入：自己打開檔案改，或請 agent 改，然後再做一次。`;
  if (kind === 'no-line') return [`階段 ${stage} 沒有退回線`, '這條退回線已經不在檔案裡了：選那個階段，按「拉退回線」重新拉一次。'];
  if (kind === 'clauses') return [`階段 ${stage} 的退回線設定，在 ${page} 的說明裡重複了或放錯了位置`, repair];
  if (kind === 'taken') return ['這個名字不能用，或已經有了', '換一個名字再試一次。'];
  if (kind === 'gone') return ['檔案裡找不到這個流程或階段', '檔案已經和剛才不一樣了，畫面現在顯示的是檔案最新的內容：照現在的畫面再做一次。'];
  if (kind === 'forward') return ['退回線只能指向前面的階段', '重新拉一次，選前面的階段。'];
  if (kind === 'locked') return ['docs/ 底下現在不能寫入', '檢查 docs/ 和裡面檔案的寫入權限，或請 agent 處理，然後再做一次。'];
  return ['工具拒絕了這次修改，這個畫面分不出原因', '再做一次；還是不行，就請 agent 在這個專案裡做同一個修改，看工具怎麼說。'];
}

export type FlowNote = { kind: 'written' | 'refused' | 'unknown'; text: string; line?: string; cleared?: string };
export type FlowUi = {
  view: string | null;
  naming: boolean; name: string; nameError: string;
  slot: boolean; stageName: string; stageError: string;
  draw: string | null; drawError: string;
  selStage: string | null; selLoop: string | null;
  rounds: string | null; tell: string | null;
  rowError: { rounds?: string; tell?: string };
  note: FlowNote | null;
  busy: boolean; writing: string | null; stale: boolean;
};

const closed = {
  naming: false, name: '', nameError: '', slot: false, stageName: '', stageError: '', draw: null, drawError: '',
  selStage: null, selLoop: null, rounds: null, tell: null, rowError: {},
} satisfies Partial<FlowUi>;

export class FlowSession {
  ui: FlowUi = { view: null, ...closed, note: null, busy: false, writing: null, stale: false };
  read: FlowReadResult | undefined;
  failed = false;
  problems: string[] = [];
  unchecked = false;
  private rpc: FlowRpc;
  private changed: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reading = false;
  private loads = 0;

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
  get locked() { return this.ui.busy || this.ui.stale; }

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

  // False when the file could not be read again, or the listing came back refused where one was
  // shown before: what is on the screen is then an old reading, and nothing may be written from it
  // until a reading succeeds. A reading overtaken by a write or
  // by a later reading changes nothing, since its answer may be older than what the file holds.
  async load() {
    const mine = ++this.loads;
    try {
      const read = await this.rpc.read();
      if (this.read?.state === 'shown' && read.state !== 'shown') throw new Error('no listing');
      const flow = read.state === 'shown' ? read.workflows.find(item => item.name === this.ui.view) : undefined;
      const problems = flow ? await this.rpc.check(flow.name).then(answer => (answer.exit === 0 || answer.exit === 1 ? answer.lines : undefined), () => undefined) : [];
      if (mine !== this.loads) return false;
      this.read = read;
      this.problems = problems ?? [];
      this.unchecked = problems === undefined;
      this.failed = false;
      this.ui = { ...this.ui, stale: false, ...(this.ui.stale && this.ui.note?.kind === 'unknown' ? { note: null } : {}),
        ...(this.ui.view && !flow ? { view: null, ...closed } : {}) };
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
    try { await this.load(); } finally { this.reading = false; }
  }

  // The tool's documented exits are the only ones read: 0 is written and 2 is refused. Any other
  // exit, like an answer that never arrives, proves neither, and a listing cannot settle it.
  private async act(action: FlowAction, what: string, cleared?: () => boolean): Promise<boolean> {
    if (!this.ready || this.locked) return false;
    this.loads += 1;
    this.set({ busy: true, note: null, writing: action.kind });
    const done = await this.rpc.act(action).catch(() => undefined);
    const fresh = await this.load();
    const written = done?.exit === 0;
    const refused = done?.exit === 2 ? done : undefined;
    const [reason, step] = refused ? refusalWords(refused.refusal ?? 'other', action) : [];
    const note: FlowNote = written
      ? { kind: 'written', text: fresh ? `✓ 已寫入 docs/${action.workflow}/README.md：${what}　·　${this.undo(action.workflow)}`
        : `✓ 已寫入 docs/${action.workflow}/README.md`,
      ...(fresh && cleared?.() ? { cleared: '「告訴工作者」那句被清掉了，要的話再填一次' } : {}) }
      : refused ? { kind: 'refused', line: reason, text: `這次修改沒有寫進去：${reason}　` + (fresh ? `檔案沒有變，畫面上是檔案裡原本的值。下一步：${step}`
        : '也沒有重新讀到檔案，畫面上是上次讀到的值。下一步：先重新讀取。') }
        : { kind: 'unknown', text: fresh ? '這次修改沒有收到回覆，不確定有沒有寫進去。畫面上是剛才重新讀到的值。'
          : '這次修改沒有收到回覆，不確定有沒有寫進去。也沒有重新讀到檔案，畫面上是上次讀到的值。' };
    this.set({ busy: false, writing: null, note, rowError: {},
      ...(action.kind === 'rounds' ? { rounds: null } : {}), ...(action.kind === 'tell' ? { tell: null } : {}) });
    return written;
  }

  // Every control but the round steppers goes through here. A rounds value still inside its wait
  // is written first, and the control's own action follows once that write has been read back.
  private through<T>(run: () => T): T | undefined | Promise<T | undefined> {
    if (!this.ready || this.locked) return undefined;
    if (this.timer === undefined) return run();
    const view = this.ui.view;
    return this.commitRounds().then(written => (written && !this.locked && this.ui.view === view ? run() : undefined));
  }

  openNaming() { return this.through(() => this.set({ naming: true, name: '', nameError: '', note: null })); }
  setName(name: string) { if (!this.locked) this.set({ name }); }
  submitName() {
    return this.through(async () => {
      const name = this.ui.name.trim();
      const error = nameError(name, [...this.workflows, ...this.unreadable].map(page => page.path.split('/').at(-2) ?? ''), '流程');
      if (error) return this.set({ nameError: error, note: null });
      if (await this.act({ kind: 'add', workflow: name }, `新增了流程 ${name}`)) this.set({ naming: false, name: '', nameError: '' });
    });
  }

  open(name: string) {
    return this.through(async () => {
      if (!this.workflows.some(flow => flow.name === name)) return;
      this.set({ view: name, ...closed, note: null });
      await this.load();
    });
  }
  back() {
    return this.through(async () => {
      this.set({ view: null, ...closed, note: null });
      await this.load();
    });
  }

  openSlot() { return this.through(() => { if (this.flow) this.set({ ...closed, slot: true, note: null }); }); }
  setStageName(stageName: string) { if (!this.locked) this.set({ stageName }); }
  submitStage() {
    return this.through(async () => {
      const flow = this.flow;
      if (!flow) return;
      const name = this.ui.stageName.trim();
      const error = nameError(name, flow.stages.map(stage => stage.name), '階段');
      if (error) return this.set({ stageError: error, note: null });
      if (await this.act({ kind: 'stage', workflow: flow.name, stage: name }, `加了階段 ${name}`)) this.set({ slot: false, stageName: '', stageError: '' });
    });
  }

  pickStage(name: string) {
    return this.through(async () => {
      const flow = this.flow;
      if (!flow) return;
      const names = flow.stages.map(stage => stage.name);
      const at = names.indexOf(name);
      const from = this.ui.draw;
      if (from) {
        if (at >= names.indexOf(from)) return this.set({ drawError: '退回線只能指向前面的階段', note: null });
        const old = loopsOf(flow).find(loop => loop.from === from);
        const cleared = () => {
          const now = this.workflows.find(item => item.name === flow.name);
          const line = now && loopsOf(now).find(loop => loop.from === from);
          return old?.tell !== undefined && !!line && line.tell === undefined;
        };
        const what = !old ? `拉了退回線 ${from} → ${name}` : `退回線改成 ${from} → ${name}`;
        if (await this.act({ kind: 'back-to', workflow: flow.name, stage: from, to: name }, what, cleared)) this.set({ ...closed, selLoop: from });
        else this.set({ draw: null, drawError: '' });
        return;
      }
      if (at <= 0 || at === names.length - 1) return;
      if (flow.stages[at]['feedback-to'] !== undefined) return this.set({ ...closed, selLoop: name, note: null });
      this.set({ ...closed, selStage: name, note: null });
    });
  }
  startDraw(from: string) {
    const lined = (flow: FlowWorkflow | undefined) => flow?.stages.find(stage => stage.name === from)?.['feedback-to'] !== undefined;
    const had = lined(this.flow);
    return this.through(() => {
      const names = this.flow?.stages.map(stage => stage.name) ?? [];
      if (names.indexOf(from) <= 0 || names.indexOf(from) === names.length - 1 || lined(this.flow) !== had) return;
      this.set({ ...closed, draw: from, note: null });
    });
  }
  pickLoop(from: string) {
    return this.through(() => { if (this.flow && loopsOf(this.flow).some(loop => loop.from === from)) this.set({ ...closed, selLoop: from }); });
  }

  cancel() {
    return this.through(() => this.set({ naming: false, name: '', nameError: '', slot: false, stageName: '', stageError: '', draw: null, drawError: '', rounds: null, rowError: {} }));
  }

  setRounds(rounds: string) {
    if (this.locked) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.set({ rounds });
  }
  nudgeRounds(by: number) {
    const loop = this.loop;
    if (!loop || !this.ready || this.locked) return;
    const typed = this.ui.rounds?.trim() ?? '';
    const next = BigInt(/^[0-9]+$/.test(typed) ? typed : loop.rounds ?? '0') + BigInt(by);
    if (next < BigInt(1)) return;
    this.set({ rounds: String(next), note: null, rowError: {} });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.commitRounds(), 600);
  }
  // True when the rounds field now agrees with the file: written, or nothing to write.
  async commitRounds(): Promise<boolean> {
    if (this.locked) return false;
    clearTimeout(this.timer);
    this.timer = undefined;
    const { flow, loop } = this;
    if (!flow || !loop || this.ui.rounds === null) return true;
    const typed = this.ui.rounds.trim();
    if (typed === '' && loop.rounds === undefined) { this.set({ rounds: null, rowError: {} }); return true; }
    if (!roundsPattern.test(typed)) {
      this.set({ rounds: null, note: null,
        rowError: { rounds: '要 1 以上的整數。' + (loop.rounds === undefined ? '檔案裡還沒有輪數' : `檔案裡還是 ${loop.rounds}`) } });
      return false;
    }
    if (typed === loop.rounds) { this.set({ rounds: null, rowError: {} }); return true; }
    return this.act({ kind: 'rounds', workflow: flow.name, stage: loop.from, rounds: typed }, `最多修 ${typed} 輪`);
  }

  pickLimit(value: 'ask' | 'close-rejected') {
    return this.through(async () => {
      const { flow, loop } = this;
      if (!flow || !loop || loop.limit === value) return;
      await this.act({ kind: 'on-limit', workflow: flow.name, stage: loop.from, value }, `到上限：${limitWords[value]}`);
    });
  }

  setTell(tell: string) { if (!this.locked) this.set({ tell }); }
  commitTell() {
    return this.through(async () => {
      const { flow, loop } = this;
      if (!flow || !loop || this.ui.tell === null) return;
      const text = this.ui.tell.trim();
      if (text === (loop.tell ?? '')) return this.set({ tell: null, rowError: {} });
      if (text === '') return this.set({ tell: null, note: null, rowError: { tell: `這裡還不能清空。檔案裡還是「${loop.tell}」` } });
      if (/[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/.test(text)) return this.set({ note: null, rowError: { tell: '只能寫一行' } });
      await this.act({ kind: 'tell', workflow: flow.name, stage: loop.from, text }, `告訴工作者：${text}`);
    });
  }
}
