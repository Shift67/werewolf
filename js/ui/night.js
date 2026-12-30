// NIGHT 晚上：主持人喊誰，誰就睜眼點平板。
//
// 保密的硬性規定（不要隨便改）：
// - 什麼時候播什麼、畫面什麼時候開闔，全部由 js/night.js 的時間表決定，和角色有沒有活著、做完了沒有無關。
// - 這個檔案不能呼叫 playSound、vibrate，也不能在 console 印任何東西。
// - 換角色之前先把 DOM 清掉，不是蓋住。中斷時也是立刻清掉。
// - 女巫的語音永遠同一句；被殺的號碼只出現在女巫自己的畫面上。
// - 預言家的兩種結果版面、顏色完全一樣，不能因為是狼人就用紅色。

import { h, hush, setStage } from './dom.js';
import { roleArt } from './roleart.js';
import { createLid } from './lid.js';
import { createCaption } from './caption.js';
import { createNightRunner, planNight } from '../night.js';
import { playLine, stopVoice, lineMs, setForced } from '../voice.js';
import { startAmbient, stopAmbient } from '../audio.js';
import { afterPaint } from '../device.js';
import { NIGHT_SECONDS, HOLD_MS, NIGHT_GAP_DEG, TAP_GUARD_MS } from '../config.js';
import {
  num, nightPhases, wolfChoices, witchView, seerChoices, isSafeNight, spreadAngles, facing, ROLE_LABEL, WOLF, WITCH, SEER,
} from '../game.js';

