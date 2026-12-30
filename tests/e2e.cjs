// 端對端測試（真的瀏覽器）。先開伺服器：python3 -m http.server 8765
// 用法：node tests/e2e.cjs <play|shots|secret|resume|day|offline|bugs> [網址] [截圖資料夾]
//   play    縮短秒數，用畫面真的玩完整局（含公開身分）
//   shots   四種尺寸各畫面截圖，檢查有沒有文字被切掉
//   secret  保密測試：三種情況的語音順序一樣、總長度相差不超過 0.2 秒
//   day     發言計時、拖動座位、忘記身分、每晚紀錄
//   offline 裝好之後斷網，還能打開並念出語音；別的遊戲的快取不能被刪
//   bugs    修過的問題：選單卡死、連點跳過人、發身分後忘記身分
//   resume  每個晚上階段重新整理、切到背景，都只剩「繼續」
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODE = process.argv[2] || 'play';
const BASE = process.argv[3] || 'http://127.0.0.1:8765/';
const SHOTS = process.argv[4] || path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const NAMES = ['小明', '阿華', '小美', '大雄', '阿凱', '小芳', '志明', '春嬌', '名字超級無敵長的那個人', '佩佩'];
const SIZES = { phone: [390, 844], land: [1024, 768], port: [768, 1024], desk: [1440, 900] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** sec：把晚上秒數縮短（用來跑流程）；不給就是真的秒數。 */
async function open(browser, { size = 'land', sec = null, game = null } = {}) {
  const [width, height] = SIZES[size];
  const c = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
  const p = await c.newPage();
  const errors = [];
  p.on('console', (m) => { if (!m.text().includes('blocked by Playwright') && !(process.env.SKIP_VOICE && /404/.test(m.text()))) errors.push(`${m.type()}: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('response', (r) => { if (r.status() >= 400 && !(process.env.SKIP_VOICE && r.url().includes('/audio/'))) errors.push(`${r.status()} ${r.url()}`); });
  if (sec) {
    await p.route('**/js/config.js', async (r) => {
      const res = await r.fetch();
      const body = (await res.text()).replace(/\{ wolf: \d+, witch: \d+, seer: \d+ \}/g, `{ wolf: ${sec}, witch: ${sec}, seer: ${sec} }`)
        .replace('NIGHT_SETTLE_MS = 4000', 'NIGHT_SETTLE_MS = 300').replace('BLACK_MS = 3000', 'BLACK_MS = 300');
      await r.fulfill({ response: res, body });
    });
  }
  // 記錄每一句字幕是什麼時候出現的，以及每次真的送出聲音
  await p.addInitScript(() => {
    window.__say = []; window.__played = 0; window.__sfx = 0;
    new MutationObserver(() => {
      const t = document.querySelector('.caption-night')?.textContent || '';
      if (t !== window.__last) { window.__last = t; window.__say.push([Math.round(performance.now()), t]); }
    }).observe(document, { subtree: true, childList: true, characterData: true });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function f(...a) { if (this.buffer.duration > 0.3) window.__played += 1; return start.apply(this, a); };
    const osc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function f(...a) { window.__sfx += 1; return osc.apply(this, a); };
  });
  if (game) await p.addInitScript((g) => { if (!localStorage.getItem('werewolf.state')) localStorage.setItem('werewolf.state', JSON.stringify(g)); }, game);
  await p.goto(BASE);
  p.errors = errors;
  p.state = () => p.evaluate(() => JSON.parse(localStorage.getItem('werewolf.state')));
  p.shot = (name) => p.screenshot({ path: path.join(SHOTS, `${size}-${name}.png`) });
  return p;
}

/** 直接做一個走到某畫面的存檔。roles：W 狼 S 預 T 女 V 民 */
function save(roles, screen, extra = {}) {
  const map = { W: 'wolf', S: 'seer', T: 'witch', V: 'villager' };
  const { dead = [], ...rest } = extra;
  const players = [...roles].map((c, id) => ({ id, name: NAMES[id], role: map[c], alive: !dead.includes(id), out: dead.includes(id) ? { by: 'wolf', round: 1 } : null }));
  const alive = players.filter((x) => x.alive).map((x) => x.id);
  return { v: 1, screen, game: {
    id: 1, players, wolves: 1, rules: { reveal: false, safeFirst: false, speed: 'fast', talk: 60 }, angles: players.map((_, i) => (180 + (i * 360) / players.length) % 360),
    dealing: { index: players.length, seen: players.map(() => true) }, round: 2, potions: { save: true, poison: true },
    night: { phase: 'intro', accepting: false, wolfTarget: null, saved: false, poison: null, checked: null },
    dawn: { dead: [], hasWords: false }, words: { queue: alive.slice(0, 1), pos: 0, next: 'SPEAK' }, speak: { order: alive, pos: 0 },
    vote: { restrict: null, order: alive, ballots: [] }, tie: { order: alive.slice(0, 2), pos: 0, votes: 2 },
    verdict: { kind: 'nobody' }, firstDeathDone: true, log: [], result: { winner: 'good' }, ...rest } };
}

/** 有沒有文字被切掉或跑出畫面。 */
const clipped = (p) => p.evaluate(() => {
  const bad = [];
  const W = innerWidth; const H = innerHeight;
  const fixed = !!document.querySelector('.lid, .night, .describe');
  for (const el of document.querySelectorAll('#app *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.closest('.sr-only, [hidden], .overlay')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    if (r.left < -1 || r.right > W + 1 || (fixed && (r.top < -1 || r.bottom > H + 1))) bad.push(`跑出畫面：${el.textContent}（${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}）`);
    if (el.scrollWidth > el.clientWidth + 2 && cs.display !== 'inline' && cs.overflow === 'hidden') bad.push(`被切掉：${el.textContent}`);
  }
  for (const b of document.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width && getComputedStyle(b).visibility !== 'hidden' && (r.width < 43.5 || r.height < 43.5)) bad.push(`按鈕太小：${b.textContent} ${r.width}x${r.height}`);
  }
  if (document.documentElement.scrollWidth > W) bad.push('畫面可以左右捲');
  return bad;
});

async function play(browser) {
  const p = await open(browser, { sec: 6 });
  await p.click('summary:has-text("規則")');
  await p.click('.toggle-row >> nth=0'); // 公開身分
  await p.click('text=試聽主持人');
  await p.waitForFunction(() => document.querySelector('.caption-test').textContent.includes('我是主持人'), null, { timeout: 15000 });
  await p.waitForSelector('button:has-text("試聽主持人"):enabled', { timeout: 15000 });
  assert.ok(await p.evaluate(() => window.__played) >= 1, '試聽真的有送出聲音');
  await p.click('.start-bar .btn');
  await p.waitForSelector('.btn-light'); await sleep(500); // 剛換畫面時按鈕不算
  for (let i = 0; i < 6; i++) {
    await p.click('.btn-light');
    assert.ok(await p.locator('.pass-wrap').evaluate((e) => getComputedStyle(e).visibility === 'hidden'));
    const b = await p.locator('.note').boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    assert.ok(await p.locator('.note.open').count());
    await p.mouse.up();
    assert.equal(await p.locator('.note.open').count(), 0);
    await p.click('.pass-wrap .btn');
  }
  await p.click('text=開始天黑');
  const role = async (r) => (await p.state()).game.players.find((x) => x.role === r && x.alive)?.id;
  const seat = (id) => p.click(`.night-seat >> nth=${id}`);
  const phase = (w, ms = 20000) => p.waitForFunction((x) => { const s = JSON.parse(localStorage.getItem('werewolf.state')); return s.screen === 'NIGHT' && s.game.night.phase === x && document.querySelector('.night-seat'); }, w, { timeout: ms });
  let night = 0; let guard = 0; const seen = new Set();
  while (guard++ < 200) {
    const { screen, game } = await p.state();
    seen.add(screen);
    if (screen === 'RESULT') break;
    if (screen === 'NIGHT') {
      night += 1;
      const wolf = await role('wolf'); const witch = await role('witch'); const seer = await role('seer');
      const sfx = await p.evaluate(() => window.__sfx);
      await phase('wolf');
      const target = game.players.find((x) => x.alive && x.role === 'villager')?.id ?? game.players.find((x) => x.alive && x.role !== 'wolf').id;
      await seat(target);
      if (witch != null) { await phase('witch'); if (night === 1) await p.click(`text=救 ${target + 1} 號`); }
      if (seer != null) {
        await phase('seer'); await seat(wolf); await p.click('text=查驗');
        assert.equal(await p.textContent('.night-main'), `${wolf + 1} 號是狼人`);
      }
      assert.equal(await p.evaluate(() => window.__sfx), sfx, '晚上點螢幕不能有音效');
      await p.waitForFunction(() => JSON.parse(localStorage.getItem('werewolf.state')).screen !== 'NIGHT', null, { timeout: 30000 });
    } else if (screen === 'VOTING') {
      const v = game.vote; const wolf = await role('wolf');
      const villager = game.players.find((x) => x.alive && x.role !== 'wolf').id;
      const btn = (id) => p.locator('.vote-btn').nth((v.restrict || game.players.filter((x) => x.alive).map((x) => x.id)).indexOf(id));
      const tap = (id) => btn(id).dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 300, clientY: 400 });
      const count = v.order.length;
      await sleep(500);
      if (night === 1) { // 第一天：連點一個好人出局，順便測收回和棄票
        await p.click('text=棄票'); await p.click('text=收回上一票');
        for (let i = 0; i < count; i++) await tap(villager);
      } else if (night === 2 && !v.restrict) { // 第二天：平票再全部棄票
        for (let i = 0; i < count; i++) { if (i < 2) await tap(wolf); else if (i < 4) await tap(villager); else await p.click('text=棄票'); }
      } else if (night === 2) for (let i = 0; i < count; i++) await p.click('.actions .btn >> nth=1');
      else for (let i = 0; i < count; i++) await tap(wolf);
      await p.waitForFunction(() => JSON.parse(localStorage.getItem('werewolf.state')).screen !== 'VOTING', null, { timeout: 8000 });
    } else {
      await p.locator('.actions .btn-primary').click({ timeout: 25000 });
      await sleep(60);
    }
  }
  assert.ok(night >= 2 && ['DAWN', 'WORDS', 'SPEAK', 'VOTING', 'VERDICT', 'RESULT'].every((x) => seen.has(x)), [...seen].join());
  await p.waitForSelector('.result-title'); await sleep(500);
  await p.click('text=回設定'); await p.waitForSelector('.setup');
  await p.click('.credit-version'); await p.waitForSelector('.changelog');
  assert.deepEqual(p.errors, []);
  console.log(`  通過  整局玩完（${night} 晚，經過 ${[...seen].join('、')}），console 沒有任何輸出`);
}

async function shots(browser) {
  const R = 'WSTVVWVVVV';
  const list = [
    ['1-home', null, async (p) => { }],
    ['2-rules', null, async (p) => { await p.click('summary:has-text("規則")'); }],
    ['3-handoff', save(R, 'DEALING', { dealing: { index: 8, seen: R.split('').map((_, i) => i < 8) } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.handoff-num'); await sleep(600); }],
    ['4-note', save(R, 'DEALING', { dealing: { index: 1, seen: R.split('').map((_, i) => i < 1) } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.btn-light'); await sleep(500); await p.click('.btn-light'); await p.locator('.note').hover(); await p.mouse.down(); await sleep(300); }],
    ['5-witch', save(R, 'NIGHT', { dead: [4], night: { phase: 'witch', accepting: true, wolfTarget: 8, saved: false, poison: null, checked: null } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.night-btn', { timeout: 15000 }); await sleep(900); }],
    ['6-poison', save(R, 'NIGHT', { dead: [4], night: { phase: 'witch', accepting: true, wolfTarget: 8, saved: false, poison: null, checked: null } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.night-btn', { timeout: 15000 }); await p.click('.night-seat >> nth=5'); await sleep(900); }],
    ['7-dawn', save(R, 'DAWN', { dead: [2, 8], dawn: { dead: [2, 8], hasWords: true } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.screen-dawn .actions:not(.is-hidden)', { timeout: 20000 }); }],
    ['8-speak', save(R, 'SPEAK', { dead: [2], speak: { order: [8, 9, 0, 1, 3, 4, 5, 6, 7], pos: 0 } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.screen-speak'); await sleep(700); }],
    ['9-vote', save(R, 'VOTING', { vote: { restrict: null, order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], ballots: [[3, '#FF6A00'], [3, '#FF2E88'], [3, '#8B3DFF'], [8, '#00B8D9'], [null]].map(([target, color], voter) => ({ voter, target, color, at: [0.3 + voter * 0.15, 0.6] })) } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.vote-stamp'); await sleep(700); }],
    ['A-verdict', save(R, 'VERDICT', { dead: [8], verdict: { kind: 'out', id: 8, votes: 6 }, rules: { reveal: true, safeFirst: false, speed: 'fast' } }), async (p) => { await p.click('button:text-is("繼續")'); await p.waitForSelector('.screen-verdict .actions:not(.is-hidden)', { timeout: 15000 }); }],
    ['B-result', { ...save(R, 'RESULT', { dead: [0, 5, 8] }) }, async (p) => { await sleep(900); }],
    ['C-story', save(R, 'RESULT', { dead: [0, 5, 8], log: [{ round: 1, wolfTarget: 8, saved: true, poison: null, checked: 0 }, { round: 2, wolfTarget: 0, saved: false, poison: 5, checked: 3 }] }), async (p) => { await p.locator('.story').scrollIntoViewIfNeeded(); await p.evaluate(() => scrollTo(0, 1e5)); await sleep(900); }],
    ['D-seats', null, async (p) => { await p.click('summary:has-text("座位")'); await p.locator('.seat-setup').scrollIntoViewIfNeeded(); await sleep(500); }],
    ['E-peek', save(R, 'SPEAK'), async (p) => { await p.click('button:text-is("繼續")'); await p.click('.menu-btn'); await p.click('text=忘記身分'); await sleep(400); }],
  ];
  const jobs = Object.keys(SIZES).map(async (size) => {
    const out = [];
    for (const [name, game, go] of list) {
      const p = await open(browser, { size, game });
      if (!game) await p.evaluate((names) => { localStorage.setItem('werewolf.settings', JSON.stringify({ count: 10, names })); }, NAMES).then(() => p.reload());
      await p.evaluate(() => document.fonts.ready); await sleep(200);
      await go(p);
      await p.shot(name);
      for (const b of [...await clipped(p), ...p.errors]) out.push(`${size} ${name}：${b}`);
      await p.context().close();
    }
    return out;
  });
  const bad = (await Promise.all(jobs)).flat();
  bad.forEach((b) => console.log('  -', b));
  assert.equal(bad.length, 0);
  console.log(`  通過  ${list.length} 個畫面 × 4 種尺寸，沒有文字被切掉、按鈕都夠大`);
}

async function secret(browser) {
  const R = 'WSTVVVVV';
  const run = async (kind) => {
    const p = await open(browser, { game: save(R, 'NIGHT', { dead: kind === '出局' ? [1, 2] : [] }) });
    await p.click('button:text-is("繼續")');
    if (kind === '馬上做完') {
      await p.waitForSelector('.night-seat', { timeout: 20000 }); await p.click('.night-seat >> nth=3');
      await p.waitForSelector('.night-btn:has-text("救")', { timeout: 40000 }); await p.click('.night-btn');
      await p.waitForFunction(() => JSON.parse(localStorage.getItem('werewolf.state')).game.night.phase === 'seer', null, { timeout: 40000 });
      await p.click('.night-seat >> nth=0'); await p.click('text=查驗');
    }
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('werewolf.state')).screen !== 'NIGHT', null, { timeout: 90000 });
    const say = (await p.evaluate(() => window.__say)).filter(([, t]) => t);
    assert.deepEqual(p.errors, []); assert.equal(await p.title(), '狼人殺'); assert.equal(p.url(), BASE);
    return { kind, lines: say.map((x) => x[1]), at: say.map((x) => x[0] - say[0][0]) };
  };
  const [a, b, c] = await Promise.all(['馬上做完', '沒有操作', '出局'].map(run));
  assert.equal(a.lines.length, 10);
  for (const x of [b, c]) {
    assert.deepEqual(x.lines, a.lines);
    const diff = Math.max(...x.at.map((t, i) => Math.abs(t - a.at[i])));
    console.log(`  馬上做完 對 ${x.kind}：每一句的時間最多差 ${diff} 毫秒`);
    assert.ok(diff <= 200);
  }
  console.log('  通過  保密：語音順序一樣，時間相差不超過 0.2 秒');
}

async function resume(browser) {
  const one = async (phase, how) => {
    const used = { wolf: {}, witch: { saved: true }, seer: { checked: 0 }, intro: {} }[phase];
    const g = save('WSTVVVVV', 'NIGHT', { night: { phase, accepting: true, wolfTarget: phase === 'wolf' || phase === 'intro' ? null : 3, saved: false, poison: null, checked: null, ...used } });
    if (used.saved) g.game.potions.save = false;
    const p = await open(browser, { sec: 8, game: g });
    const onlyContinue = async () => {
      assert.equal((await p.evaluate(() => document.getElementById('app').innerText)).trim(), '繼續');
      assert.equal(await p.locator('.night-seat, .lid, .caption').count(), 0);
      assert.equal(await p.title(), '狼人殺');
    };
    await onlyContinue(); await p.click('button:text-is("繼續")');
    await p.waitForSelector(phase === 'intro' ? '.caption-night' : '.night-seat', { timeout: 20000 });
    if (phase === 'witch') assert.equal(await p.textContent('.night-main'), '已經用了解藥');
    if (phase === 'seer') assert.equal(await p.textContent('.night-main'), '1 號是狼人');
    if (how === '重新整理') await p.reload();
    else if (how === '長按暫停') { await p.hover('.night-pause'); await p.mouse.down(); await sleep(400); assert.ok(await p.locator('.night').count()); await sleep(800); await p.mouse.up(); }
    else await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis || 'visible' }); window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); });
    await onlyContinue();
    const s = await p.state();
    assert.equal(s.game.night.phase, phase); assert.equal(s.game.night.saved, !!used.saved); assert.equal(s.game.night.checked, used.checked ?? null);
    await p.evaluate(() => { window.__vis = 'visible'; });
    await p.click('button:text-is("繼續")');
    if (phase !== 'intro') await p.waitForSelector('.night-seat', { timeout: 20000 });
    assert.deepEqual(p.errors, []);
    await p.context().close();
  };
  const cases = ['intro', 'wolf', 'witch', 'seer'].flatMap((x) => ['重新整理', '切到背景', ...(x === 'intro' ? [] : ['長按暫停'])].map((y) => [x, y]));
  await Promise.all(cases.map(([x, y]) => one(x, y).catch((e) => { throw new Error(`${x} ${y}：${e.message}`); })));
  console.log(`  通過  ${cases.length} 種中斷都只剩「繼續」，用過的藥和查驗都還在`);
}

async function day(browser) {
  const g = save('WSTVVV', 'SPEAK'); g.game.rules.talk = 3;
  g.game.log = [{ round: 1, wolfTarget: 3, saved: true, poison: null, checked: 0 }];
  const p = await open(browser, { game: g });
  await p.click('button:text-is("繼續")'); await p.waitForSelector('.screen-speak');
  const left = () => p.textContent('.speak-time');
  await p.waitForFunction(() => document.querySelector('.speak-time').textContent === '2 秒', null, { timeout: 15000 });
  // 看身分的時候不算時間
  await p.click('.menu-btn'); await p.click('text=忘記身分'); const before = await left();
  await p.click('.peek .vote-btn >> nth=2'); await p.click('.peek .btn-light');
  assert.equal(await p.locator('.peek .is-hidden').count(), 1);
  await p.locator('.peek .note').hover(); await p.mouse.down();
  assert.equal(await p.textContent('.peek .note.open .note-word'), '女巫'); await p.mouse.up();
  assert.equal(await p.locator('.peek .note.open').count(), 0);
  assert.equal(await left(), before);
  await p.click('.peek .btn-primary'); await p.waitForSelector('.peek', { state: 'detached' });
  await p.waitForFunction(() => document.querySelector('.speak-time').textContent === '時間到', null, { timeout: 8000 });
  await p.waitForFunction(() => document.querySelector('.caption').textContent === '時間到。');
  assert.equal((await p.state()).game.speak.pos, 0, '時間到不會自動換人');
  // 切到背景：看身分整個收掉
  await p.click('.menu-btn'); await p.click('text=忘記身分');
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis }); window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); window.__vis = 'visible'; });
  assert.equal(await p.locator('.peek').count(), 0);
  // 拖動座位
  const drag = async (sel, dx, dy) => { const b = await p.locator(sel).boundingBox(); const x = b.x + b.width / 2; const y = b.y + b.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2); await p.mouse.move(x + dx, y + dy); await p.mouse.up(); };
  await drag('.seat >> nth=0 >> .seat-tag', 70, 0);
  const st = (await p.state()).game; assert.ok(st.angles[0] < 178 && st.angles[0] > 130, String(st.angles[0])); assert.equal(st.speak.pos, 0);
  await p.click('text=下一位'); assert.equal((await p.state()).game.speak.pos, 1);
  await p.click('.menu-btn'); await p.click('text=結束這局'); await p.click('.dialog .btn-primary');
  assert.ok((await p.textContent('.story')).includes('救了 4 號')); assert.ok((await p.textContent('.story')).includes('查 1 號，是狼人'));
  // 首頁拖過別人：號碼跟著換，名字不會不見
  await sleep(500); await p.click('text=回設定'); await p.locator('.name-input').nth(1).fill('阿華'); await p.click('summary:has-text("座位")'); await p.locator('.seat-setup').scrollIntoViewIfNeeded();
  const c = await p.locator('.seat-setup').boundingBox(); const two = await p.locator('.seat >> nth=1 >> .seat-tag').boundingBox();
  await p.mouse.move(two.x + two.width / 2, two.y + two.height / 2); await p.mouse.down(); await p.mouse.move(c.x + c.width / 2, c.y + 60); await p.mouse.move(c.x + c.width / 2 + 40, c.y + 60); await p.mouse.up();
  const names = await p.evaluate(() => JSON.parse(localStorage.getItem('werewolf.settings')).names.slice(0, 6));
  const at = names.indexOf('阿華'); assert.ok(at > 1, names.join()); names.forEach((x, i) => { if (i !== at) assert.equal(x, `玩家 ${i + 1}`); });
  assert.deepEqual(p.errors, []);
  console.log('  通過  發言計時、忘記身分、拖動座位、每晚紀錄');
}

async function bugs(browser) {
  const hide = (p) => p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis }); window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); window.__vis = 'visible'; });
  const start = async (screen, extra) => { const p = await open(browser, { game: save('WSTVVV', screen, extra) }); await p.click('button:text-is("繼續")'); await p.waitForSelector(`.screen-${screen.toLowerCase()}`); return p; };
  const menu = async () => { // 天亮時開著選單或確認視窗被打斷，回來選單還要打得開
    const p = await start('DAWN');
    for (const more of [null, 'text=結束這局']) {
      await p.click('.menu-btn'); if (more) await p.click(more);
      await hide(p); assert.equal(await p.locator('.overlay').count(), 0);
      await p.click('button:text-is("繼續")'); await p.waitForSelector('.screen-dawn');
    }
    await p.click('.menu-btn'); await p.waitForSelector('.menu-panel', { timeout: 2000 }); assert.deepEqual(p.errors, []);
  };
  const twice = async () => { // 連點兩下只算一次
    const p = await start('SPEAK'); await sleep(600);
    await p.dblclick('.actions .btn'); assert.equal((await p.state()).game.speak.pos, 1, '連點跳過了一個人');
    const q = await start('SPEAK', { speak: { order: [0, 1, 2, 3, 4, 5], pos: 5 } }); await sleep(600);
    const b = await q.locator('.actions .btn').boundingBox(); await q.mouse.dblclick(b.x + b.width * 0.75, b.y + b.height / 2);
    const s = await q.state(); assert.equal(s.screen, 'VOTING'); assert.equal(s.game.vote.ballots.length, 0, '連點變成棄票');
  };
  const forgot = async () => { // 大家都看完、還沒天黑：可以再看一次；還有人沒看就不行
    const p = await start('DEALING'); await p.click('.menu-btn'); await p.click('text=忘記身分'); await p.waitForSelector('.peek');
    const q = await start('DEALING', { dealing: { index: 2, seen: [true, true, false, false, false, false] } });
    await q.click('.menu-btn'); assert.equal(await q.locator('text=忘記身分').count(), 0);
  };
  const r = await Promise.allSettled([menu(), twice(), forgot()]);
  r.forEach((x, i) => console.log(`  ${x.status === 'fulfilled' ? '通過' : '失敗'}  ${['選單不會卡死', '連點只算一次', '發身分後可以再看一次'][i]}`, x.reason?.message.split('\n')[0] || ''));
  assert.ok(r.every((x) => x.status === 'fulfilled'));
}

async function offline(browser) {
  const c = await browser.newContext(); const p = await c.newPage(); const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(BASE);
  await p.evaluate(async () => { await caches.open('who-is-undercover-v13'); await caches.open('werewolf-v0.9'); });
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  const r = await p.evaluate(async () => { const keys = await caches.keys(); const mine = keys.find((k) => k.startsWith('werewolf-v1')); return { keys, n: (await (await caches.open(mine)).keys()).filter((q) => q.url.endsWith('.mp3')).length }; });
  assert.ok(r.keys.includes('who-is-undercover-v13'), '不能刪別的遊戲的快取'); assert.equal(r.n, 76);
  await c.setOffline(true); await p.reload();
  p.on('console', (m) => errors.push(m.text()));
  await p.click('summary:has-text("規則")'); await p.click('text=試聽主持人');
  await p.waitForFunction(() => document.querySelector('.caption-test').textContent.includes('我是主持人'), null, { timeout: 15000 });
  await p.click('.start-bar .btn'); await p.waitForSelector('.handoff-num', { timeout: 15000 });
  assert.deepEqual(errors, []);
  console.log(`  通過  斷網後可以打開並開始，語音 ${r.n} 句都在快取裡`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
  try { await { play, shots, secret, resume, day, offline, bugs }[MODE](browser); } catch (e) { console.log(`  失敗  ${MODE}`, e.message); process.exitCode = 1; } finally { await browser.close(); }
})();
