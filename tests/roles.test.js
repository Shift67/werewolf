// 每個角色的規則、出局時的行動、舊存檔：node tests/roles.test.js
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import * as G from '../js/game.js';
import { createStore, sanitizeState } from '../js/state.js';
import { createNightRunner, fakePace, planNight } from '../js/night.js';
import { resolveNight, OUT_TEXT } from '../js/effects.js';
import { MODES } from '../js/modes.js';
import { defaultSettings, sanitizeSettings } from '../js/settings.js';
import { dawnLines } from '../js/ui/day.js';

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`  通過  ${name}`); };
const CODE = { W: 'wolf', S: 'seer', T: 'witch', G: 'guard', H: 'hunter', V: 'villager' };
const { ROLE } = G;

/** 指定身分開一局，走到第一晚。 */
function night(roles, rules = {}) {
  const want = [...roles].map((c) => CODE[c]);
  const s = createStore({ persist: false });
  s.actions.startGame({ names: want.map((_, i) => `p${i}`), wolves: want.filter((r) => r === 'wolf').length, jobs: ['seer', 'witch', 'guard', 'hunter'].filter((r) => want.includes(r)), rules });
  s.get().game.players.forEach((p, i) => { p.role = want[i]; });
  want.forEach(() => { s.actions.markSeen(); s.actions.passToNext(); });
  s.actions.startNight();
  return s;
}
/** 跑一晚：[[角色, 效果, 對誰], ...] */
function run(s, acts = []) {
  for (const phase of G.nightPhases(s.get().game)) {
    s.actions.nightPhase(phase);
    for (const [role, type, target] of acts) if (role === phase) s.actions.nightAct(type, target);
    s.actions.nightLock();
  }
  s.actions.finishNight();
  return s.get().game;
}
const kill = (id) => ['wolf', 'kill', id];
const guard = (id) => ['guard', 'guard', id];
const save = (id) => ['witch', 'save', id];
const poison = (id) => ['witch', 'poison', id];
/** 從天亮走到下一晚，中間全部棄票。 */
function nextNight(s) {
  s.actions.afterDawn();
  toVote(s); vote(s, () => null); s.actions.afterVerdict();
  assert.equal(s.get().screen, 'NIGHT');
}
function toVote(s) {
  if (s.get().screen === 'OUTACT') { if (!s.get().game.outAct.done) s.actions.outAct(null); s.actions.afterOutAct(); }
  while (s.get().screen === 'WORDS') s.actions.wordsNext();
  while (s.get().game.speak.pos < s.get().game.speak.order.length - 1) s.actions.nextSpeaker();
  s.actions.startVoting();
}
const vote = (s, who) => { while (s.get().screen === 'VOTING') s.actions.castVote(who()); };

t('每個角色檔案都寫完整：說明 11 個字、有圖、有台詞', () => {
  assert.equal(readdirSync(new URL('../js/roles/', import.meta.url)).length, G.ROLES.length + 1);
  for (const r of Object.values(ROLE)) {
    assert.equal(Array.from(r.desc).length, 11, r.name);
    assert.ok(r.name && r.detail && r.art.includes('class="pop"') && r.lines.is.includes(r.name) && ['wolf', 'good'].includes(r.team), r.id);
    if (r.night) assert.ok(r.lines.open && r.lines.close && r.night.seconds.fast >= 8 && r.night.seconds.normal >= r.night.seconds.fast && r.night.options && r.night.view && r.night.story, r.id);
    if (r.onOut) assert.ok(r.lines.act && r.onOut.seconds > 0, r.id);
  }
  for (const m of MODES) for (const id of [m.roles.pack, ...m.roles.jobs, ...m.roles.on, m.roles.fill]) assert.ok(ROLE[id], id);
});
t('結算：殺、救、守、毒的每一種組合', () => {
  const a = (...types) => types.map((type) => ({ role: 'x', type, target: 3 }));
  const by = (...types) => resolveNight(a(...types))[0]?.by ?? null;
  assert.equal(by('kill'), 'kill'); assert.equal(by('kill', 'save'), null); assert.equal(by('guard', 'kill'), null);
  assert.equal(by('guard', 'kill', 'save'), 'kill', '同時被守又被救還是出局');
  assert.equal(by('poison'), 'poison'); assert.equal(by('guard', 'poison'), 'poison'); assert.equal(by('kill', 'poison'), 'both');
  assert.equal(by('guard', 'kill', 'poison'), 'poison'); assert.equal(by('guard', 'save'), null); assert.equal(by('check'), null);
  for (const k of ['kill', 'poison', 'both', 'vote', 'shot']) assert.ok(OUT_TEXT[k](1));
});

