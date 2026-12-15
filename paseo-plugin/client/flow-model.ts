import type { FlowSkill, FlowStage, FlowWorkflow } from '../shared/flow.ts';

// Names and one-line summaries for the shipped workflows; anything else is shown by its raw name.
const FLOW_NAMES: Record<string, string> = { plan: '計畫', dev: '開發', review: '審查', council: '議會', learn: '學習', docs: '文件' };
const FLOW_SUMMARY: Record<string, string> = {
  plan: '把想法切成幾個小任務。', dev: '收到一件工作，做到合併。', review: '讀一個 PR，列出問題，每個都有處理。',
  council: '三個模型代你決定一個問題。', learn: '試一個方法改動，決定留下或撤回。', docs: '更新說明頁。',
};
const FLOW_HANDS: Record<string, string> = {
  plan: '開發流程裡的任務', dev: '合併到主幹的改動，和一份學習紀錄', review: '讀過的 PR，和一份處理過的問題清單',
  council: '裁決，或交給你的問題', learn: '留下或撤回這個改動',
};
const STAGE_NAMES: Record<string, string> = {
  'plan/intent': '意圖', 'plan/cut': '切任務', 'plan/try': '試', 'plan/filed': '交出任務',
  'dev/scope': '範圍', 'dev/build': '建造', 'dev/verify': '驗證', 'dev/decide': '你決定', 'dev/review': '審查', 'dev/land': '合併', 'dev/learn': '學習', 'dev/done': '完成',
  'review/intake': '收下', 'review/review': '審查', 'review/repair': '要修', 'review/closed': '結案',
  'council/frame': '定題', 'council/check': '查證', 'council/deliberate': '討論', 'council/rule': '裁決', 'council/done': '完成',
  'learn/proposed': '提案', 'learn/trial': '試用', 'learn/closed': '結案',
  'docs/claim': '認領', 'docs/run': '執行', 'docs/verify': '驗證', 'docs/done': '完成',
};
const STAGE_SUMMARY: Record<string, string> = {
  'plan/intent': '問清楚你要什麼', 'plan/cut': '切成幾個小任務', 'plan/try': '在草稿副本上試猜測', 'plan/filed': '任務交給開發流程',
  'dev/scope': '一次收一個要做的事', 'dev/build': '在自己的分支做到終點', 'dev/verify': '另一個人檢查同一個版本', 'dev/decide': '試過再決定要不要收', 'dev/review': '交給「審查」流程', 'dev/land': '比對版本一致才合併',
  'dev/learn': '把這次學到的寫下來', 'dev/done': '合併後收尾',
  'review/intake': '釘住 PR 的 head', 'review/review': '讀改動、列問題', 'review/repair': '交給開發去修', 'review/closed': '寫下結論',
  'council/frame': '把要決定的問題寫清楚', 'council/check': '先查證事實', 'council/deliberate': '三個模型各自想', 'council/rule': '合起來裁決',
  'learn/proposed': '要不要試這個改動', 'learn/trial': '照提案試一段時間', 'learn/closed': '留下或撤回',
  'docs/claim': '認領要更新的頁', 'docs/run': '更新頁面', 'docs/verify': '另一個人檢查',
};
const SKILL_NAMES: Record<string, string> = {
  shape: '問清楚要做什麼', plan: '切成小任務', try: '先在草稿上試', build: '標準建造', verify: '照範圍驗證', review: '審查 PR',
  'review-diff': '讀改動、列問題', learn: '寫下學到的', anchor: '寫學習紀錄', 'decision-records': '查過去的決定', 'read-adr': '讀過去的裁決',
  'design-align': '先對齊設計', wave: 'Wave：全部一起做', 'design-director': '設計審查', 'number-guards': '編號防撞', 'council-member': '議會成員',
  council: '開議會', dev: '帶一件開發任務', triage: '分流', watcher: '看守',
};
const MOVE_WORDS: Record<string, string> = {
  'the head is pinned': 'head 釘住了', 'no finding disposed fix or his': '沒有要修的', 'a finding disposed fix or his': '有要修的', 'a new head': '有新 head',
};
const RESULT_WORDS: Record<string, string> = { PASSED: '通過', REJECTED: '不過', ruled: '裁決了', his: '交給你', unavailable: '議會開不成' };
const OPENER_WORDS: Record<string, string> = { person: '你', any: '任何流程', 'outside: nightly pass': '每晚的整理' };
const AT_WORDS: Record<string, string> = { 'before-report': '回報之前', 'before-archive': '歸檔之前' };
export const LIMITS: Record<string, string> = { ask: '問你', rethink: '回頭重想', 'close-rejected': '當作不過，關掉' };
export const LIMIT_LONG: Record<string, string> = { ask: '問你怎麼辦', rethink: '回頭重想：再修一輪、回到範圍、問議會或關掉', 'close-rejected': '當作不過，關掉' };
const ORDER = ['plan', 'dev', 'review', 'council', 'learn', 'docs'];

