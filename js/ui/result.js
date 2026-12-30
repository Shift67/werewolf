// RESULT 結果：哪邊贏、每個人的身分和怎麼出局、每晚誰做了什麼。
// 「同一批人再來一局」一次點擊就重新發身分。

import { h } from './dom.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { ROLE_LABEL, isWinner, nightStory, num } from '../game.js';

const TITLE = { good: '好人獲勝', wolf: '狼人獲勝', ended: '這局提前結束' };

const OUT_TEXT = {
  wolf: (n) => `第 ${n} 晚被狼人殺`,
  poison: (n) => `第 ${n} 晚被毒`,
  both: (n) => `第 ${n} 晚被殺又被毒`,
  vote: (n) => `第 ${n} 天投票出局`,
};

export function mount(root, ctx, state, { arrived = false } = {}) {
  const g = state.game;
  const { winner } = g.result;
  const cap = createCaption();

  // 進場：勝方 → 名單一行一行淡入（每行間隔 40ms）
  const rows = g.players.map((p, i) => {
    const win = isWinner(p, winner);
    return h('tr', { class: win ? 'is-win' : '', style: { '--at': `${320 + i * 40}ms` } },
      h('td', { class: 'res-num' }, String(num(p.id))),
      h('td', { class: 'res-name' }, h('span', { class: 'res-name-text' }, p.name)),
      h('td', { class: 'res-role' }, ROLE_LABEL[p.role]),
      h('td', { class: 'res-status' }, p.alive ? '存活' : OUT_TEXT[p.out.by](p.out.round)),
      h('td', { class: 'res-win' }, win ? '贏' : ''));
  });

  let busy = false;
  const once = (fn) => () => { if (busy) return; busy = true; fn(); };
  root.append(
    h('div', { class: 'result' },
      cap.el,
      h('h1', { class: 'result-title' }, TITLE[winner]),
      winner === 'ended' ? h('p', { class: 'result-sub' }, '沒有分出勝負，身分如下') : null,
      h('table', { class: 'result-table' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, '號碼'),
          h('th', { scope: 'col' }, '玩家'),
          h('th', { scope: 'col' }, '身分'),
          h('th', { scope: 'col' }, '結果'),
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, '輸贏')))),
        h('tbody', null, rows)),
      g.log.length ? h('section', { class: 'story' },
        h('h2', { class: 'story-title' }, '每晚紀錄'),
        g.log.map((entry) => h('div', { class: 'story-night' },
          h('h3', { class: 'story-round' }, `第 ${entry.round} 晚`),
          h('dl', { class: 'story-list' }, nightStory(g, entry).map(([who, did]) => h('div', null, h('dt', null, who), h('dd', null, did))))))) : null),
    h('footer', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: once(() => ctx.replay()) }, '同一批人再來一局'),
      h('button', { type: 'button', class: 'btn btn-block', onClick: once(() => ctx.actions.quitToSetup()) }, '回設定')));

  // 重新整理回到這頁時不再念一次
  if (arrived && winner !== 'ended') sayLines([`win_${winner}`]);
  return { update() {}, destroy() { cap.destroy(); stopVoice(); } };
}
