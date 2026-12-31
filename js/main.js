// 進入點：載入設定、畫面切換、中斷與重新整理後的「繼續」。

import { installScene } from './ui/scene.js';
import { installPress } from './ui/press.js';
import { createStore, IN_GAME } from './state.js';
import { loadSettings, sanitizeSettings, saveSettings } from './settings.js';
import { remove } from './storage.js';
import { ROLE, cleanName, usableJobs } from './game.js';
import { modeOf } from './modes.js';
import { initAudio, wakeAudio, warmTap, playSound, setInterruptHandler, setSoundMuted, getContext } from './audio.js';
import { loadVoice, unlockVoice, stopVoice, setMuted } from './voice.js';
import { installGuards, keepAwake, primeAwake, afterPaint } from './device.js';
import { TAP_GUARD_MS, RESULT_GUARD_MS, LAYER_GUARD_MS } from './config.js';
import { h, confirm, hush, phrases, setStage } from './ui/dom.js';
import { openMenu, closeMenu } from './ui/menu.js';
import { closeHowto } from './ui/howto.js';
import { closePeek } from './ui/peek.js';
import { ensureSound } from './ui/soundcheck.js';
import * as setupUI from './ui/setup.js';
import * as dealingUI from './ui/dealing.js';
import * as nightUI from './ui/night.js';
import * as dayUI from './ui/day.js';
import * as outactUI from './ui/outact.js';
import * as votingUI from './ui/voting.js';
import * as verdictUI from './ui/verdict.js';
import * as resultUI from './ui/result.js';

const VIEWS = {
  SETUP: setupUI,
  DEALING: dealingUI,
  NIGHT: nightUI,
  DAWN: dayUI.dawn,
  OUTACT: outactUI,
  WORDS: dayUI.words,
  SPEAK: dayUI.speak,
  VOTING: votingUI,
  TIEBREAK: dayUI.tiebreak,
  VERDICT: verdictUI,
  RESULT: resultUI,
};

// 這些畫面被打斷時整個收掉，回來只剩「繼續」
const GUARDED = new Set(['NIGHT', 'DAWN']);
// 這些畫面有自己的進場，不再整頁淡入，免得閃一下
const OWN_ENTRANCE = new Set(['DEALING', 'NIGHT', 'DAWN', 'RESULT']);
// 這些畫面不是剛好一頁：首頁和結果可以捲動，晚上和天亮自己排版
const OWN_LAYOUT = new Set(['SETUP', 'NIGHT', 'DAWN', 'RESULT']);

const root = document.getElementById('app');
const store = createStore();

let settings = loadSettings();
let current = null; // { screen, view, el }
let previous = null; // 上一個畫面的元素，天黑時從兩邊闔起來用
let gate = false; // 正在顯示「繼續」
let gateBroken = false; // 按了「繼續」、還在準備時又被打斷
let lastScreen = null;
let turnKey = ''; // 現在是哪個畫面、輪到第幾位
let turnAt = -1e9; // 什麼時候換的，用來擋連點。還沒畫出來之前是 Infinity
let blockedAt = -1e9; // 上一次擋掉的點擊
let newer = false; // 新版已經下載好，等著換

// 所有動作都包一層：萬一有例外，畫面重畫一次，不讓 app 卡死。
const actions = new Proxy(store.actions, {
  get(target, prop) {
    const fn = target[prop];
    return (...args) => {
      try {
        return fn(...args);
      } catch (e) {
        hush(e);
        if (store.get().screen !== 'NIGHT') render({ force: true });
        return undefined;
      }
    };
  },
});

