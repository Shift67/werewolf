// RESULT 結果：哪邊贏、每個人的身分和怎麼出局、每晚和每次投票發生什麼事。
// 狼人贏：晚上的村子劃過三道紅色爪痕。好人贏：太陽從村子後面升起。「再來一局」一次點擊就重新發身分。

import { h, setStage } from './dom.js';
import { createScene } from './scene.js';
import { roleArt, roleCard } from './roleart.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { playSound } from '../audio.js';
import { ROLE, dayStory, isWinner, nightResult, nightStory, num, teamCounts } from '../game.js';
import { OUT_TEXT } from '../effects.js';
import { modeOf } from '../modes.js';

const VOICE_AFTER_MS = 700; // 先聽到音效，主持人再開口

const ENDED = { title: '這局提前結束', art: 'eye', reason: () => '沒有分出勝負，身分如下' };

/** 出局的人帶走了誰。after：天亮後，還是投票後。 */
const outItems = (g, round, after) => g.outLog.filter((e) => e.round === round && e.after === after).map(({ id, target }) => {
  const { name, onOut } = ROLE[g.players[id].role];
  return h('li', { class: 'story-item' },
    h('h3', { class: 'story-round' }, `第 ${round} 天${name}`, h('b', null, target === null ? onOut.none : `${num(target)} 號出局`)),
    h('dl', { class: 'story-list' }, h('div', null, h('dt', null, `${num(id)} 號`), h('dd', null, target === null ? '沒有帶走人' : `帶走 ${num(target)} 號`))));
});

/** 照時間順序：第 1 晚、第 1 天、第 2 晚…… 晚上是黑的，白天是白的。 */
function story(g) {
  const days = [];
  for (const night of g.log) {
    days.push(h('li', { class: 'story-item is-night' },
      h('h3', { class: 'story-round' }, `第 ${night.round} 晚`, h('b', null, nightResult(night))),
      h('dl', { class: 'story-list' }, nightStory(g, night).map(([who, did]) => h('div', null, h('dt', null, who), h('dd', null, did))))));
    days.push(...outItems(g, night.round, 'DAWN'));
    for (const vote of g.dayLog.filter((d) => d.round === night.round)) {
      const { title, lines, end } = dayStory(vote);
      days.push(h('li', { class: 'story-item' },
        h('h3', { class: 'story-round' }, `第 ${vote.round} 天${title}`, h('b', null, end)),
        h('dl', { class: 'story-list is-votes' }, lines.map(([got, by]) => h('div', null, h('dt', null, got), h('dd', null, `${by}投的`))))));
    }
    days.push(...outItems(g, night.round, 'VERDICT'));
  }
  return days;
}

export function mount(root, ctx, state, { arrived = false } = {}) {
  const g = state.game;
  const { winner } = g.result;
  const win = modeOf(g.mode).wins.find((w) => w.team === winner) || ENDED;
  const cap = createCaption('sr-only');
  setStage(winner === 'ended' ? 'ended' : `${winner}-win`);

  const people = g.players.map((p, i) => h('li', {
    class: `person${p.alive ? '' : ' is-out'}${isWinner(p, winner) ? ' is-win' : ''}`,
    style: { '--at': `${260 + i * 45}ms` },
  },
  roleCard(p.role),
  h('div', { class: 'person-text' },
    h('p', { class: 'person-who' }, h('b', null, String(num(p.id))), h('span', null, p.name)),
    h('p', { class: 'person-fate' }, p.alive ? '活到最後' : OUT_TEXT[p.out.by](p.out.round)))));

  const items = story(g);
  let busy = false;
  const once = (fn) => () => { if (busy) return; busy = true; fn(); };
  root.append(
    h('div', { class: `result is-${winner}` },
      h('header', { class: 'win' },
        winner === 'ended' ? h('div', { class: 'win-art' }, roleArt(win.art)) : createScene({ day: winner === 'good', claws: winner === 'wolf', cls: 'hero is-rising' }),
        h('h1', { class: 'result-title', 'aria-label': win.title }, Array.from(win.title, (ch, i) => h('span', { style: { '--n': String(i) } }, ch))),
        h('p', { class: 'result-sub' }, win.reason(teamCounts(g.players))),
        cap.el),
      h('div', { class: 'result-in' },
        h('ol', { class: 'people', 'aria-label': '每個人的身分', style: { '--cols': String(people.length > 6 ? Math.ceil(people.length / 2) : people.length) } }, people),
        items.length ? h('section', { class: 'story' }, h('h2', { class: 'home-h' }, '這局發生的事'), h('ol', { class: 'story-items' }, items)) : null)),
    h('footer', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn', onClick: once(() => ctx.actions.quitToSetup()) }, '回設定'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: once(() => ctx.replay()) }, '再來一局')));

  // 重新整理回到這頁時不再念一次
  let timer = 0;
  if (arrived && winner !== 'ended') {
    playSound(`win_${winner}`);
    timer = setTimeout(() => sayLines([`win_${winner}`]), VOICE_AFTER_MS);
  }
  return { update() {}, destroy() { clearTimeout(timer); cap.destroy(); stopVoice(); setStage(); } };
}
