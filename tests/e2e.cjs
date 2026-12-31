// 端對端測試（真的瀏覽器）。先開伺服器：python3 -m http.server 8765
// 用法：node tests/e2e.cjs <名稱|all> [網址]
//   secret2 同上，有守衛的局
//   hunter  獵人開槍：限時 20 秒、重新整理、開選單
//   secret  保密：馬上做完、沒操作、已出局，語音順序一樣、時間相差不超過 0.2 秒（用真的秒數，要單獨跑）
//   note    四種身分的紙條：打開前一模一樣，打開後位置一樣、沒有紅色
//   resume  每個晚上階段重新整理、切到背景、長按暫停，都只剩「繼續」
//   day     發言計時、忘記身分、拖動座位、每晚紀錄
//   sound   沒聲音、語音沒載到會先停下來；從背景回來聲音會接上；晚上點螢幕沒有聲音
//   home    首頁：人數、狼人、牌、名字、試聽、玩法說明
//   bugs    修過的問題：選單卡死、連點跳過人、發身分後忘記身分
//   bare    什麼都不給的瀏覽器（在 LINE 裡面打開、封鎖 Cookie）：不能存資料，也要能從首頁玩到結果頁
//   offline 裝好之後斷網，還能打開並念出語音；別的遊戲的快取不能被刪
//   update  有新版：停在首頁自己換好；遊戲中不動，回到首頁才換
// 整局流程在 robot.cjs，每個畫面的排版在 shots.cjs。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const { SIZES, save, now, sleep, go } = require('./scenes.cjs');

const MODE = process.argv[2] || 'all';
/** 主持人一共幾句：照語音檔算，加角色不用改這裡。 */
const VOICES = require('node:fs').readdirSync(path.join(__dirname, '../audio')).filter((f) => f.endsWith('.mp3')).length;
const BASE = process.argv[3] || 'http://127.0.0.1:8765/';
const stored = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('werewolf.state')));

/** sec：把晚上秒數縮短；不給就是真的秒數。mute：從一開始就假裝裝置發不出聲音。 */
async function open(browser, { size = 'ipad', sec = null, game = null, settings = null, mute = false, route = null, settle = 300 } = {}) {
  const [width, height] = SIZES[size];
  const c = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
  const p = await c.newPage();
  p.errors = [];
  p.on('console', (m) => { if (!/blocked by Playwright|Failed to load resource/.test(m.text())) p.errors.push(`${m.type()}: ${m.text()}`); });
  p.on('pageerror', (e) => p.errors.push(String(e)));
  if (sec) {
    await p.route('**/js/config.js', async (r) => {
      const res = await r.fetch();
      const body = (await res.text()).replace('NIGHT_SETTLE_MS = 4000', `NIGHT_SETTLE_MS = ${settle}`).replace('BLACK_MS = 3000', 'BLACK_MS = 300');
      await r.fulfill({ response: res, body });
    });
    await p.route('**/js/roles/*.js', async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, body: (await res.text()).replace(/seconds: \{ normal: \d+, fast: \d+ \}/, `seconds: { normal: ${sec}, fast: ${sec} }`) });
    });
  }
  if (route) await route(p);
  await p.addInitScript(([g, s, m]) => {
    if (g && !sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('werewolf.state', JSON.stringify(g)); }
    if (s && !localStorage.getItem('werewolf.settings')) localStorage.setItem('werewolf.settings', JSON.stringify(s));
    window.addEventListener('hushed', (e) => console.error(`吞掉的錯誤 ${e.detail?.stack || e.detail}`));
    // 記下每一句字幕出現的時間、送出幾次主持人的聲音、幾次音效
    window.__say = []; window.__voice = 0; window.__sfx = 0;
    let last = '';
    new MutationObserver(() => {
      const t = document.querySelector('.caption')?.textContent || '';
      if (t !== last) { last = t; if (t) window.__say.push([Math.round(performance.now()), t]); }
    }).observe(document, { subtree: true, childList: true, characterData: true });
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function f(...a) { const d = this.buffer.duration; if (d > 0.3 && !this.loop) window.__voice += 1; else if (d > 0.001 && !this.loop) window.__sfx += 1; return start.apply(this, a); };
    const osc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function f(...a) { window.__sfx += 1; return osc.apply(this, a); };
    // 假裝切到背景、假裝裝置發不出聲音
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    window.__hide = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
    window.__mute = m;
    const { get } = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state');
    Object.defineProperty(BaseAudioContext.prototype, 'state', { get() { return window.__mute && !(this instanceof OfflineAudioContext) ? 'suspended' : get.call(this); } });
    const { resume } = AudioContext.prototype;
    AudioContext.prototype.resume = function f() { return window.__mute ? new Promise(() => {}) : resume.call(this); };
  }, [game, settings, mute]);
  await p.goto(BASE);
  const cdp = await c.newCDPSession(p);
  /** 用手指從 (x, y) 按下、經過幾個點、放開。hold：按住多久才放。 */
  p.finger = async (points, hold = 0) => {
    const at = (type, q) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [{ x: q[0], y: q[1] }] : [] });
    await at('touchStart', points[0]);
    for (const q of points.slice(1)) await at('touchMove', q);
    if (hold) await sleep(hold);
    return () => at('touchEnd');
  };
  /** 同一個地方很快連點 n 下，不等網頁反應。 */
  p.taps = (q, n) => Promise.all(Array.from({ length: n }, () => [cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: q[0], y: q[1] }] }), cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })]).flat());
  p.key = async (k) => { await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k }); await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key }); };
  p.mid = async (sel) => { const b = await p.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  p.press = async (sel) => (await p.finger([await p.mid(sel)]))();
  return p;
}
/** 打開選單、選一項。視窗剛跳出來的 0.3 秒不收點擊，人的手沒那麼快，測試要等一下。 */
const pickMenu = async (p, item) => { await p.click('.menu-btn'); await sleep(350); await p.click(item); };
/** 把一個檔案改壞，看遊戲救不救得回來。 */
const broken = (file, find, to) => (p) => p.route(`**/${file}`, async (r) => {
  const src = await (await r.fetch()).text(); assert.ok(src.includes(find), `${file} 找不到要改壞的那一行`);
  await r.fulfill({ contentType: 'text/javascript', body: src.replace(find, to) });
});
const at = (p, screen, ms = 40000) => p.waitForFunction((s) => JSON.parse(localStorage.getItem('werewolf.state')).screen === s, screen, { timeout: ms });
/** 等到某個角色睜眼，而且眼皮完全打開（還在打開的時候，邊邊的號碼點不到）。 */
const role = (p, r) => p.waitForFunction((x) => document.querySelector('.night-role')?.textContent === x && document.querySelector('.lid.is-open'), r, { timeout: 60000 }).then(() => sleep(1000));
/** 存檔裡，今晚這種效果對誰用了。 */
const did = (night, type) => night.acts.find((x) => x.type === type)?.target ?? null;
const nightGame = (phase, x = {}, extra = {}) => save('WSTVVVVV', 'NIGHT', { ...extra, night: { phase, accepting: true, wolfTarget: null, saved: false, poison: null, checked: null, ...x } });