/** 剛換一頁、或剛關掉一個視窗：接下來這一小段時間，連點不算。 */
function turned() {
  turnAt = Infinity;
  afterPaint(() => { turnAt = performance.now(); });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 紙紋和印章遮罩：發身分前一定要先載好，否則第一個人的卡片可能少了紙紋，和後面的人看起來不一樣
const texturesReady = Promise.all(['img/paper-noise.png', 'img/stamp-mask.png'].map((src) => {
  const img = new Image();
  img.src = src;
  return (img.decode ? img.decode() : Promise.resolve()).catch(() => {});
}));

/** 名字要用到的字型：比較少見的字放在另一個檔案，用到才下載。 */
const fontsReady = (text) => Promise.all(['700 100px "LXGW WenKai TC"', '400 20px "Noto Sans TC"', '700 20px "Noto Sans TC"']
  .map((f) => document.fonts?.load(f, text).catch(() => {})));

function applyMute() {
  setMuted(settings.muted);
  setSoundMuted(settings.muted);
  document.documentElement.toggleAttribute('data-muted', settings.muted);
}

const ctx = {
  store,
  actions,
  /** 發身分前要準備好的東西：紙紋、名字的字型。最多等 2 秒，不會卡住。 */
  assetsReady: (names) => Promise.race([Promise.all([texturesReady, fontsReady(names.join(''))]), wait(2000)]),
  getSettings: () => settings,
  saveSettings: (s) => { settings = s; saveSettings(s); },
  /** 換模式：名字留著，人數和規則換成那個模式的預設。 */
  setMode: (mode) => { ctx.saveSettings(sanitizeSettings({ mode, names: settings.names, muted: settings.muted })); render({ force: true }); },
  soundOn: () => !settings.muted,
  isMuted: () => settings.muted,
  setMuted: (v) => { settings.muted = v; saveSettings(settings); applyMute(); },
  openMenu: () => openMenu(ctx),
  /** 在點擊當下呼叫：解鎖聲音，回傳 { running, ready }。 */
  unlock: () => { primeAwake(); return unlockVoice(); },
  interrupt,
  guardTaps: turned,
  /** 這一下是不是上一頁、或剛關掉的視窗留下來的連點。投票是一碰就算，不等 click，要自己問。 */
  tooSoon: () => performance.now() - turnAt <= TAP_GUARD_MS,
  takePrevious: () => { const el = previous; previous = null; return el; },

  /** 首頁按「開始」。 */
  start() {
    ctx.setMuted(false); // 新的一局從有聲音開始
    actions.startGame({
      names: settings.names.slice(0, settings.count).map(cleanName),
      wolves: settings.wolves,
      mode: settings.mode,
      jobs: usableJobs(modeOf(settings.mode), settings.count, settings.jobs),
      rules: { ...settings.rules },
      angles: settings.angles,
    });
  },

  replay() {
    ctx.unlock();
    ctx.setMuted(false);
    actions.replay();
  },
};

function render({ force = false, options = {} } = {}) {
  if (gate) return;
  const s = store.get();
  const g = s.game;
  const key = `${s.screen}-${{ WORDS: g?.words?.pos, SPEAK: g?.speak?.pos, TIEBREAK: g?.tie?.pos, OUTACT: `${g?.outAct?.id}${g?.outAct?.done}` }[s.screen] ?? ''}`;
  if (turnKey && turnKey !== key) turned(); // 剛打開的第一頁前面沒有東西可以連點，不用擋
  turnKey = key;
  keepAwake(IN_GAME.has(s.screen));
  if (!force && current && current.screen === s.screen) {
    current.view.update?.(s);
    return;
  }
  current?.view.destroy?.();
  // 只有白天的畫面可以留下來做闔眼動畫
  previous = s.screen === 'NIGHT' && current ? current.el : null;
  const el = h('main', {
    class: `screen screen-${s.screen.toLowerCase()}${OWN_ENTRANCE.has(s.screen) ? '' : ' fade-in'}${OWN_LAYOUT.has(s.screen) ? '' : ' frame'}`,
  });
  root.replaceChildren(el);
  window.scrollTo(0, 0);
  const arrived = lastScreen !== null && lastScreen !== s.screen;
  lastScreen = s.screen;
  current = { screen: s.screen, el, view: {} };
  try {
    current.view = VIEWS[s.screen].mount(el, ctx, s, { arrived, ...options }) || {};
  } catch (e) {
    hush(e);
    rescue();
  }
  swapVersion();
}

/** 萬一有畫面打不開，不要留一片空白：可以重新打開，還是不行就放掉這一局（不會公布身分）。 */
function rescue() {
  stopVoice();
  setStage();
  current = null;
  const home = store.get().screen === 'SETUP';
  const button = (label, cls, fn) => h('button', { type: 'button', class: cls, onClick: () => { fn(); window.location.reload(); } }, label);
  root.replaceChildren(h('main', { class: 'screen frame' },
    h('div', { class: 'stage handoff' },
      h('p', { class: 'done-title' }, '畫面打不開'),
      h('p', { class: 'done-sub' }, phrases(home ? '先重新打開。還是不行，就清掉設定。' : '先重新打開，這一局不會不見。'))),
    h('div', { class: 'actions actions-row' },
      button(home ? '清掉設定' : '放棄這一局', 'btn', () => (home ? remove('settings') : store.actions.abandon())),
      button('重新打開', 'btn btn-primary', () => {}))));
}

/** 遊戲中調過的座位也存回設定，之後回首頁再開一局，不用重排一次。 */
function keepSeats() {
  const { game } = store.get();
  if (!game || game.players.length !== settings.count || game.angles.every((a, i) => a === settings.angles[i])) return;
  settings.angles = game.angles.slice();
  saveSettings(settings);
}

store.subscribe(() => { keepSeats(); render(); });

/** 切到背景、鎖螢幕、來電、長按暫停。晚上和天亮：立刻收掉畫面和聲音，只留「繼續」。 */
function interrupt() {
  closePeek();
  closeMenu();
  if (gate) { gateBroken = true; return; }
  stopVoice();
  const { screen } = store.get();
  if (!GUARDED.has(screen)) return;
  current?.view.destroy?.();
  current = null;
  closeHowto();
  document.querySelectorAll('.overlay').forEach((x) => x.remove());
  showGate();
}

/**
 * 「繼續」。晚上只有一顆按鈕，不說現在輪到誰。
 * 按了之後先重播「天黑，請閉眼」，再從中斷的那個階段開頭重來。
 */
function showGate() {
  gate = true;
  turnKey = 'gate';
  const { screen, game } = store.get();
  const guarded = GUARDED.has(screen);
  setStage(guarded ? 'black' : null);
  let busy = false;
  const go = h('button', {
    type: 'button',
    class: 'btn btn-primary',
    onClick: async () => {
      if (busy) return;
      busy = true;
      go.disabled = true;
      gateBroken = false;
      keepAwake(true); // 第一次要在點擊當下要求，Safari 才會答應
      // 晚上和天亮全靠主持人的聲音，聽不到就先停在這裡
      const ok = guarded ? await ensureSound(ctx) : (ctx.unlock(), true);
      if (!ok || gateBroken || document.visibilityState !== 'visible') { busy = false; go.disabled = false; return; }
      gate = false;
      setStage();
      actions.resume();
      render({ force: true, options: screen === 'NIGHT' ? { from: game.night.phase } : {} });
    },
  }, '繼續');
  const quit = async () => {
    const ok = await confirm({ title: '放棄這一局？', body: '會回到設定，不會公布身分。', ok: '放棄' });
    if (!ok || !gate) return;
    gate = false;
    actions.abandon();
    render({ force: true });
  };
  root.replaceChildren(h('main', { class: `screen frame screen-resume${guarded ? ' is-black' : ''}` },
    guarded ? h('div', { class: 'stage' }, go) : [
      h('div', { class: 'stage handoff' },
        h('p', { class: 'done-title' }, '有一局還沒玩完'),
        h('p', { class: 'done-sub' }, game.round ? `第 ${game.round} 天，還有 ${game.players.filter((p) => p.alive).length} 個人` : '正在看身分')),
      h('div', { class: 'actions actions-row' },
        h('button', { type: 'button', class: 'btn', onClick: quit }, '放棄'),
        go),
    ]));
}

/** 有新版、人在首頁、手上沒有在做什麼：重新載入一次就換好。遊戲中不動，回到首頁再換。 */
function swapVersion() {
  if (!newer || gate || store.get().screen !== 'SETUP') return;
  if (document.querySelector('.curtain, .overlay, .sheet, .fold[open], .dragging') || document.activeElement?.matches('textarea')) return;
  newer = false;
  window.location.reload();
}

/** 離線可玩：第一次打開後把所有檔案（包含語音）存起來。 */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
  if (!navigator.serviceWorker.controller) return; // 第一次打開，本來就是最新的
  navigator.serviceWorker.addEventListener('controllerchange', () => { newer = true; swapVersion(); });
}

