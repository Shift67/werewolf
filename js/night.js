// 晚上流程的狀態機。不碰 DOM、不碰聲音，只決定「第幾毫秒發生什麼事」。
//
// 時間表是「最多等多久」。做完按按鈕會提早換人（runner.skip）。
// 保密的關鍵：出局的角色沒有人按，要用 fakePace 假裝有人做完，不能每次都跑滿，也不能馬上結束。
// 除此之外，時間表不看角色活著沒有。

import { FAKE_MIN_MS, FAKE_MAX_MS, PACE_FLOOR_MS, NIGHT_SETTLE_MS, BLACK_MS, WARN_SECONDS, LID_MS, STALL_MS } from './config.js';
import { ROLE, isSafeNight } from './game.js';

/** 每個階段要念的句子。有寫「第一晚不殺人」專用台詞（open_safe）的角色才換句子。 */
export function phaseLines(phase, safe) {
  if (phase === 'intro') return { open: 'night' };
  return { open: safe && ROLE[phase].lines.open_safe ? `${phase}_open_safe` : `${phase}_open`, close: `${phase}_close` };
}

/**
 * 整晚的時間表：[{ at, type, phase, line?, ms? }]，at 是從頭開始的毫秒。
 * type：
 *   say    播一句
 *   phase  進入這個階段（存檔用，中斷後從這裡重來）
 *   open   睜眼（畫面打開）
 *   count  開始倒數，ms 是倒數多久
 *   lock   時間到，不能再操作，畫面闔上
 *   clear  清掉畫面內容
 *   black  全黑、沒有字幕
 *   end    整晚結束
 */
export function buildNight({ phases, seconds, safe, lineMs, resumed = false }) {
  const ev = [];
  let t = 0;
  for (const phase of ['intro', ...phases]) {
    const { open, close } = phaseLines(phase, safe);
    // 中斷回來重播「天黑」時不能存成「剛天黑」，不然這時再中斷一次，整晚就會從狼人重來
    if (phase !== 'intro' || !resumed) ev.push({ at: t, type: 'phase', phase });
    ev.push({ at: t, type: 'say', phase, line: open });
    if (phase === 'intro') {
      t += lineMs(open);
      ev.push({ at: t, type: 'black', phase });
      t += NIGHT_SETTLE_MS;
      continue;
    }
    ev.push({ at: t, type: 'open', phase });
    t += lineMs(open);
    const ms = seconds[phase] * 1000;
    ev.push({ at: t, type: 'count', phase, ms });
    ev.push({ at: t + ms - WARN_SECONDS * 1000, type: 'say', phase, line: 'five' });
    t += ms;
    ev.push({ at: t, type: 'lock', phase }, { at: t, type: 'say', phase, line: close });
    ev.push({ at: t + LID_MS, type: 'clear', phase });
    t += Math.max(lineMs(close), LID_MS);
    ev.push({ at: t, type: 'black', phase });
    t += BLACK_MS;
  }
  ev.push({ at: t, type: 'end', phase: null });
  return ev;
}

/** 這一局、從哪個階段開始的時間表。from 是中斷時的階段；前面一定重播「天黑，請閉眼」。 */
export function planNight(game, phases, lineMs, from = 'intro') {
  const at = phases.indexOf(from);
  return buildNight({
    phases: at > 0 ? phases.slice(at) : phases,
    resumed: at > 0,
    seconds: Object.fromEntries(phases.map((r) => [r, ROLE[r].night.seconds[game.rules.speed] || ROLE[r].night.seconds.normal])),
    safe: isSafeNight(game.rules, game.round),
    lineMs,
  });
}

/**
 * 出局的角色要假裝做多久（毫秒，從睜眼算起）。
 * past：他還活著的時候每晚花多久。挑一晚，再隨機快慢一點，聽起來才像同一個人。
 */
export function fakePace(past = [], full = Infinity, rnd = Math.random) {
  const ms = past.length ? past[Math.floor(rnd() * past.length)] * (0.8 + rnd() * 0.45)
    : FAKE_MIN_MS + rnd() * (FAKE_MAX_MS - FAKE_MIN_MS);
  return Math.min(full, Math.max(PACE_FLOOR_MS, ms));
}

/**
 * 照時間表執行。用時間戳判斷，不累加，所以計時器晚一點醒來也不會越差越多。
 * onEvent(e, startedAt)；onStall：計時突然停住很久（例如鎖螢幕），由外面決定怎麼中斷。
 */
export function createNightRunner({
  plan, onEvent, onStall = () => {}, now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
}) {
  let timer = 0;
  let t0 = 0;
  let i = 0;
  let last = 0;
  let running = false;

  function tick() {
    if (!running) return;
    const n = now();
    if (n - last > STALL_MS) { stop(); onStall(); return; }
    last = n;
    while (running && i < plan.length && t0 + plan[i].at <= n) {
      const e = plan[i++];
      onEvent(e, t0 + e.at);
    }
    if (!running) return;
    if (i >= plan.length) { running = false; return; }
    timer = setTimer(tick, Math.max(4, Math.min(500, t0 + plan[i].at - now())));
  }

  function stop() {
    running = false;
    clearTimer(timer);
  }

  return {
    start() { running = true; t0 = now(); last = t0; i = 0; tick(); },
    stop,
    /** 直接跳到下一個這種事件，後面的時間跟著提早。 */
    skip(type) {
      const j = plan.findIndex((e, k) => k >= i && e.type === type);
      if (!running || j < 0) return;
      clearTimer(timer);
      last = now();
      t0 = last - plan[j].at;
      i = j;
      tick();
    },
  };
}
