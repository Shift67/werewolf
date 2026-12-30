// 狼人：每晚選一個人。選好按確定，或時間到就算；不選就是空刀。

import { aliveIds, isSafeNight, num, targetOf } from '../effects.js';

export default {
  id: 'wolf',
  name: '狼人',
  team: 'wolf',
  desc: '每晚選一個好人讓他出局',
  detail: '每晚選一個人讓他出局。同伴一起睜眼，用手勢討論，不要出聲。白天要裝成好人。',
  // 三道抓痕
  art: '<path d="M34 10C35 36 28 66 14 90C15 62 20 34 34 10Z"/><path class="pop" d="M60 6C62 36 54 70 38 96C39 64 45 32 60 6Z"/><path d="M86 10C88 36 80 66 66 90C67 62 72 34 86 10Z"/>',
  lines: {
    open: '狼人請睜眼。選一個人。',
    open_safe: '狼人請睜眼。第一晚不殺人。',
    close: '狼人請閉眼。',
    is: '他的身分是狼人。',
  },
  notes: { night: ['狼人不選人就是空刀。選好按確定就換下一個。'] },
  safeNote: '狼人只認同伴',

  night: {
    order: 20,
    seconds: { normal: 25, fast: 15 },
    revisable: true,
    /** 可以選誰：所有存活的人，包含自己和同伴。 */
    options: (g) => ({ kill: isSafeNight(g.rules, g.round) ? [] : aliveIds(g.players) }),
    view({ g, act, done }) {
      if (isSafeNight(g.rules, g.round)) {
        const alone = g.players.filter((p) => p.role === 'wolf').length === 1;
        return { lines: ['第一晚不殺人', alone ? '這局只有你一個狼人' : '認一下同伴'], actions: [['好了', done]] };
      }
      const t = targetOf(g.night, 'kill');
      return {
        choices: this.options(g).kill,
        selected: t,
        onPick: (id) => act('kill', id),
        lines: t == null ? ['選一個人', '不選就是空刀'] : [`${num(t)} 號`, '大家都同意就按確定'],
        actions: t == null ? [['空刀', done, true]] : [['確定', done], ['取消', () => act('kill', null), true]],
      };
    },
    story(g, night) {
      if (isSafeNight(g.rules, night.round)) return '第一晚不殺人';
      const t = targetOf(night, 'kill');
      return t == null ? '空刀' : `選了 ${num(t)} 號`;
    },
  },
};
