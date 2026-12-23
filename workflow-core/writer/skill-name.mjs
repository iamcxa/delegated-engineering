// The writer accepts case-sensitive skill names.
export const validSkillName = name => typeof name === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(name);
