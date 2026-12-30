// 設定（名字、人數、狼人數、規則）的預設值、清理與存取。
// 讀到任何奇怪的值都換回預設，確保 app 一定能開，舊存檔也不會壞。

import { load, save } from './storage.js';
import { MAX_PLAYERS, MIN_PLAYERS, cleanName, defaultName, evenAngles, preset, validAngles, validateRoles } from './game.js';
import { NIGHT_SECONDS, TALK_DEFAULT, TALK_OPTIONS } from './config.js';

export function defaultSettings() {
  const count = 6;
  return {
    count,
    names: Array.from({ length: MAX_PLAYERS }, (_, i) => defaultName(i)),
    wolves: preset(count).wolves,
    rules: { reveal: false, safeFirst: preset(count).safeFirst, speed: 'normal', talk: TALK_DEFAULT },
    angles: evenAngles(count), // 每個人坐在平板的哪個方向
    muted: false, // 白天把主持人靜音
  };
}

const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

export function sanitizeSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const count = Number.isInteger(raw.count) && raw.count >= MIN_PLAYERS && raw.count <= MAX_PLAYERS ? raw.count : d.count;
  const names = d.names.map((name, i) => (Array.isArray(raw.names) && cleanName(raw.names[i])) || name);
  const rules = raw.rules && typeof raw.rules === 'object' ? raw.rules : {};
  return {
    count,
    names,
    wolves: validateRoles(count, raw.wolves).ok ? raw.wolves : preset(count).wolves,
    rules: {
      reveal: bool(rules.reveal, d.rules.reveal),
      safeFirst: bool(rules.safeFirst, preset(count).safeFirst),
      speed: Object.keys(NIGHT_SECONDS).includes(rules.speed) ? rules.speed : d.rules.speed,
      talk: TALK_OPTIONS.includes(rules.talk) ? rules.talk : d.rules.talk,
    },
    angles: validAngles(raw.angles, count),
    muted: bool(raw.muted, d.muted),
  };
}

export const loadSettings = () => sanitizeSettings(load('settings', null));
export const saveSettings = (s) => save('settings', s);
