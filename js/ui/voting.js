// VOTING 投票：每個存活的人輪流，對著螢幕上的名條點一下 = 投一票。自己也可以投自己，也可以按「棄票」。
// 點在哪裡，就在那裡蓋一個圈選章（圓圈裡一個「卜」），同時爆開一下。可以連續快點，每一下都算一票。
// 每一票隨機一個鮮豔的顏色（連續兩票不同色），這一票的爆炸和章同一個顏色。
// 身上有 2 票以上的人，名條外面圍一圈火焰框，顏色跟最後一個章一樣，票越多火舌越高、動得越快。
// 最後一個人投完，停一下再自動開票；停的這段時間還可以收回。
// 名條會自己排到剛好放滿畫面，不用捲動：手指一碰到就算一票，要捲的話會誤投。

import { h, topbar, nameStyle } from './dom.js';
import { keepFit, nameLabel } from './namegrid.js';
import { voteChoices, pickVoteColor, num } from '../game.js';
import { createCaption } from './caption.js';
import { sayLines, stopVoice } from '../voice.js';
import { LAST_VOTE_HOLD_MS, TAP_GUARD_MS } from '../config.js';
import { vibrate } from '../device.js';
import { playSound } from '../audio.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 圈選章：圓圈裡一個「卜」。 */
function voteStamp(i, at, fresh, color) {
  const [fx, fy] = at || [0.5, 0.5];
  // 每個章的角度由位置決定（不是亂數），重新整理後長得一樣
  const tilt = Math.round(((fx * 97 + fy * 61) % 1) * 30 - 15);
  return h('span', {
    class: `vote-stamp${fresh ? ' is-new' : ''}`,
    dataset: { i: String(i) },
    style: { left: `${fx * 100}%`, top: `${fy * 100}%`, '--tilt': `${tilt}deg`, '--vc': color || '#2F4BFF' },
    'aria-hidden': 'true',
  }, '卜');
}

/** 在畫面上 (x, y) 爆開。level：這個人目前第幾票。 */
function burst(x, y, level, color) {
  if (reduced()) return;
  const k = Math.min(level, 5);
  const sparks = 8 + (k - 1) * 5;
  const dist = 46 + (k - 1) * 26;
  const dur = 460 + (k - 1) * 90;
  const kids = [h('i', { class: 'boom-flash' }), h('i', { class: 'boom-ring' })];
  if (k >= 2) kids.push(h('i', { class: 'boom-ring boom-ring-2' }));
  if (k >= 3) kids.push(h('i', { class: 'boom-ring boom-ring-3' }));
  for (let j = 0; j < sparks; j++) {
    const a = (360 / sparks) * j + (j % 2 ? 360 / sparks / 2 : 0);
    const d = dist * (j % 3 === 0 ? 1 : j % 3 === 1 ? 0.72 : 0.86);
    kids.push(h('i', { class: 'boom-spark', style: { '--a': `${a}deg`, '--d': `${-d}px` } }));
  }
  const el = h('div', {
    class: `boom boom-l${k}`,
    style: { left: `${x}px`, top: `${y}px`, '--c': color, '--s': String(0.8 + k * 0.35), '--dur': `${dur}ms` },
    'aria-hidden': 'true',
  }, kids);
  document.body.append(el);
  setTimeout(() => el.remove(), dur + 80);
}

