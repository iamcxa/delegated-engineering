// Chinese names and one-line summaries for the shipped workflows and their steps; anything else is shown by its raw name.
/** @type {Record<string, string>} */
export const FLOW_NAMES = { plan: '計畫', dev: '開發', review: '審查', council: '議會', learn: '學習', docs: '文件' };
/** @type {Record<string, string>} */
export const FLOW_SUMMARY = {
  plan: '把想法切成幾個小任務。', dev: '收到一件工作，做到合併。', review: '讀一個 PR，列出問題，每個都有處理。',
  council: '三個模型代你決定一個問題。', learn: '試一個方法改動，決定留下或撤回。', docs: '更新說明頁。',
};
/** @type {Record<string, string>} */
export const FLOW_HANDS = {
  plan: '開發流程裡的任務', dev: '合併到主幹的改動，和 LEARNING.md 的一條', review: '讀過的 PR，和一份處理過的問題清單',
  council: '裁決，或交給你的問題', learn: '留下或撤回這個改動',
};
/** @type {Record<string, string>} */
export const STAGE_NAMES = {
  'plan/intent': '意圖', 'plan/cut': '切任務', 'plan/try': '試', 'plan/filed': '交出任務',
  'dev/scope': '範圍', 'dev/build': '建造', 'dev/verify': '驗證', 'dev/review': '審查', 'dev/learn': '學習', 'dev/done': '完成',
  'review/intake': '收下', 'review/review': '審查', 'review/repair': '要修', 'review/closed': '結案',
  'council/frame': '定題', 'council/check': '查證', 'council/deliberate': '討論', 'council/rule': '裁決', 'council/done': '完成',
  'learn/proposed': '提案', 'learn/trial': '試用', 'learn/closed': '結案',
  'docs/claim': '認領', 'docs/run': '執行', 'docs/verify': '驗證', 'docs/done': '完成',
};
/** @type {Record<string, string>} */
export const STAGE_SUMMARY = {
  'plan/intent': '問清楚你要什麼', 'plan/cut': '切成幾個小任務', 'plan/try': '在草稿副本上試猜測', 'plan/filed': '任務交給開發流程',
  'dev/scope': '先寫清楚要做什麼', 'dev/build': '寫程式、開 PR', 'dev/verify': '另一個人照範圍檢查', 'dev/review': '交給「審查」流程',
  'dev/learn': '把這次學到的寫下來', 'dev/done': '合併後收尾',
  'review/intake': '釘住 PR 的 head', 'review/review': '讀改動、列問題', 'review/repair': '交給開發去修', 'review/closed': '寫下結論',
  'council/frame': '把要決定的問題寫清楚', 'council/check': '先查證事實', 'council/deliberate': '三個模型各自想', 'council/rule': '合起來裁決',
  'learn/proposed': '要不要試這個改動', 'learn/trial': '照提案試一段時間', 'learn/closed': '留下或撤回',
  'docs/claim': '認領要更新的頁', 'docs/run': '更新頁面', 'docs/verify': '另一個人檢查',
};
/** @type {Record<string, string>} */
export const SKILL_NAMES = {
  shape: '問清楚要做什麼', plan: '切成小任務', try: '先在草稿上試', build: '標準建造', verify: '照範圍驗證', review: '審查 PR',
  'review-diff': '讀改動、列問題', learn: '寫下學到的', 'decision-records': '查過去的決定', 'read-adr': '讀過去的裁決',
  'design-align': '先對齊設計', wave: 'Wave：全部一起做', arc: 'Arc：先做幾版給你挑', 'design-director': '設計審查', 'number-guards': '編號防撞', 'council-member': '議會成員',
  council: '開議會', dev: '帶一件開發任務', triage: '分流', watcher: '看守',
};
/** @type {Record<string, string>} */
export const MOVE_WORDS = {
  'the head is pinned': 'head 釘住了', 'no finding disposed fix or his': '沒有要修的', 'a finding disposed fix or his': '有要修的', 'a new head': '有新 head',
};
/** @type {Record<string, string>} */
export const RESULT_WORDS = { PASSED: '通過', REJECTED: '不過', ruled: '裁決了', his: '交給你', unavailable: '議會開不成' };
/** @type {Record<string, string>} */
export const OPENER_WORDS = { person: '你', any: '任何流程', 'outside: nightly pass': '每晚的整理' };
/** @type {Record<string, string>} */
export const AT_WORDS = { 'before-report': '回報之前', 'before-archive': '歸檔之前' };
/** @type {Record<string, string>} */
export const LIMITS = { ask: '問你', rethink: '回頭重想', 'close-rejected': '當作不過，關掉' };
/** @type {Record<string, string>} */
export const LIMIT_LONG = { ask: '問你怎麼辦', rethink: '回頭重想：再修一輪、回到範圍、問議會或關掉', 'close-rejected': '當作不過，關掉' };
/** @type {string[]} */
export const ORDER = ['plan', 'dev', 'review', 'council', 'learn', 'docs'];
