// 角色圖（預覽用）：黑色圖形加一點鈷藍。四張的大小和黑藍比例相近，遠遠看分不出是哪一張。
// 規格禁止狼頭、月亮、血，所以狼人是紙上的三道抓痕。

const INK = 'fill="#111111"';
const BLUE = 'fill="#2F4BFF"';

const ART = {
  // 三道抓痕，中間那道是藍的
  wolf: `<path ${INK} d="M34 10C35 36 28 66 14 90C15 62 20 34 34 10Z"/><path ${BLUE} d="M60 6C62 36 54 70 38 96C39 64 45 32 60 6Z"/><path ${INK} d="M86 10C88 36 80 66 66 90C67 62 72 34 86 10Z"/>`,
  // 睜開的眼睛
  seer: `<path ${INK} fill-rule="evenodd" d="M4 50Q50 2 96 50Q50 98 4 50ZM16 50Q50 88 84 50Q50 12 16 50Z"/><circle ${BLUE} cx="50" cy="50" r="17"/>`,
  // 兩瓶藥：一藍一黑
  witch: `<path ${BLUE} d="M18 12H36V20H33V38Q46 45 46 62V80Q46 88 38 88H16Q8 88 8 80V62Q8 45 21 38V20H18Z"/><path ${INK} d="M64 12H82V20H79V38Q92 45 92 62V80Q92 88 84 88H62Q54 88 54 80V62Q54 45 67 38V20H64Z"/><path fill="#FFFFFF" d="M66 57L73 64L80 57L84 61L77 68L84 75L80 79L73 72L66 79L62 75L69 68L62 61ZM24 57H30V65H38V71H30V79H24V71H16V65H24Z"/>`,
  // 對話框
  villager: `<path ${INK} fill-rule="evenodd" d="M16 14H84Q94 14 94 24V62Q94 72 84 72H50L28 92V72H16Q6 72 6 62V24Q6 14 16 14ZM17 23Q15 23 15 25V61Q15 63 17 63H83Q85 63 85 61V25Q85 23 83 23Z"/><circle ${BLUE} cx="31" cy="43" r="7"/><circle ${BLUE} cx="50" cy="43" r="7"/><circle ${BLUE} cx="69" cy="43" r="7"/>`,
};

export function roleArt(role) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="role-art" viewBox="0 0 100 100" aria-hidden="true">${ART[role]}</svg>`;
  return t.content.firstChild;
}
