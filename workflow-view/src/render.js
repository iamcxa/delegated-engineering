import { STAGE_NAMES, FLOW_NAMES, SKILL_NAMES, LIMITS } from './labels.js';
import { backToChoices, endShortChoice } from './choices.js';
import { addOperation, applyOperations, skillsOf } from './draft.js';
import { commandLine } from './operations.js';

/**
 * @param {string} tag
 * @param {Record<string, any>} attrs
 * @param {...any} kids
 */
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key === 'on') for (const [event, run] of Object.entries(value)) node.addEventListener(event, /** @type {any} */ (run));
    else if (key === 'id') node.setAttribute('data-testid', value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat()) if (kid !== undefined && kid !== false && kid !== null) node.append(kid);
  return node;
}

const flowTitle = (/** @type {string} */ name) => FLOW_NAMES[name] ?? name;
const skillTitle = (/** @type {string} */ name) => SKILL_NAMES[name.split(':').at(-1) ?? name] ?? name.split(':').at(-1) ?? name;
const kindOf = (/** @type {any} */ stage) => (typeof stage.if === 'string' && stage.if.trim() ? 'branch' : stage.gate === true ? 'gate' : stage.calls ? 'handoff' : 'step');
const KIND_WORD = { step: '一般的一步', gate: '要問你', branch: '有條件才跑', handoff: '交給別的流程' };

/**
 * Draw one workflow into `root`. `show` is the data of `de flow show --json`; edits are kept as operations
 * and listed as the `de flow` commands that make them.
 * @param {HTMLElement} root
 * @param {{ workflows: any[] }} show
 * @param {{ workflow?: string, onChange?: (ops: import('./operations.js').Operation[]) => void }} [options]
 */
