// 忘記身分：大家都看過之後，白天從選單選自己的名字，用同一張紙條再看一次。
// 流程和發身分一樣：選名字 → 全黑交接 → 按住看 → 全黑 0.6 秒 → 回到原本的畫面。
// 蓋在原本的畫面上面，原本的進度不動；切到背景就整個收掉。

import { h, nameStyle } from './dom.js';
import { createNote } from './note.js';
import { keepFit, nameLabel } from './namegrid.js';
import { BLACKOUT_MS } from '../config.js';
import { num } from '../game.js';

let dispose = null;

export function closePeek() {
  dispose?.();
}

export function openPeek(ctx) {
  closePeek();
  const { players } = ctx.store.get().game;
  const el = h('div', { class: 'peek frame', role: 'dialog', 'aria-modal': 'true', 'aria-label': '忘記身分' });
  let note = null;
  let timer = 0;
  let stopFit = null;
  const show = (dark, ...kids) => {
    note?.destroy();
    note = null;
    el.classList.toggle('is-dark', dark);
    el.replaceChildren(...kids);
  };
  dispose = () => {
    clearTimeout(timer);
    stopFit?.();
    note?.destroy();
    el.remove();
    dispose = null;
  };

  const grid = h('div', { class: 'vote-grid' }, players.map((p) => h('button', {
    type: 'button', class: 'vote-btn', onClick: () => handoff(p),
  }, nameLabel(p))));

  function pick() {
    show(false,
      h('p', { class: 'caption' }, '你是誰？'),
      h('div', { class: 'stage vote' }, grid),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn btn-block', onClick: closePeek }, '取消')));
  }

  function handoff(p) {
    show(true,
      h('div', { class: 'stage handoff' },
        h('p', { class: 'handoff-lead' }, '把平板交給'),
        h('p', { class: 'handoff-num' }, `${num(p.id)} 號`),
        h('p', { class: 'handoff-name', style: nameStyle(p.name, 140, 36, '(min(100vw, 760px) - 48px)') }, p.name)),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn btn-light btn-block', onClick: () => look(p) }, `我是 ${p.name}`),
        h('button', { type: 'button', class: 'btn btn-quiet btn-block', onClick: closePeek }, '取消')));
  }

  function look(p) {
    const done = h('button', { type: 'button', class: 'btn btn-primary btn-block', disabled: true }, '看好了，放回桌上');
    const wrap = h('div', { class: 'actions is-hidden' }, done);
    const n = createNote(ctx, p, () => { wrap.classList.remove('is-hidden'); done.disabled = false; });
    done.addEventListener('click', () => {
      show(true, h('div', { class: 'blackout', 'aria-hidden': 'true' }));
      timer = setTimeout(closePeek, BLACKOUT_MS);
    });
    show(false, h('div', { class: 'stage look' }, n.card), wrap);
    note = n;
  }

  document.body.append(el);
  pick();
  stopFit = keepFit(grid);
}
