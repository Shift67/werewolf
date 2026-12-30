// 遊戲狀態與狀態機。
// 整局狀態放在一個物件裡，每次改變都寫進 localStorage；重新整理可以接著玩。
//
// SETUP → DEALING → NIGHT → DAWN
//   DAWN → 有人贏 RESULT ／ 有遺言 WORDS → SPEAK ／ 沒遺言 SPEAK
//   DAWN、VERDICT → 出局的人還可以行動的話先 OUTACT，做完才檢查勝負，再接回原本的下一步
//   SPEAK → VOTING →（第一次平票）TIEBREAK → VOTING
//   VOTING → VERDICT（出局、又平票、全部棄票）
//   VERDICT → 有人贏 RESULT ／ 有人出局 WORDS → NIGHT ／ 沒人出局 NIGHT
//   RESULT → DEALING（再來一局）／ SETUP
// 白天選單：RESULT（結束這局）、SETUP（回設定）。晚上沒有選單，只有暫停。

import * as G from './game.js';
import { load, save } from './storage.js';
import { MODES, modeOf } from './modes.js';
import { cleanRules } from './rules.js';
import { resolveNight } from './effects.js';
import { savedJobs, upgradeGame } from './old-saves.js';
import { SEAT_GAP_DEG } from './config.js';

export const SCREENS = ['SETUP', 'DEALING', 'NIGHT', 'DAWN', 'OUTACT', 'WORDS', 'SPEAK', 'VOTING', 'TIEBREAK', 'VERDICT', 'RESULT'];
export const IN_GAME = new Set(SCREENS.filter((s) => s !== 'SETUP' && s !== 'RESULT'));

const FLOW = {
  SETUP: ['DEALING'],
  DEALING: ['NIGHT'],
  NIGHT: ['DAWN'],
  DAWN: ['OUTACT', 'WORDS', 'SPEAK', 'RESULT'],
  OUTACT: ['OUTACT', 'WORDS', 'SPEAK', 'RESULT'],
  WORDS: ['SPEAK', 'NIGHT'],
  SPEAK: ['VOTING'],
  VOTING: ['TIEBREAK', 'VERDICT'],
  TIEBREAK: ['VOTING'],
  VERDICT: ['OUTACT', 'WORDS', 'NIGHT', 'RESULT'],
  RESULT: ['DEALING', 'SETUP'],
};

const clone = (x) => JSON.parse(JSON.stringify(x));

export function canTransition(from, to, via = 'flow') {
  if (via === 'menu') return IN_GAME.has(from) && from !== 'NIGHT' && (to === 'RESULT' || to === 'SETUP');
  return (FLOW[from] || []).includes(to);
}

export function initialState() {
  return { v: 1, screen: 'SETUP', game: null };
}

