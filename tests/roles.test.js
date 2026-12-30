// 每個角色的規則、出局時的行動、舊存檔：node tests/roles.test.js
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import * as G from '../js/game.js';
import { sanitizeState } from '../js/state.js';
import { resolveNight, OUT_TEXT } from '../js/effects.js';
import { MODES } from '../js/modes.js';

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`  通過  ${name}`); };
const { ROLE } = G;

t('每個角色檔案都寫完整：說明 11 個字、有圖、有台詞', () => {
  assert.equal(readdirSync(new URL('../js/roles/', import.meta.url)).length, G.ROLES.length + 1);
  for (const r of Object.values(ROLE)) {
    assert.equal(Array.from(r.desc).length, 11, r.name);
    assert.ok(r.name && r.detail && r.art.includes('class="pop"') && r.lines.is.includes(r.name) && ['wolf', 'good'].includes(r.team), r.id);
    if (r.night) assert.ok(r.lines.open && r.lines.close && r.night.seconds.fast >= 8 && r.night.seconds.normal >= r.night.seconds.fast && r.night.options && r.night.view && r.night.story, r.id);
    if (r.onOut) assert.ok(r.lines.act && r.onOut.seconds > 0, r.id);
  }
  for (const m of MODES) for (const id of [m.roles.pack, ...m.roles.fixed, ...m.roles.optional, m.roles.fill]) assert.ok(ROLE[id], id);
});
t('結算：殺、救、守、毒的每一種組合', () => {
  const a = (...types) => types.map((type) => ({ role: 'x', type, target: 3 }));
  const by = (...types) => resolveNight(a(...types))[0]?.by ?? null;
  assert.equal(by('kill'), 'kill'); assert.equal(by('kill', 'save'), null); assert.equal(by('guard', 'kill'), null);
  assert.equal(by('guard', 'kill', 'save'), 'kill', '同時被守又被救還是出局');
  assert.equal(by('poison'), 'poison'); assert.equal(by('guard', 'poison'), 'poison'); assert.equal(by('kill', 'poison'), 'both');
  assert.equal(by('guard', 'kill', 'poison'), 'poison'); assert.equal(by('guard', 'save'), null); assert.equal(by('check'), null);
  for (const k of ['kill', 'poison', 'both', 'vote', 'shot']) assert.ok(OUT_TEXT[k](1));
});

t('v1.4 的存檔接著玩：用過的藥、選的人、出局原因都對', () => {
  const old = { v: 1, screen: 'NIGHT', game: { id: 1, players: ['wolf', 'seer', 'witch', 'villager', 'villager', 'villager', 'villager'].map((role, id) => ({ id, name: `p${id}`, role, alive: id !== 6, out: id === 6 ? { by: 'wolf', round: 1 } : null })), wolves: 1, rules: { reveal: false, safeFirst: false, speed: 'fast', talk: 60 }, dealing: { index: 7, seen: Array(7).fill(true) }, round: 2, potions: { save: false, poison: true }, night: { phase: 'witch', accepting: true, wolfTarget: 3, saved: true, poison: null, checked: null }, firstDeathDone: true, log: [{ round: 1, wolfTarget: 6, saved: false, poison: null, checked: 0 }] } };
  const { screen, game } = sanitizeState(old); assert.equal(screen, 'NIGHT'); assert.deepEqual(game.used, ['witch:save']); assert.deepEqual(resolveNight(game.night.acts), []);
  assert.equal(game.players[6].out.by, 'kill'); assert.deepEqual(G.nightStory(game, game.log[0]).map((x) => x[1]), ['選了 7 號', '沒有用藥', '查 1 號，是狼人']); assert.deepEqual([game.mode, game.extras, game.outLog], ['basic', [], []]);
});
console.log(`${n} 項全部通過`);
