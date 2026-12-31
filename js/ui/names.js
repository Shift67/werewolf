// 首頁的名字清單：號碼加名字，按住右邊的把手拖動可以換順序。寬的畫面排成兩欄，號碼往下數再換到右邊。

import { h } from './dom.js';
import { cleanName, cutName, fillEmptyName } from '../game.js';

const IME_MS = 100; // 選完字之後這麼久內的 Enter，是選字用的，不是要換下一格

/**
 * getNames()：目前每個人的名字；setName(i, 文字)：打字時就更新；
 * commit()：一格打完了；reorder(order)：換順序，order 是原本的索引。
 */
export function createNames({ getNames, setName, commit, reorder }) {
  const list = h('ol', { class: 'names' });
  const inputs = () => [...list.querySelectorAll('.name-input')];
  const fitAll = () => fitInputs(inputs());
  window.addEventListener('resize', fitAll);

  function finish(i, input) {
    const v = cleanName(input.value) || fillEmptyName(getNames(), i);
    if (input.value !== v) input.value = v;
    setName(i, v);
    fitInput(input);
    commit();
  }

  function render() {
    const names = getNames();
    list.style.setProperty('--rows', String(Math.ceil(names.length / 2)));
    list.replaceChildren(...names.map((name, i) => row(name, i, names.length)));
    fitAll();
  }

  function row(name, i, n) {
    let composing = false; // 正在用注音之類的輸入法選字
    let composedAt = -1e9;
    // 用 textarea：長名字會自動換行、整個名字都看得到（按 Enter 不會換行，而是跳到下一格）
    const input = h('textarea', {
      class: 'name-input',
      rows: '1',
      value: name,
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: i === n - 1 ? 'done' : 'next',
      'aria-label': `第 ${i + 1} 位的名字`,
    });
    const limit = () => {
      const flat = cutName(input.value.replace(/[\r\n]+/g, ''));
      if (flat !== input.value) input.value = flat;
      fitInput(input);
    };
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; composedAt = performance.now(); limit(); setName(i, input.value); });
    // 按 Enter 選字時 Safari 會先說選完了，才送出 Enter。不分辨的話，名字打到一半就跳到下一個人
    const choosing = () => composing || performance.now() - composedAt < IME_MS;
    const goNext = () => { const next = inputs()[i + 1]; if (next) next.focus(); else input.blur(); };
    input.addEventListener('input', (e) => {
      if (composing) fitInput(input); else limit();
      setName(i, input.value);
      // 有些螢幕鍵盤的 Enter 認不出來，會直接變成換行
      if ((e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') && !choosing()) goNext();
    });
    input.addEventListener('blur', () => finish(i, input));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || choosing()) return;
      e.preventDefault();
      goNext();
    });
    const handle = h('span', { class: 'drag-handle', role: 'button', tabindex: '-1', 'aria-label': `拖曳調整第 ${i + 1} 位的順序` },
      h('i'), h('i'), h('i'));
    const li = h('li', { class: 'name-row', dataset: { index: String(i) } },
      h('span', { class: 'seat-no', 'aria-hidden': 'true' }, String(i + 1)), input, handle);
    handle.addEventListener('pointerdown', (e) => startDrag(e, li));
    return li;
  }

  /** 拖曳：這一格跟著手指，其他格讓位。放開後照新的順序存起來。 */
  function startDrag(e, li) {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const handle = e.currentTarget;
    try { handle.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    const rows = () => [...list.children];
    const box = li.getBoundingClientRect();
    const grab = [e.clientX - box.left, e.clientY - box.top];
    const at = [e.clientX, e.clientY];
    let raf = 0;
    li.classList.add('dragging');

    const place = () => {
      const base = list.getBoundingClientRect();
      const x = at[0] - base.left - grab[0];
      const y = at[1] - base.top - grab[1];
      // 離哪一格最近就換到哪一格（offsetLeft、offsetTop 不受 transform 影響）
      const far = (r) => (r.offsetLeft - x) ** 2 + (r.offsetTop - y) ** 2;
      const all = rows();
      const target = all.reduce((best, r) => (far(r) < far(best) ? r : best), all[0]);
      // 只搬其他格，不搬手指按著的這一格：一搬動，手指就跟丟了
      const from = all.indexOf(li);
      const to = all.indexOf(target);
      if (to > from) li.before(...all.slice(from + 1, to + 1));
      else if (to < from) li.after(...all.slice(to, from));
      li.style.transform = `translate(${x - li.offsetLeft}px, ${y - li.offsetTop}px)`;
    };
    // 拖到畫面上下邊緣時自動捲動
    const loop = () => {
      const top = 72;
      const bottom = window.innerHeight - 170;
      const dy = at[1] < top ? -Math.ceil((top - at[1]) / 6) : at[1] > bottom ? Math.ceil((at[1] - bottom) / 6) : 0;
      if (dy) { window.scrollBy(0, dy); place(); }
      raf = requestAnimationFrame(loop);
    };
    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      at[0] = ev.clientX;
      at[1] = ev.clientY;
      place();
    };
    const onEnd = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(raf);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onEnd);
      document.removeEventListener('pointercancel', onEnd);
      li.classList.remove('dragging');
      li.style.transform = '';
      reorder(rows().map((r) => Number(r.dataset.index)));
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onEnd);
    document.addEventListener('pointercancel', onEnd);
    raf = requestAnimationFrame(loop);
  }

  /** 名字重複的那幾格加粗框。 */
  function markDuplicates() {
    const clean = getNames().map(cleanName);
    inputs().forEach((inp, i) => {
      inp.classList.toggle('is-dup', !!clean[i] && clean.indexOf(clean[i]) !== clean.lastIndexOf(clean[i]));
    });
  }

  return { el: list, render, markDuplicates, destroy() { window.removeEventListener('resize', fitAll); } };
}

/** 名字欄位的高度跟著內容長：名字長就多一行，不會被截掉。全部先量完再一起改，畫面只要重排一次。 */
function fitInputs(els) {
  const list = els.filter((el) => el.isConnected);
  list.forEach((el) => { el.style.height = 'auto'; });
  const heights = list.map((el) => el.scrollHeight + el.offsetHeight - el.clientHeight);
  list.forEach((el, i) => { el.style.height = `${heights[i]}px`; });
}
const fitInput = (el) => fitInputs([el]);