export const flowName = (name: string) => FLOW_NAMES[name] ?? name;
export const flowHasName = (name: string) => name in FLOW_NAMES;
export const flowSummary = (flow: FlowWorkflow) => FLOW_SUMMARY[flow.name] ?? flow.description ?? '頁面沒寫這個流程做什麼';
// The display names a page writes as `title:` on a stage; filled from each reading, so every place that names a step by its id shows the page's name.
const PAGE_TITLES = new Map<string, string>();
export function rememberTitles(flows: FlowWorkflow[]) {
  PAGE_TITLES.clear();
  for (const flow of flows) for (const stage of flow.stages) if (stage.title?.trim()) PAGE_TITLES.set(`${flow.name}/${stage.name}`, stage.title.trim());
}
export const stageName = (flow: string, stage: string) => PAGE_TITLES.get(`${flow}/${stage}`) ?? STAGE_NAMES[`${flow}/${stage}`] ?? stage;
export const stageHasName = (flow: string, stage: string) => PAGE_TITLES.has(`${flow}/${stage}`) || `${flow}/${stage}` in STAGE_NAMES;
export const resultWord = (word: string) => RESULT_WORDS[word] ?? word;
export const moveWord = (label: string) => MOVE_WORDS[label] ?? label;
export const atWord = (at: string | undefined) => (at ? AT_WORDS[at] ?? at : '');
export const skillTitle = (name: string) => SKILL_NAMES[name.split(':').at(-1) ?? name] ?? name.split(':').at(-1) ?? name;
export const skillHasName = (name: string) => (name.split(':').at(-1) ?? name) in SKILL_NAMES;
export const pageOf = (workflow: string) => `docs/${workflow}/README.md`;
export const ordered = <T extends { name: string }>(flows: T[]) => [...flows].sort((a, b) => {
  const [x, y] = [ORDER.indexOf(a.name), ORDER.indexOf(b.name)];
  return (x < 0 ? ORDER.length : x) - (y < 0 ? ORDER.length : y) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
});

export function skillsOf(stage: FlowStage): FlowSkill[] {
  return (stage.skills ?? []).map(entry => (typeof entry === 'string' ? { name: entry } : { name: entry.skill, ...(entry.if ? { if: entry.if } : {}) }));
}

export function openerWord(who: string) {
  if (who in OPENER_WORDS) return OPENER_WORDS[who];
  if (who.startsWith('outside: ')) return who.slice('outside: '.length);
  const [flow, stage] = who.split('/');
  return stage ? `${flowName(flow)}（${stageName(flow, stage)}）` : who;
}
function fromText(flow: FlowWorkflow) {
  const openers = flow['input-from'];
  if (!openers?.length) return null;
  return [...new Set(openers.map(who => (who.includes('/') && !who.startsWith('outside: ') ? flowName(who.split('/')[0]) : openerWord(who))))].join('、');
}

export type Back = { to: string; fail: string; text: string; short: string; side: 'left' | 'right'; kind: 'loop' | 'result' | 'move'; rounds?: string; onLimit?: string; limitTo?: string };
export type Step = {
  id: string; stage: FlowStage; index: number; kind: 'gate' | 'handoff' | 'step' | 'branch';
  title: string; raw: boolean; summary: string; pass?: string; noNext: boolean; backs: Back[];
  skips: { to: string; text: string }[]; moves: { to: string; label: string }[];
};
export type Graph = {
  flow: FlowWorkflow; steps: Step[]; end: FlowStage | undefined; from: string | null; to: string | null;
  counts: string; warn: { step: Step; text: string } | null;
};

export const kindOf = (stage: FlowStage): Step['kind'] => (typeof stage.if === 'string' && stage.if.trim() ? 'branch' : stage.gate === true ? 'gate' : stage.calls ? 'handoff' : 'step');
export const uncapped = (stage: FlowStage) => stage['feedback-to'] !== undefined && stage.rounds === undefined;

