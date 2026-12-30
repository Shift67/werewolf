// 聲音的底層：一個共用的 AudioContext、白天的短音效、晚上的環境音。
// iOS 要使用者先互動才能出聲，所以每個「開始」「繼續」「試聽」按鈕都會呼叫 initAudio。
// 晚上點螢幕一律不出聲：晚上的畫面不能呼叫 playSound。

import { AMBIENT_VOLUME, AMBIENT_CUTOFF } from './config.js';

let ac = null;
let muted = false;
let onInterrupt = null;

export const getContext = () => ac;
export const setSoundMuted = (v) => { muted = !!v; };
/** 來電之類的事把聲音切斷時呼叫。 */
export const setInterruptHandler = (fn) => { onInterrupt = fn; };

function create() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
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

/** 在使用者手勢裡呼叫。回傳 Promise：聲音能不能播（最多等 0.8 秒，不會卡住遊戲）。 */
export async function initAudio() {
  try {
    if (!ac) ac = create();
    if (!ac) return false;
    const wait = () => Promise.race([
      ac.state === 'running' ? null : ac.resume().catch(() => {}),
      new Promise((r) => setTimeout(r, 800)),
    ]);
    await wait();
    if (ac.state !== 'running') {
      // 來電之後舊的可能叫不醒，換一個新的（解碼好的語音可以直接沿用）
      const old = ac;
      ac = create();
      old.close().catch(() => {});
      await wait();
    }
    return ac.state === 'running';
  } catch {
    return false;
  }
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

function tone(freq, at, dur, { type = 'sine', gain = 0.18, slideTo = null } = {}) {
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

// 短促的沙沙聲：白噪音經過高通濾波
function rustle(at, dur, { gain = 0.16, cutoff = 2400 } = {}) {
  const t0 = ac.currentTime + at;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  let x = 2463534242; // 固定種子的 xorshift，只用來產生雜訊，和發身分無關
  for (let i = 0; i < len; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    data[i] = ((x >>> 0) / 4294967296) * 2 - 1;
  }
  const src = ac.createBufferSource();
  src.buffer = buf;
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = cutoff;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(hp);
  hp.connect(g);
  g.connect(ac.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const SOUNDS = {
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
};

export function playSound(name, arg) {
  try {
    if (muted || !ac || ac.state !== 'running') return;
    SOUNDS[name]?.(arg);
  } catch {
    // 音效失敗不影響遊戲
  }
}
