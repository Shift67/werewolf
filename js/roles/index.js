// 所有角色。加角色：在這個資料夾開一個檔案，再加進下面的 ALL。怎麼寫看 docs/add-role.md。
//
// 每個角色檔案的欄位：
//   id、name、team（wolf 狼人那邊，good 好人那邊）
//   desc    看身分的紙條上那一句。一定要剛好 11 個字，不然餘光就看得出差別
//   detail  首頁的牌和玩法說明用的介紹
//   art     圖：100x100 的 SVG 內容。主色不用寫，點綴色加 class="pop"
//   lines   主持人的台詞：open 睜眼、open_safe 第一晚不殺人時的睜眼、close 閉眼、is 公開身分、
//           act 出局時行動、skip 出局時不行動
//   notes   玩法說明裡的提醒 { night: [], day: [] }；safeNote 是「第一晚不殺人」說明裡的那一小句
//   toggle  設定頁有自己的開關 { min: 幾人以上才能開, desc: 說明 }。沒寫就是每局都有
//   night   晚上的行動：
//     order      第幾個睜眼，數字小的先
//     seconds    睜眼幾秒 { normal, fast }，不要低於 8
//     options(g) 現在可以做什麼：{ 效果: [可以選的 id] }。畫面和存檔都用它把關
//     view({ g, ui, act, redraw, done }) 自己的畫面：{ choices, selected, onPick, lines, actions }，done 是做完、換下一個；每種情況都要有一顆按鈕可以按到
//     story(g, night) 結果頁那一晚寫什麼
//     revisable  時間到之前可以改，被打斷就重選
//     once       整局只能用一次的效果
//   onOut   出局時的行動（白天，大家都看得到）：
//     when(out)  這樣出局能不能行動；seconds 限時；choices(g, id) 可以選誰
//     button、ask、confirm(n)、skip、done、none  畫面上的字

import wolf from './wolf.js';
import seer from './seer.js';
import witch from './witch.js';
import guard from './guard.js';
import hunter from './hunter.js';
import villager from './villager.js';

const ALL = [wolf, seer, witch, guard, hunter, villager];

export const ROLE = Object.fromEntries(ALL.map((r) => [r.id, r]));
export const ROLES = ALL.map((r) => r.id);
export const isWolfSide = (id) => ROLE[id]?.team === 'wolf';
