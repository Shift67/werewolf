// 白天的圓桌：桌邊是每個人的號碼和名字，桌子中間寫目前輪到誰。天亮、遺言、發言、平票都用這一張。
// 中間的字會轉向輪到的人，平板放桌上不用轉。發言時桌邊那一圈就是倒數。

import { h } from './dom.js';
import { createSeatMap } from './seatmap.js';
import { num } from '../game.js';
import { TICK_SECONDS } from '../config.js';

const SMALL = 72; // 中間的圓半徑比這小（px），就不放上面那行小字

/** 一行字大約幾個字寬：數字和空格算半個。 */
const textEm = (t) => Array.from(t).reduce((sum, c) => sum + (c > '⺀' ? 1 : 0.5), 0) || 1;

/** onMove(id, angle)：有給就可以拖動座位。 */
export function createTable(players, onMove = null) {
  let angles = [];
  const lead = h('p', { class: 'speak-lead' });
  const numEl = h('p', { class: 'speak-num' });
  const nameEl = h('p', { class: 'speak-name' });
  const timeEl = h('p', { class: 'speak-time' });
  const center = h('div', { class: 'ring-center' }, lead, numEl, nameEl, timeEl);
  const map = createSeatMap({ editable: !!onMove, onMove, label: onMove ? '座位（可以拖動）' : '座位', center: h('div', { class: 'ring-middle' }, center) });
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
    const mainLen = Array.from(numEl.textContent).length;
    center.style.width = `${Math.round(R * 1.6)}px`;
    lead.hidden = R < SMALL; // 小手機的桌子太小，只留最重要的
    lead.style.fontSize = `${Math.floor(Math.min(26, Math.max(13, R * 0.14), (R * 1.56) / textEm(lead.textContent)))}px`;
    numEl.style.fontSize = `${Math.round(Math.min(120, R * (mainLen > 6 ? 0.23 : mainLen > 4 ? 0.3 : 0.5)))}px`;
    nameEl.style.fontSize = `${Math.round(Math.min(48, R * 0.24, (R * 1.5) / Math.ceil(len / lines)))}px`;
    timeEl.style.fontSize = `${Math.round(Math.min(40, Math.max(18, R * 0.2)))}px`;
    const half = Math.hypot(center.offsetWidth * 0.8, center.offsetHeight) / 2;
    center.style.setProperty('--cs', String(Math.min(1, Math.round((R / half) * 1000) / 1000)));
  }

  /**
   * current：輪到誰（座位亮起來）；out：蓋「出局」章的人；roles：已經公開的身分 { id: 身分 }；
   * text：中間的字 { lead, main, name }，沒給 main 就寫 current 的號碼和名字。
   */
  function set({ angles: a, current = null, out = [], roles = {}, text = {} }) {
    angles = a;
    shown = { angles, current, out, roles, text };
    map.set({ names: players.map((p) => p.name), angles, current, out, roles });
    center.classList.toggle('is-wolf', !!text.wolf);
    lead.textContent = text.lead || '';
    numEl.textContent = text.main ?? (current == null ? '' : `${num(current)} 號`);
    nameEl.textContent = text.name ?? (current == null || text.main != null ? '' : players[current].name);
    // 轉向輪到的人，走最短的方向
    const target = current == null ? 0 : angles[current] + 180;
    rot += ((((target - rot) % 360) + 540) % 360) - 180;
    center.style.setProperty('--rot', `${rot}deg`);
    fit();
  }

  /** 剩幾秒，和剩下的比例。null 是不限時。 */
  function setTime(sec, left = null) {
    map.setProgress(sec == null ? null : left ?? 1);
    timeEl.classList.toggle('is-last', sec != null && sec <= TICK_SECONDS);
    const text = sec == null ? '' : sec > 0 ? `${sec} 秒` : '時間到';
    if (timeEl.textContent === text) return;
    const resize = !timeEl.textContent || !text;
    timeEl.textContent = text;
    if (resize) fit();
  }

  const onResize = () => requestAnimationFrame(() => { map.layout(); fit(); });
  window.addEventListener('resize', onResize);
  // 字型載好後大小會變，再排一次
  document.fonts?.ready?.then(() => { if (el.isConnected && shown.out) set(shown); });

  return { el, set, setTime, destroy() { window.removeEventListener('resize', onResize); map.destroy(); } };
}
