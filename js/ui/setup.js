// SETUP 首頁：第一眼只有人數、名字和開始；其他設定收在「規則」裡。

import { credit } from './credit.js';
import { h } from './dom.js';
import { createCaption } from './caption.js';
import { createSeatMap } from './seatmap.js';
import { TALK_OPTIONS } from '../config.js';
import { sayLines, stopVoice, setForced } from '../voice.js';
import {
  MIN_PLAYERS, MAX_PLAYERS, NAME_MAX, ROLES, ROLE_LABEL, cleanName, fillEmptyName, preset, maxWolves,
  roleCounts, validateRoles, validateNames, evenAngles, normAngle, renumberNames, ringOrder,
} from '../game.js';

const CURTAIN_MS = 180;

function stepper({ label, value, min, max, onChange, big = false, unit = '' }) {
  const numText = h('span', { class: 'stepper-num' });
  const num = h('span', { class: 'stepper-value', 'aria-live': 'polite' }, numText);
  const minus = h('button', { type: 'button', class: 'stepper-btn', 'aria-label': `${label}減一` }, '−');
  const plus = h('button', { type: 'button', class: 'stepper-btn', 'aria-label': `${label}加一` }, '＋');
  const el = h('div', { class: `stepper${big ? ' stepper-big' : ''}`, role: 'group', 'aria-label': label },
    minus, num, plus);
  let cur = value;
  let lo = min;
  let hi = max;
  let shown = value;
  const paint = () => {
    // 數字變了就上下滾一下（150ms）：變大從下面滾上來，變小從上面滾下來
    if (cur !== shown) {
      numText.classList.remove('roll-up', 'roll-down');
      void numText.offsetWidth;
      numText.classList.add(cur > shown ? 'roll-up' : 'roll-down');
      shown = cur;
    }
    numText.textContent = unit ? `${cur} ${unit}` : String(cur);
    minus.disabled = cur <= lo;
    plus.disabled = cur >= hi;
  };
  minus.addEventListener('click', () => { if (cur > lo) { cur--; paint(); onChange(cur); } });
  plus.addEventListener('click', () => { if (cur < hi) { cur++; paint(); onChange(cur); } });
  paint();
  return {
    el,
    set(v, nlo = lo, nhi = hi) { cur = v; lo = nlo; hi = nhi; paint(); },
  };
}

function toggleRow({ title, desc, value, onChange }) {
  const sw = h('span', { class: 'switch', 'aria-hidden': 'true' }, h('span', { class: 'switch-knob' }));
  const row = h('button', {
    type: 'button',
    class: 'toggle-row',
    role: 'switch',
    'aria-checked': String(value),
  },
  h('span', { class: 'toggle-text' },
    h('span', { class: 'toggle-title' }, title),
    h('span', { class: 'toggle-desc' }, desc)),
  sw);
  let cur = value;
  const paint = () => row.setAttribute('aria-checked', String(cur));
  row.addEventListener('click', () => { cur = !cur; paint(); onChange(cur); });
  return { el: row, set(v) { cur = v; paint(); } };
}

function segmented({ label, options, value, onChange }) {
  const btns = options.map((o) => h('button', {
    type: 'button',
    class: 'seg-btn',
    'aria-pressed': String(o.value === value),
    onClick: () => {
      for (const b of btns) b.setAttribute('aria-pressed', 'false');
      btns[options.indexOf(o)].setAttribute('aria-pressed', 'true');
      onChange(o.value);
    },
  }, o.label));
  return h('div', { class: 'segmented', role: 'group', 'aria-label': label }, btns);
}

