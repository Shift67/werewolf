// 模擬：node tests/sim.test.js [每種人數幾局]
// 1. 隨機亂按：每局都要能結束，不能卡住，也不能選到已出局的人。
// 2. 亂玩和認真玩：好人亂投，和好人跟著預言家的查驗結果投，比較好人勝率。
import assert from 'node:assert/strict';
import * as G from '../js/game.js';
import { createStore } from '../js/state.js';

const GAMES = Number(process.argv[2]) || 1000;
const rnd = (k) => Math.floor(Math.random() * k);
const pick = (a) => a[rnd(a.length)];

/** mode：random 全部亂按 ／ casual 狼人和神職正常、好人亂投 ／ serious 好人跟著查驗結果投 */
function play(n, mode) {
  const s = createStore({ persist: false, randInt: rnd });
  const p = G.preset(n);
  s.actions.startGame({ names: Array.from({ length: n }, (_, i) => `p${i}`), wolves: p.wolves, rules: { ...p, reveal: rnd(2) === 1, speed: 'fast' } });
  const known = new Map(); // 預言家查到的：id → 是不是狼
  const aliveSafe = (id) => assert.ok(s.get().game.players[id].alive, '選到已出局的人');
  for (let step = 0; step < 2000; step++) {
    const { screen, game: g } = s.get();
    const x = s.actions;
    const A = g.players.filter((q) => q.alive);
    if (screen === 'RESULT') return { winner: g.result.winner, rounds: g.round };
    if (screen === 'DEALING') { while (s.get().game.dealing.index < n) { x.markSeen(); x.passToNext(); } x.startNight(); }
    else if (screen === 'NIGHT') {
      const phases = G.nightPhases(g);
      const live = (r) => phases.includes(r) && A.some((q) => q.role === r);
      if (live('wolf')) {
        x.nightPhase('wolf');
        const c = G.wolfChoices(g).filter((id) => mode === 'random' || g.players[id].role !== 'wolf');
        if (c.length && (mode !== 'random' || rnd(8))) { const id = pick(c); aliveSafe(id); x.wolfPick(id); }
        x.nightLock();
      }
      if (live('witch')) {
        x.nightPhase('witch');
        const v = G.witchView(s.get().game);
        const bad = v.poisonChoices.filter((id) => known.get(id));
        if (v.canSave && (mode !== 'random' || rnd(2))) x.witchSave();
        else if (v.poisonChoices.length && mode === 'random' && rnd(2)) { const id = pick(v.poisonChoices); aliveSafe(id); x.witchPoison(id); }
        else if (mode === 'serious' && bad.length) x.witchPoison(bad[0]);
        x.nightLock();
      }
      if (live('seer')) {
        x.nightPhase('seer');
        const all = G.seerChoices(s.get().game);
        const c = mode === 'random' ? all : all.filter((id) => !known.has(id));
        if (c.length) { const id = pick(c); aliveSafe(id); x.seerCheck(id); known.set(id, g.players[id].role === 'wolf'); }
        x.nightLock();
      }
      x.finishNight();
    }
    else if (screen === 'DAWN') x.afterDawn();
    else if (screen === 'WORDS') x.wordsNext();
    else if (screen === 'SPEAK') { if (g.speak.pos < g.speak.order.length - 1) x.nextSpeaker(); else x.startVoting(); }
    else if (screen === 'TIEBREAK') { if (g.tie.pos < g.tie.order.length - 1) x.tieNext(); else x.tieDone(); }
    else if (screen === 'VERDICT') x.afterVerdict();
    else if (screen === 'VOTING') {
      if (mode === 'random' && g.vote.ballots.length && !rnd(6)) { x.undoVote(); continue; }
      const voter = g.players[g.vote.order[g.vote.ballots.length]];
      const c = G.voteChoices(g.players, g.vote.restrict);
      let id = pick(c);
      if (mode === 'random' && !rnd(4)) id = null;
      else if (mode !== 'random' && voter.role === 'wolf') id = pick(c.filter((q) => g.players[q].role !== 'wolf')) ?? null;
      else if (mode === 'serious') {
        const wolves = c.filter((q) => known.get(q));
        const unknown = c.filter((q) => !known.has(q) && q !== voter.id);
        id = wolves[0] ?? pick(unknown) ?? null;
      }
      if (id !== null) aliveSafe(id);
      x.castVote(id);
    }
  }
  throw new Error('這局沒有結束');
}

console.log(`人數  亂按平均晚數  亂投好人勝率  認真玩好人勝率（各 ${GAMES} 局）`);
for (let n = 4; n <= 10; n++) {
  let rounds = 0; let a = 0; let b = 0;
  for (let i = 0; i < GAMES; i++) {
    rounds += play(n, 'random').rounds;
    a += play(n, 'casual').winner === 'good';
    b += play(n, 'serious').winner === 'good';
  }
  const pct = (k) => `${((k / GAMES) * 100).toFixed(1)}%`;
  console.log(`${String(n).padStart(3)}   ${(rounds / GAMES).toFixed(1).padStart(8)}  ${pct(a).padStart(12)}  ${pct(b).padStart(12)}`);
  assert.ok(b - a > GAMES * 0.05, `${n} 人：認真玩沒有明顯比較好`);
}
