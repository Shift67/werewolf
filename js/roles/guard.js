// 守衛：每晚守一個人，擋掉狼人，擋不住毒藥。選好按確定，或時間到就算；不選就是不守。
// 守的人有沒有被狼人選到，不能在任何地方提示。

import { aliveIds, isSafeNight, num, targetOf } from '../effects.js';

/** 昨晚守了誰，沒有就是 null。 */
function lastNight(g) {
  const night = g.log.find((e) => e.round === g.round - 1);
  return night ? targetOf(night, 'guard') : null;
}

export default {
  id: 'guard',
  name: '守衛',
  team: 'good',
  desc: '每晚守一個人，不能連守',
  detail: '每晚守一個人，他不會被狼人殺，但擋不住毒藥。可以守自己，不能連續兩晚守同一個人。',
  // 盾牌
  art: '<path fill-rule="evenodd" d="M50 4L90 18V48Q90 80 50 97Q10 80 10 48V18ZM50 15L20 25V48Q20 72 50 86Q80 72 80 48V25Z"/><path class="pop" d="M50 28L68 34V49Q68 63 50 72Q32 63 32 49V34Z"/>',
  lines: {
    open: '守衛請睜眼。選一個要守的人。',
    open_safe: '守衛請睜眼。第一晚不能守人。',
    close: '守衛請閉眼。',
    is: '他的身分是守衛。',
  },
  notes: { night: ['守衛不選人就是不守。同一個人被守又被女巫救，還是會出局。'] },
  safeNote: '守衛不能守人',
  toggle: { min: 6, desc: '每晚守一個人，不讓狼人殺。6 人以上才能開，會少一個平民。' },

  night: {
    order: 10,
    seconds: { normal: 15, fast: 10 },
    revisable: true,
    options: (g) => ({ guard: isSafeNight(g.rules, g.round) ? [] : aliveIds(g.players).filter((id) => id !== lastNight(g)) }),
    view({ g, act, done }) {
      if (isSafeNight(g.rules, g.round)) return { lines: ['第一晚不殺人', '今晚不能守人'], actions: [['好了', done]] };
      const t = targetOf(g.night, 'guard');
      const last = lastNight(g);
      const hint = last != null && g.players[last].alive ? `昨晚守過 ${num(last)} 號，不能連守` : '不選就是不守';
      return {
        choices: this.options(g).guard,
        selected: t,
        onPick: (id) => act('guard', id),
        lines: t == null ? ['選一個人守', hint] : [`守 ${num(t)} 號`, '按確定就送出'],
        actions: t == null ? [['不守', done, true]] : [['確定', done], ['取消', () => act('guard', null), true]],
      };
    },
    story(g, night) {
      if (isSafeNight(g.rules, night.round)) return '不能守人';
      const t = targetOf(night, 'guard');
      return t == null ? '沒有守人' : `守了 ${num(t)} 號`;
    },
  },
};
