// 角色圖和身分牌。圖只用兩個顏色：currentColor（主色）和 --pop（點綴），放在紅牌、白牌、黑底都能換色。
// 規格禁止狼頭、月亮、血，所以狼人是三道抓痕。

import { h } from './dom.js';
import { ROLE_LABEL, WOLF, SEER, WITCH, VILLAGER } from '../game.js';

const ART = {
  // 三道抓痕
  [WOLF]: '<path d="M34 10C35 36 28 66 14 90C15 62 20 34 34 10Z"/><path class="pop" d="M60 6C62 36 54 70 38 96C39 64 45 32 60 6Z"/><path d="M86 10C88 36 80 66 66 90C67 62 72 34 86 10Z"/>',
  // 睜開的眼睛
  [SEER]: '<path fill-rule="evenodd" d="M4 50Q50 2 96 50Q50 98 4 50ZM16 50Q50 88 84 50Q50 12 16 50Z"/><circle class="pop" cx="50" cy="50" r="17"/>',
  // 兩瓶藥：加號是解藥，叉是毒藥
  [WITCH]: '<path class="pop" fill-rule="evenodd" d="M18 12H36V20H33V38Q46 45 46 62V80Q46 88 38 88H16Q8 88 8 80V62Q8 45 21 38V20H18ZM24 57V65H16V71H24V79H30V71H38V65H30V57Z"/><path fill-rule="evenodd" d="M64 12H82V20H79V38Q92 45 92 62V80Q92 88 84 88H62Q54 88 54 80V62Q54 45 67 38V20H64ZM66 57L62 61L69 68L62 75L66 79L73 72L80 79L84 75L77 68L84 61L80 57L73 64Z"/>',
  // 對話框
  [VILLAGER]: '<path fill-rule="evenodd" d="M16 14H84Q94 14 94 24V62Q94 72 84 72H50L28 92V72H16Q6 72 6 62V24Q6 14 16 14ZM17 23Q15 23 15 25V61Q15 63 17 63H83Q85 63 85 61V25Q85 23 83 23Z"/><circle class="pop" cx="31" cy="43" r="7"/><circle class="pop" cx="50" cy="43" r="7"/><circle class="pop" cx="69" cy="43" r="7"/>',
  // 遊戲的標誌：睜開的眼
  eye: '<path fill-rule="evenodd" d="M2 50Q50 2 98 50Q50 98 2 50Z"/><circle class="pop" cx="50" cy="50" r="15"/>',
};

export function roleArt(role) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="role-art" viewBox="0 0 100 100" aria-hidden="true">${ART[role]}</svg>`;
  return t.content.firstChild;
}

/** 一張身分牌：狼人是紅牌，好人是白牌。tag 可以是 span 或 button。 */
export function roleCard(role, tag = 'span', props = {}) {
  return h(tag, { ...props, class: `card${role === WOLF ? ' is-wolf' : ''}${props.class ? ` ${props.class}` : ''}` },
    roleArt(role), h('span', { class: 'card-name' }, ROLE_LABEL[role]));
}
