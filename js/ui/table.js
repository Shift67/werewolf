// 白天的圓桌：桌邊是每個人的號碼和名字，桌子中間寫目前輪到誰。天亮、遺言、發言、平票都用這一張。
// 中間的字會轉向輪到的人，平板放桌上不用轉。

import { h } from './dom.js';
import { createSeatMap } from './seatmap.js';
import { evenAngles, num } from '../game.js';

export function createTable(players) {
  const angles = evenAngles(players.length);
  const lead = h('p', { class: 'speak-lead' });
  const numEl = h('p', { class: 'speak-num' });
  const nameEl = h('p', { class: 'speak-name' });
  const center = h('div', { class: 'ring-center' }, lead, numEl, nameEl);
  const map = createSeatMap({ center: h('div', { class: 'ring-middle' }, center) });
  const el = h('div', { class: 'stage describe' }, h('div', { class: 'ring' }, map.el));
  let rot = 0;
  let shown = {};

  /** 中間的字要放進桌子中間的圓裡，不管轉到哪個角度都放得下。 */
  function fit() {
    const geo = map.geo();
    if (!geo) return;
    const R = geo.inner;
    const len = Math.max(1, Array.from(nameEl.textContent).length);
    const lines = len <= 6 ? 1 : len <= 12 ? 2 : 3;
    center.style.width = `${Math.round(R * 1.6)}px`;
    lead.style.fontSize = `${Math.round(Math.min(26, Math.max(15, R * 0.14)))}px`;
    numEl.style.fontSize = `${Math.round(Math.min(120, R * (Array.from(numEl.textContent).length > 5 ? 0.3 : 0.5)))}px`;
    nameEl.style.fontSize = `${Math.round(Math.min(48, R * 0.24, (R * 1.5) / Math.ceil(len / lines)))}px`;
    const half = Math.hypot(center.offsetWidth * 0.8, center.offsetHeight) / 2;
    center.style.setProperty('--cs', String(Math.min(1, Math.round((R / half) * 1000) / 1000)));
  }

  /**
   * current：輪到誰（座位亮起來）；out：蓋「出局」章的人；
   * text：中間的字 { lead, main, name }，沒給 main 就寫 current 的號碼和名字。
   */
  function set({ current = null, out = [], text = {} }) {
    shown = { current, out, text };
    map.set({ names: players.map((p) => p.name), angles, current, out, faceOut: true });
    lead.textContent = text.lead || '';
    numEl.textContent = text.main ?? (current == null ? '' : `${num(current)} 號`);
    nameEl.textContent = text.name ?? (current == null || text.main != null ? '' : players[current].name);
    // 轉向輪到的人，走最短的方向
    const target = current == null ? 0 : angles[current] + 180;
    rot += ((((target - rot) % 360) + 540) % 360) - 180;
    center.style.setProperty('--rot', `${rot}deg`);
    fit();
  }

  const onResize = () => requestAnimationFrame(() => { map.layout(); fit(); });
  window.addEventListener('resize', onResize);
  // 字型載好後大小會變，再排一次
  document.fonts?.ready?.then(() => { if (el.isConnected && shown.out) set(shown); });

  return { el, set, destroy() { window.removeEventListener('resize', onResize); map.destroy(); } };
}
