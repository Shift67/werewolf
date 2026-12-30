// 首頁的職業牌：亮的是這局有的，暗的是沒有的，點一下切換。
// 平民不是牌，是剩下的人自動補滿，下面用一人一格的小格子表示。

import { h } from './dom.js';
import { roleArt, roleCard } from './roleart.js';
import { ROLE, ROLES, isWolfSide, roleCounts } from '../game.js';

const GAP = 10; // 牌和牌的距離（px）
const MAX_W = 124; // 牌最寬多少

/** onToggle(id)：點了一張職業牌。 */
export function createDeck(mode, onToggle) {
  const { pack, jobs, fill } = mode.roles;
  let seen = jobs[0]; // 說明寫的是哪一個
  let on = [];
  let count = 0;
  const locked = (r) => count < (ROLE[r].min || 0);

  const cards = Object.fromEntries(jobs.map((r) => {
    const card = roleCard(r, 'button', {
      type: 'button',
      onClick: () => {
        seen = r;
        if (locked(r)) { paint(); return; }
        card.classList.remove('is-new');
        void card.offsetWidth; // 連點也要每次都動一下
        card.classList.add('is-new');
        onToggle(r);
      },
    });
    card.addEventListener('animationend', () => card.classList.remove('is-new'));
    return [r, { card, state: h('span', { class: 'job-state', 'aria-hidden': 'true' }) }];
  }));

  const total = h('span');
  const pips = h('div', { class: 'pips', 'aria-hidden': 'true' });
  const sum = h('p', { class: 'pips-sum' });
  const note = h('p', { class: 'deck-note', 'aria-live': 'polite' });
  const el = h('div', { class: 'deck-wrap', style: { '--gap': `${GAP}px` } },
    h('p', { class: 'deck-head' }, h('span', null, '選職業'), h('small', null, '亮的就是這局有，點一下切換')),
    h('div', { class: 'deck', role: 'group', 'aria-label': '這局有哪些職業' }, jobs.map((r) => h('div', { class: 'job' }, cards[r].card, cards[r].state))),
    h('p', { class: 'deck-head' }, total),
    pips, sum, note);

  function paint() {
    for (const r of jobs) {
      const { card, state } = cards[r];
      const lit = on.includes(r);
      card.setAttribute('aria-pressed', String(lit));
      card.classList.toggle('is-locked', locked(r));
      state.textContent = locked(r) ? `${ROLE[r].min} 人以上` : lit ? '上場' : '沒上場';
      state.classList.toggle('is-on', lit);
    }
    note.replaceChildren(h('b', null, ROLE[seen].name), ROLE[seen].detail,
      h('span', null, locked(seen) ? `${ROLE[seen].min} 人以上才能上場。` : on.includes(seen) ? '這局有他，再點一下拿掉。' : '這局沒有他，點一下加入。'));
  }

  function layout() {
    const w = el.clientWidth;
    if (!w) return;
    // 橫放的平板高度不多，牌要小一點，底下的按鈕才不會被擠出去
    const low = window.innerWidth > window.innerHeight ? Math.max(60, window.innerHeight * 0.105) : Infinity;
    el.style.setProperty('--card-w', `${Math.min(MAX_W, low, Math.floor((w - (jobs.length - 1) * GAP) / jobs.length))}px`);
  }

  function set(n, wolves, active) {
    count = n;
    on = active;
    const c = roleCounts(n, wolves, active, mode);
    total.textContent = `這局 ${n} 個人`;
    pips.replaceChildren(...ROLES.flatMap((r) => Array.from({ length: c[r] }, () => h('span', {
      class: `pip${isWolfSide(r) ? ' is-wolf' : r === fill ? ' is-fill' : ''}`,
    }, roleArt(r)))));
    sum.textContent = [`${ROLE[pack].name} ${wolves}`, `職業 ${active.length}`, `${ROLE[fill].name} ${c[fill]}`].join(' ＋ ');
    layout();
    paint();
  }

  // 等下一格再排：在通知裡直接改大小，會再觸發一次通知
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(layout)) : null;
  ro?.observe(el);
  return { el, set, destroy() { ro?.disconnect(); } };
}
