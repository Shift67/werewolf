// OUTACT 出局的人還可以行動：在平板上選一個人帶走，或是不選。限時，時間到就算不選。
// 誰可以、什麼時候可以、畫面上的字，都寫在角色檔案的 onOut。做完先公布，再檢查勝負（js/state.js 的 settle）。

import { h, topbar, nameStyle } from './dom.js';
import { createCaption } from './caption.js';
import { createTable } from './table.js';
import { createTalkTimer } from './talktimer.js';
import { keepFit, nameLabel } from './namegrid.js';
import { sayLines, stopVoice } from '../voice.js';
import { playSound } from '../audio.js';
import { vibrate } from '../device.js';
import { TICK_SECONDS } from '../config.js';
import { ROLE, gameWinner, isWolfSide, num, pendingOut } from '../game.js';

export function mount(root, ctx) {
  const game = () => ctx.store.get().game;
  let clean = [];
  let shown = '';
  const stop = () => { clean.forEach((fn) => fn()); clean = []; stopVoice(); };
  const head = (g, name) => topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 天 · ${name}`));

  /** 選一個人，再按確定。時間到還沒按，就是不帶人。 */
  function choose(g, id) {
    const { name, onOut } = ROLE[g.players[id].role];
    const cap = createCaption('vote-hint');
    const bar = h('i');
    let pick = null;
    let open = true;
    const decide = (target) => { if (open) { open = false; ctx.actions.outAct(target); } };
    const buttons = onOut.choices(g, id).map((t) => h('button', {
      type: 'button', class: 'vote-btn', 'aria-pressed': 'false', onClick: () => { pick = pick === t ? null : t; paint(); }, dataset: { id: String(t) },
    }, nameLabel(g.players[t])));
    const grid = h('div', { class: 'vote-grid' }, buttons);
    const skip = h('button', { type: 'button', class: 'btn', onClick: () => decide(null) }, onOut.skip);
    const ok = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => { if (pick != null) decide(pick); } });
    const paint = () => {
      for (const b of buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.id) === pick));
      ok.disabled = pick == null;
      ok.textContent = pick == null ? onOut.ask : onOut.confirm(num(pick));
    };
    const who = `${num(id)} 號 ${g.players[id].name}`;
    root.replaceChildren(head(g, name),
      h('div', { class: 'vote-head' }, h('p', { class: 'vote-voter', style: nameStyle(who, 56, 22, 'var(--head-w)') }, who), cap.el),
      h('div', { class: 'out-time', 'aria-hidden': 'true' }, bar),
      h('div', { class: 'stage vote' }, grid),
      h('div', { class: 'actions actions-row' }, skip, ok));
    paint();
    const timer = createTalkTimer((sec, left, changed) => {
      bar.style.transform = `scaleX(${left})`;
      if (changed && sec > 0 && sec <= TICK_SECONDS) playSound('tick');
    }, () => decide(null));
    clean = [() => { open = false; timer.stop(); cap.destroy(); }, keepFit(grid)];
    // 主持人說完才開始算時間，被打斷也照樣開始
    sayLines([`${g.players[id].role}_act`]).then(() => { if (open) timer.start(onOut.seconds); });
  }

  /** 公布帶走了誰。 */
  function announce(g, { id, target }) {
    const { name, lines, onOut } = ROLE[g.players[id].role];
    const { reveal } = g.rules;
    const role = target === null ? null : g.players[target].role;
    const cap = createCaption();
    const table = createTable(g.players);
    const out = g.players.filter((p) => !p.alive).map((p) => p.id);
    const known = (told) => (reveal ? Object.fromEntries(out.filter((x) => x !== target || told).map((x) => [x, g.players[x].role])) : {});
    const paint = (text, told = false) => table.set({ angles: g.angles, out, roles: known(told), text });
    const more = pendingOut(g);
    const winner = gameWinner(g);
    const next = more ? more.spec.button : winner ? '看結果' : g.outAct.from === 'VERDICT' || g.dawn.hasWords ? '留遺言' : '開始發言';
    const btn = h('button', { type: 'button', class: 'btn btn-primary btn-block', onClick: () => ctx.actions.afterOutAct() }, next);
    const actions = h('div', { class: 'actions is-hidden' }, btn);
    root.replaceChildren(head(g, name), cap.el, table.el, actions);
    clean = [() => cap.destroy(), () => table.destroy()];
    let gone = false;
    clean.push(() => { gone = true; });
    if (target === null) paint({ main: onOut.none });
    else {
      paint({ lead: '出局', main: `${num(target)} 號` });
      playSound('stamp');
      vibrate(40);
    }
    const say = target === null ? (lines.skip ? [`${g.players[id].role}_skip`] : []) : [`out_${num(target)}`, ...(reveal ? [`is_${role}`] : [])];
    const tell = () => paint({ lead: '出局', main: `${num(target)} 號`, name: ROLE[role].name, wolf: isWolfSide(role) }, true);
    sayLines(say, (line) => { if (line.startsWith('is_')) tell(); }).then(() => {
      if (gone) return;
      if (target !== null && reveal) tell();
      actions.classList.remove('is-hidden');
    });
  }

  function render() {
    const g = game();
    const key = `${g.outAct.id}-${g.outAct.done}`;
    if (key === shown) return;
    shown = key;
    stop();
    if (g.outAct.done) announce(g, g.outAct);
    else choose(g, g.outAct.id);
  }

  render();
  return { update: render, destroy: stop };
}
