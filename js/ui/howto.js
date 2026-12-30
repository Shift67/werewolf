// 玩法說明：第一次玩的人看這頁就能上手。首頁和白天的選單都打得開。

import { countText, h } from './dom.js';
import { roleCard } from './roleart.js';
import { ROLE } from '../game.js';

const STEPS = [
  ['發身分', '輪流拿平板，按住紙條看自己的身分。只有自己能看，看完傳給下一位。'],
  ['天黑', '平板放在桌子中間，大家閉眼。主持人喊到誰，誰才睜眼，在平板上點一下，不要出聲。'],
  ['天亮', '主持人公布昨晚誰出局。大家照順序輪流發言，說說看誰是狼人。'],
  ['投票', '照順序點你要投的人，最高票出局。然後又是天黑，一直到分出勝負。'],
];

// 每個角色自己的提醒寫在角色檔案的 notes 裡，會接在 before 後面
const NOTES = [
  { title: '晚上', key: 'night',
    before: ['每個角色的時間都一樣長。他出局了、做完了，主持人照樣會喊、會等，所以聽不出來。'],
    after: ['當晚出局的人，當晚的技能還是有效。', '晚上有事要停，長按右下角的「長按暫停」一秒。'] },
  { title: '白天', key: 'day',
    before: [
      '第一個有人出局的晚上，和被投票出局的人，可以留遺言。',
      '出局的人不能再說話，也不能投票，連身分都不能說。',
      '可以棄票。平票的人再說一次，然後重投；又平票就沒有人出局。',
    ],
    after: ['忘記自己的身分，點右上角「選單」再看一次。'] },
];

let closeCurrent = null;
export function closeHowto() {
  closeCurrent?.();
}

/** roles：這局有哪些角色。mode：這局的模式。 */
export function openHowto(roles, mode) {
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
        mode.wins.map((w) => h('div', { class: `how-side${w.team === 'wolf' ? ' is-wolf' : ''}` }, h('b', null, w.title), h('p', null, w.how)))),
      h('h3', { class: 'how-title' }, `${countText(roles.length)}種身分`),
      h('ul', { class: 'how-roles' }, roles.map((r) => h('li', null, roleCard(r), h('p', null, h('b', null, ROLE[r].name), ROLE[r].detail)))),
      NOTES.map(({ title, key, before, after }) => [
        h('h3', { class: 'how-title' }, title),
        h('ul', { class: 'how-notes' }, [...before, ...roles.flatMap((r) => ROLE[r].notes?.[key] || []), ...after].map((t) => h('li', null, t)))])),
    h('div', { class: 'sheet-actions' }, closeBtn));
  document.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  closeCurrent = close;
  closeBtn.focus({ preventScroll: true });
}
