// v1.4 以前的測試是照舊的寫法寫的（wolfPick、witchSave、night.wolfTarget……）。
// 這裡把舊寫法接到現在的架構，原本的測試一條都不用改，就能確認玩起來沒有變。
// 新的測試直接用 js/ 裡的東西，不要用這個檔案。
import * as G from '../js/game.js';
import * as N from '../js/night.js';
import * as S from '../js/state.js';
import { upgradeGame } from '../js/old-saves.js';
import { targetOf } from '../js/effects.js';

const { ROLE } = G;
export const NIGHT_SECONDS = null; // 秒數現在寫在角色檔案裡
const options = (r) => (g) => ROLE[r].night.options({ night: { acts: [] }, ...g });
const compat = {
  WOLF: 'wolf', SEER: 'seer', WITCH: 'witch', VILLAGER: 'villager',
  ROLE_DESC: Object.fromEntries(Object.values(ROLE).map((r) => [r.id, r.desc])),
  wolfChoices: (g) => options('wolf')(g).kill || [],
  seerChoices: (g) => options('seer')(g).check || [],
  witchView: (g) => ROLE.witch.night.look(g),
  nightResult: (e) => G.nightResult(e.acts ? e : upgradeGame({ potions: {}, players: [], log: [e] }).log[0]),
};
export const OLD = { ...G, ...compat };

export const buildNight = N.buildNight;
export const createNightRunner = N.createNightRunner;
export const planNight = (game, phases, _, lineMs, from) => N.planNight(game, phases, lineMs, from);
export const sanitizeState = S.sanitizeState;

/** 一晚的效果，用舊的欄位名稱也讀得到（不會存進存檔）。 */
function oldNames(night) {
  if (!night || 'saved' in night) return;
  const get = (k, f) => Object.defineProperty(night, k, { get: f, enumerable: false });
  get('wolfTarget', () => targetOf(night, 'kill'));
  get('saved', () => targetOf(night, 'save') != null);
  get('poison', () => targetOf(night, 'poison'));
  get('checked', () => targetOf(night, 'check'));
}

export function createStore(opts) {
  const s = S.createStore(opts);
  const get = () => { const st = s.get(); if (st.game) { oldNames(st.game.night); st.game.log.forEach(oldNames); } return st; };
  const a = s.actions;
  Object.assign(a, {
    wolfPick: (id) => a.nightAct('kill', id),
    witchSave: () => a.nightAct('save', ROLE.witch.night.look(s.get().game).victim),
    witchPoison: (id) => a.nightAct('poison', id),
    seerCheck: (id) => a.nightAct('check', id),
  });
  return { ...s, get, actions: a };
}
