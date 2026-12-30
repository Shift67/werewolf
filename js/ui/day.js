// 白天在圓桌上的四個畫面：天亮公布、遺言、發言、平票再說一次。

import { h, topbar } from './dom.js';
import { createTable } from './table.js';
import { createCaption } from './caption.js';
import { createLid } from './lid.js';
import { sayLines, stopVoice } from '../voice.js';
import { playSound } from '../audio.js';
import { checkWinner, num } from '../game.js';
import { createTalkTimer } from './talktimer.js';

const dayLabel = (g, extra) => h('span', { class: 'round-label' }, `第 ${g.round} 天${extra ? ` · ${extra}` : ''}`);
const outIds = (g) => g.players.filter((p) => !p.alive).map((p) => p.id);

/** 天亮要念的句子。兩個人出局照號碼小到大念，不說死因。 */
export function dawnLines(g) {
  const { dead } = g.dawn;
  const role = (id) => (g.rules.reveal ? [`is_${g.players[id].role}`] : []);
  if (!dead.length) return ['dawn', 'peace'];
  if (dead.length === 1) return ['dawn', `dead_${num(dead[0])}`, ...role(dead[0])];
  return ['dawn', 'dead_two', ...dead.flatMap((id) => [`num_${num(id)}`, ...role(id)])];
}

export const dawn = {
  mount(root, ctx, state) {
    const g = state.game;
    const { dead, hasWords } = g.dawn;
    const old = outIds(g).filter((id) => !dead.includes(id));
    const shown = [];
    const html = document.documentElement;
    html.dataset.stage = 'black'; // 眼皮打開前底下是全黑

    const cap = createCaption();
    const table = createTable(g.players);
    const btn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-block',
      onClick: () => ctx.actions.afterDawn(),
    }, checkWinner(g.players) ? '看結果' : hasWords ? '留遺言' : '開始發言');
    const actions = h('div', { class: 'actions is-hidden' }, btn);
    const lid = createLid({ light: true });
    lid.el.append(h('div', { class: 'lid-page' }, topbar(ctx, dayLabel(g)), cap.el, table.el, actions));
    root.append(lid.el);
    table.set({ angles: g.angles, out: old, text: { main: '天亮了' } });
    lid.open();

    const paint = (text) => table.set({ angles: g.angles, out: [...old, ...shown], text });
    sayLines(dawnLines(g), (id) => {
      if (id === 'peace') paint({ main: '平安夜' });
      const m = id.match(/^(?:dead|num)_(\d+)$/);
      if (!m) return;
      // 念到誰，就在誰的座位蓋「出局」章
      shown.push(Number(m[1]) - 1);
      paint({ lead: '出局', main: shown.map((x) => `${num(x)} 號`).join('、') });
      playSound('stamp');
    }).then(() => actions.classList.remove('is-hidden'));

    return {
      update() {},
      destroy() {
        stopVoice();
        cap.destroy();
        table.destroy();
        delete html.dataset.stage;
      },
    };
  },
};

/** 輪流說話的畫面共用：一次亮一個座位，按鈕換下一位。 */
function turns({ label, lead, lines, button, next, timed = false }) {
  return {
    mount(root, ctx) {
      const game = () => ctx.store.get().game;
      const cap = createCaption();
      const table = createTable(game().players, (id, angle) => ctx.actions.moveSeat(id, angle));
      const timer = createTalkTimer((sec) => table.setTime(sec), () => sayLines(['timeup']));
      let turn = -1;
      const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: () => next(ctx.actions, game()) });
      root.append(topbar(ctx, dayLabel(game(), label)), cap.el, table.el,
        h('p', { class: 'ring-hint' }, '拖動名字可以調整座位'), h('div', { class: 'actions' }, btn));
      let alive = true;
      function render(first) {
        const g = game();
        const { order, pos } = turnOf(g, ctx.store.get().screen);
        table.set({ angles: g.angles, current: order[pos], out: outIds(g), text: { lead: lead(g) } });
        btn.textContent = button(g, pos >= order.length - 1);
        if (pos === turn) return; // 只是拖了座位，不重念、不重算時間
        turn = pos;
        timer.stop();
        const sec = timed ? g.rules.talk : 0;
        table.setTime(sec || null);
        // 念完輪到誰才開始算，被切到背景打斷也照樣開始
        sayLines(lines(g, order[pos], pos, first)).then(() => { if (alive && turn === pos && sec) timer.start(sec); });
      }
      render(true);
      return {
        update: () => render(false),
        destroy() { alive = false; timer.stop(); stopVoice(); cap.destroy(); table.destroy(); },
      };
    },
  };
}

function turnOf(g, screen) {
  if (screen === 'WORDS') return { order: g.words.queue, pos: g.words.pos };
  return screen === 'TIEBREAK' ? g.tie : g.speak;
}

export const words = turns({
  label: '遺言',
  lead: () => '遺言',
  // 兩個人都有遺言時，先念號碼才知道輪到誰
  lines: (g, id) => (g.words.queue.length > 1 ? [`num_${num(id)}`, 'lastwords'] : ['lastwords']),
  button: (g, last) => (!last ? '下一位' : g.words.next === 'NIGHT' ? '說完了，天黑' : '說完了，開始發言'),
  next: (actions) => actions.wordsNext(),
});

export const speak = turns({
  timed: true,
  label: '發言',
  lead: (g) => `第 ${g.speak.pos + 1} 位，共 ${g.speak.order.length} 位`,
  lines: (g, id, pos) => [pos === 0 ? `start_${num(id)}` : `turn_${num(id)}`],
  button: (g, last) => (last ? '開始投票' : '下一位'),
  next: (actions, g) => (g.speak.pos >= g.speak.order.length - 1 ? actions.startVoting() : actions.nextSpeaker()),
});

export const tiebreak = turns({
  timed: true,
  label: '平票',
  lead: (g) => `平票，都是 ${g.tie.votes} 票`,
  lines: (g, id, pos, first) => [...(first && pos === 0 ? ['tie'] : []), `turn_${num(id)}`],
  button: (g, last) => (last ? '重新投票' : '下一位'),
  next: (actions, g) => (g.tie.pos >= g.tie.order.length - 1 ? actions.tieDone() : actions.tieNext()),
});
