// 測試用的存檔和畫面清單：每個畫面怎麼走到。e2e.cjs 的 shots 會把每個畫面在每種尺寸跑一遍。

// 可以換一組名字試排版：NAMES='甲|乙|……' node tests/shots.cjs
const NAMES = process.env.NAMES?.split('|') || ['小明', '阿華', '小美', '大雄', '阿凱', '小芳', '志明', '春嬌', '名字超級無敵長的那個人', '佩佩'];
const ROLE = { W: 'wolf', S: 'seer', T: 'witch', G: 'guard', H: 'hunter', V: 'villager' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const even = (n) => Array.from({ length: n }, (_, i) => (180 + (i * 360) / n) % 360);

/** 直接做一個走到某畫面的存檔。roles：W 狼 S 預 T 女 V 民；dead：[id] 或 [id, 怎麼死的, 第幾輪]。 */
function save(roles, screen, extra = {}) {
  const { dead = [], names = NAMES, rules = {}, angles, ...rest } = extra;
  const n = roles.length;
  const players = [...roles].map((c, id) => ({ id, name: names[id], role: ROLE[c], alive: true, out: null }));
  for (const d of dead) {
    const [id, by = 'wolf', round = 1] = [d].flat();
    Object.assign(players[id], { alive: false, out: { by, round } });
  }
  const alive = players.filter((p) => p.alive).map((p) => p.id);
  return { v: 1, screen, game: {
    id: 1, players, wolves: players.filter((p) => p.role === 'wolf').length,
    rules: { reveal: false, safeFirst: false, speed: 'fast', talk: 60, ...rules },
    angles: angles || even(n), dealing: { index: n, seen: players.map(() => true) }, round: 1, potions: { save: true, poison: true },
    night: { phase: 'intro', accepting: false, wolfTarget: null, saved: false, poison: null, checked: null },
    dawn: { dead: [], hasWords: false }, words: { queue: alive.slice(0, 1), pos: 0, next: 'SPEAK' }, speak: { order: alive, pos: 0 },
    vote: { restrict: null, order: alive, ballots: [] }, tie: { order: alive.slice(0, 2), pos: 0, votes: 2 },
    verdict: { kind: 'nobody' }, firstDeathDone: true, log: [], dayLog: [], result: { winner: 'good' }, ...rest } };
}

const SIZES = {
  se: [375, 547], phone: [390, 664], tall: [430, 740], land: [844, 340], seland: [667, 331],
  mini: [1133, 670], miniport: [744, 1026], pad: [820, 1092], padland: [1180, 714], split: [507, 1000],
  pro: [1024, 1292], proland: [1366, 950], desk: [1440, 860], wide: [1920, 970],
  // 使用者玩的平板：iPad Pro 11 吋直放、橫放
  ipad: [834, 1194], ipadland: [1194, 834],
  // 規格指定的四個尺寸
  spec1: [390, 844], spec2: [1024, 768], spec3: [768, 1024], spec4: [1440, 900],
  // 有瀏海和底部橫條的裝置：手機直放、手機橫放（加到主畫面、在 Safari 裡）、平板加到主畫面
  app: [390, 844, { top: 47, bottom: 34 }], appland: [844, 390, { left: 47, right: 47, bottom: 21 }], notch: [844, 340, { left: 47, right: 47, bottom: 21 }],
  padapp: [820, 1180, { top: 24, bottom: 20 }], padappland: [1180, 820, { top: 24, bottom: 20 }],
};

const R = 'WSTVVWVVVV';
const go = (p) => p.click('button:text-is("繼續")');
const night = (phase, x = {}, extra = {}) => save(extra.roles || R, 'NIGHT', { ...extra, night: { phase, accepting: true, wolfTarget: null, saved: false, poison: null, checked: null, ...x } });
/** 按「繼續」，等到叫這個角色、眼睛完全睜開。 */
const wake = async (p, role) => {
  await go(p);
  await p.waitForFunction((r) => document.querySelector('.night-role')?.textContent === r && document.querySelector('.lid.is-open'), role, { timeout: 30000 });
  await sleep(900);
};
const seat = (p, n) => p.locator('.night-seat').nth(n - 1).dispatchEvent('pointerdown', { button: 0 });
const talked = (s) => (p) => p.waitForSelector(`.screen-${s} .actions:not(.is-hidden)`, { timeout: 40000 }).then(() => sleep(400));
const X = 'WSTWGHVVVV'; // 有守衛和獵人的一局
/** 舊格式的存檔換成現在的格式，才放得下守衛和獵人。 */
const now = (s, phase = null, outAct = null) => {
  const { potions: _p, night: _n, ...g } = s.game;
  const players = g.players.map((p) => (p.out?.by === 'wolf' ? { ...p, out: { ...p.out, by: 'kill' } } : p));
  return { ...s, game: { ...g, players, used: [], jobs: ['seer', 'witch', 'guard', 'hunter'], outLog: g.outLog || (outAct?.done ? [{ round: 1, after: outAct.from, id: outAct.id, target: outAct.target }] : []), outAct, night: { phase, accepting: true, acts: [] } } };
};
const dealing = (index, roles = R) => save(roles, 'DEALING', { dealing: { index, seen: [...roles].map((_, i) => i < index) } });
const look = (i, roles) => [dealing(i, roles), async (p) => {
  await go(p); await sleep(600);
  await p.click('.btn-light');
  const b = await p.locator('.note').boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height * 0.8); await p.mouse.down(); await sleep(350);
}];
const open = async (p) => { await p.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; })); await sleep(200); };
const pickMenu = (text) => async (p) => { await go(p); await sleep(700); await p.click('.menu-btn'); await sleep(350); if (text) await p.click(`.menu-item:has-text("${text}")`); await sleep(400); };
const LOG = [{ round: 1, wolfTarget: 0, saved: false, poison: null, checked: 5 }, { round: 2, wolfTarget: 8, saved: true, poison: null, checked: 1 }];
const votes = (list) => list.map((target, i) => ({ voter: i + 1, target }));
const DAYLOG = [
  { round: 1, again: false, kind: 'tie', id: null, ballots: votes([5, 5, 3, 3, 1, null, 5, 3, 1]) },
  { round: 1, again: true, kind: 'out', id: 5, ballots: votes([5, 5, 3, 5, 3, null, 5, 5, 5]) },
];
const over = (winner, dead, round = 2) => [save(R, 'RESULT', { dead, round, result: { winner }, log: LOG, dayLog: DAYLOG }), () => sleep(1100)];