export function graphOf(flow: FlowWorkflow): Graph {
  const names = flow.stages.map(stage => stage.name);
  const title = (stage: string) => stageName(flow.name, stage);
  const terminalAt = flow.stages.findIndex(stage => stage.terminal === true);
  const end = terminalAt < 0 ? undefined : flow.stages[terminalAt];
  const moves = flow.lines.filter(line => line.kind === 'transition');
  const initial = flow.stages.find(stage => stage.initial === true)?.name;
  const steps = flow.stages.flatMap((stage, index): Step[] => {
    if (index === terminalAt) return [];
    const leaving = moves.filter(move => move.from === stage.name);
    const after = names[index + 1];
    const backs: Back[] = [], skips: Step['skips'] = [];
    let pass: string | undefined;
    const gate = stage.gate === true;
    if (kindOf(stage) === 'branch' && after !== undefined && index + 1 !== terminalAt) skips.push({ to: after, text: '不是 → 跳過' });
    for (const move of leaving) {
      const at = names.indexOf(move.to), word = move.label ? moveWord(move.label) : '';
      if (at === index + 1) pass = word || undefined;
      else if (at > index) skips.push({ to: move.to, text: `${word ? `${word} → ` : ''}${at === terminalAt ? '結束' : title(move.to)}` });
      else if (at >= 0) backs.push({ to: move.to, fail: word || '回頭', text: `${word || '回頭'} → 回到${title(move.to)}`, short: `${word || '回頭'} → ${title(move.to)}`, side: 'left', kind: 'move' });
    }
    const answers = stage.calls && stage.wait === true ? (stage['on-result'] ?? []).map(pair => pair.split('=')) : [];
    if (!leaving.length) {
      const onward = answers.filter(([, target]) => target === 'next').map(([result]) => resultWord(result));
      pass = gate ? '你說可以' : answers.length ? (onward.length === answers.length && onward.length > 1 ? '結果回來' : onward.join('、') || undefined)
        : stage['feedback-to'] !== undefined ? '通過' : undefined;
    }
    for (const [result, target] of answers) {
      if (target === 'next' || !names.includes(target)) continue;
      backs.push({ to: target, fail: resultWord(result), text: `${resultWord(result)} → 回到${title(target)}`, short: `${resultWord(result)} → ${title(target)}`, side: 'right', kind: 'result' });
    }
    const to = stage['feedback-to'];
    if (to !== undefined && names.includes(to)) {
      const fail = gate ? '你說不行' : '不過';
      const limitTo = stage['on-limit'] === 'rethink' && stage.rounds !== undefined && initial && initial !== to && names.indexOf(initial) < index ? initial : undefined;
      backs.push({ to, fail, text: `${fail} → 回到${title(to)}`, short: `${fail} → ${title(to)}`, side: gate ? 'right' : 'left', kind: 'loop', rounds: stage.rounds, onLimit: stage['on-limit'], limitTo });
    }
    return [{
      id: stage.name, stage, index, kind: kindOf(stage), title: title(stage.name), raw: !stageHasName(flow.name, stage.name),
      summary: STAGE_SUMMARY[`${flow.name}/${stage.name}`] ?? stage.description ?? '', pass,
      noNext: leaving.length > 0 && !leaving.some(move => move.to === after), backs, skips,
      moves: leaving.map(move => ({ to: move.to, label: move.label ?? '' })),
    }];
  });
  const loops = steps.reduce((sum, step) => sum + step.backs.length, 0);
  const open = steps.find(step => uncapped(step.stage));
  return {
    flow, steps, end, from: fromText(flow),
    to: FLOW_HANDS[flow.name] ?? flow['output-hands-back'] ?? (typeof flow.outputs?.description === 'string' ? flow.outputs.description : null),
    counts: `${steps.length} 步 · ${loops ? `${loops} 個迴圈` : '沒有迴圈'}`,
    warn: open ? { step: open, text: `${open.title}${open.raw ? ' ' : ''}不過，重做次數沒有上限` } : null,
  };
}

