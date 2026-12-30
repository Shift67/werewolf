// 座位圖：平板平放在桌子中間，每個玩家是桌邊的一個點，放在他實際坐的方向。
// - 點和名字之間一條垂直於圓周的線（從點往外），名字接在線的外側。
// - 按住點或名字拖動，放哪裡就停哪裡；不會自動推開，疊在一起也照樣顯示。
// - 拖動時只更新那一個人的角度（requestAnimationFrame 跟手），其他人不動、沒有過渡動畫，不會跳。
// - 「名字轉向每個人」開啟時，名字轉向坐在那一邊的人，平板不用轉來轉去。
// - 每個人是「號碼加名字」，號碼比名字大，因為語音只念號碼。
// - 角度：0° 是螢幕上方，順時針增加；180° 是螢幕下方。

import { h } from './dom.js';
import { ROLE_LABEL, WOLF, normAngle, num } from '../game.js';

const TAP_SLOP = 6;

/** 角度（0° 在上方、順時針）→ 相對中心的座標。 */
function polar(angle, r) {
  const t = (angle * Math.PI) / 180;
  return [r * Math.sin(t), -r * Math.cos(t)];
}

/** 長名字縮小一點，才不會為了一個人把整張桌子壓小。 */
function nameScale(name) {
  const len = Array.from(name).length;
  return len <= 5 ? null : len <= 10 ? '0.86em' : '0.76em';
}

/** 從中心看某一點的角度。 */
function angleOf(dx, dy) {
  return normAngle((Math.atan2(dx, -dy) * 180) / Math.PI);
}

/**
 * editable：可以拖動。onMove(id, angle)：拖完放開時呼叫。
 * center：放在桌子中間的元素（輪到誰、平板示意圖等）。
 */
