// 按鈕的手感：手指一碰到就壓下去，放開才彈回來。
// 不用 CSS 的 :active：iPad 上點很快時，:active 可能只出現一格，看起來像沒反應。這裡保證至少壓著 PRESS_MIN_MS。
// 壓下去和彈回來都是 CSS 的 transition，按到一半放開也會從當下的位置接著走，不會跳。
// 只有畫面，沒有聲音和震動，所以晚上也能用。

import { PRESS_MIN_MS } from '../config.js';

const TARGET = 'button, summary';

export function installPress() {
  let now = null; // { el, id, at, box }
  const ups = new WeakMap(); // 每顆放開過幾次
  const release = () => {
    if (!now) return;
    const { el, at } = now;
    now = null;
    const again = performance.now();
    let up = ups.get(el) || 0;
    ups.set(el, up += 1);
    // 同一顆又被按下去的話，上一次的放開就不算
    setTimeout(() => { if (now?.el !== el && ups.get(el) === up) el.classList.remove('is-down'); },
      Math.max(0, PRESS_MIN_MS - (again - at)));
  };
  document.addEventListener('pointerdown', (e) => {
    const el = e.target instanceof Element ? e.target.closest(TARGET) : null;
    release();
    if (!el || el.disabled || e.button > 0) return;
    now = { el, id: e.pointerId, at: performance.now() };
    el.classList.add('is-down');
  }, { capture: true, passive: true });
  // 滑出去就彈回來：放開不會算
  document.addEventListener('pointermove', (e) => {
    if (!now || e.pointerId !== now.id) return;
    const r = now.box || (now.box = now.el.getBoundingClientRect()); // 只量一次，每次都量會拖慢
    const far = 24;
    if (e.clientX < r.left - far || e.clientX > r.right + far || e.clientY < r.top - far || e.clientY > r.bottom + far) release();
  }, { capture: true, passive: true });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, (e) => { if (now?.id === e.pointerId) release(); }, { capture: true, passive: true });
  window.addEventListener('blur', release);
}