/** 連點的測試很看時間，要一個一個跑；其他的一起跑。 */
async function runParts(parts) {
  const names = Object.keys(parts);
  const run = (n) => parts[n]().catch((e) => { e.message = `${n}：${e.message}`; throw e; });
  for (const n of names.filter((x) => x.includes('連點'))) await run(n);
  const rest = await Promise.allSettled(names.filter((x) => !x.includes('連點')).map(run));
  const bad = rest.find((x) => x.status === 'rejected'); if (bad) throw bad.reason;
  return names.join('、');
}

/** 保密：馬上做完、沒操作、已出局、一直亂點，叫的順序都一樣、都不出聲；出局的要像有人在做。guard：有守衛的局。 */
async function secret(browser, guard) {
  const who = guard ? ['守衛', '狼人', '女巫', '預言家'] : ['狼人', '女巫', '預言家'];
  const run = async (kind) => {
    const extra = kind === '已經出局' ? { dead: guard ? [1, 2, 3] : [1, 2] } : {};
    const game = now(save(guard ? 'WSTGVVVV' : 'WSTVVVVV', 'NIGHT', extra), 'intro');
    const p = await open(browser, { game }); await go(p);
    const finish = (name) => p.press(`.night-btn:text-is("${name}")`);
    if (kind === '馬上做完') {
      if (guard) { await role(p, '守衛'); await p.press('.night-seat >> nth=4'); await sleep(200); await finish('確定'); }
      await role(p, '狼人'); await p.press('.night-seat >> nth=3'); await sleep(200); await finish('確定');
      await role(p, '女巫'); await p.press('.night-btn'); await sleep(1100); await finish('好了');
      await role(p, '預言家'); await p.press('.night-seat >> nth=0'); await sleep(650); await p.press('.night-btn'); await sleep(1100); await finish('好了');
    } else if (kind === '一直亂點') {
      const end = Date.now() + 90000;
      while (Date.now() < end && (await stored(p)).screen === 'NIGHT') { await p.finger([[100 + Math.random() * 620, 200 + Math.random() * 700]]).then((up) => up()); await sleep(150); }
    }
    await at(p, 'DAWN', 110000);
    const say = (await p.evaluate(() => window.__say)).filter((x) => !/天亮|還有五秒/.test(x[1]));
    assert.deepEqual(p.errors, []); assert.equal(await p.title(), '狼人殺'); assert.equal(p.url(), BASE); assert.equal(await p.evaluate(() => window.__sfx), 0, '晚上點螢幕出聲了');
    // 每個角色從「請睜眼」到「請閉眼」幾秒
    const took = who.map((w) => (say.find((x) => x[1] === `${w}請閉眼。`)[0] - say.find((x) => x[1].startsWith(`${w}請睜眼`))[0]) / 1000);
    return { kind, took, lines: say.map((x) => x[1]) };
  };
  const all = await Promise.all(['馬上做完', '沒有操作', '已經出局', '一直亂點'].map(run));
  const [fast, idle, dead] = all;
  assert.equal(fast.lines.length, 1 + who.length * 2);
  for (const x of all) assert.deepEqual(x.lines, fast.lines);
  who.forEach((w, i) => {
    assert.ok(fast.took[i] < idle.took[i] - 5, `${w} 做完了沒有提早換人：${fast.took[i]}`);
    if (w !== '狼人') assert.ok(dead.took[i] >= 2.9 && dead.took[i] < 10.5, `${w} 出局後的時間不像有人在做：${dead.took[i]}`);
  });
  return all.map((x) => `${x.kind} ${x.took.map((t) => t.toFixed(1)).join('／')} 秒`).join('、');
}