export type Trouble = { tone: 'warn' | 'gate' | 'loop' | 'none'; icon: string; head: string; lines: string[]; fix?: boolean };
export function troubleOf(graph: Graph, step: Step): Trouble {
  const { stage } = step;
  const title = (name: string) => stageName(graph.flow.name, name);
  const loop = step.backs.find(back => back.kind === 'loop');
  if (loop && uncapped(stage)) {
    return { tone: 'warn', icon: 'warn', head: `${loop.fail}時重做次數沒有上限`, fix: true,
      lines: stage.gate ? ['等你回答；不會自己往下走', `你說不行就回到${title(loop.to)}`] : [`會一直回到${title(loop.to)}`] };
  }
  const lines: string[] = [];
  let tone: Trouble['tone'] = 'none', icon = 'step', head = '沒有特別規則';
  if (stage.gate) { tone = 'gate'; icon = 'gate'; head = '卡在你這裡'; lines.push('等你回答；不會自己往下走'); }
  if (stage.calls && stage.wait) {
    if (tone === 'none') { tone = 'loop'; icon = 'hourglass'; head = `等「${flowName(stage.calls)}」流程的結果`; }
    lines.push('結果回來才往下');
  }
  for (const back of step.backs) {
    if (tone === 'none') { tone = 'loop'; icon = 'loop'; head = back.kind === 'result' && stage.calls ? `${flowName(stage.calls)}${back.fail}` : `${step.title}${step.raw ? ' ' : ''}${back.fail}`; }
    lines.push(`${back.fail}：回到${title(back.to)}${back.rounds ? `，最多 ${back.rounds} 次` : ''}`);
    if (back.rounds && back.onLimit) lines.push(`用完：${LIMIT_LONG[back.onLimit] ?? back.onLimit}`);
  }
  return tone === 'none' ? { tone, icon, head, lines: ['看守和額度照全域規則'] } : { tone, icon, head, lines };
}

export function whoText(stage: FlowStage) {
  const kind = kindOf(stage);
  const who = kind === 'branch' ? '條件成立才跑；不成立就跳過' : kind === 'gate' ? '你決定；主 agent（FO）先把要給你看的東西備好' : kind === 'handoff' ? `「${flowName(stage.calls ?? '')}」流程接手`
    : stage.fresh ? '新的工作者（沒碰過這件事的人）' : '這件工作的工作者接著做';
  return stage.worktree ? `${who} · 在自己的工作副本裡做` : who;
}

/* ---------- geometry ---------- */
export type Pt = [number, number];
export type Box = { x: number; y: number; w: number; h: number };
export type Edge = { pts: Pt[]; tone: 'line' | 'loop' };
export type LoopLabel = Box & { step: string; side: 'left' | 'right'; text: string; rounds?: string; lim?: string; limit?: boolean };
export type GraphLayout = {
  width: number; height: number; W: number; boxes: Record<string, Box>; edges: Edge[];
  inserts: { after: string; x: number; y: number }[]; passes: (Box & { text: string })[]; loops: LoopLabel[];
  troubles: (Box & { step: string; from: number; mid: number })[]; pills: { start: Box & { hand: number }; end: Box & { hand: number } };
};

export function textWide(text: string, size = 12) {
  let wide = 0;
  for (const letter of String(text)) wide += letter.charCodeAt(0) >= 0x2e80 ? size * 1.02 : /[ →·]/.test(letter) ? size * 0.58 : size * 0.6;
  return wide;
}
const wrapLines = (text: string, wide: number) => Math.max(1, Math.ceil(textWide(text) / wide));
export const troubleHigh = (trouble: Trouble, wide: number) => 16 + 19 + trouble.lines.reduce((sum, line) => sum + wrapLines(line, wide - 22) * 17, 0) + (trouble.fix ? 17 : 0);

export function pillText(graph: Graph, which: 'start' | 'end') {
  const sub = which === 'start' ? (graph.from ? `來自：${graph.from}` : '頁面沒寫從哪來') : (graph.to ? `交出：${graph.to}` : '頁面沒寫交出什麼');
  const call = which === 'end' ? graph.end?.calls : undefined;
  const hand = call ? `${flowName(call)} · ${graph.end?.wait ? '等結果' : '不等'}` : '';
  return { sub, hand };
}

/** The page's `end:`, as the lines the end node and the flow sheet show. */
export function endLines(flow: FlowWorkflow) {
  if (!flow.end) return [];
  return [{ good: true, text: `達成：${flow.end.good}` },
    ...flow.end.bad.map(item => ({ good: false, text: `沒達成：${item.when}（停在${stageName(flow.name, item.at)}），從${stageName(flow.name, item.resume)}重來` }))];
}
export const END_LINE = 17;

