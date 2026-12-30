// SETUP 首頁：上面是黑夜（遊戲名、人數、狼人、一人一張的牌），下面是白天（名字、試聽、座位、規則）。
// 按「開始」時黑色從上下闔起來，接到傳平板的全黑畫面。

import { credit } from './credit.js';
import { h, setStage } from './dom.js';
import { roleArt } from './roleart.js';
import { createCaption } from './caption.js';
import { createSeatMap } from './seatmap.js';
import { createDeck } from './deck.js';
import { createNames } from './names.js';
import { openHowto } from './howto.js';
import { stepper, toggleRow, segmented, fold } from './controls.js';
import { LID_MS } from '../config.js';
import { MODES, modeOf } from '../modes.js';
import { RULES } from '../rules.js';
import { sayLines, stopVoice, setForced } from '../voice.js';
import { keepAwake } from '../device.js';
import { playSound } from '../audio.js';
import {
  ROLE, ROLES, cleanName, roleCounts, usableExtras, fillEmptyName, preset, maxWolves,
  validateRoles, validateNames, evenAngles, normAngle, renumberNames, ringOrder,
} from '../game.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function mount(root, ctx) {
  const s = ctx.getSettings();
  const save = () => ctx.saveSettings(s);
  const visible = () => s.names.slice(0, s.count);
  const mode = modeOf(s.mode);
  const extras = () => usableExtras(mode, s.count, s.extras);
  const roles = () => { const c = roleCounts(s.count, s.wolves, extras(), mode); return ROLES.filter((r) => c[r]); };
  setStage('home');

  // ---------- 人數、狼人、牌 ----------
  const deck = createDeck();
  const countStep = stepper({
    label: '人數', value: s.count, min: mode.min, max: mode.max,
    onChange: (n) => { playSound('count', n - mode.min); setCount(n); },
  });
  const wolfStep = stepper({
    label: '狼人數', value: s.wolves, min: 1, max: maxWolves(s.count),
    onChange: (v) => { playSound('count', v - 1); s.wolves = v; save(); refresh(); },
  });

  function setCount(n) {
    s.count = n;
    s.angles = evenAngles(n); // 人數變了，重新平均排一圈
    // 加回來的名字如果跟現有的撞名，換成預設名
    visible().forEach((name, i, all) => {
      const clean = cleanName(name);
      if (!clean || all.slice(0, i).map(cleanName).includes(clean)) s.names[i] = fillEmptyName(visible(), i);
    });
    // 改人數時，狼人數和跟著人數變的規則（第一晚不殺人）回到這個人數的預設值
    const { wolves, ...byCount } = preset(n, mode);
    s.wolves = wolves;
    Object.assign(s.rules, byCount);
    save();
    names.render();
    refresh();
  }

  // ---------- 名字 ----------
  const names = createNames({
    getNames: visible,
    setName: (i, v) => { s.names[i] = v; refresh(); },
    commit: () => { save(); refresh(); },
    reorder: (order) => {
      const all = visible();
      s.names = renumberNames([...order.map((k) => all[k]), ...s.names.slice(s.count)]);
      save();
      names.render();
      refresh();
    },
  });

  // ---------- 試聽 ----------
  const cap = createCaption('caption-test');
  const testBtn = h('button', {
    type: 'button',
    class: 'btn',
    onClick: async () => {
      testBtn.disabled = true;
      const { running } = await ctx.unlock();
      setForced(true); // 就算白天靜音過，試聽也要有聲音
      if (running) await sayLines(['test']);
      else cap.set('現在發不出聲音。把這一頁關掉重開，再試一次。');
      setForced(false);
      testBtn.disabled = false;
    },
  }, '試聽');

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
      const all = visible();
      s.names = renumberNames([...order.map((k) => all[k]), ...s.names.slice(s.count)]);
      s.angles = order.map((k) => angles[k]);
      save();
      names.render();
      refresh();
    },
  });
  const seats = fold('座位',
    h('p', { class: 'field-hint' }, '沒有平均坐開的話，把名字拖到實際坐的位置。'),
    h('div', { class: 'seat-setup' }, seatMap.el));

  // ---------- 規則 ----------
  // 全部照 js/rules.js、js/modes.js 和角色檔案自動排出來，加規則或角色不用改這裡。
  const block = (title, desc, control) => h('div', { class: 'rule-block' },
    h('div', { class: 'toggle-text' }, h('span', { class: 'toggle-title' }, title), h('span', { class: 'toggle-desc' }, desc)), control);
  const say = (desc) => (typeof desc === 'function' ? desc(roles()) : desc);
  const shownRules = RULES.filter((r) => mode.rules.includes(r.id));
  const repaint = []; // 其他東西變了要跟著更新的開關
  const ruleRow = (r) => {
    const onChange = (v) => { s.rules[r.id] = v; save(); refresh(); };
    if (r.type === 'choice') return block(r.title, say(r.desc), segmented({ label: r.title, options: r.options, value: s.rules[r.id], onChange }));
    const row = toggleRow({ title: r.title, desc: say(r.desc), value: s.rules[r.id], onChange });
    repaint.push(() => row.set(s.rules[r.id], { desc: say(r.desc) }));
    return row.el;
  };
  const extraRow = (id) => {
    const { name, toggle } = ROLE[id];
    const row = toggleRow({
      title: name, desc: toggle.desc, value: false,
      onChange: (v) => { s.extras = mode.roles.optional.filter((x) => (x === id ? v : s.extras.includes(x))); save(); refresh(); },
    });
    repaint.push(() => row.set(extras().includes(id), { disabled: s.count < toggle.min }));
    return row.el;
  };
  const modeRow = () => block('模式', '換模式會重設人數和規則。', segmented({
    label: '模式',
    options: MODES.map((m) => ({ label: m.name, value: m.id })),
    value: mode.id,
    onChange: (id) => ctx.setMode(id),
  }));
  const rules = fold('規則', MODES.length > 1 ? modeRow() : null, mode.roles.optional.map(extraRow), shownRules.map(ruleRow));

  // ---------- 開始 ----------
  const reason = h('p', { class: 'start-reason', 'aria-live': 'polite' });
  let starting = false;
  const startBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: begin }, '開始');

  async function begin() {
    // iPad 上點按鈕不會讓輸入框失焦：先收起鍵盤，再整理一次名字
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    visible().forEach((n, i) => { s.names[i] = cleanName(n) || fillEmptyName(visible(), i); });
    save();
    if (!check().ok) { refresh(); return; }
    if (starting) return;
    starting = true;
    ctx.unlock(); // iOS 要在點擊當下初始化聲音。發身分還用不到主持人，不用等
    keepAwake(true); // 螢幕不要暗掉，也要在點擊當下要求
    const curtain = h('div', { class: 'curtain', style: { '--lid-ms': `${LID_MS}ms` }, 'aria-hidden': 'true' });
    document.body.append(curtain);
    await Promise.all([
      new Promise((r) => setTimeout(r, reduced() ? 0 : LID_MS)),
      ctx.assetsReady(visible()),
    ]);
    // 趁全黑捲回最上面。iOS 26 收起鍵盤後畫面會偏一點，捲動一次才會歸位
    window.scrollTo(0, 0);
    ctx.start();
    curtain.remove();
    starting = false;
  }

  function check() {
    const v = validateRoles(s.count, s.wolves, extras(), mode);
    return v.ok ? validateNames(visible().map((n, i) => cleanName(n) || fillEmptyName(visible(), i))) : v;
  }

  function refresh() {
    wolfStep.set(s.wolves, 1, maxWolves(s.count));
    deck.set(s.count, s.wolves, extras(), mode);
    repaint.forEach((fn) => fn());
    names.markDuplicates();
    seatMap.set({ names: visible().map((n, i) => cleanName(n) || fillEmptyName(visible(), i)), angles: s.angles });
    rules.setCount([...extras().map((r) => ROLE[r].name), ...shownRules.filter((r) => r.summary).map((r) => r.summary(s.rules[r.id]))].join(' · '));
    const ok = check();
    startBtn.disabled = !ok.ok;
    // 狼人只比好人少一個：可以開始，但第一個好人出局就結束了，先說一聲
    reason.textContent = ok.reason || (s.wolves >= s.count - s.wolves - 1 ? '狼人這麼多，第一個好人出局就結束了' : '');
  }

  const count = (label, control, cls = '') => h('div', { class: `count ${cls}`.trim() }, h('span', { class: 'count-label' }, label), control);
  root.append(
    h('div', { class: 'home' },
      h('section', { class: 'home-night', 'aria-label': '人數和身分' },
        h('div', { class: 'home-in' },
          h('header', { class: 'home-head' },
            h('div', null,
              h('h1', { class: 'home-title' }, '狼人殺'),
              h('p', { class: 'home-lead' }, '平板當主持人，大家都能玩。')),
            h('div', { class: 'home-eye is-wolf' }, roleArt('eye'))),
          h('div', { class: 'counts' }, count('玩家', countStep.el), count('狼人', wolfStep.el, 'count-wolf')),
          deck.el,
          h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => openHowto(roles(), mode) }, '第一次玩？看玩法'))),
      h('section', { class: 'home-day', 'aria-label': '名字和規則' },
        h('div', { class: 'home-in' },
          h('h2', { class: 'home-h' }, '名字'),
          h('p', { class: 'field-hint' }, '照坐的位置，順時針排好。主持人只念號碼。'),
          names.el,
          h('div', { class: 'test-voice' },
            h('div', { class: 'toggle-text' }, h('span', { class: 'toggle-title' }, '主持人的聲音'), h('span', { class: 'toggle-desc' }, '先試聽，把音量調大。')),
            testBtn, cap.el),
          seats.el, rules.el, credit()))),
    h('footer', { class: 'start-bar' }, reason, startBtn));

  names.render();
  refresh();

  return {
    destroy: () => {
      cap.destroy();
      deck.destroy();
      names.destroy();
      seatMap.destroy();
      stopVoice();
      setForced(false);
      setStage();
    },
    update: () => refresh(),
  };
}
