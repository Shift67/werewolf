// 晚上的效果。每個角色只登記「對誰做了什麼」，全部在 resolveNight 一起結算。
//
// 一筆效果：{ role: 誰登記的, type: 哪一種, target: 對幾號（id） }
//   kill 殺：沒有被救、也沒有被守，就會出局
//   save 救：擋掉殺
//   guard 守：擋掉殺。同一個人同時被救又被守，還是會出局
//   poison 毒：一定出局，救和守都擋不住
//   check 查：不影響任何人，只留下紀錄

export const EFFECTS = ['kill', 'save', 'guard', 'poison', 'check'];

/** 怎麼出局的，結果頁用。n 是第幾晚（第幾天）。 */
export const OUT_TEXT = {
  kill: (n) => `第 ${n} 晚被狼人殺`,
  poison: (n) => `第 ${n} 晚被毒`,
  both: (n) => `第 ${n} 晚被殺又被毒`,
  vote: (n) => `第 ${n} 天投票出局`,
  shot: (n) => `第 ${n} 天被帶走`,
};

/** 當晚的死亡一起結算。回傳 [{ id, by }]，照號碼小到大。 */
export function resolveNight(acts) {
  const hit = (type, id) => acts.some((a) => a.type === type && a.target === id);
  const by = new Map();
  for (const { type, target } of acts) {
    if (type === 'kill' && hit('save', target) === hit('guard', target)) by.set(target, 'kill');
  }
  for (const { type, target } of acts) {
    if (type === 'poison') by.set(target, by.has(target) ? 'both' : 'poison');
  }
  return [...by].map(([id, b]) => ({ id, by: b })).sort((a, b) => a.id - b.id);
}

// ---------- 角色檔案會用到的小工具 ----------

/** 畫面上和語音念的號碼：座位從 1 開始。 */
export const num = (id) => id + 1;

export const aliveIds = (players) => players.filter((p) => p.alive).map((p) => p.id);

/** 今晚（或某一晚的紀錄）這種效果對誰用了，沒有就是 null。 */
export const targetOf = ({ acts }, type) => acts.find((a) => a.type === type)?.target ?? null;

export const isSafeNight = (rules, round) => !!rules.safeFirst && round === 1;

export const firstKillNight = (rules) => (rules.safeFirst ? 2 : 1);

/** 整局只能用一次的，用掉了沒。 */
export const isUsed = (g, role, type) => g.used.includes(`${role}:${type}`);
