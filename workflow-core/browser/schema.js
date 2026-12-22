// The data this package reads is what `de flow show --json` prints; README.md documents it.

export const SCHEMA = 1;

/**
 * @param {string} text the output of `de flow show --json <workflow>`
 * @returns {{ schema: number, workflows: any[] }}
 */
export function readShown(text) {
  const data = JSON.parse(text, (key, value, context) => {
    if (key !== 'rounds') return value;
    return typeof value === 'number' ? context?.source ?? String(value) : null;
  });
  if (data === null || typeof data !== 'object' || !Array.isArray(data.workflows)) throw new Error('not the output of de flow show --json: no workflows list');
  if (data.schema !== SCHEMA) throw new Error(`schema ${data.schema} is not one this viewer reads (it reads ${SCHEMA})`);
  return data;
}
