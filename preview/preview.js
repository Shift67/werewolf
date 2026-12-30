import { STYLES, svg } from './art.js';
import { h } from '../js/ui/dom.js';
import { roleCard } from '../js/ui/roleart.js';
import { stepper } from '../js/ui/controls.js';

const SCENES = [['home', '首頁'], ['night', '天黑'], ['dawn', '天亮'], ['good', '好人贏'], ['wolf', '狼人贏']];
const NAMES = ['小明', '阿華', '小美', '大雄', '阿凱', '小芳', '志明', '春嬌'];
const stage = document.querySelector('#stage');
const bar = document.querySelector('#bar');
const art = h('div', { class: 'art' });
const ui = h('div', { class: 'ui' });
stage.append(art, h('div', { class: 'veil' }), ui);

let style = STYLES[0];
let scene = 'home';
let turn = 0;
let shut = 0;
const letters = (t) => [...t].map((c, i) => h('span', { style: { '--n': i } }, c));
const day = () => scene === 'dawn' || scene === 'good';

const FRONT = {
  home() {
    const lit = new Set(['seer', 'witch']);
    const deck = h('div', { class: 'deck' }, ['seer', 'witch', 'guard', 'hunter'].map((r) => {
      const card = roleCard(r, 'button', { type: 'button', 'aria-pressed': String(lit.has(r)), onClick: () => {
        const on = card.getAttribute('aria-pressed') !== 'true';
        card.setAttribute('aria-pressed', String(on));
        card.classList.remove('is-new'); void card.offsetWidth; card.classList.add('is-new');
      } });
      return card;
    }));
    const count = (label, control, cls) => h('div', { class: `count ${cls}` }, h('span', { class: 'count-label' }, label), control);
    return [
      h('h1', { class: `p-title in${'DE'.includes(style.id) ? ' on-plate' : ''}` }, h('span', null, '狼人殺')),
      h('div', { class: 'panel' },
        h('div', { class: 'counts in', style: { '--n': 1 } },
          count('玩家', stepper({ label: '玩家', value: 8, min: 4, max: 10, onChange() {} }).el, ''),
          count('狼人', stepper({ label: '狼人', value: 2, min: 1, max: 3, onChange() {} }).el, 'count-wolf')),
        h('div', { class: 'in', style: { '--n': 2 } }, deck),
        h('button', { type: 'button', class: 'btn btn-primary btn-block go in', style: { '--n': 3 }, onClick: () => go('night') }, '開始')),
    ];
  },
  night() {
    const text = h('b', null, '選一個人');
    const ok = h('button', { type: 'button', class: 'btn btn-primary', disabled: true, onClick: () => go('dawn') }, '確定');
    const spots = NAMES.map((_, i) => h('button', { type: 'button', onClick: (e) => {
      ui.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
      e.currentTarget.classList.add('sel');
      text.textContent = `${i + 1} 號`;
      ok.disabled = false;
    } }, String(i + 1)));
    return [h('div', { class: 'time' }), h('p', { class: 'say' }, h('span', null, '預言家請睜眼。')),
      ring(spots, h('small', null, '預言家'), text, ok)];
  },
  dawn: () => [h('p', { class: 'say' }, h('span', null, '天亮了，請睜眼。')),
    ring(NAMES.map((n, i) => h('div', { class: `tag${i === 3 ? ' gone' : ''}` }, String(i + 1), h('small', null, n))),
      h('small', null, '昨晚出局'), h('b', null, '4 號'), h('button', { type: 'button', class: 'btn btn-primary', onClick: () => go('good') }, '留遺言'))],
  good: () => win('好人獲勝', ['seer', 'witch', 'guard', 'hunter', 'villager']),
  wolf: () => win('狼人獲勝', ['wolf', 'wolf']),
};
const ring = (spots, ...center) => h('div', { class: 'ring' }, h('div', { class: 'disc in' }, center),
  spots.map((s, i) => h('div', { class: 'spot', style: { '--a': `${(i * 360) / spots.length}deg` } }, h('div', { class: 'in', style: { '--n': i } }, s))));
const win = (title, roles) => [h('div', { class: 'p-win' }, h('h1', null, letters(title)),
  h('div', { class: 'cards' }, roles.map((r, i) => h('div', { class: 'in', style: { '--n': 12 + i } }, roleCard(r)))))];

function front() {
  stage.dataset.scene = scene;
  stage.dataset.style = style.id;
  stage.classList.toggle('is-day', day());
  stage.style.setProperty('--g', style.ground[day() ? 1 : 0]);
  ui.replaceChildren(...FRONT[scene]());
}

function go(next) {
  scene = next;
  turn += 1;
  stage.style.setProperty('--turn', turn);
  clearTimeout(shut);
  if (style.id === 'D') { // 布幕先拉上，換好場再打開
    ui.replaceChildren();
    stage.classList.add('is-shut');
    shut = setTimeout(() => { front(); shut = setTimeout(() => stage.classList.remove('is-shut'), 250); }, 640);
  } else front();
  paint();
}

function choose(s) {
  style = s;
  scene = 'home';
  clearTimeout(shut);
  stage.classList.remove('is-shut');
  art.replaceChildren(...['night', 'day'].map((k) => { const el = h('div', { class: k }); el.innerHTML = svg(s, k === 'day'); return el; }));
  front();
  paint();
}

const tabs = STYLES.map((s) => h('button', { type: 'button', onClick: () => choose(s) }, `${s.id} ${s.name}`));
const steps = SCENES.map(([id, name]) => h('button', { type: 'button', onClick: () => go(id) }, name));
bar.append(h('div', { role: 'group', 'aria-label': '哪一版' }, tabs), h('div', { role: 'group', 'aria-label': '哪個畫面' }, steps));
function paint() {
  tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(STYLES[i] === style)));
  steps.forEach((b, i) => b.setAttribute('aria-pressed', String(SCENES[i][0] === scene)));
}
choose(STYLES.find((s) => s.id === location.hash.slice(1)) || STYLES[0]);
