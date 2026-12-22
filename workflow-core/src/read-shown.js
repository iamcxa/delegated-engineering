// Read a stage's positive rounds as the integer token the tool printed. Browsers
// lacking JSON.parse's source context can still read integers above 2^53.
const token = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
export function parseListing(text) {
  const data = JSON.parse(text);
  let spelled;
  for (const [i, flow] of (Array.isArray(data?.workflows) ? data.workflows : []).entries()) {
    for (const [j, stage] of (Array.isArray(flow?.stages) ? flow.stages : []).entries()) {
      if (!stage || typeof stage !== 'object' || !Object.hasOwn(stage, 'rounds')) continue;
      if (typeof stage.rounds === 'number' && stage.rounds > 0) {
        spelled ??= JSON.parse(text.replace(token, word => word[0] === '"' ? word : JSON.stringify(word)));
        const digits = spelled.workflows[i].stages[j].rounds;
        if (/^[1-9][0-9]*$/.test(digits)) {
          stage.rounds = digits;
          continue;
        }
      }
      delete stage.rounds;
    }
  }
  return data;
}
