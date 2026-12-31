// 背景：山村。晚上和白天各一張，形狀相同。
// 不動的東西畫成幾張大圖，會動的（雲、樹、煙、太陽、星星）各自是一塊，只動 transform 和 opacity：
// iPad 上 SVG 裡面的動畫每一格都要整張重畫，拆開才會順。
//
// 保密：晚上的背景跟角色無關，誰睜眼都長得一模一樣。這裡不能收到任何身分的資訊。

import { h } from './dom.js';

const SIZE = 1200; // 畫布的邊長，地平線在 690
const HOUSES = [[210, 585, 84, 70], [320, 570, 104, 96], [452, 588, 78, 66], [556, 566, 116, 112], [700, 586, 84, 72], [808, 570, 102, 92], [934, 588, 76, 62]];
const PINES = [[150, 640, 1], [252, 664, 0.66], [1030, 640, 1.05], [930, 668, 0.62], [60, 668, 1.3], [1140, 672, 1.3]];
const NIGHT = { sky: '#101B2D', cloud: '#18263D', far: '#1B2B45', snow: '#2C4163', mid: '#16243A', near: '#111D30', ground: '#0A1220', walls: ['#243350', '#2B3C58'], roof: '#0D1728', win: '#F7C548', pine: '#0A1424', star: '#DCE6F5' };
const DAY = { sky: '#CFE3F2', cloud: '#FFFFFF', far: '#A9C7DC', snow: '#FFFFFF', mid: '#7FA889', near: '#5C8C6B', ground: '#2F5A45', walls: ['#F3DDB4', '#FFF6E3'], roof: '#33475B', win: '#7C93A6', pine: '#274B3A' };

