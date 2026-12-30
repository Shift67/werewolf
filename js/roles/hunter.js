// 獵人：被狼人殺或被投票出局時，可以帶走一個人。只要當晚被下毒就不能，畫面不會說原因。

import { aliveIds } from '../effects.js';

export default {
  id: 'hunter',
  name: '獵人',
  team: 'good',
  desc: '出局時，可以帶走一個人',
  detail: '被狼人殺或被投票出局時，可以開槍帶走一個人，也可以不開。只要當晚被下毒，就不能開槍。',
  // 準星
  art: '<path fill-rule="evenodd" d="M50 14A36 36 0 1 1 49.9 14ZM50 24A26 26 0 1 0 50.1 24Z"/><path d="M45 2H55V24H45ZM45 76H55V98H45ZM2 45H24V55H2ZM76 45H98V55H76Z"/><circle class="pop" cx="50" cy="50" r="12"/>',
  lines: {
    is: '他的身分是獵人。',
    act: '獵人可以開槍，帶走一個人。',
    skip: '獵人沒有開槍。',
  },
  notes: { day: ['獵人公布出局後才開槍，限時 20 秒，時間到就是不開。被帶走的人沒有遺言。'] },
  toggle: { min: 6, desc: '被狼人殺或被投票出局時，可以帶走一個人。6 人以上才能開，會少一個平民。' },

  onOut: {
    when: (out) => out.by === 'kill' || out.by === 'vote',
    seconds: 20,
    choices: (g) => aliveIds(g.players),
    button: '獵人開槍',
    ask: '選一個人',
    confirm: (n) => `帶走 ${n} 號`,
    skip: '不開槍',
    none: '沒有開槍',
  },
};
