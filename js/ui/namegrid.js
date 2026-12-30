// 名條排版：依畫面大小決定幾欄、字多大，全部放進一頁，不用捲動。投票和「忘記身分」共用。

import { h } from './dom.js';
import { num } from '../game.js';

const RATIO = 1.5; // 名條的寬高比，越大越扁
const MAX_W = 260;
const MAX_H = 170;
const NAME_OK = 14; // 名字至少這麼大（px）才算看得清楚

/** 名條裡的號碼和名字。 */
export const nameLabel = (p) => [h('span', { class: 'vote-num' }, String(num(p.id))), h('span', { class: 'vote-name' }, p.name)];

/** 放進畫面後呼叫一次，之後那一格大小有變就自己重排。回傳停止用的函式。 */
export function keepFit(grid) {
  const watch = new ResizeObserver(() => fitNames(grid));
  watch.observe(grid.parentElement);
  fitNames(grid);
  return () => watch.disconnect();
}

/** grid 裡每個按鈕都要有 nameLabel。 */
function fitNames(grid) {
  const box = grid.parentElement;
  const n = grid.children.length;
  if (!box || !n) return;
  const cs = getComputedStyle(box);
  const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const hgt = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (w <= 0 || hgt <= 0) return;
  const gap = Math.max(10, Math.min(20, Math.min(w, hgt) * 0.03));
  // 試每一種欄數，挑名條最大的；一樣大就挑形狀最像畫面的，最後一排只剩一個人的扣分
  let best = null;
  for (let cols = 1; cols <= Math.min(5, n); cols++) {
    const rows = Math.ceil(n / cols);
    const bw = Math.min(MAX_W, (w - gap * (cols - 1)) / cols);
    const bh = Math.min(MAX_H, (hgt - gap * (rows - 1)) / rows);
    const lonely = cols > 2 && n % cols === 1 ? 0.84 : 1;
    const shape = Math.abs(Math.log((cols * bw * hgt) / (rows * bh * w)));
    const score = Math.min(bw / RATIO, bh) * lonely - shape * 2;
    if (!best || score > best.score) best = { cols, bw, bh, score };
  }
  const { cols } = best;
  const bw = Math.floor(best.bw);
  const bh = Math.floor(best.bh);
  grid.style.gap = `${gap}px`;
  grid.style.maxWidth = `${cols * bw + (cols - 1) * gap + 1}px`; // 一排剛好放 cols 個，最後一排置中
  grid.style.setProperty('--bw', `${bw}px`);
  grid.style.setProperty('--bh', `${bh}px`);
  // 號碼一律比名字大。有人名字很長的話，大家的號碼一起縮小一點，讓他的名字看得清楚
  const names = [...grid.children].map((btn) => btn.querySelector('.vote-name').textContent);
  let numPx;
  let sizes;
  for (const part of [0.46, 0.42, 0.38, 0.34]) {
    numPx = Math.round(Math.min(64, bh * part));
    sizes = names.map((name) => nameSize(name, bw - 10, bh - numPx * 1.1 - 8));
    if (Math.min(...sizes) >= NAME_OK) break;
  }
  [...grid.children].forEach((btn, i) => {
    btn.style.setProperty('--num', `${numPx}px`);
    btn.style.setProperty('--name', `${sizes[i]}px`);
  });
}

/** 名字放得進名條的最大字級：長名字換行，不截掉。 */
function nameSize(name, w, hgt) {
  const len = Math.max(1, Array.from(name).length);
  let px = Math.floor(Math.min(26, hgt / 1.2));
  while (px > 10 && Math.ceil(len / Math.max(1, Math.floor(w / px))) * px * 1.2 > hgt) px -= 0.5;
  return Math.max(10, px);
}