export function mount(root, ctx) {
  let pending = null; // 最後一票還沒送出：{ timer, target, at, color }
  let built = null;
  let stopFit = null;
  let gone = false;
  let talking = false; // 主持人正在說「開始投票」，先顯示他的字幕
  const openedAt = performance.now();
  const cap = createCaption('vote-hint'); // 主持人說完話，這裡改寫怎麼投

  function game() {
    return ctx.store.get().game;
  }

  // 這一輪（或這次加賽）的名條固定不重建，蓋上去的章和爆炸才不會被洗掉
  function build(g) {
    const v = g.vote;
    const list = g.players.filter((p) => p.alive && (!v.restrict || v.restrict.includes(p.id)));
    const buttons = new Map();
    const grid = h('div', { class: 'vote-grid' }, list.map((p) => {
      const marks = h('span', { class: 'vote-marks', 'aria-hidden': 'true' });
      const selfTag = h('span', { class: 'vote-self' }, '自己');
      const flame = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      flame.setAttribute('class', 'vote-flame');
      flame.setAttribute('aria-hidden', 'true');
      const btn = h('button', {
        type: 'button',
        class: 'vote-btn',
        'data-own-sound': true,
        // 手指一碰到就算一票，不等 click：連續快點每一下都算，也不會被當成雙擊放大
        onPointerdown: (e) => {
          if (e.pointerType !== 'mouse' || e.button === 0) { e.preventDefault(); onVote(e, p.id); }
        },
        // 鍵盤（Enter、空白鍵）沒有 pointerdown，只有 click
        onClick: (e) => { if (e.detail === 0) onVote(e, p.id); },
      }, flame, marks, selfTag, nameLabel(p));
      buttons.set(p.id, { btn, marks, selfTag, flame, name: p.name, votes: 0, color: '' });
      return btn;
    }));
    // iPad Safari：快速連點時擋掉「雙擊放大」。票已經在 pointerdown 算過了，不需要後面的 click。
    grid.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    grid.addEventListener('dblclick', (e) => e.preventDefault());
    const voterEl = h('p', { class: 'vote-voter' });
    const voters = h('ol', { class: 'vote-voters', 'aria-label': '投票順序' });
    const undoBtn = h('button', { type: 'button', class: 'btn', onClick: undo }, '收回上一票');
    const skipBtn = h('button', { type: 'button', class: 'btn', onClick: () => commitVote(null) });
    root.replaceChildren(
      topbar(ctx, h('span', { class: 'round-label' }, `第 ${g.round} 天 · ${v.restrict ? '重新投票' : '投票'}`)),
      h('div', { class: 'vote-head' }, voterEl, cap.el),
      h('div', { class: 'stage vote' }, grid),
      voters,
      h('div', { class: 'actions actions-row' }, undoBtn, skipBtn));
    built = { key: voteKey(g), grid, buttons, voterEl, voters, undoBtn, skipBtn, freshIndex: -1 };
    stopFit?.();
    stopFit = keepFit(grid);
  }

  const showHint = () => {
    if (talking) return;
    cap.el.textContent = pending ? '馬上開票，要改現在按「收回上一票」'
      : game().vote.restrict ? '只能投平票的人，點一下就算一票' : '點你要投的人，點一下就算一票';
  };

  function voteKey(g) {
    const v = g.vote;
    return `${g.id}-${g.round}-${(v.restrict || []).join(',')}`;
  }

  function onVote(e, target) {
    const g = game();
    const v = g.vote;
    if (pending || v.ballots.length >= v.order.length) return;
    if (performance.now() - openedAt < TAP_GUARD_MS) return; // 上一頁的連點不算票
    if (!voteChoices(g.players, v.restrict).includes(target)) return;
    const btn = e.currentTarget;
    const r = btn.getBoundingClientRect();
    // 鍵盤按的（沒有座標）就蓋在中間
    const hasPoint = e.clientX || e.clientY;
    const cx = hasPoint ? e.clientX : r.left + r.width / 2;
    const cy = hasPoint ? e.clientY : r.top + r.height / 2;
    // 章不能超出名條
    const pad = 22;
    const fx = Math.min(1 - pad / r.width, Math.max(pad / r.width, (cx - r.left) / r.width));
    const fy = Math.min(1 - pad / r.height, Math.max(pad / r.height, (cy - r.top) / r.height));
    const at = [fx, fy];
    const level = v.ballots.filter((b) => b.target === target).length + 1;
    const prevColor = v.ballots.length ? v.ballots[v.ballots.length - 1].color : null;
    const color = pickVoteColor(prevColor);

    burst(cx, cy, level, color);
    if (ctx.soundOn()) playSound('vote', level);
    vibrate(level >= 2 ? [20, 30, 40] : 20);
    if (!reduced()) {
      btn.classList.remove(`is-hit-1`, `is-hit-2`, `is-hit-3`);
      void btn.offsetWidth;
      btn.classList.add(`is-hit-${Math.min(level, 3)}`);
    }

    commitVote(target, at, color);
  }

  /** 算一票。target 是 null 就是棄票。最後一票先停一下，讓大家看到、也可以收回，再開票。 */
  function commitVote(target, at = null, color = null) {
    const v = game().vote;
    if (pending || v.ballots.length >= v.order.length) return;
    if (v.ballots.length === v.order.length - 1) {
      pending = { target, at, color };
      pending.timer = setTimeout(() => {
        pending = null;
        if (ctx.store.get().screen === 'VOTING') ctx.actions.castVote(target, at, color);
      }, LAST_VOTE_HOLD_MS);
      built.freshIndex = v.ballots.length;
      render();
      return;
    }
    built.freshIndex = v.ballots.length;
    ctx.actions.castVote(target, at, color);
  }

  function undo() {
    if (pending) {
      clearTimeout(pending.timer);
      pending = null;
      render();
      return;
    }
    ctx.actions.undoVote();
  }

  function render() {
    const g = game();
    const v = g.vote;
    if (!built || built.key !== voteKey(g)) build(g);
    // 畫面上算進還沒送出的最後一票
    const ballots = pending ? [...v.ballots, pending] : v.ballots;
    const voterId = v.order[ballots.length] ?? null;
    const choices = new Set(voteChoices(g.players, v.restrict));

    // 輪到誰：換人時淡入一下
    const label = voterId == null ? '開票' : `${num(voterId)} 號 ${g.players[voterId].name}`;
    if (built.voterEl.textContent !== label) {
      built.voterEl.textContent = label;
      Object.assign(built.voterEl.style, nameStyle(label, 56, 22, 'var(--head-w)'));
      built.voterEl.classList.remove('fade-in');
      void built.voterEl.offsetWidth;
      built.voterEl.classList.add('fade-in');
    }

    for (const [id, b] of built.buttons) {
      const self = id === voterId;
      b.btn.disabled = !choices.has(id);
      b.btn.classList.toggle('is-self', self);
      b.selfTag.hidden = !self;
      b.btn.setAttribute('aria-label', `投給 ${num(id)} 號 ${b.name}`);
      // 章：照投票紀錄補上新的、拿掉收回的
      const want = ballots.map((bl, i) => [bl, i]).filter(([bl]) => bl.target === id);
      const have = new Map([...b.marks.children].map((m) => [Number(m.dataset.i), m]));
      for (const [i, m] of have) if (!want.some(([, wi]) => wi === i)) m.remove();
      for (const [bl, i] of want) {
        if (!have.has(i)) b.marks.append(voteStamp(i, bl.at, i === built.freshIndex, bl.color));
      }
      // 火焰框：2 票以上才有，顏色跟最後一個章一樣
      b.votes = want.length;
      b.color = want.length ? want[want.length - 1][0].color || '#2F4BFF' : '';
      b.btn.classList.toggle('has-flame', b.votes >= 2);
      if (b.votes < 2) b.flame.replaceChildren();
    }
    built.freshIndex = -1;

    built.voters.replaceChildren(...v.order.map((id, i) => h('li', {
      class: `voter${i === ballots.length ? ' is-current' : ''}${i < ballots.length ? ' is-done' : ''}`,
    }, String(num(id)))));

    const skipped = ballots.filter((b) => b.target === null).length;
    built.skipBtn.textContent = skipped ? `棄票（${skipped}）` : '棄票';
    built.skipBtn.disabled = voterId == null;
    built.undoBtn.disabled = ballots.length === 0;
    if (pending) talking = false;
    showHint();
  }

  // 火焰框動畫：約 30fps 重畫有 2 票以上的名條；減少動態時停在固定的樣子
  let rafId = 0;
  let tickCount = 0;
  const tick = (now) => {
    rafId = requestAnimationFrame(tick);
    tickCount += 1;
    if (tickCount % 2) return;
    if (!built) return;
    const t = reduced() ? 0 : now / 1000;
    for (const b of built.buttons.values()) {
      if (b.votes >= 2) paintFlame(b, t);
      else if (b.flame.firstChild) b.flame.replaceChildren();
    }
  };

  // 平票重投的話，上一個畫面已經說過要重新投票
  talking = !game().vote.restrict && !game().vote.ballots.length;
  render();
  if (talking) sayLines(['vote']).then(() => { talking = false; if (!gone) showHint(); });
  rafId = requestAnimationFrame(tick);
  return {
    update: render,
    destroy() {
      gone = true;
      if (pending) clearTimeout(pending.timer);
      pending = null;
      cancelAnimationFrame(rafId);
      stopFit?.();
      cap.destroy();
      stopVoice();
    },
  };
}