/** 讀回來的狀態要先檢查過，壞掉就回到設定畫面，不讓 app 卡住。 */
export function sanitizeState(raw) {
  try {
    if (!raw || raw.v !== 1 || !SCREENS.includes(raw.screen) || raw.screen === 'SETUP') return initialState();
    const g = upgradeGame(raw.game);
    const n = g.players.length;
    const okId = (id) => Number.isInteger(id) && id >= 0 && id < n;
    const okIds = (a) => Array.isArray(a) && a.every(okId);
    const ok = n >= G.MIN_PLAYERS && n <= G.MAX_PLAYERS
      && g.players.every((p, i) => p.id === i && typeof p.name === 'string'
        && G.ROLES.includes(p.role) && typeof p.alive === 'boolean' && (p.alive || p.out))
      && g.rules && Array.isArray(g.used) && Number.isInteger(g.round)
      && Array.isArray(g.dealing.seen) && g.dealing.seen.length === n && Number.isInteger(g.dealing.index)
      && (raw.screen !== 'NIGHT' || ((g.night.phase === 'intro' || G.ROLE[g.night.phase]?.night) && Array.isArray(g.night.acts)))
      && (raw.screen !== 'DAWN' || okIds(g.dawn.dead))
      && (raw.screen !== 'OUTACT' || (okId(g.outAct.id) && G.ROLE[g.players[g.outAct.id].role].onOut))
      && (raw.screen !== 'WORDS' || (okIds(g.words.queue) && okId(g.words.queue[g.words.pos])))
      && (raw.screen !== 'SPEAK' || (okIds(g.speak.order) && okId(g.speak.order[g.speak.pos])))
      && (raw.screen !== 'VOTING' || (okIds(g.vote.order) && Array.isArray(g.vote.ballots)))
      && (raw.screen !== 'TIEBREAK' || (okIds(g.tie.order) && okId(g.tie.order[g.tie.pos])))
      && (raw.screen !== 'VERDICT' || ['out', 'nobody', 'tie_again'].includes(g.verdict.kind))
      && (raw.screen !== 'RESULT' || g.result);
    // 舊版存檔沒有的欄位補成空的
    const list = (a) => (Array.isArray(a) ? a : []);
    const { extras: _old, ...now } = g;
    return ok ? { v: 1, screen: raw.screen, game: {
      ...now, mode: modeOf(g.mode).id, jobs: savedJobs(g, modeOf(g.mode)), angles: G.validAngles(g.angles, n), log: list(g.log), dayLog: list(g.dayLog), outLog: list(g.outLog), paces: Object.fromEntries(G.ROLES.map((r) => [r, list(g.paces?.[r]).filter(Number.isFinite)]).filter(([, a]) => a.length)),
    } } : initialState();
  } catch {
    return initialState();
  }
}

/**
 * 建立 store。
 * persist：是否讀寫 localStorage（單元測試時關掉）。
 * randInt：亂數來源，預設 crypto。
 */
