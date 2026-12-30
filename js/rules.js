// 可以開關的規則。加一條就會自動出現在設定頁，並存進這一局的 game.rules。
//
// type：toggle 開關 ／ choice 多選一（options）
// value 是預設值；off 是舊存檔沒有這條規則時當成什麼。
// byCount：預設值跟著人數變（寫在 js/modes.js 的 presets）
// desc 可以是函式，收到這局有哪些角色；summary 是收起來時寫在標題旁邊的字
// 規則在哪裡生效：晚上的寫在角色檔案或 js/effects.js，白天的寫在 js/state.js，都從 g.rules 讀。

import { TALK_DEFAULT, TALK_OPTIONS } from './config.js';
import { ROLE } from './roles/index.js';

export const RULES = [
  {
    id: 'reveal',
    type: 'toggle',
    title: '出局時公開身分',
    desc: '開：有人出局時，主持人會說出他的身分。',
    value: false,
    off: false,
    summary: (v) => (v ? '公開身分' : '不公開身分'),
  },
  {
    id: 'safeFirst',
    type: 'toggle',
    title: '第一晚不殺人',
    desc: (roles) => `第一晚${roles.filter((r) => ROLE[r].safeNote)
      .sort((a, b) => ROLE[a].night.order - ROLE[b].night.order).map((r) => ROLE[r].safeNote).join('，')}。人少時建議開。`,
    value: false,
    off: false,
    byCount: true,
  },
  {
    id: 'speed',
    type: 'choice',
    title: '晚上速度',
    desc: '每個角色最多睜眼多久。做完按按鈕就換下一個，不用等。',
    options: [{ label: '標準', value: 'normal' }, { label: '快', value: 'fast' }],
    value: 'normal',
    off: 'normal',
  },
  {
    id: 'talk',
    type: 'choice',
    title: '發言時間',
    desc: '時間到會提醒，不會自動換人。',
    options: TALK_OPTIONS.map((v) => ({ label: v ? `${v} 秒` : '不限時', value: v })),
    value: TALK_DEFAULT,
    off: 0,
    summary: (v) => `發言${v ? ` ${v} 秒` : '不限時'}`,
  },
];

const valid = (rule, v) => (rule.type === 'toggle' ? typeof v === 'boolean' : rule.options.some((o) => o.value === v));

/** 整理成這個模式的規則：不對的值換成 fallback(rule)。 */
export function cleanRules(mode, raw, fallback) {
  return Object.fromEntries(RULES.filter((r) => mode.rules.includes(r.id))
    .map((r) => [r.id, valid(r, raw?.[r.id]) ? raw[r.id] : fallback(r)]));
}

/** 首頁的預設值。有些規則的預設值跟著人數變。 */
export const defaultRule = (mode, count) => (r) => (r.byCount ? mode.presets[count][r.id] : r.value);