t('職業：預言家和女巫預設開，守衛和獵人預設關、6 人以上才能開；沒開的位置都是平民', () => {
  assert.deepEqual(defaultSettings().jobs, ['seer', 'witch']);
  const m = MODES[0]; const ALL = ['seer', 'witch', 'guard', 'hunter'];
  assert.deepEqual(G.usableJobs(m, 5, ALL), ['seer', 'witch']); assert.deepEqual(G.usableJobs(m, 6, ['hunter', 'guard']), ['guard', 'hunter']); assert.deepEqual(G.usableJobs(m, 4, []), []);
  for (let c = 4; c <= 10; c++) {
    for (let w = 1; w <= G.maxWolves(c); w++) {
      for (let bits = 0; bits < 16; bits++) {
        const jobs = G.usableJobs(m, c, ALL.filter((_, i) => bits & (1 << i)));
        const k = G.roleCounts(c, w, jobs);
        assert.ok(G.validateRoles(c, w, jobs).ok, `${c} 人 ${w} 狼 ${jobs}`);
        assert.equal(k.villager, c - w - jobs.length); assert.ok(k.villager >= 0);
        assert.deepEqual(G.assignRoles(Array(c).fill('x'), w, undefined, jobs).map((p) => p.role).sort(), G.ROLES.flatMap((r) => Array(k[r]).fill(r)).sort());
      }
    }
  }
});
t('職業：舊設定換過來，預言家和女巫是開的；關掉以後記得住', () => {
  const jobs = (raw) => sanitizeSettings(raw).jobs;
  assert.deepEqual(jobs({}), ['seer', 'witch']); assert.deepEqual(jobs({ extras: ['guard', 'x', 5] }), ['seer', 'witch', 'guard']); assert.deepEqual(jobs({ extras: 'x' }), ['seer', 'witch']);
  assert.deepEqual(jobs({ jobs: [] }), []); assert.deepEqual(jobs({ jobs: ['hunter', 'seer', 'x'] }), ['seer', 'hunter']); assert.deepEqual(jobs({ jobs: 'x' }), ['seer', 'witch']);
});
t('沒有預言家、女巫，或一個職業都沒有，也能玩完一局', () => {
  let s = night('WVVV'); assert.deepEqual(G.nightPhases(s.get().game), ['wolf']); assert.deepEqual(run(s, [kill(1)]).dawn.dead, [1]); s.actions.afterDawn(); toVote(s); vote(s, () => 0); s.actions.afterVerdict();
  assert.equal(s.get().game.result.winner, 'good'); s.actions.replay(); assert.deepEqual(s.get().game.jobs, []); assert.deepEqual(G.rolesIn(s.get().game.players), ['wolf', 'villager']);
  s = night('WSVVV'); assert.deepEqual(G.nightPhases(s.get().game), ['wolf', 'seer']); s = night('WTVVV'); assert.deepEqual(G.nightPhases(s.get().game), ['wolf', 'witch']);
  assert.deepEqual(G.nightStory(s.get().game, { round: 1, acts: [] }).map((x) => x[0]), ['狼人', '女巫']);
});
t('v1.7 玩到一半的存檔：再來一局還是同樣的職業', () => {
  const s = night('WSTGVVV'); const old = JSON.parse(JSON.stringify(s.get())); delete old.game.jobs; old.game.extras = ['guard'];
  const { game } = sanitizeState(old); assert.deepEqual(game.jobs, ['seer', 'witch', 'guard']); assert.ok(!('extras' in game));
});
t('守衛：守到就沒事；守和救同一個人會出局；擋不住毒', () => {
  assert.deepEqual(run(night('WSTGVVV'), [guard(4), kill(4)]).dawn.dead, []);
  assert.deepEqual(run(night('WSTGVVV'), [guard(5), kill(4)]).dawn.dead, [4]);
  assert.deepEqual(run(night('WSTGVVV'), [guard(4), kill(4), save(4)]).dawn.dead, [4]);
  assert.deepEqual(run(night('WSTGVVV'), [guard(4), kill(5), poison(4)]).dawn.dead, [4, 5]);
  assert.deepEqual(run(night('WSTGVVV'), [guard(3), kill(3)]).dawn.dead, [], '可以守自己');
});
t('守衛：不能連守同一個人；隔一晚、或昨晚沒守就可以；可以不守', () => {
  const s = night('WSTGVVV'); run(s, [guard(4)]); nextNight(s);
  s.actions.nightPhase('guard'); assert.throws(() => s.actions.nightAct('guard', 4)); s.actions.nightAct('guard', 5); s.actions.nightAct('guard', null);
  assert.ok(ROLE.guard.night.view({ g: s.get().game, act() {} }).lines[1].includes('昨晚守過 5 號'));
  run(s); nextNight(s); s.actions.nightPhase('guard'); s.actions.nightAct('guard', 4);
  s.actions.nightLock(); assert.throws(() => s.actions.nightAct('guard', 5), '時間到就不能改');
});
t('守衛：第一個睜眼；被打斷重選，之後才被打斷就留著', () => {
  const s = night('WSTGVVV'); assert.deepEqual(G.nightPhases(s.get().game), ['guard', 'wolf', 'witch', 'seer']);
  s.actions.nightPhase('guard'); s.actions.nightAct('guard', 4); s.actions.nightPhase('guard'); assert.equal(s.get().game.night.acts.length, 0);
  s.actions.nightAct('guard', 4); s.actions.nightPhase('wolf'); s.actions.nightAct('kill', 4); s.actions.nightPhase('wolf');
  assert.deepEqual(s.get().game.night.acts.map((x) => x.role), ['guard']);
});
t('守衛：女巫看到的一樣，不會提示有沒有被守', () => {
  const see = (g4) => {
    const s = night('WSTGVVV'); s.actions.nightPhase('guard'); s.actions.nightAct('guard', g4); s.actions.nightPhase('wolf'); s.actions.nightAct('kill', 4); s.actions.nightPhase('witch');
    const { lines, choices, actions } = ROLE.witch.night.view({ g: s.get().game, ui: { pick: null }, act() {}, redraw() {} }); return [lines, choices, actions.map((x) => x[0])];
  };
  assert.deepEqual(see(4), see(5));
});
t('第一晚不殺人：守衛照樣睜眼，但不能守', () => {
  const s = night('WSTGVVV', { safeFirst: true }); const plan = planNight(s.get().game, G.nightPhases(s.get().game), () => 1000);
  assert.deepEqual(plan.filter((e) => e.type === 'say' && /open/.test(e.line)).map((e) => e.line), ['guard_open_safe', 'wolf_open_safe', 'witch_open', 'seer_open']);
  s.actions.nightPhase('guard'); assert.throws(() => s.actions.nightAct('guard', 4)); assert.throws(() => s.actions.nightAct('guard', 3));
  run(s); nextNight(s); s.actions.nightPhase('guard'); s.actions.nightAct('guard', 4);
});
t('保密：守衛活著或出局、有守沒守，時間表完全一樣；15 秒和 10 秒', () => {
  const plan = (s) => planNight(s.get().game, G.nightPhases(s.get().game), () => 1000);
  const a = night('WSTGVVVV'); const b = night('WSTGVVVV');
  b.get().game.players[3].alive = false; assert.deepEqual(plan(a), plan(b));
  assert.equal(plan(a).find((e) => e.phase === 'guard' && e.type === 'count').ms, 15000);
  assert.equal(plan(night('WSTGVVV', { speed: 'fast' })).find((e) => e.phase === 'guard' && e.type === 'count').ms, 10000);
  b.get().game.rules.reveal = true; b.get().game.players[3].out = { by: 'kill', round: 1 }; assert.ok(!G.nightPhases(b.get().game).includes('guard'));
});