export function layoutOf(graph: Graph, option: { narrow: boolean; trouble: boolean }): GraphLayout {
  const { narrow } = option;
  const W = narrow ? 204 : 240, NH = 60, PH = 46, G = narrow ? 34 : 36, TW = 268;
  const L1 = narrow ? 18 : 28, LGAP = narrow ? 112 : 120, pad = narrow ? 12 : 24;
  const boxes: Record<string, Box> = {};
  let minX = -W / 2, maxX = W / 2, y = 20;
  const reach = (a: number, b: number) => { minX = Math.min(minX, a); maxX = Math.max(maxX, b); };
  const pill = (which: 'start' | 'end') => {
    const { sub, hand } = pillText(graph, which);
    const subWide = Math.min(textWide(sub), narrow ? 150 : 420);
    const handWide = hand ? textWide(hand) + 14 + 4 + 14 : 0;
    const wide = 16 + 14 + 8 + textWide('開始', 14) + 8 + subWide + (hand ? 8 + handWide : 0) + 16 + 2;
    return { wide, handWide };
  };
  const troubles: GraphLayout['troubles'] = [];
  const startPill = pill('start'), endPill = pill('end');
  boxes[':start'] = { x: -startPill.wide / 2, y, w: startPill.wide, h: PH };
  reach(-startPill.wide / 2, startPill.wide / 2);
  y += PH + G;
  const under: Record<string, number> = {};
  for (const step of graph.steps) {
    boxes[step.id] = { x: -W / 2, y, w: W, h: NH };
    y += NH;
    if (option.trouble && narrow) {
      const trouble = troubleOf(graph, step), high = troubleHigh(trouble, W);
      troubles.push({ x: -W / 2, y: y + 8, w: W, h: high, step: step.id, from: 0, mid: 0 });
      y += 8 + high;
    }
    under[step.id] = y;
    y += G;
  }
  const states = endLines(graph.flow);
  const endWide = states.length ? Math.max(endPill.wide, narrow ? W + 60 : 420) : endPill.wide;
  const endHigh = states.length ? PH + 6 + states.reduce((sum, state) => sum + wrapLines(state.text, endWide - 40) * END_LINE, 0) : PH;
  boxes[':end'] = { x: -endWide / 2, y, w: endWide, h: endHigh };
  reach(-endWide / 2, endWide / 2);
  const height = y + endHigh + 24;

  const edges: Edge[] = [], inserts: GraphLayout['inserts'] = [], passes: GraphLayout['passes'] = [], loops: LoopLabel[] = [];
  const first = graph.steps[0];
  edges.push({ pts: [[0, boxes[':start'].y + PH], [0, (first ? boxes[first.id] : boxes[':end']).y - 1]], tone: 'line' });
  graph.steps.forEach((step, index) => {
    const next = graph.steps[index + 1], to = next ? boxes[next.id] : boxes[':end'];
    const y1 = under[step.id], mid = (y1 + to.y) / 2;
    inserts.push({ after: step.id, x: 0, y: mid });
    if (step.noNext) return;
    edges.push({ pts: [[0, y1], [0, to.y - 1]], tone: 'line' });
    if (step.pass) {
      const wide = textWide(step.pass) + 8;
      passes.push({ x: 16, y: mid - 9, w: wide, h: 18, text: step.pass });
      reach(0, 16 + wide + 8);
    }
  });

  const leftL1 = -W / 2 - L1, leftL2 = leftL1 - LGAP, rightL1 = W / 2 + L1;
  const rightCount = graph.steps.reduce((sum, step) => sum + step.backs.filter(back => back.side === 'right').length + step.skips.length, 0);
  const rightLabelX = rightL1 + Math.max(0, rightCount - 1) * 16 + 6;
  let rightAt = 0, leftAt = 0;
  for (const step of graph.steps) {
    const from = boxes[step.id], sm = from.y + from.h / 2;
    for (const back of step.backs) {
      const target = boxes[back.to];
      if (!target) continue;
      const tm = target.y + target.h / 2;
      const text = narrow ? back.short : back.text;
      const rounds = back.rounds ? `最多 ${back.rounds} 次` : undefined;
      if (back.side === 'left') {
        const lx = leftL1 - (leftAt++) * 14, sy = back.limitTo ? sm - 8 : sm;
        edges.push({ pts: [[from.x, sy], [lx, sy], [lx, tm], [target.x - 2, tm]], tone: 'loop' });
        const lim = back.rounds && back.onLimit && !back.limitTo ? `用完 → ${LIMITS[back.onLimit] ?? back.onLimit}` : undefined;
        const wide = Math.max(textWide(text) + 30, rounds ? 96 : 0, lim ? textWide(lim) + 8 : 0);
        const high = 4 + 17 + (rounds ? 20 : 0) + (lim ? 17 : 0);
        loops.push({ x: lx - 6 - wide, y: (sy + tm) / 2 - high / 2, w: wide, h: high, step: step.id, side: 'left', text, rounds, lim });
        reach(lx - 6 - wide, 0);
        const limitBox = back.limitTo ? boxes[back.limitTo] : undefined;
        if (limitBox && back.onLimit) {
          const ly = sm + 8, lm = limitBox.y + limitBox.h / 2;
          edges.push({ pts: [[from.x, ly], [leftL2, ly], [leftL2, lm], [limitBox.x - 2, lm]], tone: 'loop' });
          const limitText = `用完 → ${LIMITS[back.onLimit] ?? back.onLimit}`;
          const limitWide = textWide(limitText) + 30;
          loops.push({ x: leftL2 + 6, y: (lm + tm) / 2 - 10, w: limitWide, h: 21, step: step.id, side: 'right', text: limitText, limit: true });
          reach(leftL2 - 4, 0);
        }
      } else {
        const lx = rightL1 + (rightAt++) * 16;
        edges.push({ pts: [[from.x + from.w, sm], [lx, sm], [lx, tm], [target.x + target.w + 2, tm]], tone: 'loop' });
        const lim = back.rounds && back.onLimit ? `用完 → ${LIMITS[back.onLimit] ?? back.onLimit}` : undefined;
        const wide = Math.max(textWide(text) + 30, rounds ? 96 : 0, lim ? textWide(lim) + 8 : 0);
        const high = 4 + 17 + (rounds ? 20 : 0) + (lim ? 17 : 0);
        loops.push({ x: rightLabelX, y: sm - 10, w: wide, h: high, step: step.id, side: 'right', text, rounds, lim });
        reach(0, rightLabelX + wide);
      }
    }
    for (const skip of step.skips) {
      const lx = rightL1 + (rightAt++) * 16;
      const target = boxes[skip.to];
      if (target && graph.end?.name !== skip.to) {
        edges.push({ pts: [[from.x + from.w, sm], [lx, sm], [lx, target.y + target.h / 2], [target.x + target.w + 2, target.y + target.h / 2]], tone: 'line' });
      } else {
        const yj = boxes[':end'].y - 12;
        edges.push({ pts: [[from.x + from.w, sm], [lx, sm], [lx, yj], [36, yj], [36, boxes[':end'].y - 1]], tone: 'line' });
      }
      const wide = textWide(skip.text) + 8;
      passes.push({ x: rightLabelX + 2, y: sm - 9, w: wide, h: 18, text: skip.text });
      reach(0, rightLabelX + 2 + wide + 10);
    }
  }
  if (option.trouble && !narrow) {
    const tx = Math.max(maxX, rightL1) + 40;
    for (const step of graph.steps) {
      const box = boxes[step.id], high = troubleHigh(troubleOf(graph, step), TW);
      troubles.push({ x: tx, y: box.y, w: TW, h: high, step: step.id, from: box.x + box.w, mid: box.y + Math.min(box.h, high) / 2 });
    }
    reach(0, tx + TW);
  }
  const ox = pad - minX;
  const shift = <T extends { x: number }>(box: T): T => ({ ...box, x: box.x + ox });
  return {
    width: maxX - minX + pad * 2, height, W,
    boxes: Object.fromEntries(Object.entries(boxes).map(([id, box]) => [id, shift(box)])),
    edges: edges.map(edge => ({ ...edge, pts: edge.pts.map(([x, py]): Pt => [x + ox, py]) })),
    inserts: inserts.map(shift), passes: passes.map(shift), loops: loops.map(shift),
    troubles: troubles.map(item => ({ ...shift(item), from: item.from + ox })),
    pills: { start: { ...shift(boxes[':start']), hand: 0 }, end: { ...shift(boxes[':end']), hand: endPill.handWide } },
  };
}

