// 遊戲純規則：分配身分、夜晚結算、發言順序、投票、勝負。
// 這個檔案不碰 DOM、不碰 localStorage，方便用 node 跑單元測試。

import { MIN_PLAYERS, MAX_PLAYERS, NAME_MAX, NAME_MAX_WIDE } from './config.js';
import { ROLE, ROLES, isWolfSide } from './roles/index.js';
import { MODES, modeOf } from './modes.js';
import { aliveIds, num, resolveNight } from './effects.js';

export { MIN_PLAYERS, MAX_PLAYERS, ROLE, ROLES, isWolfSide, num };
export { isSafeNight } from './effects.js';

// ---------- 人數和角色 ----------

export function preset(n, mode = MODES[0]) {
  return { ...mode.presets[n] };
}

/** 狼人最多幾個：開局時狼人要少於好人。 */
export function maxWolves(n) {
  return Math.ceil(n / 2) - 1;
}

/** 設定頁打開的角色裡，這個人數真的能用的。 */
export function usableExtras(mode, n, on) {
  return mode.roles.optional.filter((id) => on.includes(id) && n >= ROLE[id].toggle.min);
}

/** 每種角色幾個。extras：另外打開的角色，開一個就少一個平民。 */
export function roleCounts(n, wolves, extras = [], mode = MODES[0]) {
  const { pack, fixed, fill } = mode.roles;
  const singles = [...fixed, ...extras];
  return Object.fromEntries(ROLES.map((r) => [r, r === pack ? wolves
    : r === fill ? n - wolves - singles.length : Number(singles.includes(r))]));
}

export function validateRoles(n, wolves, extras = [], mode = MODES[0]) {
  if (!Number.isInteger(n) || n < mode.min || n > mode.max) return { ok: false, reason: `要 ${mode.min} 到 ${mode.max} 個人` };
  if (!Number.isInteger(wolves) || wolves < 1) return { ok: false, reason: '至少要有 1 個狼人' };
  if (wolves > maxWolves(n)) return { ok: false, reason: '狼人要比好人少' };
  if (roleCounts(n, wolves, extras, mode)[mode.roles.fill] < 0) return { ok: false, reason: '角色比人還多' };
  return { ok: true, reason: '' };
}

// ---------- 隨機 ----------

/** 用 crypto.getRandomValues 產生 0 ~ max-1 的整數（拒絕取樣，避免取餘數偏差）。 */
export function cryptoRandomInt(max) {
  if (!(max >= 1)) throw new Error('max 必須至少是 1');
  if (max === 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

/** Fisher–Yates 洗牌，回傳新陣列。randInt(n) 要回傳 0 ~ n-1。 */
export function shuffle(list, randInt = cryptoRandomInt) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/** 依座位順序建立玩家，身分隨機分配。out：{ by: 怎麼出局的（js/effects.js 的 OUT_TEXT）, round } */
export function assignRoles(names, wolves, randInt = cryptoRandomInt, extras = [], mode = MODES[0]) {
  const c = roleCounts(names.length, wolves, extras, mode);
  const roles = shuffle(ROLES.flatMap((r) => Array(c[r]).fill(r)), randInt);
  return names.map((name, i) => ({ id: i, name, role: roles[i], alive: true, out: null }));
}

// ---------- 名字 ----------

export function defaultName(i) {
  return `玩家 ${i + 1}`;
}

const segmenter = globalThis.Intl?.Segmenter ? new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' }) : null;
/** 把文字拆成一個一個看得到的字：國旗、一家三口這種表情符號算一個，不會被拆壞。 */
export const splitChars = (s) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));

/** 換座位之後，沒改過的「玩家 k」跟著新號碼走，才不會 2 號叫「玩家 3」。 */
export function renumberNames(names) {
  return names.map((n, i) => (/^玩家 \d+$/.test(cleanName(n)) ? defaultName(i) : n));
}

/** 太長的部分不要。英文 20 個字母、中文 12 個字，混著寫就按比例算。 */
export function cutName(s) {
  let used = 0;
  let out = '';
  for (const c of splitChars(s)) {
    used += /^[\u0020-\u024F]$/.test(c) ? 1 / NAME_MAX : 1 / NAME_MAX_WIDE;
    if (used > 1.001) break;
    out += c;
  }
  return out;
}

/** 去頭尾空白、合併連續空白、太長就剪短。 */
export function cleanName(raw) {
  return cutName(String(raw ?? '').replace(/\s+/g, ' ').trim()).trim();
}

/** 空白名字補成還沒被用掉的「玩家 k」。 */
export function fillEmptyName(names, index) {
  const used = new Set(names.filter((x, i) => i !== index).map(cleanName));
  const own = defaultName(index);
  if (!used.has(own)) return own;
  for (let k = 0; k < MAX_PLAYERS + names.length; k++) {
    const candidate = defaultName(k);
    if (!used.has(candidate)) return candidate;
  }
  return own;
}

