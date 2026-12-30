// 看身分的卡片（摺起來的紙條）。
//
// 防偷看的硬性規定（不要隨便改）：
// - 每種身分的卡片在打開前完全一樣：同一個 DOM 結構、同樣的尺寸、文字、紙紋、動畫時間。
//   外面只寫是誰的（號碼和名字），傳錯人才看得出來。
// - 打開後的版面也一樣：字級固定，說明都是一行、一樣多字。
// - 不顯示同伴是誰，狼人晚上自己認。
// - 狼人那張圖的點綴是紅色，其他是藍色（使用者要的，比較直觀）。只能出現在打開之後的那一面。
// - 沒有 3D 翻轉：正面、背面是疊在同一位置的兩層，用 visibility 切換，背面用 clip-path 從摺痕展開。
// - 手指放開、移出卡片、pointercancel、切到背景、視窗失焦 → 立刻蓋回（0ms）。

import { h } from './dom.js';
import { roleArt } from './roleart.js';
import { ROLE, isWolfSide, num } from '../game.js';
import { playSound } from '../audio.js';

/**
 * 做一張看身分的卡片。onOpen 在每次打開時呼叫（只要第一次的話，由呼叫的人自己判斷）。
 * 回傳 { card, close, destroy }：card 放進畫面就可以用。
 */
export function createNote(ctx, player, onOpen = () => {}) {
  const back = h('div', { class: `note-face note-back paper-grain${isWolfSide(player.role) ? ' is-wolf' : ''}`, 'aria-hidden': 'true' },
    h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
    h('div', { class: 'note-content' },
      roleArt(player.role),
      h('p', { class: 'note-word' }, ROLE[player.role].name),
      h('p', { class: 'note-sub' }, ROLE[player.role].desc)));
  const front = h('div', { class: 'note-face note-front' },
    h('span', { class: 'note-crease', 'aria-hidden': 'true' }),
    h('p', { class: 'note-to' },
      h('span', { class: 'note-to-num' }, `${num(player.id)} 號`),
      h('span', { class: 'note-to-name', style: { '--len': String(Math.max(1, Array.from(player.name).length)) } }, player.name)),
    h('p', { class: 'note-hint' }, '按住看身分'));
  const seal = h('div', { class: 'note-seal', 'aria-hidden': 'true' }, '祕');
  const card = h('div', {
    class: 'note',
    role: 'button',
    tabindex: '0',
    'aria-label': `${num(player.id)} 號 ${player.name}，按住看身分`,
  }, h('div', { class: 'note-paper paper-grain', 'aria-hidden': 'true' }), front, back, seal);

  let active = null; // 目前按住卡片的 pointerId
  let keyHeld = false;

  const open = () => {
    if (card.classList.contains('open')) return;
    card.classList.add('open');
    if (ctx.soundOn()) playSound('unfold');
    back.removeAttribute('aria-hidden');
    onOpen();
  };
  const close = () => {
    active = null;
    keyHeld = false;
    card.classList.remove('open');
    back.setAttribute('aria-hidden', 'true');
  };

  const onDown = (e) => {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    if (active !== null) return;
    active = e.pointerId;
    // 觸控會自動 capture，放掉才收得到 pointerleave
    try { if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId); } catch { /* 略過 */ }
    open();
  };
  const onEnd = (e) => { if (active !== null && e.pointerId === active) close(); };
  const onMove = (e) => {
    if (active === null || e.pointerId !== active) return;
    const r = card.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  };
  const onKeyDown = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); keyHeld = true; open(); }
  };
  const onKeyUp = (e) => { if (keyHeld && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); close(); } };
  const onHide = () => close();
  const onVis = () => { if (document.visibilityState !== 'visible') close(); };
  const stop = (e) => e.preventDefault();

  card.addEventListener('pointerdown', onDown);
  card.addEventListener('pointerup', onEnd);
  card.addEventListener('pointercancel', onEnd);
  card.addEventListener('pointerleave', onEnd);
  card.addEventListener('pointermove', onMove);
  card.addEventListener('contextmenu', stop);
  card.addEventListener('touchstart', stop, { passive: false });
  card.addEventListener('keydown', onKeyDown);
  card.addEventListener('keyup', onKeyUp);
  card.addEventListener('blur', onHide);
  window.addEventListener('pointerup', onEnd, true);
  window.addEventListener('pointercancel', onEnd, true);
  window.addEventListener('blur', onHide);
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVis);

  function destroy() {
    close();
    window.removeEventListener('pointerup', onEnd, true);
    window.removeEventListener('pointercancel', onEnd, true);
    window.removeEventListener('blur', onHide);
    window.removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onVis);
  }
  return { card, close, destroy };
}