/* ---------- overview: the workflows and their hand-offs ---------- */
export type Handoff = { from: string; stage: string; to: string; wait: boolean; back?: string };
export function handoffsOf(flows: FlowWorkflow[]): Handoff[] {
  const names = new Set(flows.map(flow => flow.name));
  return flows.flatMap(flow => flow.stages.flatMap((stage): Handoff[] => {
    if (!stage.calls || !names.has(stage.calls)) return [];
    const back = stage.wait ? (stage['on-result'] ?? []).map(pair => pair.split('=')).find(([, target]) => target !== 'next') : undefined;
    return [{ from: flow.name, stage: stage.name, to: stage.calls, wait: stage.wait === true,
      ...(stage.wait ? { back: back ? `回來：${resultWord(back[0])} → 回到${stageName(flow.name, back[1])}` : '結果回來' } : {}) }];
  }));
}
export type BoardLine = { pts: Pt[]; kind: 'wait' | 'nowait' | 'back'; label: string; note: string; at: Pt };
export type Board = { width: number; height: number; cards: (Box & { name: string })[]; lines: BoardLine[]; far: Record<string, Handoff[]> };

// Two columns; a hand-off is drawn when its two workflows sit side by side or one above the other, and listed on the card otherwise.
export function boardOf(flows: FlowWorkflow[], size: { cw: number; ch: number; gx: number; gy: number }): Board {
  const known = ['plan', 'docs', 'dev', 'review', 'learn', 'council'];
  const sorted = [...flows].sort((a, b) => {
    const [x, y] = [known.indexOf(a.name), known.indexOf(b.name)];
    return (x < 0 ? known.length : x) - (y < 0 ? known.length : y) || (a.name < b.name ? -1 : 1);
  });
  const { cw, ch, gx, gy } = size;
  const cell: Record<string, { col: number; row: number }> = {};
  const cards = sorted.map((flow, index) => {
    cell[flow.name] = { col: index % 2, row: Math.floor(index / 2) };
    return { name: flow.name, x: (index % 2) * (cw + gx), y: Math.floor(index / 2) * (ch + gy), w: cw, h: ch };
  });
  const lines: BoardLine[] = [], far: Record<string, Handoff[]> = {};
  const used: Record<string, number> = {};
  const slot = (key: string) => { used[key] = (used[key] ?? 0) + 1; return used[key] - 1; };
  for (const hand of handoffsOf(flows)) {
    const a = cell[hand.from], b = cell[hand.to];
    const label = stageName(hand.from, hand.stage), note = hand.wait ? '等結果' : '不等';
    const kind = hand.wait ? 'wait' : 'nowait';
    if (a && b && a.row === b.row && a.col !== b.col) {
      const top = a.row * (ch + gy), right = a.col < b.col;
      const row = (extra: number) => top + 12 + extra * (ch - 24) / 2;
      const left = cw + 2, far2 = cw + gx - 4;
      const lane = slot(`r${a.row}`);
      const span = (yy: number, forward: boolean): Pt[] => (forward ? [[left, yy], [far2, yy]] : [[far2, yy], [left, yy]]);
      const yy = row(Math.min(lane, 2));
      lines.push({ pts: span(yy, right), kind, label, note, at: [cw + 12, yy - 22] });
      if (hand.back) {
        const by = row(Math.min(slot(`r${a.row}`), 2));
        lines.push({ pts: span(by, !right), kind: 'back', label: hand.back, note: '', at: [cw + 12, by - 22] });
      }
    } else if (a && b && a.col === b.col && Math.abs(a.row - b.row) === 1) {
      const lane = slot(`c${a.col}-${Math.min(a.row, b.row)}`);
      const x = a.col * (cw + gx) + 60 + lane * 70, down = a.row < b.row;
      const y1 = down ? a.row * (ch + gy) + ch + 2 : a.row * (ch + gy) - 2, y2 = down ? b.row * (ch + gy) - 4 : b.row * (ch + gy) + ch + 4;
      lines.push({ pts: [[x, y1], [x, y2]], kind, label, note, at: [x + 10, (y1 + y2) / 2 - 9] });
    } else (far[hand.from] ??= []).push(hand);
  }
  const rows = Math.ceil(sorted.length / 2);
  return { width: cw * 2 + gx, height: Math.max(ch, rows * (ch + gy) - gy), cards, lines, far };
}
