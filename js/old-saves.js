// v1.4 以前的存檔換成現在的格式。以前晚上的行動是分開的欄位，現在是一串效果。
// 只有讀舊存檔會用到，跟現在的規則無關。

const toActs = ({ wolfTarget, saved, poison, checked }) => [
  wolfTarget != null && { role: 'wolf', type: 'kill', target: wolfTarget },
  saved && wolfTarget != null && { role: 'witch', type: 'save', target: wolfTarget },
  poison != null && { role: 'witch', type: 'poison', target: poison },
  checked != null && { role: 'seer', type: 'check', target: checked },
].filter(Boolean);

export function upgradeGame(g) {
  if (!g.potions) return g;
  const { potions, night, log, ...rest } = g;
  return {
    ...rest,
    used: ['save', 'poison'].filter((k) => !potions[k]).map((k) => `witch:${k}`),
    night: night && { phase: night.phase, accepting: night.accepting, acts: toActs(night) },
    log: (Array.isArray(log) ? log : []).map((e) => ({ round: e.round, acts: toActs(e) })),
    players: g.players.map((p) => (p.out?.by === 'wolf' ? { ...p, out: { ...p.out, by: 'kill' } } : p)),
  };
}

/** 打開了哪些職業。v1.7 以前預言家和女巫每局都有，只記另外打開的（extras）。 */
export function savedJobs(raw, mode) {
  const { jobs, on } = mode.roles;
  const list = Array.isArray(raw.jobs) ? raw.jobs : [...on, ...(Array.isArray(raw.extras) ? raw.extras : [])];
  return jobs.filter((id) => list.includes(id));
}