export function mount(root, ctx) {
  const s = ctx.getSettings();
  const save = () => ctx.saveSettings(s);

  // ---------- 玩家 ----------
  const countStepper = stepper({
    label: '人數',
    value: s.count,
    min: MIN_PLAYERS,
    max: MAX_PLAYERS,
    big: true,
    unit: '人',
    onChange: (n) => setCount(n),
  });

  const namesList = h('ol', { class: 'names' });

  // ---------- 座位 ----------
  // 平板平放在桌子中間，把每個人拖到實際坐的方向。拖過別人，號碼會跟著改，永遠是順時針。
  const seatMap = createSeatMap({
    editable: true,
    label: '座位（拖動調整每個人坐的位置）',
    center: h('p', { class: 'seat-note' }, '平板'),
    onMove: (i, angle) => {
      const angles = s.angles.slice();
      angles[i] = normAngle(angle);
      const order = ringOrder(angles);
      const vis = visibleNames();
      s.names = renumberNames([...order.map((k) => vis[k]), ...s.names.slice(s.count)]);
      s.angles = order.map((k) => angles[k]);
      save();
      renderNames();
      refresh();
    },
  });
  const seats = h('details', { class: 'fold' },
    h('summary', { class: 'fold-summary' }, h('span', null, '座位')),
    h('div', { class: 'fold-body' },
      h('p', { class: 'field-hint' }, '沒有平均坐開的話，把名字拖到實際坐的位置。'),
      h('div', { class: 'seat-setup' }, seatMap.el)));

  function paintSeats() {
    seatMap.set({
      names: visibleNames().map((n, i) => cleanName(n) || fillEmptyName(visibleNames(), i)),
      angles: s.angles,
      faceOut: true,
    });
  }

  function visibleNames() {
    return s.names.slice(0, s.count);
  }

  function setCount(n) {
    s.count = n;
    s.angles = evenAngles(n); // 人數變了，重新平均排一圈
    // 加回來的名字如果跟現有的撞名，換成預設名
    const vis = visibleNames();
    for (let i = 0; i < vis.length; i++) {
      const clean = cleanName(vis[i]);
      const dup = vis.slice(0, i).map(cleanName).includes(clean);
      if (!clean || dup) s.names[i] = fillEmptyName(s.names.slice(0, s.count), i);
    }
    // 改人數時，狼人數和第一晚不殺人回到這個人數的預設值
    const p = preset(n);
    s.wolves = p.wolves;
    s.rules.safeFirst = p.safeFirst;
    safeRow.set(p.safeFirst);
    save();
    renderNames();
    refresh();
  }

  function commitName(i, input) {
    let v = cleanName(input.value);
    if (!v) v = fillEmptyName(visibleNames(), i);
    s.names[i] = v;
    if (input.value !== v) input.value = v;
    fitNameInput(input);
    save();
    refresh();
  }

  function renderNames() {
    namesList.replaceChildren();
    visibleNames().forEach((name, i) => {
      let composing = false;
      // 用 textarea：長名字會自動換行、整個名字都看得到（按 Enter 不會換行，而是跳到下一格）
      const input = h('textarea', {
        class: 'name-input',
        rows: '1',
        value: name,
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: i === s.count - 1 ? 'done' : 'next',
        'aria-label': `第 ${i + 1} 位的名字`,
      });
      const limit = () => {
        const flat = input.value.replace(/[\r\n]+/g, '');
        const chars = Array.from(flat);
        const v = chars.length > NAME_MAX ? chars.slice(0, NAME_MAX).join('') : flat;
        if (v !== input.value) input.value = v;
        fitNameInput(input);
      };
      input.addEventListener('compositionstart', () => { composing = true; });
      input.addEventListener('compositionend', () => { composing = false; limit(); s.names[i] = input.value; refresh(); });
      input.addEventListener('input', () => {
        if (!composing) limit(); else fitNameInput(input);
        s.names[i] = input.value;
        refresh();
      });
      input.addEventListener('change', () => commitName(i, input));
      input.addEventListener('blur', () => commitName(i, input));
      input.addEventListener('focus', () => input.select());
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || composing || e.isComposing) return;
        e.preventDefault();
        const next = namesList.querySelectorAll('.name-input')[i + 1];
        if (next) next.focus(); else input.blur();
      });
      const handle = h('span', {
        class: 'drag-handle',
        role: 'button',
        tabindex: '-1',
        'aria-label': `拖曳調整第 ${i + 1} 位的座位`,
      }, h('i'), h('i'), h('i'));
      handle.addEventListener('pointerdown', (e) => startDrag(e, row));
      const row = h('li', { class: 'name-row', dataset: { index: String(i) } },
        h('span', { class: 'seat-no', 'aria-hidden': 'true' }, String(i + 1)),
        input,
        handle);
      namesList.append(row);
    });
    fitAllNames();
  }

  const fitAllNames = () => namesList.querySelectorAll('.name-input').forEach(fitNameInput);
  window.addEventListener('resize', fitAllNames);

  // 拖曳排序：按住右邊的把手上下拖，放開後依新的順序存起來
  function startDrag(e, row) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const handle = e.currentTarget;
    try { handle.setPointerCapture(e.pointerId); } catch { /* 略過 */ }
    const rows = () => Array.from(namesList.children);
    const slot0 = rows()[0].offsetTop;
    const stride = rows().length > 1 ? rows()[1].offsetTop - slot0 : row.offsetHeight;
    const grab = e.clientY - row.getBoundingClientRect().top;
    let lastY = e.clientY;
    let raf = 0;
    row.classList.add('dragging');

    const place = () => {
      const listTop = namesList.getBoundingClientRect().top;
      const want = lastY - listTop - grab; // 這一列希望的 top（相對清單）
      const n = rows().length;
      const target = Math.max(0, Math.min(n - 1, Math.round((want - slot0) / stride)));
      const cur = rows().indexOf(row);
      if (target !== cur) {
        const ref = rows().filter((r) => r !== row)[target] || null;
        namesList.insertBefore(row, ref);
      }
      row.style.transform = `translateY(${want - row.offsetTop}px)`;
    };
    const scrollLoop = () => {
      const edge = 72;
      const vh = window.innerHeight;
      let dy = 0;
      if (lastY < edge) dy = -Math.ceil((edge - lastY) / 6);
      else if (lastY > vh - edge - 120) dy = Math.ceil((lastY - (vh - edge - 120)) / 6);
      if (dy) { window.scrollBy(0, dy); place(); }
      raf = requestAnimationFrame(scrollLoop);
    };
    const onMove = (ev) => { lastY = ev.clientY; place(); };
    const onEnd = () => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      row.classList.remove('dragging');
      row.style.transform = '';
      const order = rows().map((r) => Number(r.dataset.index));
      const vis = visibleNames();
      const reordered = order.map((idx) => vis[idx]);
      s.names = renumberNames([...reordered, ...s.names.slice(s.count)]);
      save();
      renderNames();
      refresh();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
    raf = requestAnimationFrame(scrollLoop);
  }

  // ---------- 規則 ----------
  const wolfStepper = stepper({
    label: '狼人數',
    value: s.wolves,
    min: 1,
    max: maxWolves(s.count),
    onChange: (v) => { s.wolves = v; save(); refresh(); },
  });
  const roleSummary = h('p', { class: 'role-summary', 'aria-live': 'polite' });
  const safeRow = toggleRow({
    title: '第一晚不殺人',
    desc: '第一晚狼人只認同伴，女巫不用藥，預言家照樣查。人少時建議開。',
    value: s.rules.safeFirst,
    onChange: (v) => { s.rules.safeFirst = v; save(); },
  });
  const revealRow = toggleRow({
    title: '出局時公開身分',
    desc: '開：有人出局時，主持人會說出他的身分。',
    value: s.rules.reveal,
    onChange: (v) => { s.rules.reveal = v; save(); },
  });
  const cap = createCaption('caption-test');
  const testBtn = h('button', {
    type: 'button',
    class: 'btn btn-block',
    onClick: async () => {
      testBtn.disabled = true;
      await ctx.unlock();
      setForced(true); // 就算白天靜音過，試聽也要有聲音
      await sayLines(['test']);
      setForced(false);
      testBtn.disabled = false;
    },
  }, '試聽主持人');

  const ruleCount = h('span', { class: 'summary-count' });
  const rules = h('details', { class: 'fold' },
    h('summary', { class: 'fold-summary' }, h('span', null, '規則'), ruleCount),
    h('div', { class: 'fold-body' },
      h('div', { class: 'role-field' }, h('span', { class: 'role-label' }, '狼人'), wolfStepper.el),
      roleSummary,
      revealRow.el,
      safeRow.el,
      h('div', { class: 'rule-block' },
        h('div', { class: 'toggle-text' },
          h('span', { class: 'toggle-title' }, '晚上速度'),
          h('span', { class: 'toggle-desc' }, '每個角色睜眼多久。時間固定，做完了也會等到時間到。')),
        segmented({
          label: '晚上速度',
          options: [{ label: '標準', value: 'normal' }, { label: '快', value: 'fast' }],
          value: s.rules.speed,
          onChange: (v) => { s.rules.speed = v; save(); },
        })),
      h('div', { class: 'rule-block' },
        h('div', { class: 'toggle-text' },
          h('span', { class: 'toggle-title' }, '發言時間'),
          h('span', { class: 'toggle-desc' }, '時間到會提醒，不會自動換人。')),
        segmented({
          label: '發言時間',
          options: TALK_OPTIONS.map((v) => ({ label: v ? `${v} 秒` : '不限時', value: v })),
          value: s.rules.talk,
          onChange: (v) => { s.rules.talk = v; save(); },
        })),
      h('div', { class: 'test-voice' }, testBtn, cap.el)));

  // ---------- 開始 ----------
  const reason = h('p', { class: 'start-reason', 'aria-live': 'polite' });
  let starting = false;
  const startBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    onClick: () => {
      // iPad 上點按鈕不一定會讓輸入框失焦，這裡統一整理一次名字
      const vis = visibleNames();
      vis.forEach((n, i) => {
        const c = cleanName(n);
        s.names[i] = c || fillEmptyName(s.names.slice(0, s.count), i);
      });
      save();
      if (!check().ok) { refresh(); return; }
      if (starting) return;
      starting = true;
      const unlocked = ctx.unlock(); // iOS 要在點擊當下初始化聲音
      // 先落下全黑舞台，再進第一個交接畫面
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const minWait = new Promise((r) => setTimeout(r, reduced ? 0 : CURTAIN_MS));
      if (!reduced) {
        document.body.append(h('div', { class: 'curtain', 'aria-hidden': 'true' }));
        document.documentElement.dataset.stage = 'dark';
      }
      Promise.all([minWait, ctx.texturesReady(), unlocked]).then(() => {
        document.querySelectorAll('.curtain').forEach((c) => c.remove());
        ctx.start();
        if (ctx.store.get().screen === 'SETUP') {
          starting = false;
          delete document.documentElement.dataset.stage;
        }
      });
    },
  }, '開始');

  function check() {
    const v = validateRoles(s.count, s.wolves);
    if (!v.ok) return v;
    return validateNames(visibleNames().map((n, i) => cleanName(n) || fillEmptyName(s.names.slice(0, s.count), i)));
  }

  function refresh() {
    wolfStepper.set(s.wolves, 1, maxWolves(s.count));
    const c = roleCounts(s.count, s.wolves);
    roleSummary.textContent = ROLES.map((r) => `${ROLE_LABEL[r]} ${c[r]} 人`).join(' · ');
    ruleCount.textContent = `${s.wolves} 狼 ${s.count - s.wolves} 好人`;
    // 重複的名字加框提示
    const vis = visibleNames().map(cleanName);
    namesList.querySelectorAll('.name-input').forEach((inp, i) => {
      const dup = vis[i] && vis.indexOf(vis[i]) !== i;
      const dupEarlier = vis[i] && vis.lastIndexOf(vis[i]) !== i;
      inp.classList.toggle('is-dup', !!(dup || dupEarlier));
    });
    paintSeats();
    const ok = check();
    startBtn.disabled = !ok.ok;
    reason.textContent = ok.reason;
  }

  root.append(
    h('div', { class: 'setup' },
      h('h1', { class: 'setup-title' }, '狼人殺'),
      h('p', { class: 'setup-lead' }, '平板就是主持人，放在桌子中間。'),
      h('section', { class: 'section', 'aria-label': '玩家' },
        countStepper.el,
        h('p', { class: 'field-hint' }, '照實際坐的位置，順時針排好。主持人只念號碼。'),
        namesList),
      h('section', { class: 'section section-last' }, seats, rules),
      credit()),
    h('footer', { class: 'start-bar' }, reason, startBtn));

  renderNames();
  refresh();

  return {
    destroy: () => {
      cap.destroy();
      seatMap.destroy();
      stopVoice();
      window.removeEventListener('resize', fitAllNames);
    },
    update: () => refresh(),
  };
}

/** 名字欄位的高度跟著內容長：名字長就多一行，不會被截掉。 */
function fitNameInput(el) {
  if (!el.isConnected) return;
  el.style.height = 'auto';
  const border = el.offsetHeight - el.clientHeight;
  el.style.height = `${el.scrollHeight + border}px`;
}