/** 名字是否可以開始：不可空白、不可重複。 */
export function validateNames(names) {
  const seen = new Set();
  for (let i = 0; i < names.length; i++) {
    const n = cleanName(names[i]);
    if (!n) return { ok: false, reason: `第 ${i + 1} 位還沒有名字` };
    if (seen.has(n)) return { ok: false, reason: `「${n}」重複了，名字不能一樣` };
    seen.add(n);
  }
  return { ok: true, reason: '' };
}

// ---------- 座位 ----------
// 0° 是螢幕上方，順時針增加。第 1 位在螢幕下方，其他人順時針平均排開，所以號碼變大就是順時針。

export function normAngle(a) {
  return ((a % 360) + 360) % 360;
}

export function evenAngles(n) {
  return Array.from({ length: n }, (_, i) => normAngle(180 + (i * 360) / n));
}

/**
 * 從第 1 位開始，依角度順時針排出順序（索引）。首頁拖動座位後用它重新編號，第 1 位永遠是第 1 位。
 */
export function ringOrder(angles) {
  const key = (i) => normAngle(angles[i] - angles[0]);
  return angles.map((a, i) => i).sort((x, y) => key(x) - key(y) || x - y);
}

/** 遊戲中拖動一個人：號碼不能變，所以只能在左右兩個鄰座之間移動。 */
export function clampSeat(angles, id, angle, gap) {
  const n = angles.length;
  const prev = angles[(id + n - 1) % n];
  const span = normAngle(angles[(id + 1) % n] - prev) || 360;
  if (span <= gap * 2) return normAngle(prev + span / 2);
  let d = normAngle(angle - prev);
  if (d > span) d = d - span < 360 - d ? span : 0; // 拖過頭了，停在比較近的那一邊
  return normAngle(prev + Math.min(span - gap, Math.max(gap, d)));
}

