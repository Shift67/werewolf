// 角色圖預覽頁：只給選設計用，沒有放進遊戲。
import { h } from '../js/ui/dom.js';
import { createNote } from '../js/ui/note.js';
import { ROLES, ROLE_LABEL, ROLE_DESC, MIN_PLAYERS, MAX_PLAYERS, maxWolves, preset, roleCounts } from '../js/game.js';
import { roleArt } from './roleart.js';

let count = 6;
let wolves = 1;
let picked = 'wolf';

const step = (label, text, off, fn) => h('button', {
  type: 'button', class: 'pv-step', 'aria-label': label, disabled: off, onClick: () => { fn(); paint(); },
}, text);
const wolfSteps = () => [
  step('狼人減一', '−', wolves <= 1, () => { wolves -= 1; }),
  step('狼人加一', '＋', wolves >= maxWolves(count), () => { wolves += 1; }),
];
const setCount = (n) => { count = n; wolves = preset(n).wolves; };

const counter = h('div', { class: 'pv-count' });
const deck = h('div');
const kinds = h('div', { class: 'kinds' });

function paint() {
  const c = roleCounts(count, wolves);
  counter.replaceChildren(
    step('人數減一', '−', count <= MIN_PLAYERS, () => setCount(count - 1)),
    h('output', null, `${count} 人`),
    step('人數加一', '＋', count >= MAX_PLAYERS, () => setCount(count + 1)));
  deck.replaceChildren(
    h('div', { class: 'deck' }, ROLES.flatMap((r) => Array.from({ length: c[r] }, () => h('button', {
      type: 'button', class: 'deck-card', 'aria-pressed': String(r === picked), onClick: () => { picked = r; paint(); },
    }, roleArt(r), ROLE_LABEL[r])))),
    h('p', { class: 'deck-note' }, h('b', null, ROLE_LABEL[picked]), `：${ROLE_DESC[picked]}`),
    h('div', { class: 'deck-wolf' }, '狼人', ...wolfSteps()));
  kinds.replaceChildren(...ROLES.map((r) => h('div', { class: `kind${r === 'wolf' ? ' kind-wolf' : ''}` },
    roleArt(r),
    h('div', null, h('p', { class: 'kind-name' }, ROLE_LABEL[r]), h('p', { class: 'kind-num' }, `${c[r]} 人`)),
    r === 'wolf' ? h('div', { class: 'kind-steps' }, wolfSteps()) : null,
    h('p', { class: 'kind-desc' }, ROLE_DESC[r]))));
}

function note(role) {
  const { card } = createNote({ soundOn: () => false }, { role });
  card.classList.add('has-art');
  card.querySelector('.note-content').prepend(roleArt(role));
  return card;
}

const people = [['小明', 'wolf', '第 2 天投票出局'], ['阿華', 'seer', '第 1 晚被狼人殺'], ['小美', 'witch', '存活'], ['大雄', 'villager', '存活']];

document.getElementById('pv').append(
  h('h1', null, '角色圖預覽'),
  h('p', { class: 'pv-text' }, '還沒放進遊戲。看完告訴我選 A 還是 B，哪張圖要改。'),
  h('h2', null, '1. 選角色'),
  h('p', { class: 'pv-text' }, '現在只有一行字，而且藏在「規則」裡。加減人數和狼人，看兩種做法怎麼變。'),
  counter,
  h('p', { class: 'pv-label' }, 'A　一人一張牌'), deck,
  h('p', { class: 'pv-label' }, 'B　一種角色一格'), kinds,
  h('h2', null, '2. 看身分的紙條'),
  h('p', { class: 'pv-text' }, '按住打開，放開蓋回去。沒打開前四張一模一樣。'),
  h('div', { class: 'pv-notes' }, ROLES.map(note)),
  h('h2', null, '3. 結果頁'),
  h('table', { class: 'pv-result' }, h('tbody', null, people.map(([n, r, s], i) => h('tr', null,
    h('td', null, String(i + 1)), h('td', null, n), h('td', null, roleArt(r)), h('td', null, ROLE_LABEL[r]), h('td', null, s))))));
paint();