/** 火焰框的形狀：沿著名條一圈，火舌尖和凹處交錯，用曲線畫成圓滑的火舌；上緣高、下緣矮。 */
function flamePath(w, h, amp, t, P) {
  const per = 2 * (w + h);
  const N = Math.max(20, Math.round(per / 14)) * 2;
  const pts = [];
  for (let i = 0; i < N; i++) {
    const d = (i / N) * per;
    let x; let y; let nx; let ny; let tx; let ty; let bias;
    if (d < w) { x = d; y = 0; nx = 0; ny = -1; tx = 1; ty = 0; bias = 1.35; }
    else if (d < w + h) { x = w; y = d - w; nx = 1; ny = 0; tx = 0; ty = 1; bias = 1; }
    else if (d < 2 * w + h) { x = w - (d - w - h); y = h; nx = 0; ny = 1; tx = -1; ty = 0; bias = 0.6; }
    else { x = 0; y = h - (d - 2 * w - h); nx = -1; ny = 0; tx = 0; ty = -1; bias = 1; }
    const near = 12;
    if (x < near && y < near) { nx = -0.7; ny = -0.7; }
    else if (x > w - near && y < near) { nx = 0.7; ny = -0.7; }
    else if (x > w - near && y > h - near) { nx = 0.7; ny = 0.7; }
    else if (x < near && y > h - near) { nx = -0.7; ny = 0.7; }
    let off;
    let sway = 0;
    if (i % 2 === 0) {
      off = amp * bias * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.93 + t * 2.7) * 0.6 + Math.sin(i * 0.37 - t * 1.9) * 0.4));
      sway = Math.sin(i * 1.3 + t * 4.2) * amp * 0.25;
    } else {
      off = amp * 0.12;
    }
    pts.push([P + x + nx * (3 + off) + tx * sway, P + y + ny * (3 + off) + ty * sway]);
  }
  const f = (v) => v.toFixed(1);
  let d = `M${f(pts[1][0])} ${f(pts[1][1])}`;
  for (let i = 2; i <= N; i += 2) {
    const tip = pts[i % N];
    const next = pts[(i + 1) % N];
    d += `Q${f(tip[0])} ${f(tip[1])} ${f(next[0])} ${f(next[1])}`;
  }
  // 內圈貼著名條，用 evenodd 挖空，只剩一圈框
  d += `ZM${P - 1} ${P - 1}H${P + w + 1}V${P + h + 1}H${P - 1}Z`;
  return d;
}

function paintFlame(b, t) {
  const w = b.btn.offsetWidth;
  const h = b.btn.offsetHeight;
  if (!w || !h) return;
  const amp = Math.min(26, 11 + (b.votes - 2) * 5); // 票越多，火舌越高
  const P = Math.ceil(amp * 1.4) + 8;
  const speed = 1 + (b.votes - 2) * 0.35; // 票越多，動得越快
  const svg = b.flame;
  svg.setAttribute('width', String(w + 2 * P));
  svg.setAttribute('height', String(h + 2 * P));
  svg.style.left = `${-P}px`;
  svg.style.top = `${-P}px`;
  let path = svg.firstChild;
  if (!path) {
    path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
  }
  path.setAttribute('fill', b.color);
  path.setAttribute('d', flamePath(w, h, amp, t * speed, P));
}
