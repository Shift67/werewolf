// DEALING 看身分：每位玩家依座位順序經歷「交接 → 看身分 → 遮蔽轉場」。
//
// 防偷看的硬性規定（不要隨便改）：
// - 四種身分的畫面在打開前完全一樣，打開後的版面也一樣（見 note.js）。
// - 手指放開、移出卡片、pointercancel、切到背景、視窗失焦 → 立刻蓋回（0ms）。
// - 沒有按住看過，「看好了，傳給下一位」不會出現；按下後不能返回。
// - 傳給下一位之前，先全黑 0.6 秒，避免下一個人看到殘影。

import { h, phrases, topbar, nameStyle, setStage } from './dom.js';
import { seatDots } from './seatmap.js';
import { setVillageLights } from './scene.js';
import { createTable } from './table.js';
import { createNote } from './note.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { ensureSound } from './soundcheck.js';
import { staysAwake } from '../device.js';
import { BLACKOUT_MS } from '../config.js';
import { num, splitChars } from '../game.js';

const WORD_MAX = 14;
/** 名字拆成一個一個字，進場時各自收攏。英文單字包在一起，太長要換行時才不會從單字中間斷開。 */
function nameLetters(name) {
  const chars = splitChars(name);
  const mid = (chars.length - 1) / 2;
  const out = [];
  let word = null;
  chars.forEach((c, k) => {
    if (c === ' ') { out.push(c); word = null; return; }
    const ch = h('span', { class: 'ch', style: { '--spread': `${(k - mid) * 0.35}em` } }, c);
    if (!/^[\u0021-\u024F]$/.test(c)) { out.push(ch); word = null; return; }
    if (!word || word.children.length >= WORD_MAX) { word = h('span', { class: 'word' }); out.push(word); }
    word.append(ch);
  });
  return out;
}

export function mount(root, ctx) {
  let mode = 'handoff'; // 'handoff' | 'look' | 'black'
  let blackTimer = 0;
  let cleanupLook = null;
  let done = null; // 最後「放在桌子中間」那一頁：{ cap, table }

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
    setStage(on ? 'dark' : null);
  }

  function render() {
    if (cleanupLook) { cleanupLook(); cleanupLook = null; }
    root.replaceChildren();
    ctx.guardTaps(); // 上一頁的連點不能按到這一頁，不然會跳過一個人
    const { dealing, players } = game();
    setDark(dealing.index < players.length);
    setVillageLights(1 - dealing.index / players.length); // 每看完一個人，村子就關掉幾盞燈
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
    const nameEl = h('p', { class: 'handoff-name', style: nameStyle(name, 140, 36, '(min(100vw, 760px) - 48px)') }, nameLetters(name));
    root.append(
      topbar(ctx, progress(g)),
      h('div', { class: 'stage handoff' },
        h('p', { class: 'handoff-lead' }, '把平板交給'),
        h('p', { class: 'handoff-num' }, `${num(i)} 號`),
        nameEl,
        seatDots(g.angles, i),
        h('p', { class: 'handoff-tip' }, '其他人先不要看')),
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

  // (c) 都看過了：平板放中間，順便確認號碼有對到人、主持人的聲音聽得到
  function renderDone(g) {
    const cap = createCaption();
    const table = createTable(g.players, (id, angle) => { ctx.actions.moveSeat(id, angle); paint(); });
    const paint = () => table.set({ angles: game().angles, text: { main: '平板放在桌子中間' } });
    const again = h('button', { type: 'button', class: 'btn', onClick: () => { ctx.unlock().then(() => sayLines(['ready'])); } }, '再聽一次');
    const go = h('button', { type: 'button', class: 'btn btn-primary' }, '開始天黑');
    go.addEventListener('click', async () => {
      go.disabled = true;
      const ok = await ensureSound(ctx);
      if (ok && root.contains(go)) ctx.actions.startNight();
      else go.disabled = false;
    });
    const hint = h('p', { class: 'ring-hint' }, phrases('把號碼轉向每個人，不對就拖動名字。坐好了再按。'));
    root.append(topbar(ctx, progress(g)), cap.el, table.el, hint, h('div', { class: 'actions actions-row' }, again, go));
    paint();
    sayLines(['ready']);
    // 這台裝置沒辦法保持螢幕亮著，晚上會自己鎖起來，先說清楚怎麼關
    const warn = setTimeout(() => {
      if (!staysAwake()) hint.replaceChildren(phrases('這台裝置可能會自己鎖螢幕。先到「設定」把「自動鎖定」改成「永不」，玩完再改回來。'));
    }, 1500);
    done = { destroy() { clearTimeout(warn); cap.destroy(); table.destroy(); stopVoice(); } };
  }

  render();

  return {
    update() {
      // 最後一頁拖動座位時自己會重畫，不用整頁重來
      if (mode === 'black' || done) return;
      render();
    },
    destroy() {
      clearTimeout(blackTimer);
      if (cleanupLook) cleanupLook();
      done?.destroy();
      setDark(false);
    },
  };
}
