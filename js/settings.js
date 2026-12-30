// 設定（名字、人數、狼人數、規則）的預設值、清理與存取。
// 讀到任何奇怪的值都換回預設，確保 app 一定能開，舊存檔也不會壞。

import { load, save } from './storage.js';
import { MAX_PLAYERS, cleanName, defaultName, evenAngles, preset, validAngles, validateRoles } from './game.js';
import { MODES, modeOf } from './modes.js';
import { cleanRules, defaultRule } from './rules.js';

export function defaultSettings() {
  const count = 6;
  const mode = MODES[0];
  return {
    mode: mode.id,
    count,
    names: Array.from({ length: MAX_PLAYERS }, (_, i) => defaultName(i)),
    wolves: preset(count, mode).wolves,
    extras: [], // 另外打開的角色。人數不夠時先不算，加回來就會恢復
    rules: cleanRules(mode, null, defaultRule(mode, count)),
    angles: evenAngles(count), // 每個人坐在平板的哪個方向
    muted: false, // 白天把主持人靜音
  };
}

export function sanitizeSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const mode = modeOf(raw.mode);
  const count = Number.isInteger(raw.count) && raw.count >= mode.min && raw.count <= mode.max ? raw.count : Math.min(mode.max, Math.max(mode.min, d.count));
  return {
    mode: mode.id,
    count,
    names: d.names.map((name, i) => (Array.isArray(raw.names) && cleanName(raw.names[i])) || name),
    wolves: validateRoles(count, raw.wolves, [], mode).ok ? raw.wolves : preset(count, mode).wolves,
    extras: mode.roles.optional.filter((id) => Array.isArray(raw.extras) && raw.extras.includes(id)),
    rules: cleanRules(mode, raw.rules, defaultRule(mode, count)),
    angles: validAngles(raw.angles, count),
    muted: typeof raw.muted === 'boolean' ? raw.muted : d.muted,
  };
}

export const loadSettings = () => sanitizeSettings(load('settings', null));
export const saveSettings = (s) => save('settings', s);
