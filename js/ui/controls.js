// 首頁用的控制項：加減、開關、多選一。

import { h } from './dom.js';

export function stepper({ label, value, min, max, onChange }) {
  const numText = h('span', { class: 'stepper-num' });
  const num = h('span', { class: 'stepper-value', 'aria-live': 'polite' }, numText);
  // 加減有自己的聲音，不用一般按鈕的
  const step = (sign, text, name) => h('button', {
    type: 'button', class: 'stepper-btn', 'data-own-sound': true, 'aria-label': `${label}${name}`, onClick: () => bump(sign),
  }, text);
  const minus = step(-1, '−', '減一');
  const plus = step(1, '＋', '加一');
  const el = h('div', { class: 'stepper', role: 'group', 'aria-label': label }, minus, num, plus);
  let cur = value;
  let lo = min;
  let hi = max;
  let shown = value;
  const paint = () => {
    // 數字變了就上下滾一下：變大從下面滾上來，變小從上面滾下來
    if (cur !== shown) {
      numText.classList.remove('roll-up', 'roll-down');
      void numText.offsetWidth;
      numText.classList.add(cur > shown ? 'roll-up' : 'roll-down');
      shown = cur;
    }
    numText.textContent = String(cur);
    minus.disabled = cur <= lo;
    plus.disabled = cur >= hi;
  };
  function bump(d) {
    const v = cur + d;
    if (v < lo || v > hi) return;
    cur = v;
    paint();
    onChange(cur);
  }
  paint();
  return {
    el,
    set(v, nlo = lo, nhi = hi) { cur = v; lo = nlo; hi = nhi; paint(); },
  };
}

export function toggleRow({ title, desc, value, onChange }) {
  const text = h('span', { class: 'toggle-desc' }, desc);
  const row = h('button', { type: 'button', class: 'toggle-row', role: 'switch', 'aria-checked': String(value) },
    h('span', { class: 'toggle-text' },
      h('span', { class: 'toggle-title' }, title),
      text),
    h('span', { class: 'switch', 'aria-hidden': 'true' }, h('span', { class: 'switch-knob' })));
  let cur = value;
  const paint = () => row.setAttribute('aria-checked', String(cur));
  row.addEventListener('click', () => { cur = !cur; paint(); onChange(cur); });
  return { el: row, set(v, { desc: d = null, disabled = false } = {}) { cur = v; row.disabled = disabled; if (d) text.textContent = d; paint(); } };
}

export function segmented({ label, options, value, onChange }) {
  const btns = options.map((o) => h('button', {
    type: 'button',
    class: 'seg-btn',
    'aria-pressed': String(o.value === value),
    onClick: () => {
      for (const b of btns) b.setAttribute('aria-pressed', 'false');
      btns[options.indexOf(o)].setAttribute('aria-pressed', 'true');
      el.style.setProperty('--at', String(options.indexOf(o)));
      onChange(o.value);
    },
  }, o.label));
  // 選中的那塊底會滑過去
  const el = h('div', {
    class: 'segmented', role: 'group', 'aria-label': label, style: { '--n': String(options.length), '--at': String(options.findIndex((o) => o.value === value)) },
  }, h('i', { class: 'seg-thumb', 'aria-hidden': 'true' }), btns);
  return el;
}

export function fold(title, ...body) {
  const count = h('span', { class: 'summary-count' });
  const el = h('details', { class: 'fold' },
    h('summary', { class: 'fold-summary' }, h('span', null, title), count),
    h('div', { class: 'fold-body' }, body));
  return { el, setCount(t) { count.textContent = t; } };
}
