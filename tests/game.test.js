// 規則、夜晚時間表、存檔檢查：node tests/game.test.js
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as G from '../js/game.js';
import { createStore, sanitizeState } from '../js/state.js';
import { sanitizeSettings, defaultSettings } from '../js/settings.js';
import { buildNight, planNight, createNightRunner } from '../js/night.js';
import { expandLines } from '../js/voice.js';
import { NIGHT_SECONDS } from '../js/config.js';
import { dawnLines } from '../js/ui/day.js';

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`  通過  ${name}`); };
const { WOLF, SEER, WITCH, VILLAGER } = G;

/** 指定身分開一局，走到第一晚。roles 例：'WSTVVV'（狼、預、女、民） */
function night(roles, rules = {}) {
  const map = { W: WOLF, S: SEER, T: WITCH, V: VILLAGER };
  const want = [...roles].map((c) => map[c]);
  const s = createStore({ persist: false });
  s.actions.startGame({ names: want.map((_, i) => `p${i}`), wolves: want.filter((r) => r === WOLF).length, rules: { reveal: false, safeFirst: false, speed: 'normal', ...rules } });
  s.get().game.players.forEach((p, i) => { p.role = want[i]; });
  want.forEach(() => { s.actions.markSeen(); s.actions.passToNext(); });
  s.actions.startNight();
  return s;
}
/** 跑一晚：{ wolf, save, poison, check } */
function run(s, a = {}) {
  const x = s.actions;
  x.nightPhase(WOLF); if (a.wolf != null) x.wolfPick(a.wolf); x.nightLock();
  x.nightPhase(WITCH); if (a.save) x.witchSave(); if (a.poison != null) x.witchPoison(a.poison); x.nightLock();
  x.nightPhase(SEER); if (a.check != null) x.seerCheck(a.check); x.nightLock();
  x.finishNight();
  return s.get().game;
}
function toVote(s) {
  s.actions.afterDawn();
  while (s.get().screen === 'WORDS') s.actions.wordsNext();
  while (s.get().game.speak.pos < s.get().game.speak.order.length - 1) s.actions.nextSpeaker();
  s.actions.startVoting();
}
const vote = (s, list) => list.forEach((x) => s.actions.castVote(x));

