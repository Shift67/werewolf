// 模擬：node tests/sim.test.js [每種人數幾局] [人數，例如 6,7] [職業組合：例如 seer+witch,guard+hunter，none 是都沒有，用逗號分開，不給就跑預設幾種]
// 1. 隨機亂按：每局都要能結束，不能卡住，也不能選到已出局的人。
// 2. 亂玩和認真玩：好人亂投，和好人跟著預言家的查驗結果投，比較好人勝率。
import assert from 'node:assert/strict';
import { OLD as G, createStore } from './v14-api.js';

const GAMES = Number(process.argv[2]) || 1000;
const rnd = (k) => Math.floor(Math.random() * k);
const pick = (a) => a[rnd(a.length)];

const COMBOS = (process.argv[4] || 'seer+witch,seer+witch+guard,seer+witch+hunter,seer+witch+guard+hunter,seer,witch,none').split(',').map((c) => (c === 'none' ? [] : c.split('+')));
const SIZES = process.argv[3] ? process.argv[3].split(',').map(Number) : [4, 5, 6, 7, 8, 9, 10];

/** mode：random 全部亂按 ／ casual 狼人和神職正常、好人亂投 ／ serious 好人跟著查驗結果投 */
function play(n, mode, jobs) {
  const s = createStore({ persist: false, randInt: rnd });
  const p = G.preset(n);
  s.actions.startGame({ names: Array.from({ length: n }, (_, i) => `p${i}`), wolves: p.wolves, jobs, rules: { ...p, reveal: rnd(2) === 1, speed: 'fast' } });
  assert.deepEqual(s.get().game.jobs, jobs); for (const r of jobs) assert.equal(s.get().game.players.filter((q) => q.role === r).length, 1);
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
      if (live('guard')) { // 認真玩：預言家大家都認得，解藥用掉後能守就守他
        x.nightPhase('guard');
        const c = G.ROLE.guard.night.options(s.get().game).guard;
        const seer = A.find((q) => q.role === 'seer')?.id;
        const last = g.log.at(-1)?.acts.find((q) => q.type === 'guard')?.target ?? null;
        assert.ok(!c.includes(last) || last === null, '可以連守同一個人');
        const both = mode === 'serious' && live('witch') && g.used.length === 0; // 女巫還有解藥，又守又救會出局，先不守
        if (c.length && !both && (mode !== 'random' || rnd(8))) { const id = mode === 'serious' && c.includes(seer) ? seer : pick(c); aliveSafe(id); x.nightAct('guard', id); }
        x.nightLock();
      }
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
    else if (screen === 'OUTACT') {
      if (g.outAct.done) { x.afterOutAct(); continue; }
      const me = g.players[g.outAct.id];
      assert.ok(me.role === 'hunter' && ['kill', 'vote'].includes(me.out.by), '不能開槍的人開槍了');
      const c = A.map((q) => q.id);
      const id = mode === 'random' ? (rnd(4) ? pick(c) : null) : mode === 'casual' ? pick(c) : c.find((q) => known.get(q)) ?? null; // 認真玩：查到狼才開槍
      if (id !== null) aliveSafe(id);
      x.outAct(id);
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

const NAME = { seer: '預言家', witch: '女巫', guard: '守衛', hunter: '獵人' };
console.log(`人數  亂按平均晚數  亂投好人勝率  認真玩好人勝率  職業（各 ${GAMES} 局）`);
for (const n of SIZES) {
  for (const jobs of COMBOS) {
    if (n < 6 && (jobs.includes('guard') || jobs.includes('hunter'))) continue;
    let rounds = 0; let a = 0; let b = 0;
    for (let i = 0; i < GAMES; i++) {
      rounds += play(n, 'random', jobs).rounds;
      a += play(n, 'casual', jobs).winner === 'good';
      b += play(n, 'serious', jobs).winner === 'good';
    }
    const pct = (k) => `${((k / GAMES) * 100).toFixed(1)}%`;
    console.log(`${String(n).padStart(3)}   ${(rounds / GAMES).toFixed(1).padStart(8)}  ${pct(a).padStart(12)}  ${pct(b).padStart(12)}  ${jobs.map((r) => NAME[r]).join('＋') || '都沒有'}`);
    if (jobs.includes('seer')) assert.ok(b - a > GAMES * 0.05, `${n} 人：認真玩沒有明顯比較好`);
  }
}
