// 聲音的底層：一個共用的 AudioContext、白天的短音效、晚上的環境音。
// iOS 要使用者先互動才能出聲，所以每個「開始」「繼續」「試聽」按鈕都會呼叫 initAudio。
// 晚上點螢幕一律不出聲：晚上的畫面不能呼叫 playSound。

import { AMBIENT_VOLUME, AMBIENT_CUTOFF, TAP_VOLUME } from './config.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const Context = () => globalThis.AudioContext || globalThis.webkitAudioContext;

let ac = null; // 遊戲用：主持人、音效、環境音
let tapAc = null; // 遊戲還沒開始時，首頁點按鈕用的
let muted = false;
let onInterrupt = null;

export const getContext = () => ac;
export const setSoundMuted = (v) => { muted = !!v; };
/** 來電之類的事把聲音切斷時呼叫。 */
export const setInterruptHandler = (fn) => { onInterrupt = fn; };

function create() {
  const AC = Context();
  if (!AC) return null;
  // 有支援的話改成「播放」類型，iPad 的靜音鍵才不會把主持人關掉
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 略過 */ }
  const c = new AC();
  let wasRunning = false;
  c.addEventListener('statechange', () => {
    if (c !== ac) return;
    if (c.state === 'running') wasRunning = true;
    else if (wasRunning) { wasRunning = false; onInterrupt?.(); }
  });
  // iOS 解鎖：在使用者手勢裡播一段無聲的 buffer
  const src = c.createBufferSource();
  src.buffer = c.createBuffer(1, 1, 22050);
  src.connect(c.destination);
  src.start(0);
  return c;
}

/** 叫醒，並確認時間真的有在走：iOS 有時顯示正常，其實已經沒聲音。最多約 1 秒。 */
async function wake(c) {
  if (c.state !== 'running') await Promise.race([c.resume().catch(() => {}), wait(800)]);
  if (c.state !== 'running') return false;
  const t = c.currentTime;
  for (let i = 0; i < 12; i++) {
    if (c.currentTime > t) return true;
    await wait(25);
  }
  return false;
}

async function start() {
  try {
    if (!ac) ac = create();
    if (!ac) return false;
    if (await wake(ac)) return true;
    // 來電之後舊的可能叫不醒，換一個新的（解碼好的語音可以直接沿用）
    const old = ac;
    ac = create();
    old.close().catch(() => {});
    return await wake(ac);
  } catch {
    return false;
  }
}

let starting = null;
/** 在使用者手勢裡呼叫。回傳 Promise：聲音能不能播（最多約 2 秒，不會卡住遊戲）。 */
export function initAudio() {
  // 就算上一次還沒做完，也要在這次的手勢裡叫一次，iOS 才算數
  if (ac && ac.state !== 'running') ac.resume().catch(() => {});
  if (tapAc) {
    const old = tapAc;
    tapAc = null;
    setTimeout(() => old.close().catch(() => {}), 300); // 讓最後一聲播完
  }
  starting = starting || start().finally(() => { starting = null; });
  return starting;
}

/** 從背景回來時叫醒。不用手勢，叫不醒就算了，等下一次點擊。 */
export async function wakeAudio() {
  if (!ac) return false;
  if (ac.state === 'running') return true;
  await Promise.race([ac.resume().catch(() => {}), wait(800)]);
  return ac.state === 'running';
}

// ---------- 環境音 ----------
let ambient = null;

/** 整個晚上一層小聲的沙沙聲，音量固定，和有沒有人操作無關。 */
export function startAmbient() {
  stopAmbient();
  try {
    if (!ac) return;
    const len = ac.sampleRate * 5;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1; // 只是雜訊，和發身分無關
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = AMBIENT_CUTOFF;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, ac.currentTime);
    g.gain.linearRampToValueAtTime(AMBIENT_VOLUME, ac.currentTime + 1);
    src.connect(lp);
    lp.connect(g);
    g.connect(ac.destination);
    src.start();
    ambient = { src, g };
  } catch {
    ambient = null;
  }
}

export function stopAmbient() {
  const a = ambient;
  ambient = null;
  if (!a) return;
  try { a.src.stop(); a.g.disconnect(); } catch { /* 略過 */ }
}

// ---------- 白天的短音效 ----------
let out = null; // 這次音效用哪個 context

