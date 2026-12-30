// 共用的小工具：建立元素、頂部列、確認視窗、整頁底色。

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, sv);
          else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value' || k === 'disabled' || k === 'checked') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

/** 出錯了但遊戲要繼續走：不印錯誤內容，免得 console 洩漏晚上的事。只發一個事件，自動測試會聽。 */
export const hush = (error) => { window.dispatchEvent(new CustomEvent('hushed', { detail: error })); };

/** 一句話照標點分段：太長要換行時，在標點後面換，不會把一個詞拆成兩半。 */
export function phrases(text) {
  const parts = text.match(/[^，。：？！]*[，。：？！]+|[^，。：？！]+$/g) || [];
  return h('span', null, parts.map((t) => h('span', { class: 'phrase' }, t)));
}

/**
 * 整頁的底色：home 首頁（上面是黑的）、dark 傳平板、black 晚上、wolf 狼人贏，不給就是白天。
 * 瀏覽器的工具列也跟著變，晚上才不會有一條白的在發亮。
 */
export function setStage(stage = null) {
  const root = document.documentElement;
  if (stage) root.dataset.stage = stage;
  else delete root.dataset.stage;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).backgroundColor);
}

/** 遊戲中畫面的頂部列：左邊放進度或輪數，右邊固定是「選單」。 */
export function topbar(ctx, left) {
  return h('header', { class: 'topbar' },
    h('div', { class: 'topbar-left' }, left),
    h('span', { class: 'mute-tag' }, '主持人靜音中'),
    h('button', {
      type: 'button',
      class: 'menu-btn',
      'aria-label': '選單',
      'aria-haspopup': 'dialog',
      onClick: () => ctx.openMenu(),
    }, h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'menu-btn-text' }, '選單')));
}

/** 名字字數決定字級，長名字自動縮小，不讓排版跑掉。 */
export function nameStyle(name, maxPx, minPx, widthExpr) {
  const len = Math.max(1, Array.from(name).length);
  return {
    fontSize: `clamp(${minPx}px, calc(${widthExpr} / ${len}), ${maxPx}px)`,
  };
}

const openDialogs = new Set();
/** 被打斷時把還開著的視窗都當成取消。 */
export function closeDialogs() {
  for (const close of [...openDialogs]) close(null);
}

const DOUBLE_TAP_MS = 300; // 視窗剛跳出來的這段時間，按鈕先不算，免得連點直接選下去

/**
 * 視窗。choices：[{ label, value, primary }]，回傳被選的 value；點背景或按 Esc 回傳 null。
 * onOpen(close)：視窗打開後呼叫，可以自己決定什麼時候關。
 */
export function choose({ title, body, choices, dismissable = true, onOpen = null }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const openedAt = performance.now();
    let done = false;
    const close = (v) => {
      if (done) return;
      done = true;
      openDialogs.delete(close);
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
      resolve(v);
    };
    const tap = (v) => { if (performance.now() - openedAt > DOUBLE_TAP_MS) close(v); };
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissable) { e.preventDefault(); close(null); }
    };
    const btns = choices.map((c) => h('button', {
      type: 'button',
      class: c.primary ? 'btn btn-primary' : 'btn',
      onClick: () => tap(c.value),
    }, c.label));
    const panel = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('p', { class: 'dialog-title' }, title),
      body ? h(body instanceof Node ? 'div' : 'p', { class: 'dialog-body' }, body instanceof Node ? body : phrases(body)) : null,
      h('div', { class: `dialog-actions${choices.length > 2 ? ' stacked' : ''}` }, btns));
    const wrap = h('div', {
      class: 'overlay',
      onClick: (e) => { if (e.target === wrap && dismissable) tap(null); },
    }, panel);
    document.addEventListener('keydown', onKey, true);
    document.body.append(wrap);
    openDialogs.add(close);
    const first = btns.find((b) => b.classList.contains('btn-primary')) || btns[0];
    first?.focus({ preventScroll: true });
    onOpen?.(close);
  });
}

export async function confirm({ title, body, ok = '確定', cancel = '取消' }) {
  const v = await choose({
    title,
    body,
    choices: [
      { label: cancel, value: false },
      { label: ok, value: true, primary: true },
    ],
  });
  return v === true;
}
