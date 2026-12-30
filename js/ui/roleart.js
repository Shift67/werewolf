// 角色圖和身分牌。圖寫在 js/roles/ 的角色檔案裡，只用兩個顏色：currentColor（主色）和 --pop（點綴），放在紅牌、白牌、黑底都能換色。
// 規格禁止狼頭、月亮、血。

import { h } from './dom.js';
import { ROLE, isWolfSide } from '../game.js';

// 遊戲的標誌：睜開的眼
const EYE = '<path fill-rule="evenodd" d="M2 50Q50 2 98 50Q50 98 2 50Z"/><circle class="pop" cx="50" cy="50" r="15"/>';

/** role：角色的 id，或 'eye' 標誌。 */
export function roleArt(role) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="role-art" viewBox="0 0 100 100" aria-hidden="true">${role === 'eye' ? EYE : ROLE[role].art}</svg>`;
  return t.content.firstChild;
}

/** 一張身分牌：狼人是紅牌，好人是白牌。tag 可以是 span 或 button。 */
export function roleCard(role, tag = 'span', props = {}) {
  return h(tag, { ...props, class: `card${isWolfSide(role) ? ' is-wolf' : ''}${props.class ? ` ${props.class}` : ''}` },
    roleArt(role), h('span', { class: 'card-name' }, ROLE[role].name));
}