function tone(freq, at, dur, { type = 'sine', gain = 0.18, slideTo = null } = {}) {
  const t0 = out.currentTime + at;
  const osc = out.createOscillator();
  const g = out.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.012, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(out.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// 短促的沙沙聲：白噪音經過高通濾波
function rustle(at, dur, { gain = 0.16, cutoff = 2400 } = {}) {
  const t0 = out.currentTime + at;
  const len = Math.max(1, Math.floor(out.sampleRate * dur));
  const buf = out.createBuffer(1, len, out.sampleRate);
  const data = buf.getChannelData(0);
  let x = 2463534242; // 固定種子的 xorshift，只用來產生雜訊，和發身分無關
  for (let i = 0; i < len; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    data[i] = ((x >>> 0) / 4294967296) * 2 - 1;
  }
  const src = out.createBufferSource();
  src.buffer = buf;
  const hp = out.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = cutoff;
  const g = out.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.008, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(hp);
  hp.connect(g);
  g.connect(out.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  // 點按鈕：很輕的一聲
  tap() {
    if (!TAP_VOLUME) return;
    tone(560, 0, 0.05, { type: 'triangle', gain: 0.12 * TAP_VOLUME, slideTo: 400 });
    rustle(0, 0.012, { gain: 0.08 * TAP_VOLUME, cutoff: 3200 });
  },
  // 加減人數：數字越大音越高，像在數牌
  count(n = 0) {
    if (!TAP_VOLUME) return;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    tone(392 * 2 ** (scale[Math.min(scale.length - 1, Math.max(0, n))] / 12), 0, 0.09, { type: 'triangle', gain: 0.16 * TAP_VOLUME });
    rustle(0, 0.05, { gain: 0.12 * TAP_VOLUME, cutoff: 3000 });
  },
  // 發言剩幾秒的滴答
  tick() {
    tone(1300, 0, 0.035, { gain: 0.08, slideTo: 900 });
  },
  // 紙條展開：80ms 的沙沙聲
  unfold() {
    rustle(0, 0.08);
  },
  // 印章蓋下：低沉的「咚」，150ms 快速衰減
  stamp() {
    tone(110, 0, 0.15, { type: 'sine', gain: 0.5, slideTo: 62 });
    rustle(0, 0.03, { gain: 0.05, cutoff: 900 });
  },
  // 投票：蓋章的「啪」加一聲小爆炸；同一個人被投越多票越響
  vote(level = 1) {
    const k = Math.min(level, 4);
    rustle(0, 0.05 + 0.03 * k, { gain: 0.1 + 0.05 * k, cutoff: 1800 - 250 * k });
    tone(150 + 40 * k, 0, 0.1 + 0.03 * k, { type: 'sine', gain: 0.25 + 0.06 * k, slideTo: 70 });
    if (k >= 2) tone(660 + 120 * k, 0.03, 0.12, { type: 'triangle', gain: 0.08 });
  },
  // 好人贏：往上走的大三和弦
  win_good() {
    tone(130.81, 0, 1.5, { gain: 0.2 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.1, 1.2 - i * 0.1, { type: 'triangle', gain: 0.13 }));
  },
  // 狼人贏：三下抓痕，加一聲很低的悶響
  win_wolf() {
    [0, 0.13, 0.26].forEach((at) => rustle(at, 0.1, { gain: 0.3, cutoff: 1100 }));
    tone(73.42, 0.26, 1.4, { gain: 0.4, slideTo: 41 });
    [146.83, 174.61, 207.65].forEach((f) => tone(f, 0.3, 1.4, { type: 'triangle', gain: 0.09 }));
  },
};

export function playSound(name, arg) {
  try {
    if (muted) return;
    const c = ac && ac.state === 'running' ? ac : tapAc;
    const play = () => { out = c; SOUNDS[name]?.(arg); };
    if (c?.state === 'running') play();
    // 首頁第一次點：聲音剛打開，要等一下下
    else if (c && c === tapAc) c.resume().then(() => { if (c === tapAc) play(); }).catch(() => {});
  } catch {
    // 音效失敗不影響遊戲
  }
}

/**
 * 首頁點按鈕的聲音：遊戲還沒開始，用「背景音」類型，不會關掉別的 app 的音樂，也聽靜音鍵的。
 * 按下「開始」或「試聽」後就換成遊戲用的那一個。在點擊當下呼叫。
 */
export function warmTap() {
  try {
    const AC = Context();
    if (ac || tapAc || !AC || !TAP_VOLUME) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* 略過 */ }
    tapAc = new AC();
    if (tapAc.state !== 'running') tapAc.resume().catch(() => {});
  } catch {
    tapAc = null;
  }
}
