// VERDICT 投票結果。有人出局：背景變暗 → 名字紙條出現 → 印章紅的「出局」從上方砸下來。
// 沒開「公開身分」時，四種身分的畫面與動畫完全一樣。
// 沒人出局（又平票、全部棄票）：只說一句，直接天黑。

import { h, topbar } from './dom.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { ROLE_LABEL, checkWinner, num } from '../game.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

const STAMP_AT = 480; // 印章開始落下
const IMPACT_AT = 634; // 印章碰到紙的瞬間

export function mount(root, ctx, state) {
  const g = state.game;
  const { kind, id, votes } = g.verdict;
  const cap = createCaption();
  let timer = 0;
  let stage;
  let lines = [kind];
  const roleEl = h('p', { class: 'out-role' });

  if (kind === 'out') {
    const p = g.players[id];
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    root.classList.add('is-out');
    lines = [`out_${num(id)}`, ...(g.rules.reveal ? [`is_${p.role}`] : [])];
    const len = Math.max(1, Array.from(p.name).length);
    stage = h('div', { class: 'stage out-stage', role: 'status', 'aria-label': `${num(id)} 號 ${p.name} 出局` },
      h('div', { class: 'out-shake is-shaking', style: { '--impact': `${IMPACT_AT}ms` } },
        h('div', { class: 'out-slip paper-grain' },
          h('p', { class: 'out-votes' }, `${votes} 票`),
          h('p', { class: 'out-num' }, `${num(id)} 號`),
          h('p', {
            class: 'out-name',
            style: { fontSize: `clamp(28px, calc((min(100vw, 640px) - 144px) / ${len}), 64px)` },
          }, p.name),
          h('div', { class: 'stamp out-stamp', style: { '--drop-at': `${STAMP_AT}ms` }, 'aria-hidden': 'true' },
            h('span', null, '出'), h('span', null, '局')))),
      roleEl);
    timer = setTimeout(() => { playSound('stamp'); vibrate(40); }, reduced ? 0 : IMPACT_AT);
  } else {
    stage = h('div', { class: 'stage handoff' },
      h('p', { class: 'done-title' }, '沒有人出局'),
      h('p', { class: 'done-sub' }, kind === 'tie_again' ? '又是平票' : '大家都棄票'));
  }

  const btn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-block',
    onClick: async () => { btn.disabled = true; await ctx.unlock(); ctx.actions.afterVerdict(); },
  }, checkWinner(g.players) ? '看結果' : kind === 'out' ? '留遺言' : '天黑');
  const actions = h('div', { class: 'actions is-hidden' }, btn);
  root.append(topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 天`)), cap.el, stage, actions);

  sayLines(lines, (line) => {
    if (line.startsWith('is_')) roleEl.textContent = ROLE_LABEL[g.players[id].role];
  }).then(() => actions.classList.remove('is-hidden'));

  return {
    update() {},
    destroy() { clearTimeout(timer); stopVoice(); cap.destroy(); },
  };
}
