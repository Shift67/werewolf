// 首頁的牌組：一人一張牌。狼人是紅牌，好人是白牌。點牌看那個身分在做什麼。

import { h } from './dom.js';
import { roleCard } from './roleart.js';
import { ROLE, ROLES, roleCounts } from '../game.js';

const GAP = 10; // 牌和牌的距離（px）
const MIN_W = 60; // 一排放不下（每張比這個還窄）就排成兩排
const MAX_W = [0, 116, 84]; // 排成一排、兩排時，牌最寬多少

export function createDeck() {
  const grid = h('div', { class: 'deck', role: 'group', 'aria-label': '這一局的身分牌', style: { '--gap': `${GAP}px` } });
  const note = h('p', { class: 'deck-note', 'aria-live': 'polite' });
  const el = h('div', { class: 'deck-wrap' }, grid, note);
  const piles = Object.fromEntries(ROLES.map((r) => [r, []]));
  let picked = ROLES[0];

  const cards = () => ROLES.flatMap((r) => piles[r]);

  function paint() {
    for (const r of ROLES) for (const b of piles[r]) b.setAttribute('aria-pressed', String(r === picked));
    note.replaceChildren(h('b', null, ROLE[picked].name), ROLE[picked].detail);
  }

  function layout() {
    const n = cards().length;
    const w = el.clientWidth; // 量外框，不能量 grid：它的寬度是下面算出來的，會越算越大，牌要好幾格才到位
    if (!n || !w) return;
    const fit = (cols) => Math.floor((w - (cols - 1) * GAP) / cols);
    const rows = fit(n) >= MIN_W ? 1 : 2;
    const cols = Math.ceil(n / rows);
    // 橫放的平板高度不多，兩排牌要縮小一點，底下的按鈕才不會被擠出去
    const low = window.innerWidth > window.innerHeight ? Math.max(MIN_W, window.innerHeight * 0.105) : Infinity;
    const cardW = Math.min(MAX_W[rows], fit(cols), low);
    grid.style.setProperty('--card-w', `${cardW}px`);
    grid.style.maxWidth = `${cols * (cardW + GAP)}px`; // 一排剛好放 cols 張
  }

  /** 人數或狼人數變了：只加減有變的牌，其他的不動。 */
  function set(count, wolves, extras, mode) {
    const want = roleCounts(count, wolves, extras, mode);
    if (!want[picked]) picked = ROLES[0]; // 看到一半的角色被關掉了
    let fresh = 0;
    for (const r of ROLES) {
      while (piles[r].length > want[r]) piles[r].pop().remove();
      while (piles[r].length < want[r]) {
        const b = roleCard(r, 'button', { type: 'button', class: 'is-new', style: { '--i': String(fresh++) }, onClick: () => { picked = r; paint(); } });
        b.addEventListener('animationend', () => b.classList.remove('is-new'));
        piles[r].push(b);
      }
    }
    cards().forEach((b, i) => { if (grid.children[i] !== b) grid.insertBefore(b, grid.children[i] || null); });
    layout();
    paint();
  }

  // 等下一格再排：在通知裡直接改大小，會再觸發一次通知
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(layout)) : null;
  ro?.observe(el);
  return { el, set, destroy() { ro?.disconnect(); } };
}
