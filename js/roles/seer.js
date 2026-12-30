// 預言家：每晚查一個人是狼人還是好人。

import { aliveIds, num, targetOf } from '../effects.js';
import { isWolfSide } from './index.js';

const answer = (g, id) => (isWolfSide(g.players[id].role) ? '狼人' : '好人');

export default {
  id: 'seer',
  name: '預言家',
  team: 'good',
  desc: '每晚查一個人是不是狼人',
  detail: '每晚查一個人，平板會告訴你他是狼人還是好人。',
  // 睜開的眼睛
  art: '<path fill-rule="evenodd" d="M4 50Q50 2 96 50Q50 98 4 50ZM16 50Q50 88 84 50Q50 12 16 50Z"/><circle class="pop" cx="50" cy="50" r="17"/>',
  lines: {
    open: '預言家請睜眼。選一個你想查的人。',
    close: '預言家請閉眼。',
    is: '他的身分是預言家。',
  },
  safeNote: '預言家照樣查',

  night: {
    order: 40,
    seconds: { normal: 15, fast: 10 },
    /** 可以查誰：其他存活的人，一晚一次。 */
    options: (g) => (targetOf(g.night, 'check') != null ? {}
      : { check: aliveIds(g.players).filter((id) => g.players[id].role !== 'seer') }),
    view({ g, ui, act, redraw, done }) {
      const seen = targetOf(g.night, 'check');
      // 兩種結果只差兩個字，版面、顏色、停留時間都一樣
      if (seen != null) return { selected: seen, lines: [`${num(seen)} 號是${answer(g, seen)}`], actions: [['好了', done]] };
      return {
        choices: this.options(g).check,
        selected: ui.pick,
        onPick: (id) => { ui.pick = id; redraw(); },
        lines: ui.pick == null ? ['選一個人'] : [`${num(ui.pick)} 號`],
        actions: ui.pick == null ? [['不查', done, true]] : [['查驗', () => act('check', ui.pick)]],
      };
    },
    story(g, night) {
      const t = targetOf(night, 'check');
      return t == null ? '沒有查驗' : `查 ${num(t)} 號，是${answer(g, t)}`;
    },
  },
};