// 每個畫面：[存檔, 怎麼走到, 首頁設定]
const SCENES = {
  home: [null, () => {}],
  home4: [null, () => {}, { count: 4 }],
  home10: [null, () => {}, { count: 10, wolves: 4 }],
  homeopen: [null, open, { count: 10 }],
  howto: [null, async (p) => { await p.click('.btn-ghost'); await sleep(400); }],
  changelog: [null, async (p) => { await p.click('.credit-version'); await sleep(400); }],
  handoff: [dealing(8), async (p) => { await go(p); await sleep(700); }],
  note: [dealing(1), async (p) => { await go(p); await sleep(600); await p.click('.btn-light'); await sleep(300); }],
  'note-wolf': look(0),
  'note-seer': look(1),
  'note-witch': look(2),
  'note-villager': look(3),
  ready: [save(R, 'DEALING'), async (p) => { await go(p); await sleep(700); }],
  wolf: [night('wolf'), (p) => wake(p, '狼人')],
  wolf4: [night('wolf', {}, { roles: 'WSTV' }), (p) => wake(p, '狼人')],
  'wolf-pick': [night('wolf'), async (p) => { await wake(p, '狼人'); await seat(p, 9); await sleep(100); }],
  'wolf-safe': [night('wolf', {}, { rules: { safeFirst: true } }), (p) => wake(p, '狼人')],
  witch: [night('witch', { wolfTarget: 8 }, { dead: [4] }), (p) => wake(p, '女巫')],
  'witch-pick': [night('witch', { wolfTarget: 8 }, { dead: [4] }), async (p) => { await wake(p, '女巫'); await seat(p, 1); await sleep(100); }],
  'witch-self': [night('witch', { wolfTarget: 2 }, { round: 2, dead: [4] }), (p) => wake(p, '女巫')],
  'seer-pick': [night('seer'), async (p) => { await wake(p, '預言家'); await seat(p, 6); await sleep(100); }],
  'seer-done': [night('seer'), async (p) => { await wake(p, '預言家'); await seat(p, 6); await sleep(50); await p.click('.night-btn'); await sleep(100); }],
  'nobody-acts': [night('seer', {}, { dead: [1] }), (p) => wake(p, '預言家')],
  gate: [save(R, 'SPEAK'), () => sleep(200)],
  'gate-night': [night('witch'), () => sleep(200)],
  dawn: [save(R, 'DAWN', { dead: [3, [5, 'poison']], dawn: { dead: [3, 5], hasWords: true }, rules: { reveal: true } }), async (p) => { await go(p); await talked('dawn')(p); }],
  peace: [save(R, 'DAWN'), async (p) => { await go(p); await talked('dawn')(p); }],
  words: [save(R, 'WORDS', { dead: [2], words: { queue: [2], pos: 0, next: 'NIGHT' } }), async (p) => { await go(p); await sleep(700); }],
  speak: [save(R, 'SPEAK', { dead: [2, 5], rules: { reveal: true }, speak: { order: [8, 9, 0, 1, 3, 4, 6, 7], pos: 0 } }), async (p) => { await go(p); await p.waitForFunction(() => document.querySelector('.speak-time')?.textContent === '58 秒', null, { timeout: 15000 }); }],
  // 每個方向都有人出局：章不能超出畫面，也不能碰到按鈕
  stamps: [save(R, 'SPEAK', { dead: [0, 1, 2, 3, 5, 6, 8], rules: { reveal: true }, speak: { order: [4, 7, 9], pos: 0 } }), async (p) => { await go(p); await sleep(900); }],
  stamps6: [save('WSTVVV', 'SPEAK', { dead: [0, 2, 3, 4], rules: { talk: 0 }, speak: { order: [5, 1], pos: 0 } }), async (p) => { await go(p); await sleep(900); }],
  stamps4: [save('WSTV', 'WORDS', { dead: [0, 2], rules: { reveal: true }, words: { queue: [0, 2], pos: 0, next: 'NIGHT' } }), async (p) => { await go(p); await sleep(900); }],
  speak4: [save('WSTV', 'SPEAK', { rules: { talk: 0 } }), async (p) => { await go(p); await sleep(700); }],
  tie: [save(R, 'TIEBREAK', { tie: { order: [3, 5], pos: 0, votes: 3 } }), async (p) => { await go(p); await sleep(700); }],
  vote: [save(R, 'VOTING'), async (p) => {
    await go(p); await sleep(700);
    for (const n of [6, 6, 4, 6, 9]) { const b = await p.locator('.vote-btn').nth(n - 1).boundingBox(); await p.mouse.click(b.x + b.width * (0.3 + 0.1 * (n % 4)), b.y + b.height * 0.7); await sleep(120); }
    await sleep(900);
  }],
  vote4: [save('WSTV', 'VOTING'), async (p) => { await go(p); await sleep(700); }],
  revote: [save(R, 'VOTING', { vote: { restrict: [3, 8], order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], ballots: [] } }), async (p) => { await go(p); await sleep(700); }],
  verdict: [save(R, 'VERDICT', { dead: [[5, 'vote']], verdict: { kind: 'out', id: 5, votes: 6 }, rules: { reveal: true } }), async (p) => { await go(p); await talked('verdict')(p); }],
  'verdict-long': [save(R, 'VERDICT', { dead: [[8, 'vote']], verdict: { kind: 'out', id: 8, votes: 6 }, rules: { reveal: true } }), async (p) => { await go(p); await talked('verdict')(p); }],
  'verdict-none': [save(R, 'VERDICT', { verdict: { kind: 'tie_again' } }), async (p) => { await go(p); await talked('verdict')(p); }],
  'win-wolf': over('wolf', [1, [2, 'poison'], [8, 'vote'], [4, 'wolf', 2], [6, 'vote', 2]]),
  'win-good': over('good', [[0, 'both'], [5, 'vote'], [8, 'wolf', 2]]),
  ended: over('ended', [[0, 'both']], 1),
  // 守衛和獵人
  extras: [null, open, { count: 10, jobs: ['seer', 'witch', 'guard', 'hunter'] }],
  'jobs-none': [null, () => {}, { count: 8, wolves: 2, jobs: [] }],
  'jobs-10': [null, () => {}, { count: 10, wolves: 4, jobs: ['witch', 'guard'] }],
  'extras-off': [null, open, { count: 5, wolves: 1, jobs: ['seer', 'witch', 'guard', 'hunter'] }],
  'howto-extras': [null, async (p) => { await p.click('.btn-ghost'); await sleep(400); }, { count: 8, jobs: ['seer', 'witch', 'guard', 'hunter'] }],
  'note-guard': look(4, X),
  'note-hunter': look(5, X),
  guard: [now(save(X, 'NIGHT', { round: 2, log: [{ round: 1, acts: [{ role: 'guard', type: 'guard', target: 8 }] }] }), 'guard'), (p) => wake(p, '守衛')],
  'guard-pick': [now(save(X, 'NIGHT'), 'guard'), async (p) => { await wake(p, '守衛'); await seat(p, 9); await sleep(100); }],
  'guard-safe': [now(save(X, 'NIGHT', { rules: { safeFirst: true } }), 'guard'), (p) => wake(p, '守衛')],
  hunter: [now(save(X, 'OUTACT', { dead: [5] }), null, { id: 5, from: 'DAWN', done: false, target: null }), async (p) => { await go(p); await sleep(5000); }],
  'hunter-pick': [now(save(X, 'OUTACT', { dead: [5, 3] }), null, { id: 5, from: 'DAWN', done: false, target: null }), async (p) => { await go(p); await sleep(700); await p.click('.vote-btn >> nth=6'); await sleep(200); }],
  'hunter-shot': [now(save(X, 'OUTACT', { rules: { reveal: true }, dead: [[5, 'vote'], [8, 'shot']] }), null, { id: 5, from: 'VERDICT', done: true, target: 8 }), async (p) => { await go(p); await talked('outact')(p); }],
  'hunter-none': [now(save(X, 'OUTACT', { dead: [5] }), null, { id: 5, from: 'DAWN', done: true, target: null }), async (p) => { await go(p); await talked('outact')(p); }],
  'win-extras': [now(save(X, 'RESULT', { round: 2, dead: [[5, 'kill'], [0, 'shot'], [9, 'vote', 2]], result: { winner: 'good' }, outLog: [{ round: 1, after: 'DAWN', id: 5, target: 0 }], log: [{ round: 1, acts: [{ role: 'guard', type: 'guard', target: 4 }, { role: 'wolf', type: 'kill', target: 5 }] }, { round: 2, acts: [{ role: 'guard', type: 'guard', target: 1 }, { role: 'wolf', type: 'kill', target: 1 }] }], dayLog: DAYLOG.slice(0, 1) })), () => sleep(1100)],
  menu: [save(R, 'SPEAK'), pickMenu()],
  confirm: [save(R, 'SPEAK'), pickMenu('結束這局')],
  pause: [save(R, 'SPEAK'), pickMenu('暫停')],
  peek: [save(R, 'SPEAK'), pickMenu('忘記身分')],
  'peek-name': [save(R, 'SPEAK'), async (p) => { await pickMenu('忘記身分')(p); await p.click('.peek .vote-btn >> nth=8'); await sleep(300); }],
};

module.exports = { NAMES, SIZES, SCENES, save, now, night, sleep, go, wake, seat };
