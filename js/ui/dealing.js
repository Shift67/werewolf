// DEALING 看身分：每位玩家依座位順序經歷「交接 → 看身分 → 遮蔽轉場」。
//
// 防偷看的硬性規定（不要隨便改）：
// - 四種身分的畫面在打開前完全一樣，打開後的版面也一樣（見 note.js）。
// - 手指放開、移出卡片、pointercancel、切到背景、視窗失焦 → 立刻蓋回（0ms）。
// - 沒有按住看過，「看好了，傳給下一位」不會出現；按下後不能返回。
// - 傳給下一位之前，先全黑 0.6 秒，避免下一個人看到殘影。

import { h, topbar, nameStyle } from './dom.js';
import { seatDots } from './seatmap.js';
import { createNote } from './note.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { BLACKOUT_MS } from '../config.js';
import { num, evenAngles } from '../game.js';

export function mount(root, ctx) {
  let mode = 'handoff'; // 'handoff' | 'look' | 'black'
  let blackTimer = 0;
  let cleanupLook = null;
  let cap = null;

  function game() {
    return ctx.store.get().game;
  }

  function progress(g) {
    const n = g.players.length;
    const seen = g.dealing.seen.filter(Boolean).length;
    return h('div', { class: 'deal-progress', 'aria-label': `已看 ${seen} 人，共 ${n} 人` },
      h('span', { class: 'deal-progress-bar' }, h('span', { style: { width: `${(seen / n) * 100}%` } })),
      h('span', { class: 'deal-progress-text' }, `${seen} / ${n}`));
  }

  function setDark(on) {
    root.classList.toggle('is-dark', on);
    if (on) document.documentElement.dataset.stage = 'dark';
    else delete document.documentElement.dataset.stage;
  }

  function render() {
    if (cleanupLook) { cleanupLook(); cleanupLook = null; }
    root.replaceChildren();
    setDark(mode === 'handoff' && game().dealing.index < game().players.length);
    if (mode === 'black') {
      root.append(h('div', { class: 'blackout', 'aria-hidden': 'true' }));
      return;
    }
    const g = game();
    const i = g.dealing.index;
    if (i >= g.players.length) {
      renderDone(g);
      return;
    }
    if (mode === 'handoff') renderHandoff(g, i);
    else renderLook(g, i);
  }

  // (a) 交接畫面：全黑舞台，名字由模糊到清楚、字距由寬收攏
  function renderHandoff(g, i) {
    const name = g.players[i].name;
    const chars = Array.from(name);
    const mid = (chars.length - 1) / 2;
    const nameEl = h('p', { class: 'handoff-name', style: nameStyle(name, 140, 36, '(min(100vw, 760px) - 48px)') },
      chars.map((c, k) => h('span', { class: 'ch', style: { '--spread': `${(k - mid) * 0.35}em` } }, c)));
    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage handoff' },
        h('p', { class: 'handoff-lead' }, '把平板交給'),
        h('p', { class: 'handoff-num' }, `${num(i)} 號`),
        nameEl,
        seatDots(evenAngles(g.players.length), i)),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-light btn-block',
          onClick: () => { mode = 'look'; render(); },
        }, `我是 ${name}`)));
  }

  // (b) 看身分畫面
  function renderLook(g, i) {
    const passBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
    }, '看好了，傳給下一位');
    const passWrap = h('div', { class: 'actions pass-wrap' }, passBtn);
    let canPass = g.dealing.seen[i] === true;
    passWrap.classList.toggle('is-hidden', !canPass);
    passBtn.disabled = !canPass;

    const note = createNote(ctx, g.players[i], () => {
      if (canPass) return;
      canPass = true;
      ctx.actions.markSeen();
      passWrap.classList.remove('is-hidden');
      passBtn.disabled = false;
    });

    passBtn.addEventListener('click', () => {
      if (!canPass || mode !== 'look') return;
      note.close();
      ctx.actions.passToNext(false);
      mode = 'black';
      render();
      clearTimeout(blackTimer);
      blackTimer = setTimeout(() => { mode = 'handoff'; render(); }, BLACKOUT_MS);
    });

    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage look' }, note.card),
      passWrap);
    cleanupLook = note.destroy;
  }

  // (c) 都看過了：主持人請大家把平板放中間
  function renderDone(g) {
    cap = createCaption();
    let busy = false;
    root.append(
      topbar(ctx, progress(g)),
      cap.el,
      h('div', { class: 'stage handoff' },
        h('p', { class: 'done-title' }, '平板放在桌子中間'),
        h('p', { class: 'done-sub' }, '大家都坐好了再按')),
      h('div', { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'btn btn-primary btn-block',
          onClick: async () => { if (busy) return; busy = true; await ctx.unlock(); ctx.actions.startNight(); },
        }, '開始天黑')));
    sayLines(['ready']);
  }

  render();

  return {
    update() {
      if (mode === 'black') return;
      render();
    },
    destroy() {
      clearTimeout(blackTimer);
      if (cleanupLook) cleanupLook();
      if (cap) { cap.destroy(); stopVoice(); }
      setDark(false);
    },
  };
}