export function mount(root, show, options = {}) {
  const base = options.workflow ? show.workflows.find(item => item.name === options.workflow) : show.workflows[0];
  if (!base) throw new Error(`no workflow ${options.workflow ?? ''} in the data`);
  /** @type {import('./operations.js').Operation[]} */
  let ops = [];
  /** @type {string | null} */
  let selected = null;
  /** @type {string | null} */
  let menu = null;

  const title = (/** @type {string} */ name) => {
    const stage = base.stages.find((/** @type {any} */ item) => item.name === name);
    return stage?.title?.trim() || STAGE_NAMES[`${base.name}/${name}`] || name;
  };
  const edit = (/** @type {import('./operations.js').Operation} */ op) => { ops = addOperation(ops, op); menu = null; options.onChange?.(ops); draw(); };

  function draw() {
    const flow = applyOperations(base, ops);
    const names = flow.stages.map((/** @type {any} */ stage) => stage.name);
    const terminalAt = flow.stages.findIndex((/** @type {any} */ stage) => stage.terminal === true);
    const target = (/** @type {string} */ stage) => ({ workflow: flow.name, stage });
    const chosen = flow.stages.find((/** @type {any} */ stage) => stage.name === selected);

    const stepCard = (/** @type {any} */ stage, /** @type {number} */ index) => {
      const kind = kindOf(stage), last = index === terminalAt;
      const back = stage['feedback-to'];
      return h('button', { class: `step ${kind}${stage.name === selected ? ' on' : ''}`, id: `node-${stage.name}`, type: 'button', on: { click: () => { selected = stage.name; menu = null; draw(); } } },
        h('span', { class: 'n' }, last ? '結束' : String(index + 1)),
        h('span', { class: 'body' },
          h('span', { class: 'name' }, title(stage.name), title(stage.name) !== stage.name && h('span', { class: 'raw' }, stage.name)),
          stage.description && h('span', { class: 'desc' }, stage.description),
          h('span', { class: 'chips' }, !last && h('span', { class: `chip k-${kind}` }, KIND_WORD[/** @type {keyof typeof KIND_WORD} */ (kind)]),
            back && h('span', { class: 'chip loop' }, `${stage.gate ? '你說不行' : '不過'}時回到${title(back)}${stage.rounds ? `，最多 ${stage.rounds} 次` : ''}`))));
    };

    const section = (/** @type {string} */ id, /** @type {string} */ label, /** @type {any[]} */ ...kids) => h('section', { id: `sec-${id}` }, h('h3', {}, label), ...kids);
    const field = (/** @type {string} */ id, /** @type {string} */ value, /** @type {string} */ placeholder, /** @type {(text: string) => void} */ commit) => {
      const input = h('input', { id, type: 'text', value, placeholder });
      input.addEventListener('keydown', event => { if (/** @type {KeyboardEvent} */ (event).key === 'Enter') input.blur(); });
      input.addEventListener('change', () => commit(input.value.trim()));
      return input;
    };
    const dropdown = (/** @type {string} */ id, /** @type {string} */ value, /** @type {import('./choices.js').Choice[]} */ choices, /** @type {(value: string) => void} */ pick) => {
      const open = menu === id;
      return h('div', { class: 'drop' },
        h('button', { class: 'pick', id: `${id}-open`, type: 'button', on: { click: () => { menu = open ? null : id; draw(); } } }, (choices.find(choice => choice.value === value) ?? choices[0]).label, ' ▾'),
        open && h('ul', { id: `${id}-list` }, choices.map(choice => h('li', { class: choice.disabled ? 'off' : choice.value === value ? 'cur' : '', id: `${id}-opt-${choice.value}`, 'aria-disabled': choice.disabled ? 'true' : undefined,
          on: choice.disabled ? {} : { click: () => pick(choice.value) } },
          h('span', {}, choice.label), choice.disabled && h('small', { id: `${id}-why-${choice.value}` }, choice.reason)))));
    };
    const toggle = (/** @type {string} */ id, /** @type {[string, string, boolean, () => void][]} */ items) => h('div', { class: 'seg' }, items.map(([key, label, on, run]) => h('button', { id: key, type: 'button', class: on ? 'on' : '', on: { click: run } }, label)));

    function sheet(/** @type {any} */ stage) {
      const index = names.indexOf(stage.name), isEnd = index === terminalAt, back = stage['feedback-to'];
      const skills = skillsOf(stage);
      const failWord = stage.gate ? '你說不行' : '不過';
      const setSkills = (/** @type {{ name: string, if?: string }[]} */ next) => edit({ kind: 'skills', ...target(stage.name), skills: next });
      return h('aside', { id: 'sheet', class: 'sheet' },
        h('header', {}, h('small', {}, `${flowTitle(flow.name)} · ${isEnd ? '結束' : `第 ${index + 1} 步`}`),
          h('button', { id: 'sheet-close', type: 'button', class: 'x', 'aria-label': '關閉', on: { click: () => { selected = null; menu = null; draw(); } } }, '✕'),
          h('h2', { id: 'sheet-title' }, title(stage.name), title(stage.name) !== stage.name && h('span', { class: 'raw' }, stage.name))),
        h('div', { class: 'body', id: 'sheet-body' },
          section('what', '做什麼', field('description', stage.description ?? '', '一句話說這一步做什麼', text => text && edit({ kind: 'describe', ...target(stage.name), text }))),
          !isEnd && section('if', '什麼時候跑', field('if', stage.if ?? '', '條件，例如：方向還沒定；清空就是每次都做', text => edit({ kind: 'if', ...target(stage.name), ...(text ? { text } : {}) }))),
          section('method', '用哪套做法',
            skills.length === 0 && h('p', { class: 'muted' }, stage.calls ? `做法由「${flowTitle(stage.calls)}」流程裡的步驟決定。` : '不指定'),
            skills.map((/** @type {{ name: string, if?: string }} */ skill) => h('div', { class: 'skill', id: `skill-${skill.name}` },
              h('b', {}, skillTitle(skill.name)), h('span', { class: 'raw' }, skill.name),
              h('button', { type: 'button', class: 'x', id: `skill-x-${skill.name}`, 'aria-label': '移除', on: { click: () => setSkills(skills.filter((/** @type {{ name: string }} */ item) => item.name !== skill.name)) } }, '✕'),
              field(`skill-if/${skill.name}`, skill.if ?? '', '只在這個條件下用（選填）', text => setSkills(skills.map((/** @type {{ name: string }} */ item) => (item.name === skill.name ? { name: skill.name, ...(text ? { if: text } : {}) } : item)))))),
            field('skill-name', '', '加一套做法：輸入名字，按 Enter', text => text && !skills.some((/** @type {{ name: string }} */ item) => item.name === text) && setSkills([...skills, { name: text }]))),
          !isEnd && section('next', '結果去哪',
            h('div', { class: 'row' }, h('span', { class: 'muted' }, `${failWord} →`),
              dropdown('fail-to', back ?? '', [...backToChoices(names, index, title), ...[endShortChoice(flow.end, stage.name)].flatMap(choice => (choice ? [choice] : []))],
                value => (value ? edit({ kind: 'back-to', ...target(stage.name), to: value }) : edit({ kind: 'no-loop', ...target(stage.name) })))),
            h('p', { class: 'muted' }, stage.gate ? '你說可以就往下走。' : '做完、通過就往下走。')),
          !isEnd && section('trouble', '出問題時', back === undefined ? h('p', { class: 'muted' }, stage.gate ? '卡在你這裡：等你回答，不會自己往下走。' : '這一步沒有回頭的線。') : [
            h('div', { class: 'row' }, h('span', {}, `${failWord}時最多重做`),
              dropdown('rounds', stage.rounds ?? '', [...(stage.rounds === undefined ? [{ value: '', label: '不限' }] : []), ...['1', '2', '3', '4', '5'].map(count => ({ value: count, label: `${count} 次` }))],
                value => value && edit({ kind: 'rounds', ...target(stage.name), rounds: value }))),
            stage.rounds !== undefined && h('div', { class: 'row' }, h('span', {}, '用完就'),
              dropdown('on-limit', stage['on-limit'] ?? '', [...(stage['on-limit'] === undefined ? [{ value: '', label: '還沒選' }] : []), ...Object.entries(LIMITS).map(([value, label]) => ({ value, label }))],
                value => value && edit({ kind: 'on-limit', ...target(stage.name), value: /** @type {'ask' | 'rethink' | 'close-rejected'} */ (value) }))),
            stage.rounds === undefined && h('p', { class: 'warn', id: 'uncapped' }, `沒有上限：會一直回到${title(back)}。`)]),
          !isEnd && section('ask', '走下一步前要問我嗎', toggle('ask', [['ask-no', '不用，直接往下', stage.gate !== true, () => edit({ kind: 'gate', ...target(stage.name), on: false })], ['ask-yes', '要，先問我', stage.gate === true, () => edit({ kind: 'gate', ...target(stage.name), on: true })]]))));
    }

    const commands = ops.map(op => commandLine(op));
    const nextRoot = h('div', { class: 'app' },
      h('header', { class: 'top', id: 'flow-top' }, h('h1', { id: 'flow-title' }, flowTitle(flow.name)), h('span', { class: 'raw' }, flow.path), flow.description && h('p', { class: 'muted' }, flow.description)),
      h('main', {}, h('ol', { class: 'steps' }, flow.stages.map((/** @type {any} */ stage, /** @type {number} */ index) => h('li', {}, stepCard(stage, index)))),
        chosen ? sheet(chosen) : h('aside', { class: 'sheet empty' }, h('p', { class: 'muted' }, '點一步，看它做什麼、結果去哪。'))),
      h('footer', { id: 'commands' },
        h('h3', {}, ops.length ? `要執行的指令（${ops.length}）` : '要執行的指令'),
        ops.length ? [h('pre', { id: 'command-list' }, commands.join('\n')),
          h('div', { class: 'row' },
            h('button', { type: 'button', id: 'copy', on: { click: () => navigator.clipboard?.writeText(commands.join('\n')) } }, '複製'),
            h('button', { type: 'button', id: 'clear', on: { click: () => { ops = []; options.onChange?.(ops); draw(); } } }, '全部取消'),
            h('span', { class: 'muted' }, '在專案資料夾執行這些指令，頁面就會改成這樣；這個頁面本身不會寫檔。'))]
          : h('p', { class: 'muted' }, '改任何一處，這裡會列出對應的 de flow 指令。')));
    root.replaceChildren(nextRoot);
  }
  draw();
  return { operations: () => ops, commands: () => ops.map(op => commandLine(op)) };
}