t('每種人數的角色數量和預設值', () => {
  const want = { 4: [1, 1, true], 5: [1, 2, true], 6: [1, 3, false], 7: [2, 3, false], 8: [2, 4, false], 9: [2, 5, false], 10: [2, 6, false] };
  for (const [k, [w, v, safe]] of Object.entries(want)) {
    const c = Number(k);
    assert.deepEqual(G.preset(c), { wolves: w, safeFirst: safe });
    const ps = G.assignRoles(Array(c).fill('x'), w);
    const count = (r) => ps.filter((p) => p.role === r).length;
    assert.deepEqual([count(WOLF), count(SEER), count(WITCH), count(VILLAGER)], [w, 1, 1, v]);
    assert.ok(G.validateRoles(c, G.maxWolves(c)).ok && !G.validateRoles(c, G.maxWolves(c) + 1).ok && !G.validateRoles(c, 0).ok);
  }
});
t('身分是真的隨機：每個座位都當過狼人', () => {
  const hit = new Set();
  for (let i = 0; i < 400; i++) hit.add(G.assignRoles(Array(6).fill('x'), 1).find((p) => p.role === WOLF).id);
  assert.equal(hit.size, 6);
});
t('勝負：先看狼人是不是全滅，再看狼人數有沒有追上', () => {
  const ps = (s) => [...s].map((c) => ({ alive: c === c.toUpperCase(), role: c.toUpperCase() === 'W' ? WOLF : VILLAGER }));
  assert.equal(G.checkWinner(ps('wVV')), 'good');
  assert.equal(G.checkWinner(ps('wvv')), 'good');
  assert.equal(G.checkWinner(ps('WVv')), 'wolf');
  assert.equal(G.checkWinner(ps('WVV')), null);
  assert.equal(G.checkWinner(ps('WWVVV')), null);
});
t('救人：沒人死，解藥用掉後不再顯示誰被殺', () => {
  const s = night('WSTVVV');
  const g = run(s, { wolf: 3, save: true });
  assert.deepEqual(g.dawn.dead, []);
  toVote(s); vote(s, Array(6).fill(null)); s.actions.afterVerdict();
  s.actions.nightPhase(WOLF); s.actions.wolfPick(4); s.actions.nightPhase(WITCH);
  const v = G.witchView(s.get().game);
  assert.equal(v.showVictim, false); assert.equal(v.victim, null); assert.equal(v.canSave, false);
  assert.throws(() => s.actions.witchSave());
});
t('下毒：毒死人，整局只能用一次，不能毒自己', () => {
  const s = night('WSTVVV');
  s.actions.nightPhase(WITCH);
  assert.throws(() => s.actions.witchPoison(2));
  const g = run(s, { wolf: null, poison: 4 });
  assert.deepEqual(g.dawn.dead, [4]); assert.equal(g.players[4].out.by, 'poison');
  toVote(s); vote(s, Array(5).fill(null)); s.actions.afterVerdict(); s.actions.nightPhase(WITCH);
  assert.throws(() => s.actions.witchPoison(3));
});
t('同一晚救和毒只能選一個', () => {
  let s = night('WSTVVV');
  s.actions.nightPhase(WOLF); s.actions.wolfPick(3); s.actions.nightPhase(WITCH); s.actions.witchSave();
  assert.throws(() => s.actions.witchPoison(0));
  s = night('WSTVVV');
  s.actions.nightPhase(WOLF); s.actions.wolfPick(3); s.actions.nightPhase(WITCH); s.actions.witchPoison(0);
  assert.throws(() => s.actions.witchSave());
});
t('自救：只有第一個可以殺人的晚上可以', () => {
  assert.deepEqual(run(night('WSTVVV'), { wolf: 2, save: true }).dawn.dead, []);
  let s = night('WSTVVV', { safeFirst: true });
  run(s); toVote(s); vote(s, Array(6).fill(null)); s.actions.afterVerdict();
  s.actions.nightPhase(WOLF); s.actions.wolfPick(2); s.actions.nightPhase(WITCH);
  assert.equal(G.witchView(s.get().game).canSave, true, '第一晚不殺人時，第二晚可以自救');
  s = night('WSTVVV');
  run(s); toVote(s); vote(s, Array(6).fill(null)); s.actions.afterVerdict();
  s.actions.nightPhase(WOLF); s.actions.wolfPick(2); s.actions.nightPhase(WITCH);
  const v = G.witchView(s.get().game);
  assert.equal(v.selfBlocked, true); assert.equal(v.victim, 2); assert.throws(() => s.actions.witchSave());
});
t('女巫當晚被殺，毒藥照樣有效；雙死照號碼小到大', () => {
  const g = run(night('WSTVVVVV'), { wolf: 2, poison: 1 });
  assert.deepEqual(g.dawn.dead, [1, 2]);
  assert.deepEqual(dawnLines(g), ['dawn', 'dead_two', 'num_2', 'num_3']);
  g.rules.reveal = true;
  assert.deepEqual(dawnLines(g), ['dawn', 'dead_two', 'num_2', 'is_seer', 'num_3', 'is_witch']);
});
t('預言家當晚被殺或被毒，照樣可以查；一晚一次、不能查自己', () => {
  const s = night('WSTVVV');
  s.actions.nightPhase(WOLF); s.actions.wolfPick(1); s.actions.nightPhase(WITCH); s.actions.nightPhase(SEER);
  assert.throws(() => s.actions.seerCheck(1));
  s.actions.seerCheck(0); assert.throws(() => s.actions.seerCheck(3));
  s.actions.finishNight();
  assert.deepEqual(s.get().game.dawn.dead, [1]); assert.equal(s.get().game.log[0].checked, 0);
});
t('同一個人被殺又被毒只算一次', () => assert.deepEqual(run(night('WSTVVV'), { wolf: 3, poison: 3 }).dawn.dead, [3]));
t('狼人可以選自己；沒選是空刀', () => {
  const s = night('WSTVVV'); run(s, { wolf: 0 }); s.actions.afterDawn();
  assert.equal(s.get().game.result.winner, 'good');
  assert.deepEqual(run(night('WSTVVV')).dawn.dead, []);
});
t('第一晚不殺人：狼人不能選、女巫不能用藥、預言家可以查', () => {
  const s = night('WSTV', { safeFirst: true });
  s.actions.nightPhase(WOLF); assert.throws(() => s.actions.wolfPick(3));
  s.actions.nightPhase(WITCH); assert.throws(() => s.actions.witchPoison(3)); assert.throws(() => s.actions.witchSave());
  s.actions.nightPhase(SEER); s.actions.seerCheck(0); s.actions.finishNight();
  assert.deepEqual(s.get().game.dawn.dead, []);
});
t('遺言：只有第一個有人死的晚上和投票出局；分出勝負就跳過', () => {
  const s = night('WSTVVVVV');
  run(s, { wolf: 3 }); s.actions.afterDawn(); assert.equal(s.get().screen, 'WORDS');
  s.actions.wordsNext(); assert.equal(s.get().screen, 'SPEAK');
  assert.equal(s.get().game.speak.order[0], 4, '從出局者的下一個開始');
  while (s.get().game.speak.pos < 6) s.actions.nextSpeaker();
  s.actions.startVoting(); vote(s, Array(7).fill(4)); s.actions.afterVerdict();
  assert.equal(s.get().screen, 'WORDS'); s.actions.wordsNext(); assert.equal(s.get().screen, 'NIGHT');
  run(s, { wolf: 5 }); s.actions.afterDawn(); assert.equal(s.get().screen, 'SPEAK', '第二次有人死沒有遺言');
});
t('發言順序：雙死以號碼小的為準，會繞過出局的人', () => {
  const ps = Array.from({ length: 6 }, (_, id) => ({ id, alive: ![1, 2, 5].includes(id) }));
  assert.equal(G.firstSpeaker(ps, [1, 2]), 3); assert.equal(G.firstSpeaker(ps, [5]), 0);
  assert.deepEqual(G.speakingOrder(ps, 3), [3, 4, 0]);
});
t('平票兩次就沒人出局；重投只能投平票的人', () => {
  const s = night('WSTVVV'); run(s); toVote(s);
  vote(s, [0, 0, 0, 1, 1, 1]); assert.equal(s.get().screen, 'TIEBREAK');
  assert.deepEqual([...s.get().game.tie.order].sort(), [0, 1]);
  s.actions.tieNext(); s.actions.tieDone();
  assert.throws(() => s.actions.castVote(3));
  vote(s, [0, 0, 0, 1, 1, 1]);
  assert.equal(s.get().game.verdict.kind, 'tie_again');
  s.actions.afterVerdict(); assert.equal(s.get().screen, 'NIGHT'); assert.equal(s.get().game.round, 2);
});
t('全部棄票沒人出局；棄票比較多也照最高票；可以收回', () => {
  let s = night('WSTVVV'); run(s); toVote(s);
  vote(s, [1, 1]); s.actions.undoVote(); assert.equal(s.get().game.vote.ballots.length, 1); s.actions.undoVote();
  vote(s, Array(6).fill(null)); assert.equal(s.get().game.verdict.kind, 'nobody');
  s = night('WSTVVV'); run(s); toVote(s); vote(s, [null, null, null, null, null, 0]);
  assert.equal(s.get().game.verdict.id, 0); s.actions.afterVerdict(); assert.equal(s.get().game.result.winner, 'good');
});
t('中斷重播：已用的藥、已查驗保留，狼人重選', () => {
  const s = night('WSTVVV'); const x = s.actions;
  x.nightPhase(WOLF); x.wolfPick(3); x.nightPhase('intro'); x.nightPhase(WOLF);
  assert.equal(s.get().game.night.wolfTarget, null);
  x.wolfPick(4); x.nightPhase(WITCH); x.witchSave(); x.nightPhase('intro'); x.nightPhase(WITCH);
  assert.equal(s.get().game.night.saved, true); assert.throws(() => x.witchPoison(0));
  x.nightPhase(SEER); x.seerCheck(0); x.nightPhase('intro'); x.nightPhase(SEER); assert.throws(() => x.seerCheck(3));
  x.nightLock(); x.finishNight(); assert.deepEqual(s.get().game.dawn.dead, []);
});
t('時間到之後不能再操作；已出局的角色不能操作', () => {
  const s = night('WSTVVVVV');
  s.actions.nightPhase(WOLF); s.actions.nightLock(); assert.throws(() => s.actions.wolfPick(3));
  run(s, { wolf: 1 }); toVote(s); vote(s, Array(7).fill(null)); s.actions.afterVerdict();
  s.actions.nightPhase(SEER); assert.throws(() => s.actions.seerCheck(0));
  s.actions.nightPhase(WOLF); assert.throws(() => s.actions.wolfPick(1));
});