const rnd = (i, a) => { const x = Math.sin(i * 127.1 + a * 311.7) * 43758.5453; return x - Math.floor(x); }; // 每次打開都長一樣
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const rect = (x, y, w, hh, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${fill}"/>`;

/** 一塊圖，位置和大小用畫布的座標。 */
function piece(cls, [x, y, w, hh], body, i = 0) {
  const pct = (v) => `${(v / SIZE) * 100}%`;
  const el = h('i', { class: cls, style: { left: pct(x), top: pct(y), width: pct(w), height: pct(hh), '--i': String(i) } });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${hh}">${body}</svg>`;
  return el;
}
const layer = (cls, body, i) => piece(cls, [0, 0, SIZE, SIZE], body, i);

const windows = HOUSES.flatMap(([x, y, w, hh]) => (w > 90 ? [0.2, 0.6] : [0.36]).map((k) => [x + w * k, y - hh * 0.7]));
const OFF_ORDER = [6, 1, 8, 3, 0, 9, 4, 7, 2, 5]; // 燈一盞一盞關的順序

function house([x, y, w, hh], i, c) {
  return rect(x, y - hh, w, hh + 40, c.walls[i % 2])
    + path(`M${x - 14} ${y - hh}L${x + w / 2} ${y - hh - w * 0.55}L${x + w + 14} ${y - hh}Z`, c.roof)
    + rect(x + w * 0.72, y - hh - w * 0.52, 16, 40, c.roof) + rect(x + w * 0.42, y - 24, 20, 64, c.roof);
}

const CLAW = 'M70 0C106 80 110 220 44 380C24 250 30 110 70 0Z';

/** 顏色壓暗。直接畫暗的，不另外蓋一張黑色：滿版的圖越少，平板越省力。 */
const dark = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('')}`;
const dimmed = (c, k) => Object.fromEntries(Object.entries(c).map(([n, v]) => [n, Array.isArray(v) ? v.map((x) => dark(x, k)) : dark(v, k)]));

const PEAKS = [[0, 470], [150, 330], [270, 430], [430, 250], [590, 430], [720, 320], [880, 450], [1040, 290], [1200, 440]]; // 遠山的稜線
const ridge = (x) => { const i = Math.max(1, PEAKS.findIndex((p) => p[0] >= x)); const [a, b] = [PEAKS[i - 1], PEAKS[i]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); };
const stars = (k, color) => range(16, (j) => {
  const i = j * 3 + k;
  const [x, y] = [rnd(i, 1) * SIZE, 20 + rnd(i, 2) * 380];
  return y < ridge(x) - 8 ? `<circle cx="${x}" cy="${y}" r="${1.5 + rnd(i, 3) * 2.2}" fill="${color}"/>` : '';
}).join('');

/**
 * day：白天還是晚上；claws：狼人贏的爪痕（結果頁才有）；dim：壓暗多少，0 到 1；
 * cls：hero 是頁首的一條，is-rising 是太陽從山後面升起。
 *
 * 不動的全部畫在同一張底圖，上面只放幾塊小的。會動的如果夾在中間，底圖就要拆成好幾張滿版的疊起來，按按鈕會掉格。
 */
export function createScene({ day = false, claws = false, dim = 0, cls = '' } = {}) {
  const c = dimmed(day ? DAY : NIGHT, dim);
  const rising = day && cls.includes('is-rising');
  const box = h('div', { class: 'scene-box' });
  const sun = '<circle cx="88" cy="88" r="88" fill="#FFC94D"/>';
  if (rising) box.append(piece('sc-sun', [732, 212, 176, 176], sun));
  box.append(layer('', (rising ? '' : rect(0, 0, SIZE, SIZE, c.sky)) + (day ? (rising ? '' : `<g transform="translate(732 212)">${sun}</g>`) : stars(0, c.star))
    + path(`M${PEAKS.map((x) => x.join(' ')).join('L')}V800H0Z`, c.far)
    + path('M430 250L480 306L446 318L420 300L392 296Z M1040 290L1084 330L1050 344L1008 322Z', c.snow)
    + path('M0 540Q180 420 400 520T800 500T1200 530V800H0Z', c.mid) + HOUSES.map((x, i) => house(x, i, c)).join('')
    + (day ? windows.map(([x, y]) => rect(x, y, 22, 28, c.win)).join('') : '')
    + path('M0 620Q300 560 620 604T1200 590V1200H0Z', c.near) + path('M0 690Q340 640 640 672T1200 668V1200H0Z', c.ground)));
  if (!day) box.append(...[1, 2].map((k) => piece('sc-stars', [0, 0, SIZE, 400], stars(k, c.star), k)));
  box.append(...range(4, (i) => piece('sc-cloud', [20 + i * 320, 100 + (i % 2) * 90, 190, 80], path('M5 74A34 34 0 0 1 47 32A50 50 0 0 1 139 30A36 36 0 0 1 187 74Z', c.cloud), i)));
  if (day) box.append(...[0, 3, 6].flatMap((n) => { const [x, y, w, hh] = HOUSES[n]; return range(2, (k) => piece('sc-smoke', [x + w * 0.72 - 3, y - hh - w * 0.52 - 11, 22, 22], '<circle cx="11" cy="11" r="11" fill="#FFFFFF"/>', k * 1.5 + n / 5)); }));
  else windows.forEach(([x, y], i) => box.append(piece('sc-win', [x, y, 22, 28], rect(0, 0, 22, 28, c.win), OFF_ORDER.indexOf(i))));
  box.append(...PINES.map(([x, y, s], i) => piece('sc-pine', [x - 80 * s, y - 212 * s, 160 * s, 262 * s],
    `<g transform="scale(${s}) translate(80 212)">${path('M0 -210L46 -120H22L64 -50H32L78 30H-78L-32 -50H-64L-22 -120H-46Z', c.pine)}${rect(-9, 28, 18, 22, c.pine)}</g>`, i)));
  if (claws) box.append(...range(3, (i) => piece('sc-claw is-wolf', [395 + i * 108, 250 + [27, 0, 36][i], 130, 385], path(CLAW, 'currentColor'), i)));
  return h('div', { class: `scene ${day ? 'is-day' : 'is-night'}${cls ? ` ${cls}` : ''}`, style: { background: c.sky }, 'aria-hidden': 'true' }, box);
}

/** 晚上的村子還亮著幾盞燈，0 到 1。 */
export function setLights(el, ratio) {
  const on = Math.ceil(windows.length * ratio);
  el.querySelectorAll('.sc-win').forEach((w) => w.classList.toggle('is-off', windows.length - Number(w.style.getPropertyValue('--i')) > on));
}

let back = null;
/** 整個遊戲共用的背景，白天和傳平板時在畫面後面。哪一張看得到由 data-stage 決定（dom.js 的 setStage）。 */
export function installScene() {
  back = h('div', { id: 'scene' }, createScene({ dim: 0.42 }), createScene({ day: true }));
  document.body.prepend(back);
}
export const setVillageLights = (ratio) => { if (back) setLights(back, ratio); };
/** 畫面上已經有自己的滿版背景（天亮）時，後面這張先收起來，不要兩張一起動。 */
export const coverScene = (on) => back?.classList.toggle('is-covered', on);
