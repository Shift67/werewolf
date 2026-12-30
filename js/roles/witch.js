// 女巫：解藥和毒藥整局各一瓶，同一晚只能用一瓶。語音永遠是同一句，被殺的號碼只出現在自己的畫面上。

import { aliveIds, firstKillNight, isSafeNight, isUsed, num, targetOf } from '../effects.js';

/** 女巫現在看得到什麼、可以做什麼。 */
function look(g) {
  const me = g.players.find((p) => p.role === 'witch').id;
  const safe = isSafeNight(g.rules, g.round);
  const usedTonight = targetOf(g.night, 'save') != null || targetOf(g.night, 'poison') != null;
  // 解藥還在、今晚也還沒用藥，才看得到今晚被殺的是誰
  const showVictim = !safe && !isUsed(g, 'witch', 'save');
  const victim = showVictim ? targetOf(g.night, 'kill') : null;
  const selfBlocked = victim === me && g.round !== firstKillNight(g.rules);
  return {
    safe,
    usedTonight: !safe && usedTonight,
    showVictim,
    victim,
    selfBlocked,
    canSave: victim != null && !usedTonight && !selfBlocked,
    poisonChoices: !safe && !usedTonight && !isUsed(g, 'witch', 'poison')
      ? aliveIds(g.players).filter((id) => id !== me) : [],
  };
}

export default {
  id: 'witch',
  name: '女巫',
  team: 'good',
  desc: '解藥和毒藥整局各用一次',
  detail: '解藥救當晚被殺的人，毒藥讓一個人出局。整局各用一次，同一晚只能用一瓶。',
  // 兩瓶藥：加號是解藥，叉是毒藥
  art: '<path class="pop" fill-rule="evenodd" d="M18 12H36V20H33V38Q46 45 46 62V80Q46 88 38 88H16Q8 88 8 80V62Q8 45 21 38V20H18ZM24 57V65H16V71H24V79H30V71H38V65H30V57Z"/><path fill-rule="evenodd" d="M64 12H82V20H79V38Q92 45 92 62V80Q92 88 84 88H62Q54 88 54 80V62Q54 45 67 38V20H64ZM66 57L62 61L69 68L62 75L66 79L73 72L80 79L84 75L77 68L84 61L80 57L73 64Z"/>',
  lines: {
    open: '女巫請睜眼。看平板，決定要不要用藥。',
    close: '女巫請閉眼。',
    is: '他的身分是女巫。',
  },
  notes: { night: ['女巫自己被殺時，只有第一個可以殺人的晚上能救自己。'] },
  safeNote: '女巫不用藥',

  night: {
    order: 30,
    seconds: { normal: 20, fast: 12 },
    once: ['save', 'poison'],
    look,
    options(g) {
      const v = look(g);
      return { save: v.canSave ? [v.victim] : [], poison: v.poisonChoices };
    },
    view({ g, ui, act, redraw, done }) {
      const v = look(g);
      const poison = targetOf(g.night, 'poison');
      if (v.safe) return { lines: ['第一晚不殺人', '今晚不能用藥'], actions: [['好了', done]] };
      if (targetOf(g.night, 'save') != null) return { lines: ['已經用了解藥'], actions: [['好了', done]] };
      if (poison != null) return { selected: poison, lines: [`已經對 ${num(poison)} 號下毒`], actions: [['好了', done]] };
      const onPick = (id) => { ui.pick = id; redraw(); };
      if (ui.pick != null) {
        return {
          choices: v.poisonChoices,
          selected: ui.pick,
          onPick,
          lines: [`毒 ${num(ui.pick)} 號？`],
          actions: [
            ['確定下毒', () => act('poison', ui.pick)],
            ['先不要', () => { ui.pick = null; redraw(); }, true],
          ],
        };
      }
      const canPoison = v.poisonChoices.length > 0;
      const lines = [];
      if (v.showVictim) lines.push(v.victim == null ? '今晚沒有人被殺' : `今晚被殺的是 ${num(v.victim)} 號`);
      if (v.selfBlocked) lines.push('不能自救');
      if (canPoison) lines.push('要下毒就點號碼');
      if (!lines.length) lines.push(isUsed(g, 'witch', 'save') && isUsed(g, 'witch', 'poison') ? '兩瓶藥都用完了' : '沒有可以用的藥');
      return {
        choices: v.poisonChoices,
        onPick,
        lines,
        actions: [...(v.canSave ? [[`救 ${num(v.victim)} 號`, () => act('save', v.victim)]] : []),
          v.canSave || canPoison ? ['不用藥', done, true] : ['好了', done]],
      };
    },
    story(g, night) {
      if (isSafeNight(g.rules, night.round)) return '不能用藥';
      const save = targetOf(night, 'save');
      const poison = targetOf(night, 'poison');
      if (save != null) return `救了 ${num(save)} 號`;
      return poison == null ? '沒有用藥' : `毒了 ${num(poison)} 號`;
    },
  },
};
