// VERDICT 投票結果。有人出局：全黑的舞台 → 名字紙條出現 → 「出局」印章從上方砸下來。
// 沒開「公開身分」時，四種身分的畫面與動畫完全一樣；開了的話，主持人說出身分時翻出他的牌（狼人紅、好人白）。
// 沒人出局（又平票、全部棄票）：只說一句，直接天黑。

import { h, topbar, setStage } from './dom.js';
import { setVillageLights } from './scene.js';
import { roleCard } from './roleart.js';
import { createCaption } from './caption.js';
import { ensureSound } from './soundcheck.js';
import { sayLines, stopVoice } from '../voice.js';
import { gameWinner, num, pendingOut } from '../game.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';

const STAMP_AT = 480; // 印章開始落下
const IMPACT_AT = 634; // 印章碰到紙的瞬間

export function mount(root, ctx, state) {
  const g = state.game;
  const { kind, id, votes } = g.verdict;
  const out = kind === 'out';
  const pending = pendingOut(g);
  const winner = gameWinner(g);
  const cap = createCaption();
  let timer = 0;
  let stage;
  let slip = null;
  let card = null; // 公開身分時翻出來的牌
  let lines = [kind];

  if (out) {
    const p = g.players[id];
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    root.classList.add('is-dark');
    setStage('dark');
    setVillageLights(1);
    lines = [`out_${num(id)}`, ...(g.rules.reveal ? [`is_${p.role}`] : [])];
    const len = Math.max(1, Array.from(p.name).length);
    slip = h('div', { class: 'out-slip paper-grain' },
      h('p', { class: 'out-votes' }, `${votes} 票`),
      h('p', { class: 'out-num' }, `${num(id)} 號`),
      h('p', { class: 'out-name', style: { '--len': String(len) } }, p.name),
      h('div', { class: 'stamp out-stamp', style: { '--drop-at': `${STAMP_AT}ms` }, 'aria-hidden': 'true' },
        h('span', null, '出'), h('span', null, '局')));
    stage = h('div', { class: 'stage out-stage', role: 'status', 'aria-label': `${num(id)} 號 ${p.name} 出局` },
      h('div', { class: 'out-shake is-shaking', style: { '--impact': `${IMPACT_AT}ms` } }, slip));
    timer = setTimeout(() => { playSound('stamp'); vibrate(40); }, reduced ? 0 : IMPACT_AT);
  } else {
    stage = h('div', { class: 'stage handoff' },
      h('p', { class: 'done-title' }, '沒有人出局'),
      h('p', { class: 'done-sub' }, kind === 'tie_again' ? '又是平票' : '大家都棄票'));
  }

  const btn = h('button', { type: 'button', class: `btn btn-block ${out ? 'btn-light' : 'btn-primary'}` },
    pending ? pending.spec.button : winner ? '看結果' : out ? '留遺言' : '天黑');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    // 沒有人出局就直接天黑，先確認主持人的聲音
    const ok = winner || out ? (ctx.unlock(), true) : await ensureSound(ctx);
    if (ok && root.contains(btn)) ctx.actions.afterVerdict();
    else btn.disabled = false;
  });
  const actions = h('div', { class: 'actions is-hidden' }, btn);
  root.append(topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 天`)), cap.el, stage, actions);

  /** 他的牌從中間展開，蓋在紙條上。 */
  const showCard = () => {
    if (card || !out || !g.rules.reveal) return;
    card = roleCard(g.players[id].role, 'div', { class: 'out-card' });
    slip.append(card);
  };
  sayLines(lines, (line) => {
    if (!line.startsWith('is_')) return;
    showCard();
    playSound('unfold');
  }).then(() => {
    showCard(); // 主持人說到一半被打斷，牌也要翻出來
    actions.classList.remove('is-hidden');
  });

  return {
    update() {},
    destroy() { clearTimeout(timer); stopVoice(); cap.destroy(); if (out) setStage(); },
  };
}