/** 太近的人往兩邊推開（順序不變），晚上的號碼才不會疊在一起。angles 要照順時針排好。 */
export function spreadAngles(angles, minGap) {
  const n = angles.length;
  const gap = Math.min(minGap, 360 / n);
  const pos = angles.map((a) => normAngle(a - angles[0]));
  for (let round = 0; round < 500; round++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const d = (j === 0 ? pos[0] + 360 : pos[j]) - pos[i];
      if (d < gap - 0.05) {
        pos[i] -= (gap - d) / 2;
        pos[j] += (gap - d) / 2;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return pos.map((p) => normAngle(p + angles[0]));
}

/** 存檔或設定裡的座位角度，壞掉或沒有（舊存檔）就平均排開。 */
export function validAngles(angles, n) {
  return Array.isArray(angles) && angles.length === n && angles.every(Number.isFinite)
    ? angles.map(normAngle) : evenAngles(n);
}

/** 幾個人坐的平均方向，晚上中間的字朝這邊轉。剛好互相抵銷（例如坐對面）就朝第一個人。 */
export function facing(angles, ids) {
  const rad = ids.map((id) => (angles[id] * Math.PI) / 180);
  const x = rad.reduce((s, t) => s + Math.sin(t), 0);
  const y = rad.reduce((s, t) => s + Math.cos(t), 0);
  if (Math.hypot(x, y) < ids.length * 0.35) return normAngle(angles[ids[0]]);
  return normAngle((Math.atan2(x, y) * 180) / Math.PI);
}

export const alivePlayers = (players) => players.filter((p) => p.alive);

/** 從 fromId 的下一個座位開始（順時針）找第一個存活的人。 */
export function nextAliveAfter(players, fromId) {
  const n = players.length;
  for (let step = 1; step <= n; step++) {
    const p = players[(fromId + step) % n];
    if (p.alive) return p.id;
  }
  return null;
}

/** 從 starterId 開始順時針排出存活的人。only：只排這些人。 */
export function speakingOrder(players, starterId, only = null) {
  const n = players.length;
  const order = [];
  for (let step = 0; step < n; step++) {
    const p = players[(starterId + step) % n];
    if (p.alive && (!only || only.includes(p.id))) order.push(p.id);
  }
  return order;
}

/** 天亮後誰先發言：號碼最小的出局者的下一個存活座位；平安夜隨機一個存活的人。 */
export function firstSpeaker(players, deadIds, randInt = cryptoRandomInt) {
  if (deadIds.length) return nextAliveAfter(players, Math.min(...deadIds));
  const alive = alivePlayers(players);
  return alive[randInt(alive.length)].id;
}

// ---------- 夜晚 ----------
// 今晚的狀態：{ phase, accepting, acts }，acts 是大家登記的效果，結算在 js/effects.js。

export function newNight() {
  return { phase: 'intro', accepting: false, acts: [] };
}

/** 這局有哪些角色，照身分牌的順序。 */
export const rolesIn = (players) => ROLES.filter((r) => players.some((p) => p.role === r));

/** 晚上會睜眼的角色，照睜眼的順序。 */
const nightRoles = (players) => rolesIn(players).filter((r) => ROLE[r].night)
  .sort((a, b) => ROLE[a].night.order - ROLE[b].night.order);

/** 今晚要叫哪些角色。公開身分、而且大家已經看到他出局的角色才跳過。 */
export function nightPhases(game) {
  return nightRoles(game.players).filter((role) => (
    !game.rules.reveal || game.players.some((p) => p.role === role && p.alive)));
}

export function eliminate(players, deaths, round) {
  return players.map((p) => {
    const d = deaths.find((x) => x.id === p.id);
    return d ? { ...p, alive: false, out: { by: d.by, round } } : p;
  });
}

/** 結果頁的每晚紀錄。entry 是 log 的一筆，回傳每個角色一句話。 */
export function nightStory(game, entry) {
  // 出局的那一晚還有行動，之後才沒有
  const acting = (role) => game.players.some((p) => p.role === role && (p.alive || p.out.round >= entry.round));
  return nightRoles(game.players).map((r) => [ROLE[r].name, acting(r) ? ROLE[r].night.story(game, entry) : '已出局']);
}

/** 結果頁：這一晚的結果。 */
export function nightResult(entry) {
  const dead = resolveNight(entry.acts).map((d) => `${num(d.id)} 號`);
  return dead.length ? `${dead.join('、')}出局` : '平安夜';
}

/** 結果頁的投票經過。entry 是 dayLog 的一筆：lines 是 [誰幾票, 誰投的]，票多的在前面。 */
export function dayStory(entry) {
  const got = new Map();
  for (const { voter, target } of entry.ballots) got.set(target, [...(got.get(target) || []), voter]);
  const who = (voters) => `${voters.map(num).join('、')} 號`;
  const lines = [...got].filter(([id]) => id !== null)
    .sort((a, b) => b[1].length - a[1].length || a[0] - b[0])
    .map(([id, voters]) => [`${num(id)} 號 ${voters.length} 票`, who(voters)]);
  if (got.has(null)) lines.push([`棄票 ${got.get(null).length} 票`, who(got.get(null))]);
  const end = {
    out: () => `${num(entry.id)} 號出局`,
    tie: () => '平票，再投一次',
    tie_again: () => '又平票，沒有人出局',
    nobody: () => '全部棄票，沒有人出局',
  }[entry.kind]();
  return { title: entry.again ? '重新投票' : '投票', lines, end };
}

// ---------- 出局時的行動 ----------

/** 剛出局、而且還可以行動的人：{ id, spec }，沒有就是 null。 */
export function pendingOut(game) {
  const p = game.players.find((x) => !x.alive && x.out.round === game.round
    && ROLE[x.role].onOut?.when(x.out) && !game.outLog.some((e) => e.id === x.id));
  return p ? { id: p.id, spec: ROLE[p.role].onOut } : null;
}

// ---------- 投票 ----------

export function voteChoices(players, restrict = null) {
  return aliveIds(players).filter((id) => !restrict || restrict.includes(id));
}

/** 投票的顏色：高彩度，每一票隨機一個，連續兩票不會同色。沒有紅色，紅色只代表狼人。 */
export const VOTE_COLORS = ['#FF6A00', '#FF2E88', '#8B3DFF', '#00B8D9', '#6CC800', '#2F4BFF', '#FFB800', '#00C26F', '#00A3FF', '#C21DFF'];

export function pickVoteColor(prev = null, randInt = cryptoRandomInt) {
  const pool = VOTE_COLORS.filter((c) => c !== prev);
  return pool[randInt(pool.length)];
}

/**
 * 開票。target 是 null 的是棄票。
 * top：最高票的人。只有一個就是他出局，兩個以上是平票，空的（全部棄票）就沒人出局。
 */
export function tallyVotes(ballots, candidates) {
  const counts = candidates.map((id) => ({ id, votes: ballots.filter((b) => b.target === id).length }));
  const max = counts.reduce((m, c) => Math.max(m, c.votes), 0);
  const top = max > 0 ? counts.filter((c) => c.votes === max).map((c) => c.id) : [];
  return { counts, max, top };
}

// ---------- 勝負 ----------

/** 還活著的人，兩邊各幾個。 */
export function teamCounts(players) {
  const c = { wolf: 0, good: 0 };
  for (const p of players) if (p.alive) c[ROLE[p.role].team] += 1;
  return c;
}

/** 哪一邊贏了，還沒分出勝負是 null。條件寫在 js/modes.js。 */
export function checkWinner(players, mode = MODES[0]) {
  const c = teamCounts(players);
  return mode.wins.find((w) => w.when(c))?.team ?? null;
}

/** 這一局現在有沒有人贏。 */
export const gameWinner = (game) => checkWinner(game.players, modeOf(game.mode));

export const isWinner = (player, winner) => ROLE[player.role].team === winner;