export function createStore({ persist = true, randInt = G.cryptoRandomInt, key = 'state' } = {}) {
  let state = persist ? sanitizeState(load(key, null)) : initialState();
  const listeners = new Set();

  function commit(next, notify = true) {
    state = next;
    if (persist) save(key, state);
    if (notify) for (const fn of listeners) fn(state);
  }

  function go(to, mutate, via = 'flow') {
    if (!canTransition(state.screen, to, via)) throw new Error(`不能從 ${state.screen} 切到 ${to}`);
    const next = clone(state);
    if (mutate) mutate(next.game, next);
    next.screen = to;
    commit(next);
  }

  function edit(mutate, notify = true) {
    const next = clone(state);
    mutate(next.game);
    commit(next, notify);
  }

  function need(screen) {
    if (state.screen !== screen) throw new Error(`現在是 ${state.screen}，不是 ${screen}`);
    return state.game;
  }

  /** 晚上的操作：時間還沒到、正在行動的角色還活著。回傳這個角色。 */
  function needActor() {
    const g = need('NIGHT');
    const { phase, accepting } = g.night;
    if (!accepting || !g.players.some((p) => p.role === phase && p.alive)) throw new Error('現在不能操作');
    return G.ROLE[phase];
  }

  const beginOut = (g, from) => { g.outAct = { id: G.pendingOut(g).id, from, done: false, target: null }; };

  /** 天亮公布完、或投票有結果之後：先讓出局的人行動，再檢查勝負，再到下一步。 */
  function settle(from) {
    const g = state.game;
    if (G.pendingOut(g)) { go('OUTACT', (ng) => beginOut(ng, from)); return; }
    const winner = G.gameWinner(g);
    if (winner) go('RESULT', (ng) => { ng.result = { winner }; });
    else if (from === 'VERDICT') {
      if (g.verdict.kind === 'out') go('WORDS', (ng) => { ng.words = { queue: [ng.verdict.id], pos: 0, next: 'NIGHT' }; });
      else go('NIGHT', beginNight);
    } else if (g.dawn.hasWords) go('WORDS', (ng) => { ng.words = { queue: ng.dawn.dead.slice(), pos: 0, next: 'SPEAK' }; });
    else go('SPEAK', beginSpeak);
  }

  function newGame({ names, wolves, rules, angles, mode = MODES[0].id, jobs = modeOf(mode).roles.on }) {
    const m = modeOf(mode);
    const players = G.assignRoles(names, wolves, randInt, jobs, m);
    return {
      id: Date.now(),
      players,
      mode: m.id,
      wolves,
      jobs,
      rules: cleanRules(m, rules, (r) => r.off),
      angles: G.validAngles(angles, players.length),
      dealing: { index: 0, seen: players.map(() => false) },
      round: 0, // 第幾晚（第幾天）
      paces: {}, // 每個角色每晚花了多久（毫秒）
      used: [], // 整局只能用一次的，用掉就記在這裡：'角色:效果'
      night: null,
      dawn: null,
      outAct: null, // 出局的人正在行動：{ id, from, done, target }
      words: null,
      speak: null,
      vote: null,
      tie: null,
      verdict: null,
      firstDeathDone: false, // 第一個有人死的晚上過了沒（只有那一晚有遺言）
      log: [], // 每晚做了什麼，結果頁用
      dayLog: [], // 每次投票誰投給誰，結果頁用
      outLog: [], // 出局的人帶走了誰，結果頁用
      result: null,
    };
  }

  const beginNight = (g) => { g.round += 1; g.night = G.newNight(); };

  const beginSpeak = (g) => {
    g.speak = { order: G.speakingOrder(g.players, G.firstSpeaker(g.players, g.dawn.dead, randInt)), pos: 0 };
  };

  const newVote = (g, restrict) => ({
    restrict, order: G.speakingOrder(g.players, g.speak.order[0]), ballots: [],
  });

  const actions = {
    // ---- 設定 → 發身分 ----
    startGame(opts) {
      const v = G.validateRoles(opts.names.length, opts.wolves, opts.jobs, modeOf(opts.mode));
      if (!v.ok) throw new Error(v.reason);
      go('DEALING', (g, next) => { next.game = newGame(opts); });
    },

    /** 同一批人再來一局：名字、人數、規則沿用，重新分配身分。 */
    replay() {
      const g = need('RESULT');
      const opts = { names: g.players.map((p) => p.name), wolves: g.wolves, rules: g.rules, angles: g.angles, mode: g.mode, jobs: g.jobs };
      go('DEALING', (_, next) => { next.game = newGame(opts); });
    },

    /** 這位玩家第一次按住看身分：記下來（重新整理後就不能再看）。 */
    markSeen() {
      const g = need('DEALING');
      const i = g.dealing.index;
      if (i >= g.players.length || g.dealing.seen[i]) return;
      edit((ng) => { ng.dealing.seen[i] = true; }, false);
    },

    passToNext(notify = true) {
      const g = need('DEALING');
      const i = g.dealing.index;
      if (!g.dealing.seen[i]) throw new Error('還沒看過，不能傳給下一位');
      edit((ng) => { ng.dealing.index = firstUnseen(ng, i + 1); }, notify);
    },

    startNight() {
      if (state.screen === 'DEALING' && state.game.dealing.seen.some((s) => !s)) throw new Error('還有人沒看過身分');
      if (state.screen === 'WORDS' && state.game.words.next !== 'NIGHT') throw new Error('還沒到晚上');
      go('NIGHT', beginNight);
    },

    // ---- 晚上（畫面由 js/ui/night.js 自己更新，所以都不通知）----
    /** 進入一個階段。可以一直改的角色重播時，清掉還沒算數的選擇；已經用掉的藥和查驗都留著。 */
    nightPhase(phase) {
      need('NIGHT');
      edit((g) => {
        g.night.phase = phase;
        g.night.accepting = phase !== 'intro';
        if (G.ROLE[phase]?.night.revisable) g.night.acts = g.night.acts.filter((a) => a.role !== phase);
      }, false);
    },

    /** 這個角色做完了。ms：他花了多久，出局後假裝用；null 是不用記。 */
    nightLock(ms = null) {
      need('NIGHT');
      edit((g) => {
        g.night.accepting = false;
        if (ms !== null) g.paces[g.night.phase] = [...(g.paces[g.night.phase] || []), ms];
      }, false);
    },

    /** 登記一個效果。target 是 null 就是收回（只有可以一直改的角色能收回）。 */
    nightAct(type, target) {
      const role = needActor();
      const { options, revisable, once = [] } = role.night;
      const choices = options.call(role.night, state.game)[type];
      if (!choices || (target === null ? !revisable : !choices.includes(target))) throw new Error('不能選');
      edit((g) => {
        if (revisable) g.night.acts = g.night.acts.filter((a) => a.role !== role.id);
        if (target !== null) g.night.acts.push({ role: role.id, type, target });
        if (once.includes(type)) g.used.push(`${role.id}:${type}`);
      }, false);
    },

    /** 每個角色都做完：一起結算，進天亮。 */
    finishNight() {
      const g = need('NIGHT');
      const deaths = resolveNight(g.night.acts);
      go('DAWN', (ng) => {
        ng.log.push({ round: ng.round, acts: ng.night.acts });
        ng.players = G.eliminate(ng.players, deaths, ng.round);
        ng.dawn = { dead: deaths.map((d) => d.id), hasWords: deaths.length > 0 && !ng.firstDeathDone };
        if (deaths.length) ng.firstDeathDone = true;
        ng.night = null;
      });
    },

    // ---- 天亮、遺言、發言 ----
    afterDawn() {
      need('DAWN');
      settle('DAWN');
    },

    /** 出局的人帶走一個人，target 是 null 就是不帶。每個人只有一次。 */
    outAct(target) {
      const g = need('OUTACT');
      const { id, from, done } = g.outAct;
      if (done) throw new Error('已經決定了');
      if (target !== null && !G.ROLE[g.players[id].role].onOut.choices(g, id).includes(target)) throw new Error('不能選');
      edit((ng) => {
        Object.assign(ng.outAct, { done: true, target });
        ng.outLog.push({ round: ng.round, after: from, id, target });
        if (target !== null) ng.players = G.eliminate(ng.players, [{ id: target, by: 'shot' }], ng.round);
      });
    },

    afterOutAct() {
      const g = need('OUTACT');
      if (!g.outAct.done) throw new Error('還沒決定');
      settle(g.outAct.from);
    },

    wordsNext() {
      const g = need('WORDS');
      if (g.words.pos < g.words.queue.length - 1) { edit((ng) => { ng.words.pos += 1; }); return; }
      if (g.words.next === 'SPEAK') go('SPEAK', beginSpeak);
      else actions.startNight();
    },

    nextSpeaker() {
      const g = need('SPEAK');
      if (g.speak.pos >= g.speak.order.length - 1) return;
      edit((ng) => { ng.speak.pos += 1; });
    },

    /** 白天在圓桌上拖動一個人。號碼不變，所以不能拖過隔壁的人。 */
    moveSeat(id, angle) {
      if (!IN_GAME.has(state.screen) || state.screen === 'NIGHT') return;
      edit((g) => { g.angles = G.validAngles(g.angles, g.players.length); g.angles[id] = G.clampSeat(g.angles, id, angle, SEAT_GAP_DEG); });
    },

    startVoting() {
      need('SPEAK');
      go('VOTING', (g) => { g.vote = newVote(g, null); });
    },

    // ---- 投票 ----
    /** 投一票。target 是 null 就是棄票。最後一票投完自動開票。 */
    castVote(target, at = null, color = null) {
      const g = need('VOTING');
      const v = g.vote;
      if (v.ballots.length >= v.order.length) throw new Error('大家都投完了');
      const choices = G.voteChoices(g.players, v.restrict);
      if (target !== null && !choices.includes(target)) throw new Error('不能投這個人');
      const ballot = { voter: v.order[v.ballots.length], target };
      if (target !== null) {
        const prev = v.ballots.length ? v.ballots[v.ballots.length - 1].color : null;
        ballot.color = G.VOTE_COLORS.includes(color) ? color : G.pickVoteColor(prev, randInt);
        // 點在名條上的位置（0～1），用來把圈選章蓋在同一個地方
        if (Array.isArray(at) && at.length === 2 && at.every(Number.isFinite)) {
          ballot.at = at.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000);
        }
      }
      const ballots = [...v.ballots, ballot];
      if (ballots.length < v.order.length) { edit((ng) => { ng.vote.ballots = ballots; }); return; }

      const t = G.tallyVotes(ballots, choices);
      const record = (ng, kind, id = null) => ng.dayLog.push({
        round: ng.round, again: !!v.restrict, kind, id, ballots: ballots.map((b) => ({ voter: b.voter, target: b.target })),
      });
      if (t.top.length > 1 && !v.restrict) {
        go('TIEBREAK', (ng) => {
          ng.vote.ballots = ballots;
          record(ng, 'tie');
          ng.tie = { order: G.speakingOrder(ng.players, ng.speak.order[0], t.top), pos: 0, votes: t.max };
        });
        return;
      }
      go('VERDICT', (ng) => {
        ng.vote.ballots = ballots;
        if (t.top.length === 1) {
          ng.players = G.eliminate(ng.players, [{ id: t.top[0], by: 'vote' }], ng.round);
          ng.verdict = { kind: 'out', id: t.top[0], votes: t.max };
        } else {
          ng.verdict = { kind: t.top.length ? 'tie_again' : 'nobody' };
        }
        record(ng, ng.verdict.kind, ng.verdict.id ?? null);
      });
    },

    /** 收回上一票。 */
    undoVote() {
      const g = need('VOTING');
      if (g.vote.ballots.length) edit((ng) => { ng.vote.ballots.pop(); });
    },

    tieNext() {
      const g = need('TIEBREAK');
      if (g.tie.pos < g.tie.order.length - 1) edit((ng) => { ng.tie.pos += 1; });
    },

    /** 平票的人都說完了：全部存活的人重投，只能投平票的人。 */
    tieDone() {
      need('TIEBREAK');
      go('VOTING', (g) => { g.vote = newVote(g, g.tie.order.slice()); g.tie = null; });
    },

    afterVerdict() {
      need('VERDICT');
      settle('VERDICT');
    },

    // ---- 選單、結果 ----
    endGame() {
      go('RESULT', (g) => { g.result = { winner: 'ended' }; }, 'menu');
    },

    quitToSetup() {
      go('SETUP', (g, next) => { next.game = null; }, state.screen === 'RESULT' ? 'flow' : 'menu');
    },

    // ---- 重新整理後接著玩 ----
    hasUnfinished() {
      return IN_GAME.has(state.screen) && !!state.game;
    },

    /** 繼續：發身分中的話，已經看過的人跳過；晚上的話，叫到那個角色之前都不能操作。 */
    resume() {
      if (state.screen === 'DEALING') edit((g) => { g.dealing.index = firstUnseen(g, g.dealing.index); }, false);
      if (state.screen === 'NIGHT') edit((g) => { g.night.accepting = false; }, false);
    },

    abandon() {
      commit(initialState(), false);
    },
  };

  return {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    actions,
  };
}

/** 從 start 開始找第一個還沒看過的人；都看過了就回傳人數。 */
export function firstUnseen(game, start) {
  const n = game.players.length;
  for (let i = Math.max(0, start); i < n; i++) if (!game.dealing.seen[i]) return i;
  return n;
}
