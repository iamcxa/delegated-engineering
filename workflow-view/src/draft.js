// The edits a person has made but not run yet: a list of operations, and the workflow as it would read after them.

/** @typedef {import('./operations.js').Operation} Operation */

/** Operations that replace an earlier one for the same stage: one value each, so the last one stands. */
const slots = {
  describe: 'describe', gate: 'gate', if: 'if', skills: 'skills', rounds: 'rounds', 'on-limit': 'on-limit', tell: 'tell',
  'back-to': 'loop', 'no-loop': 'loop',
};

/**
 * @param {Operation[]} ops
 * @param {Operation} op
 * @returns {Operation[]}
 */
export function addOperation(ops, op) {
  const slot = slots[op.kind];
  const same = (/** @type {Operation} */ other) => 'stage' in op && 'stage' in other && slot !== undefined && slots[other.kind] === slot
    && other.workflow === op.workflow && other.stage === op.stage;
  return [...ops.filter(other => !same(other)), op];
}

/** @param {unknown} entry */
const skillEntry = entry => (typeof entry === 'string' ? { name: entry } : { name: /** @type {any} */ (entry).skill, ...(/** @type {any} */ (entry).if ? { if: /** @type {any} */ (entry).if } : {}) });

/**
 * The workflow as the operations would leave it.
 * @param {any} flow one workflow of the `de flow show --json` data
 * @param {Operation[]} ops
 */
export function applyOperations(flow, ops) {
  const stages = flow.stages.map((/** @type {any} */ stage) => ({ ...stage }));
  for (const op of ops) {
    if (!('stage' in op) || op.workflow !== flow.name) continue;
    const stage = stages.find((/** @type {any} */ item) => item.name === op.stage);
    if (!stage) continue;
    if (op.kind === 'describe') stage.description = op.text;
    else if (op.kind === 'gate') stage.gate = op.on;
    else if (op.kind === 'if') { if (op.text === undefined) delete stage.if; else stage.if = op.text; }
    else if (op.kind === 'skills') stage.skills = op.skills.map(skill => (skill.if === undefined ? skill.name : { skill: skill.name, if: skill.if }));
    else if (op.kind === 'back-to') stage['feedback-to'] = op.to;
    else if (op.kind === 'rounds') stage.rounds = op.rounds;
    else if (op.kind === 'on-limit') stage['on-limit'] = op.value;
    else if (op.kind === 'tell') stage.tell = op.text;
    else if (op.kind === 'no-loop') { delete stage['feedback-to']; delete stage.rounds; delete stage['on-limit']; delete stage.tell; }
  }
  return { ...flow, stages };
}

/** @param {any} stage the skills of a stage as `{ name, if? }` */
export const skillsOf = stage => (stage.skills ?? []).map(skillEntry);