const hunted = (acts, rules) => { const s = night('WSTHVVVW', rules); run(s, acts); s.actions.afterDawn(); return s; };
t('晚上做完就換下一個：跳到閉眼，後面的事一件都沒少，間隔也沒變', () => {
  const s = night('WSTGVVV'); const plan = planNight(s.get().game, G.nightPhases(s.get().game), () => 1000);
  let clock = 0; const got = []; let wake = null;
  const r = createNightRunner({ plan, now: () => clock, onEvent: (e) => got.push([clock, e.type, e.phase]), setTimer: (fn, ms) => { wake = () => { clock += ms; fn(); }; return 1; }, clearTimer: () => { wake = null; } });
  r.start(); const openAt = {};
  for (let i = 0; i < 5000 && !got.some((x) => x[1] === 'end'); i++) {
    const last = got.at(-1); if (last[1] === 'count' && !openAt[last[2]]) { openAt[last[2]] = clock; r.skip('lock'); assert.deepEqual(got.at(-1).slice(1), ['say', last[2]]); }
    wake();
  }
  assert.deepEqual(got.filter((x) => x[1] !== 'say').map((x) => x.slice(1)), plan.filter((e) => e.type !== 'say').map((e) => [e.type, e.phase]));
  for (const p of ['guard', 'wolf', 'witch', 'seer']) { const at = (y) => got.find((x) => x[1] === y && x[2] === p)[0]; assert.ok(at('lock') - at('count') < 5, p); assert.ok(at('black') - at('lock') >= 995); }
  r.skip('lock'); // 結束之後再按沒有作用
});
t('出局的角色會照以前的速度假裝，不會跑滿、也不會馬上結束', () => {
  for (let i = 0; i < 500; i++) {
    const a = fakePace([8000, 12000], 18000); assert.ok(a >= 6400 && a <= 15000, String(a));
    const b = fakePace([], 18000); assert.ok(b >= 5000 && b <= 10000); assert.ok(fakePace([500], 18000) === 3000); assert.ok(fakePace([99999], 18000) === 18000);
  }
  const s = night('WSTGVVV'); s.actions.nightPhase('wolf'); s.actions.nightLock(7000); s.actions.nightPhase('witch'); s.actions.nightLock(); assert.deepEqual(s.get().game.paces, { wolf: [7000] });
  assert.deepEqual(sanitizeState({ ...s.get(), game: { ...s.get().game, paces: undefined } }).game.paces, {}, 'v1.6 的存檔沒有這個');
});
t('晚上每個角色、每種情況都有按鈕可以做完；出局不算在內', () => {
  for (const safeFirst of [false, true]) {
    const s = night('WSTGVVV', { safeFirst }); const done = () => {};
    const btn = () => { const g = s.get().game; return ROLE[g.night.phase].night.view({ g, ui: { pick: null }, act() {}, redraw() {}, done }).actions.some((a) => a[1] === done); };
    for (const [phase, type, to] of [['guard', 'guard', 5], ['wolf', 'kill', 4], ['witch', 'save', 4], ['seer', 'check', 0]]) {
      s.actions.nightPhase(phase); assert.ok(btn(), `${phase} 還沒選`);
      if (!safeFirst || phase === 'seer') { s.actions.nightAct(type, to); assert.ok(btn(), `${phase} 選好了`); }
    }
  }
});
t('獵人：被狼人殺可以帶走一個人，公布後才開槍，做完才檢查勝負', () => {
  const s = hunted([kill(3)]); assert.equal(s.get().screen, 'OUTACT');
  assert.deepEqual(dawnLines({ ...s.get().game }), ['dawn', 'dead_4']);
  assert.throws(() => s.actions.afterOutAct()); assert.throws(() => s.actions.outAct(3), '不能帶走自己');
  s.actions.outAct(0); assert.throws(() => s.actions.outAct(1), '只能開一槍');
  const g = s.get().game; assert.deepEqual(g.players[0].out, { by: 'shot', round: 1 }); assert.deepEqual(g.outLog, [{ round: 1, after: 'DAWN', id: 3, target: 0 }]);
  s.actions.afterOutAct(); assert.equal(s.get().screen, 'WORDS'); assert.deepEqual(s.get().game.words.queue, [3], '遺言只有獵人，被帶走的人沒有');
  s.actions.wordsNext(); assert.equal(s.get().game.speak.order[0], 4); assert.ok(!s.get().game.speak.order.includes(0));
});
t('獵人：被毒、或被殺又被毒都不能開槍，直接跳過', () => {
  assert.equal(hunted([poison(3)]).get().screen, 'WORDS'); assert.equal(hunted([kill(3), poison(3)]).get().screen, 'WORDS');
  assert.equal(hunted([kill(3), save(3)]).get().screen, 'SPEAK'); assert.equal(hunted([kill(4)]).get().screen, 'WORDS');
});
t('獵人：被投票出局也可以，之後才留遺言、天黑', () => {
  const s = night('WSTHVVVW'); run(s); s.actions.afterDawn(); toVote(s); vote(s, () => 3); assert.equal(s.get().screen, 'VERDICT');
  s.actions.afterVerdict(); assert.equal(s.get().screen, 'OUTACT'); s.actions.outAct(null); s.actions.afterOutAct();
  assert.equal(s.get().screen, 'WORDS'); s.actions.wordsNext(); assert.equal(s.get().screen, 'NIGHT');
});
t('獵人：帶走最後一隻狼，好人贏；帶走好人讓狼人追上，狼人贏', () => {
  let s = night('WSTHVV'); run(s, [kill(3)]); s.actions.afterDawn(); s.actions.outAct(0); s.actions.afterOutAct(); assert.equal(s.get().game.result.winner, 'good');
  s = night('WWSTHV'); run(s, [kill(4)]); s.actions.afterDawn(); assert.equal(s.get().screen, 'OUTACT', '還沒開槍不能先算輸贏');
  s.actions.outAct(5); s.actions.afterOutAct(); assert.equal(s.get().game.result.winner, 'wolf');
  s = night('WWSTHV'); run(s, [kill(4), poison(5)]); s.actions.afterDawn(); s.actions.outAct(0); s.actions.afterOutAct(); assert.equal(s.get().screen, 'WORDS', '還有一隻狼，繼續玩');
});
t('獵人：開槍途中重新整理，存檔接得回來；壞掉的不會卡住', () => {
  const s = hunted([kill(3)]); const again = (x) => sanitizeState(JSON.parse(JSON.stringify(x)));
  assert.equal(again(s.get()).screen, 'OUTACT'); s.actions.outAct(0); assert.equal(again(s.get()).game.outAct.done, true);
  const bad = JSON.parse(JSON.stringify(s.get())); bad.game.outAct.id = 1; assert.equal(sanitizeState(bad).screen, 'SETUP'); bad.game.outAct = null; assert.equal(sanitizeState(bad).screen, 'SETUP');
});
t('守衛和獵人的局再來一局，還是有守衛和獵人', () => {
  const s = night('WSTGHVV'); s.actions.endGame === undefined || run(s); s.actions.endGame(); s.actions.replay();
  assert.deepEqual(G.rolesIn(s.get().game.players), ['wolf', 'seer', 'witch', 'guard', 'hunter', 'villager']);
});
t('v1.4 的存檔接著玩：用過的藥、選的人、出局原因都對', () => {
  const old = { v: 1, screen: 'NIGHT', game: { id: 1, players: ['wolf', 'seer', 'witch', 'villager', 'villager', 'villager', 'villager'].map((role, id) => ({ id, name: `p${id}`, role, alive: id !== 6, out: id === 6 ? { by: 'wolf', round: 1 } : null })), wolves: 1, rules: { reveal: false, safeFirst: false, speed: 'fast', talk: 60 }, dealing: { index: 7, seen: Array(7).fill(true) }, round: 2, potions: { save: false, poison: true }, night: { phase: 'witch', accepting: true, wolfTarget: 3, saved: true, poison: null, checked: null }, firstDeathDone: true, log: [{ round: 1, wolfTarget: 6, saved: false, poison: null, checked: 0 }] } };
  const { screen, game } = sanitizeState(old); assert.equal(screen, 'NIGHT'); assert.deepEqual(game.used, ['witch:save']); assert.deepEqual(resolveNight(game.night.acts), []);
  assert.equal(game.players[6].out.by, 'kill'); assert.deepEqual(G.nightStory(game, game.log[0]).map((x) => x[1]), ['選了 7 號', '沒有用藥', '查 1 號，是狼人']); assert.deepEqual([game.mode, game.jobs, game.outLog], ['basic', ['seer', 'witch'], []]);
});
console.log(`${n} 項全部通過`);