const lineMs = (id) => 800 + id.length * 100;
t('保密：角色活著、沒操作、出局，時間表完全一樣', () => {
  const plan = (s) => planNight(s.get().game, G.nightPhases(s.get().game), NIGHT_SECONDS, lineMs);
  const a = night('WSTVVVVV'); const b = night('WSTVVVVV');
  b.get().game.players[1].alive = false; b.get().game.players[2].alive = false;
  assert.deepEqual(plan(a), plan(b));
  const say = plan(a).filter((e) => e.type === 'say').map((e) => e.line);
  assert.deepEqual(say, ['night', 'wolf_open', 'five', 'wolf_close', 'witch_open', 'five', 'witch_close', 'seer_open', 'five', 'seer_close']);
  b.get().game.rules.reveal = true;
  assert.deepEqual(G.nightPhases(b.get().game), [WOLF], '公開身分才跳過已知出局的角色');
});
t('時間表：秒數從「請睜眼」播完開始算，剩五秒提醒，閉眼後全黑 3 秒', () => {
  const p = buildNight({ phases: ['witch'], seconds: { witch: 20 }, safe: false, lineMs: () => 1000 });
  const at = (type, line) => p.find((e) => e.phase === 'witch' && e.type === type && (!line || e.line === line)).at;
  const open = at('open');
  assert.equal(open, 1000 + 4000); assert.equal(at('count') - open, 1000);
  assert.equal(at('say', 'five') - at('count'), 15000); assert.equal(at('lock') - at('count'), 20000);
  assert.equal(p.at(-1).at - at('black'), 3000);
});
t('計時：醒來晚了不會累加誤差；停住太久會中斷', () => {
  let clock = 0; let next = null; const got = [];
  const mk = (lag, onStall) => createNightRunner({ plan: [{ at: 0 }, { at: 1000 }, { at: 2000 }, { at: 30000, end: 1 }], now: () => clock, onEvent: (e) => got.push([e.at, clock]), onStall, setTimer: (f, ms) => { next = () => { clock += ms + lag; f(); }; }, clearTimer: () => { next = null; } });
  mk(37).start(); while (got.length < 4) next();
  assert.ok(got.every(([a, c]) => c - a < 80), JSON.stringify(got));
  let stalled = 0; clock = 0; mk(9000, () => { stalled += 1; }).start(); next(); assert.equal(stalled, 1);
});
t('語音檔一個都不少', () => {
  const root = new URL('../', import.meta.url);
  const all = expandLines(JSON.parse(readFileSync(new URL('data/voice-lines.json', root), 'utf8')));
  const missing = Object.keys(all).filter((k) => !existsSync(new URL(`audio/${k}.mp3`, root)));
  if (process.env.SKIP_VOICE) { console.log(`    （還缺 ${missing.length} 個語音檔）`); return; }
  assert.deepEqual(missing, []); assert.equal(Object.keys(all).length, 76);
});
t('壞掉的存檔和設定都回到能玩的狀態', () => {
  for (const bad of [null, 5, {}, { v: 1, screen: 'NIGHT' }, { v: 1, screen: 'NIGHT', game: { players: [] } }]) assert.equal(sanitizeState(bad).screen, 'SETUP');
  const g = night('WSTVVV').get(); assert.equal(sanitizeState(g).screen, 'NIGHT');
  assert.deepEqual(sanitizeSettings({ count: 99, wolves: -1, rules: { speed: 'toString' } }), defaultSettings());
});
t('座位：拖過別人會重新編號，第 1 位不變；遊戲中不能拖過隔壁', () => {
  assert.deepEqual(G.ringOrder([180, 300, 240, 0]), [0, 2, 1, 3]);
  assert.deepEqual(G.ringOrder([170, 270, 0, 90]), [0, 1, 2, 3]);
  const a = [180, 270, 0, 90];
  assert.equal(G.clampSeat(a, 1, 200, 12), 200); assert.equal(G.clampSeat(a, 1, 185, 12), 192);
  assert.equal(G.clampSeat(a, 1, 20, 12), 348); assert.equal(G.clampSeat(a, 2, 80, 12), 78); assert.equal(G.clampSeat(a, 2, 350, 12), 350);
  for (let i = 0; i < 500; i++) {
    const k = 4 + (i % 7); let x = G.evenAngles(k);
    for (let j = 0; j < 30; j++) { const id = j % k; x[id] = G.clampSeat(x, id, Math.random() * 360, 12); assert.deepEqual(G.ringOrder(x), x.map((_, q) => q)); }
    const y = G.spreadAngles(x, 27);
    assert.deepEqual(G.ringOrder(y), y.map((_, q) => q));
    y.forEach((v, q) => assert.ok(G.normAngle(y[(q + 1) % k] - v) > 26, `晚上號碼疊在一起 ${y}`));
  }
});
t('換座位後預設名字跟著號碼走，自己取的名字不動', () => {
  assert.deepEqual(G.renumberNames(['玩家 1', '玩家 3', '阿華', '玩家 2']), ['玩家 1', '玩家 2', '阿華', '玩家 4']);
});
t('每晚紀錄：做了什麼、出局後才算出局、第一晚不殺人', () => {
  const s = night('WSTVVVVV'); run(s, { wolf: 1, poison: 3, check: 0 }); toVote(s); vote(s, Array(6).fill(null)); s.actions.afterVerdict();
  const g = run(s, { wolf: 4 }); const say = (i) => G.nightStory(g, g.log[i]).map((x) => x[1]);
  assert.deepEqual(say(0), ['選了 2 號', '毒了 4 號', '查 1 號，是狼人']);
  assert.deepEqual(say(1), ['選了 5 號', '沒有用藥', '已出局']);
  const q = run(night('WSTV', { safeFirst: true })); assert.deepEqual(G.nightStory(q, q.log[0]).map((x) => x[1]), ['第一晚不殺人', '不能用藥', '沒有查驗']);
});
t('v1.0 的存檔沒有座位和發言秒數，照樣可以接著玩', () => {
  const st = JSON.parse(JSON.stringify(night('WSTVVV').get())); delete st.game.angles; delete st.game.rules.talk;
  assert.deepEqual(sanitizeState(st).game.angles, G.evenAngles(6)); assert.equal(sanitizeState(st).screen, 'NIGHT');
  const old = defaultSettings(); delete old.angles; delete old.rules.talk; old.count = 8;
  const now = sanitizeSettings(old); assert.equal(now.rules.talk, 60); assert.equal(now.angles.length, 8);
});
t('中斷兩次：重播「天黑」時再中斷，還是從原本的階段接下去', () => {
  const s = night('WSTVVV'); const x = s.actions;
  const from = () => planNight(s.get().game, G.nightPhases(s.get().game), NIGHT_SECONDS, lineMs, s.get().game.night.phase);
  x.nightPhase(WOLF); x.wolfPick(3); x.nightLock(); x.nightPhase(WITCH); x.witchSave(); x.nightLock(); x.nightPhase(SEER);
  for (let k = 0; k < 3; k++) { // 每次都只播到「天黑」就又被打斷
    const plan = from();
    x.resume(); assert.throws(() => x.seerCheck(0), '叫到他之前不能查');
    plan.filter((e) => e.type === 'phase' && e.at === 0).forEach((e) => x.nightPhase(e.phase));
    assert.deepEqual(plan.filter((e) => e.type === 'phase').map((e) => e.phase), [SEER]);
    assert.equal(plan[0].line, 'night', '一定先重播「天黑，請閉眼」');
    const { phase, wolfTarget, saved } = s.get().game.night; assert.deepEqual([phase, wolfTarget, saved], [SEER, 3, true]);
  }
  const w = night('WSTVVV'); w.actions.nightPhase(WOLF); w.actions.wolfPick(4);
  assert.equal(planNight(w.get().game, G.nightPhases(w.get().game), NIGHT_SECONDS, lineMs, WOLF)[0].phase, 'intro');
  w.actions.nightPhase(WOLF); assert.equal(w.get().game.night.wolfTarget, null, '狼人階段重來要重選');
});
t('狼人可以改回空刀', () => {
  const s = night('WSTVVV'); s.actions.nightPhase(WOLF); s.actions.wolfPick(3); s.actions.wolfPick(null);
  assert.equal(s.get().game.night.wolfTarget, null); s.actions.nightLock(); s.actions.finishNight(); assert.deepEqual(s.get().game.dawn.dead, []);
});
t('晚上中間的字朝正在行動的人轉', () => {
  const a = [180, 240, 300, 0, 60, 120]; const near = (x, y) => assert.ok(Math.abs(((x - y + 540) % 360) - 180) < 0.01, `${x} ${y}`);
  near(G.facing(a, [2]), 300); near(G.facing(a, [2, 3]), 330); near(G.facing(a, [3, 4, 2]), 0);
  near(G.facing(a, [0, 3]), 180); // 坐正對面會互相抵銷，朝第一個人
});
t('結果頁：每晚結果、每張票投給誰', () => {
  const s = night('WSTVVVVV'); run(s, { wolf: 3, poison: 1 }); toVote(s); vote(s, [4, 4, 5, 5, null, null]); while (s.get().screen === 'TIEBREAK') { s.actions.tieNext(); if (s.get().game.tie.pos === 1) s.actions.tieDone(); }
  vote(s, [5, 5, 4, 5, null, 5]); const g = s.get().game; const [a, b] = g.dayLog.map(G.dayStory);
  assert.equal(G.nightResult(g.log[0]), '2 號、4 號出局'); assert.equal(G.nightResult({ wolfTarget: 3, saved: true, poison: null }), '平安夜');
  assert.deepEqual([a.title, a.end, b.title, b.end], ['投票', '平票，再投一次', '重新投票', '6 號出局']);
  assert.deepEqual(a.lines.map((x) => x[0]), ['5 號 2 票', '6 號 2 票', '棄票 2 票']);
  assert.deepEqual(b.lines, [['6 號 4 票', b.lines[0][1]], ['5 號 1 票', b.lines[1][1]], ['棄票 1 票', b.lines[2][1]]]);
  assert.deepEqual(g.dayLog[1].ballots.map((x) => x.target), [5, 5, 4, 5, null, 5]);
});
t('紙條：四種身分的說明一樣長，版面才不會洩漏；投票沒有紅色', () => {
  assert.deepEqual(Object.values(G.ROLE_DESC).map((x) => Array.from(x).length), [11, 11, 11, 11]);
  for (const c of G.VOTE_COLORS) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); assert.ok(!(r > 180 && g < 70 && b < 80), c); }
});
t('名字裡的表情符號和國旗算一個字，不會被拆壞', () => {
  assert.deepEqual(G.splitChars('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u{1F1F9}\u{1F1FC}小明').length, 4);
  assert.equal(G.cleanName('  \u{1F1F9}\u{1F1FC}  阿國 '), '\u{1F1F9}\u{1F1FC} 阿國'); assert.equal(G.cleanName('長'.repeat(30)).length, 12);
  assert.equal(G.cleanName('a'.repeat(30)).length, 20); assert.equal(G.cleanName(`${'長'.repeat(6)}${'a'.repeat(30)}`).length, 16); assert.equal(G.cleanName(`${'a'.repeat(19)} b`), 'a'.repeat(19));
});
t('v1.2 的存檔沒有投票經過，照樣可以接著玩、結果頁也打得開', () => {
  const s = night('WSTVVV'); run(s, { wolf: 3 }); const st = JSON.parse(JSON.stringify(s.get())); delete st.game.dayLog; delete st.game.log;
  const ok = sanitizeState(st); assert.equal(ok.screen, 'DAWN'); assert.deepEqual([ok.game.dayLog, ok.game.log], [[], []]);
});
console.log(`${n} 項全部通過`);
