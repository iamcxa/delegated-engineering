// The menu "when this step does not pass, where does it go": every step is listed; a step the tool
// would refuse (`de flow loop --back-to` takes only an earlier step) is disabled with the reason.

/**
 * @typedef {{ value: string, label: string, disabled?: boolean, reason?: string }} Choice
 */

/**
 * @param {string[]} names the workflow's stages in order
 * @param {number} index the stage whose menu this is
 * @param {(stage: string) => string} title the display name of a stage
 * @returns {Choice[]} one choice for every step
 */
function stepChoices(names, index, title) {
  return names.map((name, at) => {
    const label = `回到${title(name)}`;
    if (at < index) return { value: name, label };
    return { value: name, label, disabled: true, reason: at === index ? '就是這一步' : '只能回到前面的步驟' };
  });
}

/** @returns {Choice[]} */
export const backToChoices = (/** @type {string[]} */ names, /** @type {number} */ index, /** @type {(stage: string) => string} */ title) =>
  [{ value: '', label: '不回頭（停下來問你）' }, ...stepChoices(names, index, title)];

/**
 * The menu of what a waited-for result does: go on, or return to an earlier step (`de flow call --on RESULT=stage|next`).
 * @returns {Choice[]}
 */
export const answerChoices = (/** @type {string[]} */ names, /** @type {number} */ index, /** @type {(stage: string) => string} */ title, /** @type {string} */ next) =>
  [{ value: 'next', label: next }, ...stepChoices(names, index, title)];

/** The one line under a menu that lists every step, for the step that has none before it. */
export const firstStepNote = (/** @type {number} */ index) => (index === 0 ? '這是第一步，前面沒有步驟可以回' : undefined);

/**
 * The page's `end:` states ways the workflow stops short. No command writes it, so the choice is shown
 * and cannot be taken; the reason says where it is written.
 * @param {{ bad: { when: string, at: string }[] } | undefined} end
 * @param {string} stage
 * @returns {Choice | undefined}
 */
export function endShortChoice(end, stage) {
  if (!end || !end.bad || !end.bad.length) return undefined;
  const here = end.bad.find(item => item.at === stage);
  return { value: ':end-short', label: '結束（沒達成）', disabled: true,
    reason: here ? `流程頁的 end: 寫了這一步會停在這裡：${here.when}。這裡不能改，要改請編輯流程頁` : '流程頁的 end: 沒有寫這一步會停在這裡的情形' };
}
