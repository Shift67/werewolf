// 裝置相關：螢幕不自動變暗、震動、iPad Safari 防縮放與防長按選單。
// 不支援的功能一律靜默略過，不能報錯。
//
// 螢幕不變暗的做法：
//   1. 有 Wake Lock 就用它。
//   2. 沒有，或是 18.4 以前的 iPadOS 從主畫面打開（那時的 Wake Lock 沒有作用）：循環播一段無聲影片，效果一樣。
//      Wake Lock 被裝置拒絕（例如省電模式）也改用影片。
//   3. 兩個都不行，staysAwake() 會是 false，天黑前的畫面會提醒大家去改「自動鎖定」。

import { AWAKE_VIDEO } from './awake-video.js';

let wakeSentinel = null;
let wantAwake = false;
let requesting = false;
let refused = false; // 有 Wake Lock，但裝置不給
let video = null;

const hasLock = () => 'wakeLock' in navigator
  // cookieStore 和修好的 Wake Lock 都是 Safari 18.4 才有
  && !(navigator.standalone === true && !('cookieStore' in window));

async function acquireWakeLock() {
  try {
    if (!wantAwake || wakeSentinel || requesting) return;
    if (!hasLock() || document.visibilityState !== 'visible') return;
    requesting = true;
    const s = await navigator.wakeLock.request('screen');
    requesting = false;
    if (!wantAwake) { s.release().catch(() => {}); return; }
    wakeSentinel = s;
    s.addEventListener('release', () => { if (wakeSentinel === s) wakeSentinel = null; });
  } catch {
    requesting = false;
    wakeSentinel = null;
    if (!wantAwake || document.visibilityState !== 'visible') return;
    refused = true;
    playVideo();
  }
}

/** 在使用者手勢裡呼叫：沒有 Wake Lock 的裝置要先在這裡把影片播起來。 */
export function primeAwake() {
  if (!hasLock() || refused) playVideo();
}

function playVideo() {
  try {
    if (!video) {
      video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.setAttribute('title', '狼人殺');
      video.src = AWAKE_VIDEO;
      // 快播完就跳回前面，不用 loop：循環的那一瞬間可能會被當成播完
      video.addEventListener('timeupdate', () => { if (video.currentTime > 3) video.currentTime = Math.random(); });
    }
    video.play()?.catch(() => {});
  } catch {
    video = null;
  }
}

export function keepAwake(on) {
  wantAwake = !!on;
  if (wantAwake) {
    acquireWakeLock();
    return;
  }
  try { video?.pause(); } catch { /* 略過 */ }
  if (wakeSentinel) {
    const s = wakeSentinel;
    wakeSentinel = null;
    s.release().catch(() => {});
  }
}

/** 現在螢幕會不會一直亮著。 */
export const staysAwake = () => !!wakeSentinel || (!!video && !video.paused);

export function vibrate(ms) {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch {
    // iOS 沒有 vibrate，略過
  }
}

/**
 * 等畫面真的畫出來再呼叫。擋連點要從這時候開始算：畫面卡一下的話，排隊的連點會在畫出來之前就輪到。
 * 不要改用點擊事件自己記的時間：有些裝置睡過之後會不準，按鈕就會像壞掉一樣。
 */
export function afterPaint(fn) {
  let done = false;
  const once = () => { if (!done) { done = true; fn(); } };
  requestAnimationFrame(() => requestAnimationFrame(once));
  setTimeout(once, 400); // 萬一畫面沒有在更新，也一定會放行
}

// 這些一碰到就算、不靠 click，也不用捲動。手指滑著放開的話，Chrome 會以為還在捲動，把下一次點擊吃掉，所以不讓它開始捲。
// 一般按鈕不能放進來：iPad 上手指稍微動一下，click 就沒了。
const NO_SCROLL = '.seat, .drag-handle, .night-seat, .night-pause, .screen-voting .vote-btn';

export function installGuards() {
  // iOS Safari 要有 touchstart 監聽，按鈕按下去才會有 :active 的樣子
  document.addEventListener('touchstart', () => {}, { passive: true });
  // 長按不跳系統選單（輸入框例外，讓大家可以貼上名字）
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea')) return;
    e.preventDefault();
  });
  // iOS Safari 雙指縮放
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener('touchmove', (e) => {
    if (e.cancelable && (e.touches.length > 1 || e.target.closest?.(NO_SCROLL))) e.preventDefault();
  }, { passive: false });
  // 雙擊不縮放、不選字
  document.addEventListener('dblclick', (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea')) return;
    e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    acquireWakeLock();
    if (wantAwake && video) video.play()?.catch(() => {});
  });
}