export function mount(root, ctx, state, { from = 'intro' } = {}) {
  const game = () => ctx.store.get().game;
  const g0 = game();
  setStage('black');

  const lid = createLid();
  const cap = createCaption('caption-night');
  const hold = holdButton();
  root.append(lid.el, cap.el, hold);

  let locked = true;
  let refresh = null; // 目前角色的重畫函式
  let fit = null; // 中間的字縮放到放得下
  let countdown = null; // { bar, from, ms }
  let raf = 0;

  // ---------- 圓桌 ----------
  function board(phase) {
    const g = game();
    const angles = spreadAngles(g.angles, NIGHT_GAP_DEG);
    const acting = g.players.filter((p) => p.role === phase && p.alive).map((p) => p.id);
    // 中間的字朝正在行動的人轉，平板不用轉
    const turn = acting.length ? facing(angles, acting) + 180 : 0;
    const center = h('div', { class: 'night-center', style: { '--rot': `${turn}deg` } });
    const seats = g.players.map((p, id) => {
      const a = (angles[id] * Math.PI) / 180;
      const b = h('button', {
        type: 'button',
        class: `night-seat${p.alive ? '' : ' is-out'}`,
        disabled: true,
        'aria-label': `${num(id)} 號${p.alive ? '' : '，已出局'}`,
        style: { '--x': String(Math.sin(a)), '--y': String(-Math.cos(a)), '--turn': `${angles[id] + 180}deg` },
      }, h('span', { class: `night-num${num(id) === 6 || num(id) === 9 ? ' is-marked' : ''}` }, String(num(id))));
      // 手指一碰到就算，摸黑點的時候滑一下也不會沒反應
      b.addEventListener('pointerdown', (e) => { if (!(e.button > 0)) { e.preventDefault(); pick(id); } });
      b.addEventListener('click', (e) => { if (e.detail === 0) pick(id); }); // 鍵盤
      return b;
    });
    let now = { choices: [], onPick: null };
    let pressedAt = -1e9; // 上一次按中間的按鈕。還沒畫出來之前是 Infinity
    let blockedAt = -1e9; // 上一次擋掉的連點
    function pick(id) {
      if (!locked && now.choices.includes(id)) now.onPick(id);
    }
    /** 中間的按鈕：按了之後會換成別的按鈕，連點不能接著按下去，不然「先不要」會變成「救」。 */
    function press(fn) {
      if (locked) return;
      const t = performance.now();
      if (t - pressedAt <= TAP_GUARD_MS || (t - blockedAt <= TAP_GUARD_MS && t - pressedAt <= TAP_GUARD_MS * 2)) { blockedAt = t; return; }
      pressedAt = Infinity;
      afterPaint(() => { pressedAt = performance.now(); });
      fn();
    }
    const el = h('div', { class: `night-board${phase === WOLF ? ' is-wolf' : ''}` }, seats, center);
    return {
      el,
      /** choices：可以點的人；selected：選中的人；lines：中間的字；actions：[[文字, 動作, 是不是次要]] */
      paint({ choices = [], selected = null, onPick = null, lines = [], actions = [] }) {
        now = { choices, onPick };
        seats.forEach((b, id) => {
          const can = choices.includes(id);
          b.disabled = !can;
          b.classList.toggle('is-picked', id === selected);
          if (can) b.setAttribute('aria-pressed', String(id === selected));
          else b.removeAttribute('aria-pressed');
        });
        center.replaceChildren(
          h('p', { class: 'night-role' }, roleArt(phase), ROLE_LABEL[phase]),
          ...lines.map((t, i) => h('p', { class: i === 0 ? 'night-main' : 'night-sub' }, t)),
          ...actions.map(([label, fn, quiet]) => h('button', {
            type: 'button', class: `night-btn${quiet ? ' is-quiet' : ''}`, onClick: () => press(fn),
          }, label)));
        this.fit();
      },
      /** 不管轉到哪個角度，中間的字和按鈕都要放得進那一圈號碼裡。 */
      fit() {
        const inner = center.offsetWidth / 1.6; // 樣式裡寬度就是內圈半徑的 1.6 倍
        const half = Math.hypot(center.offsetWidth * 0.8, center.offsetHeight) / 2;
        center.style.setProperty('--cs', String(half ? Math.min(1, Math.round((inner / half) * 1000) / 1000) : 1));
      },
    };
  }

  // ---------- 三個角色 ----------
  const ROLE_VIEW = {
    [WOLF](b) {
      const g = game();
      if (isSafeNight(g.rules, g.round)) {
        const alone = g.players.filter((p) => p.role === WOLF).length === 1;
        b.paint({ lines: ['第一晚不殺人', alone ? '這局只有你一個狼人' : '認一下同伴'] });
        return;
      }
      const t = g.night.wolfTarget;
      b.paint({
        choices: wolfChoices(g),
        selected: t,
        onPick: (id) => { ctx.actions.wolfPick(id); refresh(); },
        lines: t == null ? ['選一個人', '不選就是空刀'] : [`${num(t)} 號`, '可以改，時間到才算'],
        actions: t == null ? [] : [['改成空刀', () => { ctx.actions.wolfPick(null); refresh(); }, true]],
      });
    },

    [WITCH](b, ui) {
      const g = game();
      const v = witchView(g);
      const { saved, poison } = g.night;
      if (v.safe) { b.paint({ lines: ['第一晚不殺人', '今晚不能用藥'] }); return; }
      if (saved) { b.paint({ lines: ['已經用了解藥'] }); return; }
      if (poison != null) { b.paint({ selected: poison, lines: [`已經對 ${num(poison)} 號下毒`] }); return; }
      const canPoison = v.poisonChoices.length > 0;
      if (ui.pick != null) {
        b.paint({
          choices: v.poisonChoices,
          selected: ui.pick,
          onPick: (id) => { ui.pick = id; refresh(); },
          lines: [`毒 ${num(ui.pick)} 號？`],
          actions: [
            ['確定下毒', () => { ctx.actions.witchPoison(ui.pick); refresh(); }],
            ['先不要', () => { ui.pick = null; refresh(); }, true],
          ],
        });
        return;
      }
      const lines = [];
      if (v.showVictim) lines.push(v.victim == null ? '今晚沒有人被殺' : `今晚被殺的是 ${num(v.victim)} 號`);
      if (v.selfBlocked) lines.push('不能自救');
      if (canPoison) lines.push('要下毒就點號碼');
      if (!lines.length) lines.push(g.potions.save || g.potions.poison ? '沒有可以用的藥' : '兩瓶藥都用完了');
      b.paint({
        choices: v.poisonChoices,
        onPick: (id) => { ui.pick = id; refresh(); },
        lines,
        actions: v.canSave ? [[`救 ${num(v.victim)} 號`, () => { ctx.actions.witchSave(); refresh(); }]] : [],
      });
    },

    [SEER](b, ui) {
      const g = game();
      const done = g.night.checked;
      if (done != null) {
        // 兩種結果只差兩個字，版面、顏色、停留時間都一樣
        const isWolf = g.players[done].role === WOLF;
        b.paint({ selected: done, lines: [`${num(done)} 號是${isWolf ? '狼人' : '好人'}`] });
        return;
      }
      b.paint({
        choices: seerChoices(g),
        selected: ui.pick,
        onPick: (id) => { ui.pick = id; refresh(); },
        lines: ui.pick == null ? ['選一個人'] : [`${num(ui.pick)} 號`],
        actions: ui.pick == null ? [] : [['查驗', () => { ctx.actions.seerCheck(ui.pick); refresh(); }]],
      });
    },
  };

  function build(phase) {
    const b = board(phase);
    const bar = h('i', { class: 'night-time-bar' });
    const ui = { pick: null };
    const alive = game().players.some((p) => p.role === phase && p.alive);
    refresh = () => (alive ? ROLE_VIEW[phase](b, ui) : b.paint({ lines: ['無人行動'] }));
    lid.el.replaceChildren(h('div', { class: 'night' },
      h('div', { class: 'night-time', 'aria-hidden': 'true' }, bar), b.el));
    countdown = { bar, from: null, ms: 0 };
    locked = false;
    fit = () => b.fit();
    refresh();
  }

  function clear() {
    locked = true;
    refresh = null;
    fit = null;
    countdown = null;
    lid.el.replaceChildren();
  }

  /** 暫停：長按 1 秒才算，避免摸黑誤按。整晚都在同一個角落；大家閉眼時看不到，但一樣按得到。 */
  function holdButton() {
    let t = 0;
    const btn = h('button', { type: 'button', class: 'night-pause', 'aria-label': '長按暫停', style: { '--hold-ms': `${HOLD_MS}ms` } },
      h('span', null, '長按暫停'));
    const cancel = () => { clearTimeout(t); btn.classList.remove('is-holding'); };
    const start = (e) => {
      e.preventDefault();
      cancel();
      btn.classList.add('is-holding');
      t = setTimeout(() => ctx.interrupt(), HOLD_MS);
    };
    btn.addEventListener('pointerdown', start);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(type, cancel);
    btn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start(e); });
    btn.addEventListener('keyup', cancel);
    btn.addEventListener('blur', cancel);
    return btn;
  }

  // ---------- 照時間表走 ----------
  function step(e, at) {
    if (e.type === 'phase') ctx.actions.nightPhase(e.phase);
    else if (e.type === 'say') playLine(e.line);
    else if (e.type === 'open') { build(e.phase); lid.open(); hold.classList.add('is-on'); }
    else if (e.type === 'count') Object.assign(countdown, { from: at, ms: e.ms });
    else if (e.type === 'lock') { locked = true; ctx.actions.nightLock(); lid.close(); hold.classList.remove('is-on'); }
    else if (e.type === 'clear') clear();
    else if (e.type === 'black') cap.clear();
    else if (e.type === 'end') {
      ctx.actions.finishNight();
      if (ctx.store.get().screen === 'NIGHT') ctx.interrupt(); // 天沒亮成，就停在「繼續」
    }
  }

  const phases = nightPhases(g0);
  const runner = createNightRunner({
    plan: planNight(g0, phases, NIGHT_SECONDS, lineMs, from),
    onStall: () => ctx.interrupt(),
    // 萬一有一步出錯，照樣走下一步，不能讓大家閉著眼睛一直等
    onEvent(e, at) { try { step(e, at); } catch (error) { hush(error); } },
  });

  const paintTime = () => {
    raf = requestAnimationFrame(paintTime);
    if (!countdown || countdown.from == null) return;
    const left = Math.max(0, 1 - (performance.now() - countdown.from) / countdown.ms);
    countdown.bar.style.transform = `scaleX(${left})`;
  };

  setForced(true);
  startAmbient();
  // 天黑：前一個畫面從上下兩邊闔起來。中斷回來的話本來就是黑的。
  const prev = ctx.takePrevious();
  if (prev) {
    prev.inert = true;
    lid.el.classList.add('lid-light', 'is-open');
    lid.el.append(prev);
    lid.close();
    setTimeout(() => {
      prev.remove();
      lid.el.classList.remove('lid-light');
    }, parseFloat(lid.el.style.getPropertyValue('--lid-ms')) + 50);
  }
  runner.start();
  paintTime();
  const onResize = () => requestAnimationFrame(() => fit?.());
  window.addEventListener('resize', onResize);

  return {
    update() {},
    destroy() {
      runner.stop();
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      stopVoice();
      stopAmbient();
      setForced(false);
      cap.destroy();
      clear();
      root.replaceChildren();
      setStage();
    },
  };
}
