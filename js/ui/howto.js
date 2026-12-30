// 玩法說明：第一次玩的人看這頁就能上手。首頁和白天的選單都打得開。

import { h } from './dom.js';
import { roleCard } from './roleart.js';
import { ROLES, ROLE_LABEL, ROLE_DETAIL } from '../game.js';

const STEPS = [
  ['發身分', '輪流拿平板，按住紙條看自己的身分。只有自己能看，看完傳給下一位。'],
  ['天黑', '平板放在桌子中間，大家閉眼。主持人喊到誰，誰才睜眼，在平板上點一下，不要出聲。'],
  ['天亮', '主持人公布昨晚誰出局。大家照順序輪流發言，說說看誰是狼人。'],
  ['投票', '照順序點你要投的人，最高票出局。然後又是天黑，一直到分出勝負。'],
];

const NOTES = [
  ['晚上', [
    '每個角色的時間都一樣長。他出局了、做完了，主持人照樣會喊、會等，所以聽不出來。',
    '狼人不選人就是空刀。選了可以改，時間到才算。',
    '女巫自己被殺時，只有第一個可以殺人的晚上能救自己。',
    '當晚出局的人，當晚的技能還是有效。',
    '晚上有事要停，長按右下角的「長按暫停」一秒。',
  ]],
  ['白天', [
    '第一個有人出局的晚上，和被投票出局的人，可以留遺言。',
    '出局的人不能再說話，也不能投票，連身分都不能說。',
    '可以棄票。平票的人再說一次，然後重投；又平票就沒有人出局。',
    '忘記自己的身分，點右上角「選單」再看一次。',
  ]],
];

let closeCurrent = null;
export function closeHowto() {
  closeCurrent?.();
}

export function openHowto() {
  closeHowto();
  const prevFocus = document.activeElement;
  const close = () => {
    closeCurrent = null;
    document.removeEventListener('keydown', onKey, true);
    wrap.remove();
    if (prevFocus?.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  const closeBtn = h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: close }, '知道了');
  const wrap = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '玩法' },
    h('div', { class: 'sheet-body' },
      h('h2', { class: 'sheet-title' }, '玩法'),
      h('ol', { class: 'how-steps' }, STEPS.map(([title, text], i) => h('li', null,
        h('span', { class: 'how-no', 'aria-hidden': 'true' }, String(i + 1)),
        h('div', null, h('h3', null, title), h('p', null, text))))),
      h('div', { class: 'how-win' },
        h('div', { class: 'how-side' }, h('b', null, '好人獲勝'), h('p', null, '狼人全部出局')),
        h('div', { class: 'how-side is-wolf' }, h('b', null, '狼人獲勝'), h('p', null, '狼人數追上好人'))),
      h('h3', { class: 'how-title' }, '四種身分'),
      h('ul', { class: 'how-roles' }, ROLES.map((r) => h('li', null, roleCard(r), h('p', null, h('b', null, ROLE_LABEL[r]), ROLE_DETAIL[r])))),
      NOTES.map(([title, items]) => [
        h('h3', { class: 'how-title' }, title),
        h('ul', { class: 'how-notes' }, items.map((t) => h('li', null, t)))])),
    h('div', { class: 'sheet-actions' }, closeBtn));
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  closeCurrent = close;
  closeBtn.focus({ preventScroll: true });
}