const TESTS = {
  secret: (browser) => secret(browser, false),
  secret2: (browser) => secret(browser, true),

  async hunter(browser) {
    const start = (x = {}) => now(save('WSTHVVVV', 'OUTACT', { dead: [3], ...x }), null, { id: 3, from: 'DAWN', done: false, target: null });
    const acting = async (p) => (await stored(p)).game.outAct;
    const bar = (p) => p.evaluate(() => document.querySelector('.out-time i')?.style.transform || '');
    return runParts({
      '時間到就不開': async () => {
        const p = await open(browser, { game: start() }); await go(p);
        await p.waitForFunction(() => /scaleX/.test(document.querySelector('.out-time i')?.style.transform || ''), null, { timeout: 9000 }); const t = Date.now();
        await p.press('.vote-btn >> nth=2'); await p.waitForSelector('.seatmap', { timeout: 24000 });
        const sec = (Date.now() - t) / 1000; assert.ok(sec > 19 && sec < 21, `倒數 ${sec} 秒`);
        assert.equal((await acting(p)).target, null); await p.waitForSelector('button:text-is("留遺言"), button:text-is("開始發言")', { timeout: 6000 });
        const say = (await p.evaluate(() => window.__say)).map((x) => x[1]); assert.deepEqual(say, ['獵人可以開槍，帶走一個人。', '獵人沒有開槍。']); assert.deepEqual(p.errors, []);
      },
      '重新整理還能開槍': async () => {
        const p = await open(browser, { game: start() }); await go(p); await sleep(3500); await p.reload(); await go(p); await sleep(700);
        assert.equal(await p.locator('.vote-btn').count(), 7); await p.press('.vote-btn >> nth=0'); await p.press('button:text-is("帶走 1 號")');
        await p.waitForSelector('button:text-is("看結果")', { timeout: 9000 }); assert.equal((await acting(p)).target, 0);
        await p.reload(); await go(p); await p.waitForSelector('button:text-is("看結果")', { timeout: 9000 }); await sleep(500); await p.press('button:text-is("看結果")');
        await p.waitForSelector('.result-title'); assert.equal(await p.textContent('.result-title'), '好人獲勝'); assert.deepEqual(p.errors, []);
      },
      '開選單時倒數會停': async () => {
        const p = await open(browser, { game: start() }); await go(p); await p.waitForFunction(() => /scaleX\(0/.test(document.querySelector('.out-time i')?.style.transform || ''), null, { timeout: 9000 });
        await p.press('button:has-text("選單")'); await sleep(400); const a = await bar(p); await sleep(1500); assert.equal(await bar(p), a, '開著選單，時間還在走'); assert.deepEqual(p.errors, []);
      },
    });
  },


  async note(browser) {
    const look = async (i, size) => {
      const names = Array(6).fill('小明').map((x, k) => (k === 0 ? x : x + k));
      const roles = ['WSTVVV', 'SWTVVV', 'TSWVVV', 'VSTWVV', 'GSTWVV', 'HSTWVV'][i]; // 都看 1 號，只有身分不同
      const p = await open(browser, { size, game: save(roles, 'DEALING', { names, dealing: { index: 0, seen: Array(6).fill(false) } }) });
      await go(p); await sleep(700); await p.press('.btn-light'); await sleep(500);
      await p.addStyleTag({ content: '#scene { visibility: hidden; }' }); // 後面的星星會動，跟身分無關，不要算進去
      const shut = await p.locator('.note').screenshot();
      const up = await p.finger([await p.mid('.note-hint')], 500);
      const boxes = await p.evaluate(() => [...document.querySelectorAll('.note-back .role-art, .note-word, .note-sub, .note-content')].map((e) => { const r = e.getBoundingClientRect(); return [e.className?.baseVal ?? e.className, Math.round(r.top), Math.round(r.height)]; }));
      const sub = await p.evaluate(() => Math.round(document.querySelector('.note-sub').getBoundingClientRect().width));
      const shot = await p.locator('.note').screenshot();
      const dots = await p.evaluate(async (b64) => { // 一共幾個偏紅的點，和整張的平均顏色
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data; let red = 0; const sum = [0, 0, 0];
        for (let k = 0; k < d.length; k += 4) { if (d[k] > 150 && d[k + 1] < 90 && d[k + 2] < 90) red += 1; for (let j = 0; j < 3; j++) sum[j] += d[k + j]; }
        return { red, avg: sum.map((v) => v / (d.length / 4)) };
      }, shot.toString('base64'));
      await up(); assert.equal(await p.locator('.note.open').count(), 0, '放開沒有蓋回去');
      assert.deepEqual(p.errors, []); await p.context().close();
      return { shut, boxes, sub, ...dots };
    };
    const far = [];
    for (const size of ['ipad', 'ipadland']) {
      const all = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => look(i, size)));
      all.forEach((x, i) => {
        assert.ok(x.shut.equals(all[0].shut), `${size} 第 ${i + 1} 種身分的紙條，打開前就不一樣`);
        assert.deepEqual(x.boxes, all[0].boxes); assert.equal(x.sub, all[0].sub); assert.equal(x.red > 0, i === 0, '只有狼人的紙條有紅色');
      });
      far.push(Math.max(...all.flatMap((x) => all.map((y) => Math.hypot(...x.avg.map((v, k) => v - y.avg[k]))))));
    }
    assert.ok(Math.max(...far) < 9, `遠遠看顏色差太多 ${far}`);
    return `打開前完全相同；打開後位置一樣，整張平均顏色最多差 ${Math.max(...far).toFixed(1)}（滿分 441）`;
  },

  async resume(browser) {
    const one = async (phase, how) => {
      const used = { wolf: {}, witch: { saved: true }, seer: { checked: 0 }, intro: {} }[phase];
      const g = nightGame(phase, { wolfTarget: phase === 'wolf' || phase === 'intro' ? null : 3, ...used });
      if (used.saved) g.game.potions.save = false;
      const p = await open(browser, { sec: 8, game: g, settle: phase === 'intro' ? 4000 : 300 });
      const onlyGo = async () => {
        assert.equal((await p.evaluate(() => document.getElementById('app').innerText)).trim(), '繼續');
        assert.equal(await p.locator('.night-seat, .lid, .caption').count(), 0);
        assert.equal(await p.title(), '狼人殺');
      };
      const kept = async () => { const { night } = (await stored(p)).game; assert.deepEqual([night.phase, did(night, 'save') != null, did(night, 'check')], [phase, !!used.saved, used.checked ?? null]); };
      const stop = async () => {
        if (how === '重新整理') await p.reload();
        else if (how === '長按暫停') { const up = await p.finger([await p.mid('.night-pause')], 400); assert.ok(await p.locator('.screen-night').count(), '還沒按滿一秒就停了'); await sleep(800); await up(); } else { await p.evaluate(() => { window.__hide(true); }); await onlyGo(); await p.evaluate(() => window.__hide(false)); }
        await onlyGo(); await kept();
      };
      await onlyGo(); await go(p);
      if (phase === 'intro') await p.waitForSelector('.caption-night'); else await p.waitForSelector('.night-seat', { timeout: 20000 });
      if (phase === 'witch') assert.equal(await p.textContent('.night-main'), '已經用了解藥');
      if (phase === 'seer') assert.equal(await p.textContent('.night-main'), '1 號是狼人');
      await stop();
      await go(p); await p.waitForSelector('.caption-night'); await sleep(300);
      if (phase !== 'wolf') await stop(); // 重播「天黑」的時候又被打斷，還是要回到原本的階段
      if (phase !== 'wolf') await go(p);
      if (phase !== 'intro') { await p.waitForSelector('.night-seat', { timeout: 20000 }); await kept(); }
      assert.deepEqual(p.errors, []); await p.context().close();
    };
    const cases = ['intro', 'wolf', 'witch', 'seer'].flatMap((x) => ['重新整理', '切到背景', '長按暫停'].map((y) => [x, y]));
    await Promise.all(cases.map(([x, y]) => one(x, y).catch((e) => { throw new Error(`${x} ${y}：${e.message}`); })));
    return `${cases.length} 種中斷（多半連續兩次）都只剩「繼續」，用過的藥和查驗都還在`;
  },

  async day(browser) {
    const g = save('WSTVVV', 'SPEAK', { rules: { talk: 5 }, log: [{ round: 1, wolfTarget: 3, saved: true, poison: null, checked: 0 }] });
    const p = await open(browser, { game: g });
    await go(p);
    const left = (t) => p.waitForFunction((x) => document.querySelector('.speak-time').textContent === x, t, { timeout: 15000 });
    await left('4 秒');
    // 看身分的時候不算時間
    await pickMenu(p, 'text=忘記身分'); const before = await p.textContent('.speak-time');
    await sleep(350); await p.press('.peek .vote-btn >> nth=2'); await sleep(650); await p.press('.peek .btn-light');
    assert.equal(await p.locator('.peek .is-hidden').count(), 1); assert.equal(await p.textContent('.note-to'), '3 號小美');
    const up = await p.finger([await p.mid('.peek .note')], 800);
    assert.equal(await p.textContent('.peek .note.open .note-word'), '女巫'); await up();
    assert.equal(await p.locator('.peek .note.open').count(), 0); await sleep(650);
    await p.press('.peek .btn-primary'); await p.waitForSelector('.peek', { state: 'detached' });
    assert.equal(await p.textContent('.speak-time'), before);
    await left('時間到');
    await p.waitForFunction(() => document.querySelector('.caption').textContent === '時間到。');
    assert.equal((await stored(p)).game.speak.pos, 0, '時間到不會自動換人');
    // 切到背景：看身分整個收掉
    await pickMenu(p, 'text=忘記身分');
    await p.evaluate(() => { window.__hide(true); window.__hide(false); });
    assert.equal(await p.locator('.peek').count(), 0);
    // 用手指拖動座位：號碼不變、不能拖過隔壁
    const [x, y] = await p.mid('.seat >> nth=0 >> .seat-tag');
    await (await p.finger([[x, y], [x + 40, y], [x + 90, y]]))();
    const a = (await stored(p)).game; assert.ok(a.angles[0] < 178 && a.angles[0] > 130, String(a.angles[0]));
    await (await p.finger([await p.mid('.seat >> nth=0 >> .seat-tag'), [x + 300, y - 200], [x + 300, y - 500]]))();
    const b = (await stored(p)).game; assert.equal(b.angles[0], b.angles[5] + 12, '拖過隔壁了'); assert.equal(b.speak.pos, 0);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('werewolf.settings')).angles), b.angles, '調過的座位要記得，回設定再開一局才不用重排');
    await sleep(650); await p.press('.actions .btn'); assert.equal((await stored(p)).game.speak.pos, 1);
    await pickMenu(p, 'text=結束這局'); await sleep(400); await p.click('.dialog .btn-primary');
    const story = await p.textContent('.story'); assert.ok(story.includes('救了 4 號') && story.includes('查 1 號，是狼人'));
    assert.deepEqual(p.errors, []);
    return '發言計時、忘記身分、拖動座位、結束這局、每晚紀錄';
  },

  async sound(browser) {
    const done = save('WSTVVV', 'DEALING');
    const dialog = (p) => p.waitForSelector('.dialog', { timeout: 15000 }).then(() => p.textContent('.dialog'));
    const parts = {
      async 發不出聲音() { // 三個會天黑的地方都要停下來
        const spots = { 發完身分: [done, 'text=開始天黑'], 遺言後: [save('WSTVVV', 'WORDS', { dead: [3], words: { queue: [3], pos: 0, next: 'NIGHT' } }), 'text=說完了，天黑'], 沒人出局: [save('WSTVVV', 'VERDICT'), '.actions:not(.is-hidden) >> text=天黑'], 晚上中斷: [nightGame('witch'), null] };
        await Promise.all(Object.entries(spots).map(async ([where, [game, button]]) => {
          const p = await open(browser, { sec: 6, game, mute: true });
          await go(p); if (button) { await p.waitForSelector(button, { timeout: 15000 }); await sleep(1000); await p.press(button); }
          assert.ok(/發不出聲音/.test(await dialog(p)), where); assert.notEqual(await p.locator('.screen-night').count(), 1, where);
          await sleep(400); await p.click('.dialog .btn-primary'); await sleep(100); assert.ok(/發不出聲音/.test(await dialog(p)), where);
          await p.evaluate(() => { window.__mute = false; }); await sleep(400); await p.click('.dialog .btn-primary');
          await p.waitForSelector('.screen-night', { timeout: 8000 }); await p.waitForFunction(() => window.__voice > 0, null, { timeout: 5000 });
          assert.deepEqual(p.errors, []); await p.context().close();
        }));
      },
      async 語音沒載到() { // 網路斷了：先停；網路回來：自己補下載、自己開始
        let cut = true;
        const p = await open(browser, { sec: 6, game: done, route: (x) => x.route('**/audio/{wolf,witch}*.mp3', (r) => (cut ? r.abort() : r.continue())) });
        await go(p); await sleep(900); await p.press('text=開始天黑');
        assert.ok(/還沒載完/.test(await dialog(p))); assert.ok((await p.textContent('.dialog')).includes(` / ${VOICES} 句`), await p.textContent('.dialog'));
        cut = false; await p.waitForSelector('.screen-night', { timeout: 20000 });
        await p.waitForFunction(() => window.__voice > 1, null, { timeout: 8000 }); assert.deepEqual(p.errors, []);
      },
      async 一定要玩() { // 語音一直載不到也能玩：看字幕，時間照走
        const p = await open(browser, { sec: 6, game: done, route: (x) => x.route('**/audio/*.mp3', (r) => r.abort()) });
        await go(p); await sleep(900); await p.press('text=開始天黑'); await dialog(p); await sleep(400); await p.click('text=沒有聲音也要玩');
        await role(p, '狼人'); assert.equal(await p.textContent('.caption-night'), '狼人請睜眼。選一個人。');
        await role(p, '女巫'); await role(p, '預言家'); await at(p, 'DAWN'); assert.deepEqual(p.errors, []);
      },
      async 背景回來() { // 聲音睡著了，回來按下去第一句就要有聲音
        const p = await open(browser, { sec: 6, game: save('WSTVVV', 'SPEAK', { rules: { talk: 0 } }) });
        await sleep(1500); await go(p); await p.waitForFunction(() => window.__voice > 0); // 先等語音載完，電腦忙的時候第一句才不會只有字幕
        await p.evaluate(() => { window.__hide(true); window.__mute = true; }); await sleep(300);
        const n = await p.evaluate(() => { window.__mute = false; window.__hide(false); return window.__voice; });
        await sleep(400); await p.press('.actions .btn'); await p.waitForFunction((k) => window.__voice > k, n, { timeout: 1500 }); assert.deepEqual(p.errors, []);
      },
      async 靜音() { // 白天可以靜音；一到晚上一定有聲音；新的一局從有聲音開始
        const p = await open(browser, { sec: 6, game: save('WSTVVV', 'VERDICT') });
        await go(p); await pickMenu(p, '.menu-item >> text=主持人靜音'); assert.ok(await p.isVisible('.mute-tag'));
        const gain = () => p.evaluate(() => window.__gain);
        await p.evaluate(() => { const c = GainNode.prototype.connect; GainNode.prototype.connect = function f(...a) { if (this.gain.value === 0 || this.gain.value === 1) window.__gain = this.gain.value; return c.apply(this, a); }; });
        await p.waitForSelector('.actions:not(.is-hidden)', { timeout: 9000 }); await sleep(650); await p.press('text=天黑'); await p.waitForSelector('.screen-night'); await sleep(500);
        assert.equal(await gain(), 1, '晚上被靜音了'); assert.deepEqual(p.errors, []);
      },
      async 靜音也要叫醒大家() { // 白天靜音過，天亮那句「請睜眼」還是要有聲音，後面的才安靜
        const p = await open(browser, { game: save('WSTVVV', 'DAWN', { dead: [3], dawn: { dead: [3], hasWords: true } }), settings: { count: 6, muted: true } });
        await p.evaluate(() => { window.__gains = []; const c = GainNode.prototype.connect; GainNode.prototype.connect = function f(...a) { window.__gains.push(this.gain.value); return c.apply(this, a); }; });
        await go(p); await p.waitForSelector('.actions:not(.is-hidden)', { timeout: 15000 });
        assert.deepEqual(await p.evaluate(() => window.__gains), [1, 0]); assert.deepEqual(p.errors, []);
      },
    };
    return runParts(parts);
  },

  async home(browser) {
    const p = await open(browser);
    const cards = async () => { // 小格子：狼人幾格、職業是哪些、平民幾格
      const x = await p.evaluate(() => ({ wolf: document.querySelectorAll('.pip.is-wolf').length, fill: document.querySelectorAll('.pip.is-fill').length, all: document.querySelectorAll('.pip').length, lit: [...document.querySelectorAll('.deck .card[aria-pressed="true"]')].map((e) => e.textContent) }));
      assert.equal(x.all, x.wolf + x.lit.length + x.fill); return `狼${x.wolf} ${x.lit.join('')} 民${x.fill}`;
    };
    const tapCard = (name) => p.press(`.deck .card:has-text("${name}")`);
    const set = () => p.evaluate(() => JSON.parse(localStorage.getItem('werewolf.settings')));
    assert.equal(await cards(), '狼1 預言家女巫 民3');
    const [minus, plus, less, more] = ['人數減一', '人數加一', '狼人數減一', '狼人數加一'].map((x) => `[aria-label="${x}"]`);
    assert.ok(await p.isDisabled(less)); await p.press(more); assert.equal(await cards(), '狼2 預言家女巫 民2'); assert.ok(await p.isDisabled(more), '狼人要比好人少');
    for (let i = 0; i < 6; i++) await p.press(plus); // 多按兩下，最多 10 人
    assert.equal(await cards(), '狼2 預言家女巫 民6'); assert.ok(await p.isDisabled(plus)); assert.equal(await p.locator('.name-row').count(), 10);
    for (let i = 0; i < 8; i++) await p.press(minus);
    assert.equal(await cards(), '狼1 預言家女巫 民1'); assert.ok(await p.isDisabled(minus)); assert.ok((await set()).rules.safeFirst, '4 人預設第一晚不殺人');
    // 狼人只比好人少一個：可以開始，但會先說一聲
    await p.press(plus); assert.equal(await p.textContent('.start-reason'), ''); await p.press(more);
    assert.ok((await p.textContent('.start-reason')).includes('第一個好人出局就結束')); assert.ok(await p.isEnabled('.start-bar .btn'));
    await p.press(minus); assert.equal(await p.textContent('.start-reason'), '');
    // 手感：一碰就壓下去，點很快也會壓著一下子，放開和滑出去都會彈回來，不會卡在按下去的樣子
    const down = () => p.locator('.is-down').count(); const mid = await p.mid('.start-bar .btn');
    await sleep(200); let up = await p.finger([mid], 0); await sleep(30); assert.equal(await down(), 1, '碰到沒有壓下去');
    const moving = await p.evaluate(() => [...new Set(document.getAnimations().filter((a) => a.effect?.target?.closest?.('.btn')).map((a) => a.transitionProperty))]);
    assert.deepEqual(moving, ['transform'], `按鈕只能移動，其他動畫 iPad 會掉格：${moving}`);
    await sleep(200); up = await p.finger([mid, [mid[0], mid[1] - 200]], 60).catch(() => up); await sleep(300); assert.equal(await down(), 0, '滑出去沒有彈回來'); await up(); await sleep(200); assert.equal(await down(), 0, '放開沒有彈回來');
    assert.ok(await p.isVisible('.deck'), '滑出去放開不能算按到');
    // 點職業牌：亮暗切換、說明跟著換；人不夠的不能開，加人以後就可以；重新整理還記得
    await tapCard('守衛'); assert.equal(await cards(), '狼1 預言家女巫 民1'); assert.ok(/6 人以上才能上場/.test(await p.textContent('.deck-note')));
    await tapCard('預言家'); assert.equal(await cards(), '狼1 女巫 民2'); assert.equal(await p.textContent('.deck-note b'), '預言家'); await tapCard('女巫'); assert.equal(await cards(), '狼1  民3'); assert.ok(await p.isEnabled('.start-bar .btn'));
    await p.press(plus); await p.press(plus); await tapCard('守衛'); await tapCard('獵人'); assert.equal(await cards(), '狼1 守衛獵人 民3'); assert.deepEqual((await set()).jobs, ['guard', 'hunter']);
    await p.reload(); await p.waitForSelector('.pip'); assert.equal(await cards(), '狼1 守衛獵人 民3');
    await p.press(minus); assert.equal(await cards(), '狼1  民4'); await p.press(plus); assert.equal(await cards(), '狼1 守衛獵人 民3');
    for (const x of ['預言家', '女巫', '守衛', '獵人']) await tapCard(x); await p.press(minus); await p.press(minus); assert.equal(await cards(), '狼1 預言家女巫 民1');
    // 名字：重複不能開始，空的會補回來，拖把手換順序
    await p.locator('.name-input').nth(0).fill('阿華'); await p.locator('.name-input').nth(1).fill('阿華');
    assert.ok(await p.isDisabled('.start-bar .btn')); assert.ok((await p.textContent('.start-reason')).includes('重複'));
    await p.locator('.name-input').nth(1).fill('  '); await p.locator('.name-input').nth(2).focus(); assert.equal(await p.locator('.name-input').nth(1).inputValue(), '玩家 2'); assert.ok(await p.isEnabled('.start-bar .btn'));
    // 用注音按 Enter 選字，不能跳到下一個人（Safari 會先說選完了，才送出 Enter）；沒在選字時按 Enter 才跳
    const enter = (keyCode, ime) => p.evaluate(([code, choosing]) => {
      const el = document.activeElement;
      if (choosing) for (const type of ['compositionstart', 'compositionend']) el.dispatchEvent(new CompositionEvent(type));
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: code, bubbles: true, cancelable: true }));
      return [...document.querySelectorAll('.name-input')].indexOf(document.activeElement);
    }, [keyCode, ime]);
    await p.locator('.name-input').nth(0).focus(); assert.equal(await enter(229, true), 0); assert.equal(await enter(13, true), 0); await sleep(150); assert.equal(await enter(13, false), 1);
    await p.key({ key: 'Enter', windowsVirtualKeyCode: 229, text: '\r' }); // 認不出來的 Enter 會變成換行
    assert.equal(await p.evaluate(() => [...document.querySelectorAll('.name-input')].indexOf(document.activeElement)), 2); assert.equal(await p.locator('.name-input').nth(1).inputValue(), '玩家 2');
    await p.evaluate(() => document.activeElement.blur()); await p.locator('.names').scrollIntoViewIfNeeded(); await sleep(200);
    const from = await p.mid('.drag-handle >> nth=0'); const to = await p.mid('.name-row >> nth=1');
    await (await p.finger([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], [from[0] + to[0] - (await p.mid('.name-row >> nth=0'))[0], to[1]]], 100))();
    assert.deepEqual((await set()).names.slice(0, 4), ['玩家 1', '阿華', '玩家 3', '玩家 4']); assert.equal(await p.locator('.dragging').count(), 0, '放開了還黏在手上');
    // 兩欄的排法：一路從第 1 格拖到第 4 格（在右邊那欄），再拖回第 2 格
    for (const [a, b, want] of [[1, 3, ['玩家 1', '玩家 2', '玩家 3', '阿華']], [3, 0, ['阿華', '玩家 2', '玩家 3', '玩家 4']], [0, 1, ['玩家 1', '阿華', '玩家 3', '玩家 4']]]) {
      const f = await p.mid(`.drag-handle >> nth=${a}`); const t = await p.mid(`.drag-handle >> nth=${b}`);
      await (await p.finger(Array.from({ length: 13 }, (_, i) => [f[0] + ((t[0] - f[0]) * i) / 12, f[1] + ((t[1] - f[1]) * i) / 12]), 60))();
      assert.deepEqual((await set()).names.slice(0, 4), want);
    }
    // 首頁拖過別人：號碼跟著換，名字不會不見
    await p.click('summary:has-text("座位")'); await p.locator('.seat-setup').scrollIntoViewIfNeeded(); await sleep(300);
    const c = await p.mid('.seat-setup');
    await (await p.finger([await p.mid('.seat >> nth=1 >> .seat-tag'), [c[0], c[1] - 150], [c[0] + 60, c[1] - 150]]))();
    assert.deepEqual((await set()).names.slice(0, 4), ['玩家 1', '玩家 2', '阿華', '玩家 4']);
    // 試聽、玩法、更新紀錄
    await p.press('.test-voice .btn'); await p.waitForFunction(() => document.querySelector('.caption-test').textContent.includes('我是主持人')); assert.ok(await p.evaluate(() => window.__voice) >= 1);
    await p.evaluate(() => scrollTo(0, 0)); await p.click('.btn-ghost'); assert.equal(await p.locator('.how-roles li').count(), 4);
    await sleep(350); await p.locator('.sheet-actions .btn').dblclick(); await sleep(100); assert.equal(await p.locator('.sheet, .curtain').count(), 0, '連點「知道了」不能變成開始');
    await p.click('.credit-version'); assert.ok(await p.isVisible('.changelog')); await p.keyboard.press('Escape'); assert.equal(await p.locator('.overlay').count(), 0);
    // 全部記得住，開始後名字是對的
    await p.reload(); assert.deepEqual((await set()).names.slice(0, 4), ['玩家 1', '玩家 2', '阿華', '玩家 4']); await sleep(600);
    await p.press('.start-bar .btn'); await p.waitForSelector('.handoff-num', { timeout: 6000 }); assert.equal((await stored(p)).game.players[2].name, '阿華');
    assert.deepEqual(p.errors, []);
    return '人數、狼人、牌、名字、座位、試聽、玩法、更新紀錄都正常，重新整理還記得';
  },

  async bugs(browser) {
    const start = async (screen, extra) => { const p = await open(browser, { game: save('WSTVVV', screen, extra) }); await go(p); await p.waitForSelector(`.screen-${screen.toLowerCase()}`); return p; };
    const parts = {
      async 選單不會卡死() { // 天亮時開著選單、確認視窗、玩法說明被打斷，回來選單還要打得開
        const p = await start('DAWN');
        for (const more of [null, 'text=結束這局', 'text=玩法說明', 'text=暫停']) {
          await p.click('.menu-btn'); if (more) { await sleep(350); await p.click(more); }
          await p.evaluate(() => { window.__hide(true); window.__hide(false); }); assert.equal(await p.locator('.overlay, .sheet, .pause').count(), 0, String(more));
          await go(p); await p.waitForSelector('.screen-dawn');
        }
        await p.click('.menu-btn'); await p.waitForSelector('.menu-panel', { timeout: 2000 }); assert.deepEqual(p.errors, []);
      },
      async 連點只算一次() {
        const p = await start('SPEAK'); await sleep(600); const b = await p.mid('.actions .btn');
        for (let i = 0; i < 4; i++) { await (await p.finger([b]))(); await sleep(180); }
        assert.equal((await stored(p)).game.speak.pos, 1, '連點跳過了一個人');
        await sleep(600); await (await p.finger([b]))(); assert.equal((await stored(p)).game.speak.pos, 2, '停一下再按要有反應');
        // 畫面卡住的時候連點：後面幾下晚了才輪到，也不能算
        const s0 = await start('SPEAK'); await sleep(600); const b0 = await s0.mid('.actions .btn');
        await s0.evaluate(() => document.querySelector('.actions .btn').addEventListener('click', () => { const end = performance.now() + 700; while (performance.now() < end); }, { once: true }));
        await s0.taps(b0, 3); await sleep(900);
        assert.equal((await stored(s0)).game.speak.pos, 1, '畫面卡住時連點，跳過了一個人');
        const q = await start('SPEAK', { speak: { order: [0, 1, 2, 3, 4, 5], pos: 5 } }); await sleep(600);
        const c = await q.locator('.actions .btn').boundingBox(); await q.mouse.dblclick(c.x + c.width * 0.75, c.y + c.height / 2);
        const s = await stored(q); assert.equal(s.screen, 'VOTING'); assert.equal(s.game.vote.ballots.length, 0, '連點變成棄票');
        const r = await start('VERDICT', { dead: [[0, 'vote']], verdict: { kind: 'out', id: 0, votes: 5 } });
        await r.waitForSelector('.actions:not(.is-hidden)', { timeout: 15000 }); await sleep(600); const d = await r.mid('.actions .btn');
        for (let i = 0; i < 5; i++) { await (await r.finger([[d[0] + 120, d[1]]]))(); await sleep(200); }
        assert.equal((await stored(r)).screen, 'RESULT', '連點直接開了新的一局');
      },
      async 連點選單和視窗不會按到別的() {
        const p = await start('VOTING'); await sleep(600);
        const twice = async (sel) => { const m = await p.mid(sel); for (let i = 0; i < 2; i++) { await (await p.finger([m]))(); await sleep(130); } await sleep(300); };
        await twice('.menu-btn'); assert.equal(await p.locator('.menu-panel').count(), 1, '連點「選單」變成別的');
        await twice('.menu-item >> nth=0'); assert.equal(await p.locator('.pause').count(), 1, '連點「暫停」馬上就解除了');
        await twice('.vote-btn >> nth=2'); assert.equal(await p.locator('.pause').count(), 0);
        assert.equal((await stored(p)).game.vote.ballots.length, 0, '解除暫停的連點變成投票');
        await sleep(300); await p.press('.vote-btn >> nth=2'); assert.equal((await stored(p)).game.vote.ballots.length, 1, '停一下再點要算票');
      },
      async 桌面空白處拖不到人() {
        const p = await start('SPEAK'); await sleep(600);
        const ghosts = await p.evaluate(() => {
          const over = (el, x, y) => { const q = el.getBoundingClientRect(); return x >= q.left - 2 && x <= q.right + 2 && y >= q.top - 2 && y <= q.bottom + 2; };
          let n = 0;
          for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 4) { const li = document.elementFromPoint(x, y)?.closest('.seat'); if (li && ![...li.children].some((el) => over(el, x, y))) n += 1; }
          return n;
        });
        assert.equal(ghosts, 0, `有 ${ghosts} 個地方看不到東西，卻拖得到人`);
      },
      async 女巫連點不會誤用藥() { // 「先不要」換成「救」的那一刻，連點不能按下去
        const p = await open(browser, { sec: 12, game: nightGame('witch', { wolfTarget: 5 }) });
        await go(p); await role(p, '女巫');
        await p.press('.night-seat >> nth=3'); await sleep(550); const b = await p.mid('.night-btn.is-quiet');
        for (let i = 0; i < 3; i++) { await (await p.finger([b]))(); await sleep(130); }
        const { night } = (await stored(p)).game; assert.deepEqual([did(night, 'save'), did(night, 'poison')], [null, null]);
        assert.ok(await p.locator('.night-btn:has-text("救 6 號")').count());
      },
      async 說到一半被打斷也看得到牌() { // 公開身分時，主持人還沒說到身分就切出去
        const p = await start('VERDICT', { dead: [[0, 'vote']], verdict: { kind: 'out', id: 0, votes: 5 }, rules: { reveal: true } }); await sleep(300);
        assert.equal(await p.locator('.out-card').count(), 0); await p.evaluate(() => { window.__hide(true); window.__hide(false); });
        await p.waitForSelector('.actions:not(.is-hidden)', { timeout: 9000 }); assert.equal(await p.locator('.out-card.is-wolf').count(), 1); assert.deepEqual(p.errors, []);
      },
      async 滑著放開不會吃掉下一次點擊() { // 手指很快滑過座位、晚上的號碼，接著按按鈕，第一下就要有反應
        const flick = async (p, sel, dx, dy) => { const [x, y] = await p.mid(sel); await (await p.finger([0, 1, 2, 3, 4].map((i) => [x + (dx * i) / 4, y + (dy * i) / 4])))(); };
        await Promise.all([0, 1, 2, 3].map(async () => {
          const p = await start('SPEAK', { rules: { talk: 0 } }); await sleep(600); await flick(p, '.seat >> nth=0 >> .seat-tag', 300, -120); await sleep(600);
          await p.press('.actions .btn'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('werewolf.state')).game.speak.pos === 1, null, { timeout: 2000 });
        }));
        await Promise.all([0, 1, 2, 3].map(async () => {
          const p = await open(browser, { sec: 12, game: nightGame('seer') }); await go(p); await role(p, '預言家'); await flick(p, '.night-seat >> nth=3', 60, 300); await sleep(300);
          await p.press('.night-btn'); await p.waitForFunction(() => /是(狼人|好人)$/.test(document.querySelector('.night-main').textContent), null, { timeout: 2000 });
        }));
      },
      async 關掉視窗的連點不會按到底下() {
        const p = await start('SPEAK'); await sleep(600);
        await pickMenu(p, 'text=玩法說明'); await sleep(350); await p.locator('.sheet-actions .btn').dblclick(); await sleep(50);
        assert.equal((await stored(p)).game.speak.pos, 0);
      },
      async 畫面打不開也救得回來() { // 不能留一片空白：可以重新打開，還是不行就放掉這一局
        const p = await open(browser, { game: save('WSTVVV', 'VOTING'), route: broken('js/ui/voting.js', 'const cap = ', "throw new Error('壞掉'); const cap = ") });
        await go(p); await p.waitForSelector('text=畫面打不開'); await sleep(650); await p.press('.btn >> text=重新打開');
        await p.waitForSelector('text=有一局還沒玩完'); await go(p); await p.waitForSelector('text=畫面打不開'); await sleep(650);
        await p.press('text=放棄這一局'); await p.waitForSelector('.screen-setup .deck'); assert.ok(p.errors.every((x) => x.includes('壞掉')), p.errors.join());
      },
      async 晚上出錯也會走完() { // 女巫的畫面壞掉，時間照走，天還是會亮
        const p = await open(browser, { sec: 6, game: nightGame('intro'), route: broken('js/ui/night.js', 'const b = board(phase);', "if (phase === 'witch') throw new Error('壞掉'); const b = board(phase);") });
        await go(p); await role(p, '狼人'); await role(p, '預言家'); await at(p, 'DAWN'); assert.ok(p.errors[0].includes('壞掉'), p.errors.join());
      },
      async 發身分後可以再看一次() { // 大家都看完、還沒天黑：可以；還有人沒看：不行
        const p = await start('DEALING'); await pickMenu(p, 'text=忘記身分'); await p.waitForSelector('.peek');
        const q = await start('DEALING', { dealing: { index: 2, seen: [true, true, false, false, false, false] } });
        await q.click('.menu-btn'); assert.equal(await q.locator('text=忘記身分').count(), 0);
      },
    };
    return runParts(parts);
  },

  async bare(browser) {
    const p = await open(browser, { size: 'phone', sec: 2, route: (x) => x.addInitScript(() => {
      const no = { configurable: true, get() { throw new DOMException('不給用', 'SecurityError'); } };
      for (const k of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) Object.defineProperty(window, k, no);
      for (const k of ['serviceWorker', 'wakeLock', 'vibrate']) delete Navigator.prototype[k];
      delete window.ResizeObserver;
    }) });
    const start = () => p.waitForSelector('.actions:not(.is-hidden) .btn-primary, .actions:not(.is-hidden) .btn', { timeout: 40000 }).then(() => sleep(650));
    await p.press('[aria-label="人數減一"]'); await p.locator('.name-input').nth(0).fill('阿明');
    await p.press('.start-bar .btn');
    for (let i = 1; i <= 5; i++) {
      await p.waitForFunction((n) => document.querySelector('.handoff-num')?.textContent === `${n} 號`, i, { timeout: 15000 }); await sleep(650);
      await p.press('.btn-light'); await p.waitForSelector('.note'); await sleep(500);
      await (await p.finger([await p.mid('.note-hint')], 400))(); await sleep(300); await p.press('text=看好了，傳給下一位');
    }
    await p.waitForSelector('text=開始天黑'); await sleep(1000); await p.press('text=開始天黑');
    await p.waitForSelector('.screen-dawn', { timeout: 60000 });
    await p.evaluate(() => { window.__hide(true); window.__hide(false); }); await go(p); // 切出去再回來，這局還在
    await start(); await p.press('.actions .btn'); await p.waitForSelector('.seat.is-current', { state: 'attached' });
    await pickMenu(p, 'text=結束這局'); await sleep(400); await p.click('.dialog .btn-primary');
    assert.equal(await p.locator('.person').count(), 5); assert.ok((await p.textContent('.people')).includes('阿明'));
    await sleep(1500); await p.press('text=再來一局'); await p.waitForSelector('.handoff-num'); assert.deepEqual(p.errors, []);
    return '不能存資料、沒有離線功能，還是能從首頁玩到結果頁，再來一局也正常';
  },

  async offline(browser) {
    const c = await browser.newContext(); const p = await c.newPage(); const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(BASE);
    await p.evaluate(async () => { await caches.open('who-is-undercover-v13'); await caches.open('werewolf-v0.9'); });
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
    const r = await p.evaluate(async () => { const keys = await caches.keys(); const mine = keys.find((k) => k.startsWith('werewolf-v') && k !== 'werewolf-v0.9'); const q = (await (await caches.open(mine)).keys()).map((x) => x.url); return { keys, voice: q.filter((x) => x.endsWith('.mp3')).length, font: q.filter((x) => x.endsWith('.woff2')).length }; });
    assert.ok(r.keys.includes('who-is-undercover-v13'), '不能刪別的遊戲的快取'); assert.equal(r.voice, VOICES); assert.equal(r.font, 4);
    await c.setOffline(true); await p.reload();
    p.on('console', (m) => errors.push(m.text()));
    await p.click('.test-voice .btn'); await p.waitForFunction(() => document.querySelector('.caption-test').textContent.includes('我是主持人'), null, { timeout: 15000 });
    await p.locator('.name-input').nth(0).fill('鑫'); // 比較少見的字在另一個字型檔
    await p.click('.start-bar .btn'); await p.waitForSelector('.handoff-num', { timeout: 15000 });
    assert.ok(await p.evaluate(() => document.fonts.check('700 100px "LXGW WenKai TC"', '鑫狼')), '斷網後少見的字沒有字型');
    await p.goto(`${BASE}preview/`); assert.equal(p.url(), BASE); await p.waitForSelector('.screen-resume', { timeout: 5000 }); // 斷網又開錯網址，也要回到遊戲
    assert.deepEqual(errors, []);
    return `斷網後可以打開並開始，語音 ${r.voice} 句、字型 ${r.font} 個都在快取裡`;
  },
  async update(browser) { // 自己開一個伺服器，把版本號換掉，當成又上線了一版
    let fake = null;
    const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
    const server = http.createServer((q, s) => {
      const f = path.join(__dirname, '..', q.url.split('?')[0].replace(/\/$/, '/index.html'));
      let body; try { body = fs.readFileSync(f); } catch { s.writeHead(404); s.end(); return; }
      if (fake && /(sw|version)\.js$/.test(f)) body = String(body).replace(/(werewolf-v|VERSION = ')[\d.]+/, `$1${fake}`);
      s.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); s.end(body);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const p = await (await browser.newContext()).newPage(); const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      const foot = (v) => p.waitForFunction((x) => document.querySelector('.credit')?.textContent.includes(`v${x}`), v, { timeout: 15000 });
      const publish = (v) => { fake = v; return p.evaluate(async () => { (await navigator.serviceWorker.getRegistration()).update(); }); };
      const saved = (v) => p.waitForFunction(async (x) => (await caches.keys()).join() === `werewolf-v${x}` && navigator.serviceWorker.controller?.state === 'activated', v, { timeout: 15000 });
      await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
      await p.reload(); await sleep(500); await publish('98.1'); await foot('98.1'); // 停在首頁：自己換好
      await sleep(800); await p.click('.start-bar .btn'); await p.waitForSelector('.handoff-num', { timeout: 6000 }); await p.evaluate(() => { window.__same = 1; });
      await publish('98.2'); await saved('98.2'); await sleep(500);
      assert.equal(await p.evaluate(() => window.__same), 1, '遊戲中被重新載入了');
      await pickMenu(p, 'text=回設定'); await sleep(400); await p.click('.dialog .btn-primary'); await foot('98.2');
      assert.equal(await p.evaluate(() => window.__same), undefined); await sleep(500);
      await p.click('.start-bar .btn'); await p.waitForSelector('.handoff-num', { timeout: 6000 }); assert.deepEqual(errors, []);
      return '停在首頁會自己換成新版，遊戲中不會被打斷，回首頁才換';
    } finally { server.closeAllConnections?.(); server.close(); }
  },
};

(async () => {
  const names = MODE === 'all' ? Object.keys(TESTS) : MODE.split(',');
  for (const name of names) {
    const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
    const t0 = Date.now();
    try { console.log(`  通過  ${name}：${await TESTS[name](browser)}（${Math.round((Date.now() - t0) / 1000)} 秒）`); } catch (e) {
      const line = /e2e\.cjs:(\d+)/.exec(e.stack.split('\n').find((x) => x.includes('e2e.cjs:')) || '')?.[1];
      console.log(`  失敗  ${name}（第 ${line} 行）：${e.message.split('\n').slice(0, 12).join('\n        ')}`);
      process.exitCode = 1;
      const pages = browser.contexts().flatMap((c) => c.pages()); // 每一頁當時的樣子
      await Promise.all(pages.map((p, i) => p.screenshot({ path: path.join(__dirname, 'screenshots', `e2e-${name}-${i}.png`) }).catch(() => {})));
    } finally { await browser.close(); }
  }
})();
