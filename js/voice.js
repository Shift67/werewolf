// 主持人語音：一打開就下載並解碼所有 mp3，照順序播。每一句都有同樣內容的字幕。
// 檔案載不到 → 多試幾次 → 用裝置內建的 zh-TW 語音念 → 再不行就只顯示字幕。遊戲只看時間往下走，不會卡住。

import { getContext, initAudio, wakeAudio } from './audio.js';
import {
  VOICE_VOLUME, LINE_GAP_MS, LINE_WAIT_MS, FALLBACK_CHAR_MS, FALLBACK_BASE_MS, SOUND_WAIT_MS, FETCH_TRIES, FETCH_RETRY_MS,
} from './config.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LATE_MS = 900; // 聲音晚這麼久才醒來，這一句就不補播了

const texts = new Map(); // 代號 → 台詞
const buffers = new Map(); // 代號 → 解碼好的聲音
const jobs = new Map(); // 代號 → 正在下載和解碼

const WAKE_UP = 'dawn'; // 「天亮了，請睜眼」：白天靜音也要出聲，不然大家會一直閉著眼睛

let muted = false;
let forced = false; // 晚上不能靜音
let saying = ''; // 正在說哪一句
let current = null; // 正在播的 { src, gain }
let token = 0; // 每次開始播新的東西就加一，舊的自動作廢
let shot = 0; // 第幾次出聲，補播時用來確認還是同一句
let caption = null;

/** 把 voice-lines.json 展開：有 _N 的變成 1 到 numbers 各一句。 */
export function expandLines({ lines, numbers }) {
  const out = {};
  for (const [key, text] of Object.entries(lines)) {
    if (!key.endsWith('_N')) { out[key] = text; continue; }
    for (let n = 1; n <= numbers; n++) out[`${key.slice(0, -1)}${n}`] = text.replace('N', String(n));
  }
  return out;
}

// ---------- 下載和解碼 ----------

async function fetchTries(url) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      throw new Error('載不到');
    } catch (e) {
      if (i >= FETCH_TRIES) throw e;
      await wait(FETCH_RETRY_MS * i);
    }
  }
}

let offline;
/** 解碼不用等使用者點按鈕：用離線的 context 先解好，按「開始」就不用等。 */
function decoder() {
  if (offline === undefined) {
    offline = null;
    const OC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    for (const rate of [24000, 44100]) {
      try { offline = new OC(1, 1, rate); break; } catch { /* 舊的 Safari 不收 24000 */ }
    }
  }
  return offline || getContext();
}

const decode = (data) => new Promise((ok, no) => {
  const p = decoder().decodeAudioData(data, ok, no);
  p?.catch?.(no);
});

let listing = null;
function loadList() {
  if (texts.size) return Promise.resolve();
  listing = listing || (async () => {
    const data = await (await fetchTries('data/voice-lines.json')).json();
    for (const [k, v] of Object.entries(expandLines(data))) texts.set(k, v);
  })().catch(() => {}).finally(() => { listing = null; });
  return listing;
}

/** 開機就先下載。之後再呼叫只會補還沒好的。 */
export async function loadVoice() {
  await loadList();
  await Promise.all([...texts.keys()].filter((id) => !buffers.has(id)).map((id) => {
    if (!jobs.has(id)) {
      jobs.set(id, (async () => {
        const data = await (await fetchTries(`audio/${id}.mp3`)).arrayBuffer();
        buffers.set(id, await decode(data));
      })().catch(() => {}).finally(() => jobs.delete(id)));
    }
    return jobs.get(id);
  }));
}

/** 好了幾句、一共幾句（台詞表還沒載到時 total 是 0）。 */
export const voiceProgress = () => ({ done: buffers.size, total: texts.size });
export const voiceReady = () => texts.size > 0 && buffers.size >= texts.size;

/** 在使用者手勢裡呼叫：解鎖聲音，並等語音準備好（最多 maxMs）。 */
export async function unlockVoice(maxMs = SOUND_WAIT_MS) {
  const audio = initAudio();
  const files = loadVoice();
  if (!voiceReady()) await Promise.race([files, wait(maxMs)]);
  return { running: await audio, ready: voiceReady() };
}

// ---------- 播放 ----------

export const lineText = (id) => texts.get(id) || '';

/** 這一句要多久（毫秒）。 */
export function lineMs(id) {
  const b = buffers.get(id);
  if (b) return Math.round(b.duration * 1000);
  return FALLBACK_BASE_MS + Array.from(lineText(id)).length * FALLBACK_CHAR_MS;
}

const volume = () => (muted && !forced && saying !== WAKE_UP ? 0 : VOICE_VOLUME);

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
  shot += 1;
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

function play(buffer) {
  const ac = getContext();
  if (!ac || ac.state !== 'running') return false;
  try {
    const src = ac.createBufferSource();
    const gain = ac.createGain();
    gain.gain.value = volume();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(ac.destination);
    src.start();
    current = { src, gain };
  } catch {
    // 只顯示字幕
  }
  return true;
}

function emit(id) {
  silence();
  saying = id;
  caption?.(lineText(id));
  const b = buffers.get(id);
  if (!b) { if (volume() > 0) speak(lineText(id)); return; }
  if (play(b)) return;
  // 剛從背景回來，聲音可能還沒醒：醒了馬上補播，太晚就算了
  const mine = shot;
  const at = performance.now();
  wakeAudio().then((ok) => { if (ok && shot === mine && performance.now() - at < LATE_MS) play(b); });
}

/** 立刻播一句（晚上用，時間由 night.js 決定）。 */
export function playLine(id) {
  token += 1;
  emit(id);
}

/** 剛重新整理，語音還在載：先出字幕，聲音最多等一下下，第一句才不會沒聲音。 */
async function settle(id) {
  if (buffers.has(id)) return;
  const late = wait(LINE_WAIT_MS);
  if (!texts.size) await Promise.race([loadList(), late]);
  if (!jobs.has(id)) return;
  caption?.(lineText(id));
  await Promise.race([jobs.get(id), late]);
}

/** 照順序播好幾句。onLine(id) 在每句開始時呼叫；播完回傳 true，中途被取消回傳 false。 */
export async function sayLines(ids, onLine = null) {
  const mine = ++token;
  await wakeAudio(); // 睡著的話先叫醒，第一句才不會沒聲音
  if (token !== mine) return false;
  for (const id of ids) {
    await settle(id);
    if (token !== mine) return false;
    emit(id);
    onLine?.(id);
    await wait(lineMs(id) + LINE_GAP_MS);
    if (token !== mine) return false;
  }
  return true;
}
