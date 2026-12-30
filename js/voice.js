// 主持人語音：先把所有 mp3 解碼好，照順序播。每一句都有同樣內容的字幕。
// 檔案載不到 → 用裝置內建的 zh-TW 語音念 → 再不行就只顯示字幕。遊戲只看時間往下走，不會卡住。

import { getContext, initAudio } from './audio.js';
import { VOICE_VOLUME, LINE_GAP_MS, FALLBACK_CHAR_MS, FALLBACK_BASE_MS } from './config.js';

const texts = new Map(); // 代號 → 台詞
const files = new Map(); // 代號 → 還沒解碼的檔案（ArrayBuffer）
const buffers = new Map(); // 代號 → 解碼好的聲音

let muted = false;
let forced = false; // 晚上不能靜音
let current = null; // 正在播的 { src, gain }
let token = 0; // 每次開始播新的東西就加一，舊的自動作廢
let caption = null;
let filesReady = Promise.resolve();

/** 把 voice-lines.json 展開：有 _N 的變成 1 到 numbers 各一句。 */
export function expandLines({ lines, numbers }) {
  const out = {};
  for (const [key, text] of Object.entries(lines)) {
    if (!key.endsWith('_N')) { out[key] = text; continue; }
    for (let n = 1; n <= numbers; n++) out[`${key.slice(0, -1)}${n}`] = text.replace('N', String(n));
  }
  return out;
}

/** 開機就先下載。解碼要等第一次按按鈕、有 AudioContext 之後。 */
export function loadVoice() {
  filesReady = (async () => {
    try {
      const data = await (await fetch('data/voice-lines.json')).json();
      for (const [k, v] of Object.entries(expandLines(data))) texts.set(k, v);
    } catch {
      return; // 連台詞都載不到就沒有字幕，遊戲照走
    }
    await Promise.all([...texts.keys()].map(async (id) => {
      try {
        const res = await fetch(`audio/${id}.mp3`);
        if (res.ok) files.set(id, await res.arrayBuffer());
      } catch {
        // 少一個檔就用備用的方式念
      }
    }));
  })();
}

let decoding = Promise.resolve();
/** 解碼。正在解碼時再呼叫，會等同一批做完，不會提早說好了。 */
function decodeAll() {
  decoding = decoding.then(decodeRest);
  return decoding;
}

async function decodeRest() {
  await filesReady;
  const ac = getContext();
  if (!ac) return;
  await Promise.all([...files].map(async ([id, data]) => {
    files.delete(id);
    try { buffers.set(id, await ac.decodeAudioData(data)); } catch { /* 用備用的方式念 */ }
  }));
}

/** 在使用者手勢裡呼叫：解鎖聲音，並等語音解碼好（最多等 maxMs，網路很慢也能開始）。 */
export async function unlockVoice(maxMs = 6000) {
  await initAudio();
  await Promise.race([decodeAll(), new Promise((r) => setTimeout(r, maxMs))]);
}

export const lineText = (id) => texts.get(id) || '';

/** 這一句要多久（毫秒）。 */
export function lineMs(id) {
  const b = buffers.get(id);
  if (b) return Math.round(b.duration * 1000);
  return FALLBACK_BASE_MS + Array.from(lineText(id)).length * FALLBACK_CHAR_MS;
}

const volume = () => (muted && !forced ? 0 : VOICE_VOLUME);

export function setMuted(v) {
  muted = !!v;
  if (current?.gain) current.gain.gain.value = volume();
  if (volume() === 0) stopSpeech();
}

export function setForced(v) {
  forced = !!v;
}

/** 字幕：fn(text)。後設定的蓋掉前面的；回傳取消用的函式。 */
export function onCaption(fn) {
  caption = fn;
  return () => { if (caption === fn) caption = null; };
}

function stopSpeech() {
  try { globalThis.speechSynthesis?.cancel(); } catch { /* 略過 */ }
}

function silence() {
  const c = current;
  current = null;
  if (c) try { c.src.stop(); } catch { /* 略過 */ }
  stopSpeech();
}

/** 停下來，還在排隊的也取消。 */
export function stopVoice() {
  token += 1;
  silence();
}

/** 裝置內建語音：只用台灣中文，沒有就只顯示字幕。 */
function speak(text) {
  try {
    const ss = globalThis.speechSynthesis;
    const v = ss?.getVoices().find((x) => /^zh[-_]TW/i.test(x.lang));
    if (!v || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = 'zh-TW';
    u.volume = volume();
    ss.speak(u);
  } catch {
    // 只顯示字幕
  }
}

function emit(id) {
  silence();
  caption?.(lineText(id));
  const ac = getContext();
  const b = buffers.get(id);
  if (!b) { if (volume() > 0) speak(lineText(id)); return; }
  if (!ac || ac.state !== 'running') return;
  try {
    const src = ac.createBufferSource();
    const gain = ac.createGain();
    gain.gain.value = volume();
    src.buffer = b;
    src.connect(gain);
    gain.connect(ac.destination);
    src.start();
    current = { src, gain };
  } catch {
    // 只顯示字幕
  }
}

/** 立刻播一句（晚上用，時間由 night.js 決定）。 */
export function playLine(id) {
  token += 1;
  emit(id);
}

/** 照順序播好幾句。onLine(id) 在每句開始時呼叫；播完回傳 true，中途被取消回傳 false。 */
export async function sayLines(ids, onLine = null) {
  const mine = ++token;
  for (const id of ids) {
    emit(id);
    onLine?.(id);
    await new Promise((r) => setTimeout(r, lineMs(id) + LINE_GAP_MS));
    if (token !== mine) return false;
  }
  return true;
}