/**
 * 擋掉連點的第二下：
 * - 視窗剛跳出來時，裡面的東西先不算。
 * - 剛換畫面、換下一位、或剛關掉一個視窗時，底部按鈕先不算，不然會按到底下的「下一位」，跳過一個人。
 */
function installTapGuard() {
  const LAYER = '.overlay, .sheet, .peek, .pause';
  const born = new WeakMap(); // 視窗 → 什麼時候跳出來的
  new MutationObserver((list) => {
    for (const { addedNodes } of list) {
      for (const n of addedNodes) {
        if (!n.matches?.(LAYER)) continue;
        born.set(n, Infinity);
        afterPaint(() => born.set(n, performance.now()));
      }
    }
  }).observe(document.body, { childList: true });
  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const now = performance.now();
    const layer = e.target.closest(LAYER);
    if (layer && now - born.get(layer) <= LAYER_GUARD_MS) { block(e); return; }
    const hold = lastScreen === 'RESULT' ? RESULT_GUARD_MS : TAP_GUARD_MS;
    // 還在連點的話多擋一下，但最多兩倍，不會讓人覺得按鈕壞了
    const soon = now - turnAt <= hold || (now - blockedAt <= TAP_GUARD_MS && now - turnAt <= hold * 2);
    if (layer) turned();
    if (gate || !soon || !e.target.closest('#app .actions, #app .result-actions, #app .start-bar, .peek .actions')) return;
    blockedAt = now;
    block(e);
  }, true);
}

/** 白天點按鈕有很輕的一聲。晚上一律沒有：閉著眼睛的人聽到，就知道有人在點。 */
function installTapSound() {
  document.addEventListener('click', (e) => {
    const { screen } = store.get();
    if (screen === 'NIGHT' || (gate && GUARDED.has(screen))) return;
    const btn = e.target instanceof Element ? e.target.closest('button, summary') : null;
    if (!btn) return;
    if (screen === 'SETUP') warmTap();
    if (btn.dataset.ownSound == null) playSound('tap');
  }, true);
}

function boot() {
  installScene();
  installPress();
  installGuards();
  installTapGuard();
  installTapSound();
  registerServiceWorker();
  loadVoice();
  applyMute();
  fontsReady(`${Object.values(ROLE).map((r) => r.name).join('')}祕`);

  setInterruptHandler(interrupt);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') interrupt();
    else wakeAudio(); // 不一定叫得醒，叫不醒就等下一次點擊
  });
  window.addEventListener('pagehide', interrupt);
  // 白天被打斷後聲音可能睡著了，下一次點擊時叫醒
  document.addEventListener('click', () => {
    if (!gate && getContext() && getContext().state !== 'running') initAudio();
  }, true);

  if (store.actions.hasUnfinished()) showGate();
  else render({ force: true });
}

boot();