export function createSeatMap({ editable = false, onMove = null, center = null, label = '座位' } = {}) {
  // 桌邊一圈就是倒數：時間越少，亮的那一段越短
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  ring.setAttribute('class', 'seatmap-ring');
  ring.append(arc);
  let left = null; // 倒數剩下的比例，null 是沒有倒數
  const table = h('div', { class: 'seatmap-table', 'aria-hidden': 'true' }, ring);
  const centerSlot = h('div', { class: 'seatmap-center' }, center);
  const list = h('ol', { class: 'seatmap-seats', 'aria-label': label });
  const el = h('div', { class: `seatmap${editable ? ' is-editable' : ''}` }, table, centerSlot, list);

  let data = { names: [], angles: [], current: null, out: [], roles: {}, faceOut: true };
  let seats = [];
  let geo = null;
  const live = []; // 拖動中的角度（還沒放開），放開前以它為準

  function build() {
    seats = data.names.map((name, id) => {
      const tag = h('span', { class: 'seat-tag' },
        h('span', { class: `seat-num${num(id) === 6 || num(id) === 9 ? ' is-marked' : ''}` }, String(num(id))),
        h('span', { class: 'seat-name', style: { fontSize: nameScale(name) } }, name));
      const labelEl = h('span', { class: 'seat-label' }, tag);
      const hit = h('span', { class: 'seat-hit', 'aria-hidden': 'true' });
      const li = h('li', { class: 'seat', dataset: { id: String(id) } },
        h('i', { class: 'seat-stem', 'aria-hidden': 'true' }),
        h('i', { class: 'seat-pin', 'aria-hidden': 'true' }),
        hit,
        labelEl);
      if (editable) {
        labelEl.setAttribute('role', 'button');
        labelEl.setAttribute('tabindex', '0');
        labelEl.setAttribute('aria-label', `${name}，拖動調整座位`);
        hit.addEventListener('pointerdown', (e) => startDrag(e, id));
        labelEl.addEventListener('pointerdown', (e) => startDrag(e, id));
        labelEl.addEventListener('keydown', (e) => {
          // 鍵盤：左右鍵逆時針／順時針移動 5°
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          onMove?.(id, normAngle(data.angles[id] + (e.key === 'ArrowRight' ? 5 : -5)));
        });
      }
      return li;
    });
    list.replaceChildren(...seats);
  }

  function paintSeat(li, id) {
    const isOut = data.out.includes(id);
    li.classList.toggle('is-out', isOut);
    li.classList.toggle('is-current', id === data.current);
    if (id === data.current) li.setAttribute('aria-current', 'true');
    else li.removeAttribute('aria-current');
    const tag = li.querySelector('.seat-tag');
    // 出局的人蓋「出局」章；這局有公開身分的話，章上直接寫他的身分
    const role = data.roles[id];
    const text = !isOut ? '' : role ? ROLE_LABEL[role] : '出局';
    const stamp = tag.querySelector('.seat-stamp');
    if ((stamp?.textContent || '') === text) return;
    stamp?.remove();
    tag.querySelector('.seat-out-note')?.remove();
    if (!text) return;
    tag.append(
      h('span', { class: `stamp stamp-mini seat-stamp${role === WOLF ? ' is-wolf' : ''}`, 'aria-hidden': 'true' }, text),
      h('span', { class: 'sr-only seat-out-note' }, `（已出局${role ? `，${text}` : ''}）`),
    );
  }

  /** 把一個人擺到某個角度：整組轉過去，名字依設定轉向坐的人或保持正的。 */
  function place(li, angle) {
    const tag = li.querySelector('.seat-tag');
    const w = tag.offsetWidth;
    const hgt = tag.offsetHeight;
    const rad = (angle * Math.PI) / 180;
    const ext = data.faceOut
      ? hgt / 2 + 2
      : Math.abs((w / 2) * Math.sin(rad)) + Math.abs((hgt / 2) * Math.cos(rad)) + 2;
    li.style.setProperty('--a', `${angle}deg`);
    li.style.setProperty('--ext', `${ext}px`);
    li.style.setProperty('--tr', data.faceOut ? '180deg' : `${-angle}deg`);
    li.dataset.angle = String(Math.round(angle * 10) / 10);
  }

  function layout() {
    const w = el.clientWidth;
    const hgt = el.clientHeight;
    if (!w || !hgt || !seats.length) return null;
    const size = Math.min(w, hgt);
    const wide = size >= 520;
    el.classList.toggle('is-wide', wide);
    el.style.setProperty('--seat-font', `${wide ? 18 : 14}px`);
    const L = Math.round(Math.max(18, Math.min(34, size * 0.045))); // 線的長度
    // 人多時名字可以用的寬度變窄，長名字多換幾行，才不會跟隔壁疊在一起
    const room = (2 * Math.PI * (size / 2 - 40)) / seats.length - 8;
    el.style.setProperty('--tag-w', `${Math.round(Math.min(wide ? 150 : 110, Math.max(48, room)))}px`);
    // 名字轉向每個人：名字沿著桌緣擺，往外只佔一個名字的高度，桌子大小跟大家坐哪裡無關（拖動後桌子不會變大變小）
    // 名字都是正的：左右兩邊要讓出整個名字寬，所以逐一算出「這個人的名字剛好碰到畫面邊」的半徑，取最小的
    let r = Math.min(w, hgt) / 2;
    if (data.faceOut) {
      const tagH = Math.max(...seats.map((li) => li.querySelector('.seat-tag').offsetHeight), 20);
      r = Math.min(w, hgt) / 2 - L - tagH - 14; // 多留一點給蓋在下緣的「出局」章
    } else seats.forEach((li, id) => {
      const tag = li.querySelector('.seat-tag');
      const tw = tag.offsetWidth;
      const th = tag.offsetHeight;
      const a = ((live[id] ?? data.angles[id]) * Math.PI) / 180;
      const sin = Math.abs(Math.sin(a));
      const cos = Math.abs(Math.cos(a));
      // 名字中心離桌緣多遠，以及名字在畫面上佔的半寬、半高
      const ext = data.faceOut ? th / 2 + 2 : (tw / 2) * sin + (th / 2) * cos + 2;
      const hx = data.faceOut ? (tw / 2) * cos + (th / 2) * sin : tw / 2;
      const hy = data.faceOut ? (tw / 2) * sin + (th / 2) * cos : th / 2;
      if (sin > 0.01) r = Math.min(r, (w / 2 - hx - 4) / sin - L - ext);
      if (cos > 0.01) r = Math.min(r, (hgt / 2 - hy - 4) / cos - L - ext);
    });
    const R = Math.max(50, r);
    el.style.setProperty('--R', `${R}px`);
    el.style.setProperty('--L', `${L}px`);
    table.style.width = `${R * 2}px`;
    table.style.height = `${R * 2}px`;
    seats.forEach((li, id) => place(li, live[id] ?? data.angles[id]));
    geo = { cx: w / 2, cy: hgt / 2, r: R, wide, inner: Math.max(50, R - 16) };
    paintRing();
    return geo;
  }

  function paintRing() {
    ring.classList.toggle('is-on', left != null);
    if (left == null || !geo) return;
    const size = geo.r * 2;
    const r = geo.r - 3;
    const all = 2 * Math.PI * r;
    if (ring.getAttribute('width') !== String(size)) {
      ring.setAttribute('width', String(size));
      ring.setAttribute('height', String(size));
      for (const [k, v] of [['cx', geo.r], ['cy', geo.r], ['r', r]]) arc.setAttribute(k, String(v));
      arc.style.strokeDasharray = String(all);
    }
    arc.style.strokeDashoffset = String(all * (1 - left));
  }

  /** 倒數剩下的比例（0 到 1），null 是不顯示。 */
  function setProgress(v) {
    left = v;
    paintRing();
  }

  function set(next) {
    const rebuild = !seats.length || next.names.length !== data.names.length
      || next.names.some((n, i) => n !== data.names[i]);
    data = { ...data, ...next, out: next.out || [], roles: next.roles || {} };
    el.classList.toggle('face-out', !!data.faceOut);
    if (rebuild) build();
    seats.forEach((li, id) => paintSeat(li, id));
    return layout();
  }

  // ---------- 拖動：只動這一個人 ----------
  function startDrag(e, id) {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    const li = seats[id];
    const rect = el.getBoundingClientRect();
    const start = [e.clientX, e.clientY];
    let moved = false;
    let raf = 0;
    try { target.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    const onMovePtr = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < TAP_SLOP) return;
      if (!moved) {
        moved = true;
        li.classList.add('is-dragging');
      }
      live[id] = angleOf(ev.clientX - rect.left - rect.width / 2, ev.clientY - rect.top - rect.height / 2);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (live[id] != null) place(li, live[id]); });
    };
    const onEnd = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      target.removeEventListener('pointermove', onMovePtr);
      target.removeEventListener('pointerup', onEnd);
      target.removeEventListener('pointercancel', onEnd);
      cancelAnimationFrame(raf);
      li.classList.remove('is-dragging');
      const angle = live[id];
      live[id] = undefined;
      if (moved && angle != null && ev.type === 'pointerup') {
        data.angles = data.angles.slice();
        data.angles[id] = angle; // 先原地停好，等外面存檔後再重畫也不會跳
        place(li, angle);
        onMove?.(id, angle);
      } else {
        place(li, data.angles[id]);
      }
    };
    target.addEventListener('pointermove', onMovePtr);
    target.addEventListener('pointerup', onEnd);
    target.addEventListener('pointercancel', onEnd);
  }

  let ro = null;
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => layout());
    ro.observe(el);
  }

  return {
    el,
    center: centerSlot,
    set,
    setProgress,
    layout,
    geo: () => geo,
    destroy() { ro?.disconnect(); },
  };
}

/** 交接畫面用的小座位圖：一圈點點，下一個要拿平板的人那一點亮起來。 */
export function seatDots(angles, target) {
  const dots = angles.map((a, id) => {
    const [x, y] = polar(a, 46);
    return h('i', {
      class: `seat-dot${id === target ? ' is-target' : ''}`,
      style: { '--x': `${x}px`, '--y': `${y}px` },
    });
  });
  return h('div', { class: 'seat-dots', 'aria-hidden': 'true' }, h('i', { class: 'seat-dots-table' }), dots);
}
