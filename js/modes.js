// 模式：人數、角色配置、規則、勝負條件，全部是一份設定。
// 加模式就在 MODES 加一份；有兩個以上，設定頁會自動出現選項。

import { MIN_PLAYERS, MAX_PLAYERS } from './config.js';

export const MODES = [
  {
    id: 'basic',
    name: '基礎',
    min: MIN_PLAYERS,
    max: MAX_PLAYERS,
    // 每種人數的預設值：wolves 是狼人數，其他是規則（js/rules.js 裡有寫 byCount 的）。
    // 狼人調多：好人更難贏。safeFirst 開：人少時不會一開始就有人出局，但多等一晚。
    presets: {
      4: { wolves: 1, safeFirst: true },
      5: { wolves: 1, safeFirst: true },
      6: { wolves: 1, safeFirst: false },
      7: { wolves: 2, safeFirst: false },
      8: { wolves: 2, safeFirst: false },
      9: { wolves: 2, safeFirst: false },
      10: { wolves: 2, safeFirst: false },
    },
    // pack：數量可以調的狼人；jobs：首頁可以點牌開關的職業，每局各一個；on：預設打開哪些；fill：剩下的人
    roles: { pack: 'wolf', jobs: ['seer', 'witch', 'guard', 'hunter'], on: ['seer', 'witch'], fill: 'villager' },
    rules: ['reveal', 'safeFirst', 'speed', 'talk'],
    // 照順序檢查，第一個成立的就是結果。c 是還活著的人數：{ wolf, good }
    wins: [
      { team: 'good', title: '好人獲勝', art: 'eye', when: (c) => c.wolf === 0, how: '狼人全部出局', reason: () => '狼人全部出局' },
      { team: 'wolf', title: '狼人獲勝', art: 'wolf', when: (c) => c.wolf >= c.good, how: '狼人數追上好人', reason: (c) => `剩下 ${c.wolf} 個狼人、${c.good} 個好人，擋不住了` },
    ],
  },
];

/** 舊存檔沒有記模式，當成第一個。 */
export const modeOf = (id) => MODES.find((m) => m.id === id) || MODES[0];
