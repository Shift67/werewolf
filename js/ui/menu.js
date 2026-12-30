// 白天右上角的「選單」：暫停、忘記身分、主持人靜音、結束這局、回設定。後兩者要二次確認。最下方是署名和版本號。
// 晚上沒有這個選單，只有角落的「長按暫停」。

import { h, confirm } from './dom.js';
import { credit } from './credit.js';
import { openPeek } from './peek.js';

let menuOpen = false;

export function showPause() {
  const el = h('div', {
    class: 'pause',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': '已暫停',
    tabindex: '-1',
  }, h('p', { class: 'pause-text' }, '已暫停，點一下繼續'));
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { e.preventDefault(); close(); };
  el.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  document.body.append(el);
  el.focus({ preventScroll: true });
}

export function openMenu(ctx) {
  if (menuOpen) return;
  menuOpen = true;
  const { actions } = ctx;

  const close = () => {
    menuOpen = false;
    wrap.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };

  const item = (label, sub, onClick, disabled = false) => h('button', {
    type: 'button',
    class: 'menu-item',
    disabled,
    onClick,
  }, h('span', { class: 'menu-item-label' }, label), sub ? h('span', { class: 'menu-item-sub' }, sub) : null);

  const panel = h('div', { class: 'menu-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '選單' },
    item('暫停', '畫面全部遮起來', () => { close(); showPause(); }),
    ctx.store.get().screen === 'DEALING' ? null : item('忘記身分', '選自己的名字，再看一次', () => { close(); openPeek(ctx); }),
    item(ctx.isMuted() ? '打開主持人的聲音' : '主持人靜音', '只有白天有效，晚上一定會出聲', () => {
      ctx.setMuted(!ctx.isMuted());
      close();
    }),
    item('結束這局', '直接公布所有人的身分', async () => {
      close();
      const ok = await confirm({ title: '結束這局？', body: '會直接公布所有人的身分。', ok: '結束這局' });
      if (ok) actions.endGame();
    }),
    item('回設定', '這局不算，回去改設定', async () => {
      close();
      const ok = await confirm({ title: '回設定？', body: '這局會直接結束，不會公布身分。', ok: '回設定' });
      if (ok) actions.quitToSetup();
    }),
    item('關閉選單', null, close),
    credit(close));

  const wrap = h('div', {
    class: 'overlay overlay-menu',
    onClick: (e) => { if (e.target === wrap) close(); },
  }, panel);
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  panel.querySelector('button')?.focus({ preventScroll: true });
}
