// 機器人：真的用觸控點畫面，從首頁玩到結果頁，玩很多局。時間快轉，正式的程式完全不改。
// 規則照規格另外寫一份（沒有用 js/game.js），每一步都跟畫面對答案。
// 途中會隨機重新整理、切到背景、長按暫停、轉螢幕、連點、點不能點的人、開選單、忘記身分、拖座位。
//
// 先開伺服器：python3 -m http.server 8765
// 用法：node tests/robot.cjs [幾局] [同時幾頁] [種子] [網址]      種子一樣，機器人的選擇就一樣（身分還是隨機的）
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const speedUp = require('./speed.cjs');
const layoutProblems = require('./layout.cjs');

const [, , GAMES = '40', PAGES = '5', SEED = '1', BASE = 'http://127.0.0.1:8765/'] = process.argv;
const K = Number(process.env.K || 20); // 時間快轉幾倍
const GUARD = 100; // 擋連點的時間改成這麼久（真的毫秒）
const STUCK_MS = 25000; // 畫面這麼久（真的時間）沒有往前走，就算卡住
const DIR = path.join(__dirname, 'screenshots');
// iPad Pro 11 吋直放和橫放。TURN=0 只用直放、TURN=1 只用橫放，中途不轉
const SCREENS = [[834, 1194], [1194, 834]].filter((_, i) => process.env.TURN == null || Number(process.env.TURN) === i);
const LABEL = { wolf: '狼人', seer: '預言家', witch: '女巫', guard: '守衛', hunter: '獵人', villager: '平民' };
const ID = Object.fromEntries(Object.entries(LABEL).map(([k, v]) => [v, k]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function random(seed) { // 可以重現的亂數
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (n) => Math.floor(next() * n), pick: (a) => a[Math.floor(next() * a.length)], chance: (p) => next() < p };
}

/** 在網頁裡跑：把畫面上看得到的東西整理出來。 */
function look() {
  const $ = (q, from = document) => from.querySelector(q);
  const all = (q, from = document) => [...from.querySelectorAll(q)];
  const text = (q, from) => $(q, from)?.textContent.trim() ?? null;
  const at = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
  const btn = (el) => ({ text: el.textContent.trim(), off: el.disabled || getComputedStyle(el).visibility === 'hidden', ...at(el) });
  const main = $('#app main');
  const gate = !!$('.screen-resume');
  const saved = JSON.parse(localStorage.getItem('werewolf.state') || 'null');
  const over = $('.pause') ? 'pause' : $('.overlay-menu') ? 'menu' : $('.overlay') ? 'dialog' : $('.sheet') ? 'howto' : $('.peek') ? 'peek' : null;
  const layer = $('.pause') || $('.overlay') || $('.sheet') || $('.peek') || main;
  return {
    screen: gate ? 'gate' : (main?.className.match(/screen-(\w+)/) || [])[1] ?? null,
    over,
    saved: saved?.screen,
    phase: saved?.game?.night?.phase,
    title: document.title,
    url: location.pathname + location.search + location.hash,
    caps: window.__caps.splice(0),
    clicks: window.__clicks,
    all: (layer?.innerText || '').replace(/\s+/g, ' '),
    round: text('.round-label'),
    btns: layer ? all('button', layer).filter((b) => !b.matches('.night-seat, .vote-btn')).map(btn) : [],
    role: text('.night-role'),
    open: !!$('.screen-night .lid.is-open'),
    lines: all('.night-main, .night-sub').map((x) => x.textContent),
    seats: all('.night-seat').map((b) => ({ off: b.disabled, out: b.classList.contains('is-out'), on: b.classList.contains('is-picked'), ...at(b) })),
    votes: all('.vote-btn', layer || document).map((b) => ({ n: Number(text('.vote-num', b)), off: b.disabled, marks: all('.vote-stamp', b).length, self: !$('.vote-self', b)?.hidden, ...at(b) })),
    voter: text('.vote-voter'),
    note: $('.note') ? { to: text('.note-to'), open: $('.note').classList.contains('open'), role: text('.note-word'), ...at($('.note')) } : null,
    ring: all('.seatmap .seat').map((s) => ({ out: s.classList.contains('is-out'), now: s.classList.contains('is-current'), stamp: text('.seat-stamp', s), ...at($('.seat-tag', s)) })),
    center: all('.ring-center p').filter((p) => !p.hidden).map((p) => p.textContent).filter(Boolean),
    out: $('.out-slip') ? { num: text('.out-num'), votes: text('.out-votes'), card: text('.out-card .card-name') } : null,
    done: [text('.done-title'), text('.done-sub')],
    result: $('.result-title') ? {
      title: text('.result-title'),
      people: all('.person').map((p) => [text('.card-name', p), text('.person-fate', p)]),
      story: all('.story-item').map((s) => [text('.story-round', s), ...all('.story-list > div', s).map((d) => d.textContent)]),
    } : null,
    scroll: document.documentElement.scrollHeight - innerHeight,
    size: [innerWidth, innerHeight],
  };
}

class Robot {
  constructor(browser, no) {
    this.browser = browser;
    this.no = no;
    this.rnd = random(Number(SEED) * 1000 + no);
    this.trail = []; // 最近做了什麼，出錯時印出來
    this.lost = []; // 點了卻沒有收到的按鈕
  }

  fail(why) { throw new Error(why); }
  check(ok, why) { if (!ok) this.fail(why); }

  async open() {
    const { rnd } = this;
    this.ctx = await this.browser.newContext({ hasTouch: true, serviceWorkers: 'block', viewport: { width: 820, height: 1092 } });
    this.page = await this.ctx.newPage();
    this.noise = [];
    this.page.on('console', (m) => { if (!m.text().includes('blocked by Playwright')) this.noise.push(`console：${m.text()}`); });
    this.page.on('pageerror', (e) => this.noise.push(`例外：${e.message}`));
    await speedUp(this.page, K);
    // 擋連點的時間不能跟著縮成二十分之一，不然機器人點得再快也會超過
    await this.page.route('**/js/config.js', async (r) => r.fulfill({ contentType: 'text/javascript', body: (await (await r.fetch()).text()).replace(/(TAP_GUARD_MS|RESULT_GUARD_MS) = \d+/g, `$1 = ${GUARD * K}`) }));
    this.cdp = await this.ctx.newCDPSession(this.page);
    const n = 4 + rnd.int(7);
    this.names = Array.from({ length: n }, (_, i) => rnd.pick(['', '小', '大', '阿']) + '明華美雄凱芳志春佩安'[i] + (rnd.chance(0.12) ? '名字很長很長的人' : ''));
    // JOBS=seer,witch,guard 指定要開哪些職業（空的就是都不開）；不給就隨機
    const want = process.env.JOBS == null ? ['seer', 'witch', 'guard', 'hunter'].filter(() => rnd.chance(0.65)) : process.env.JOBS.split(',').filter(Boolean);
    this.jobs = want.filter((r) => n >= 6 || !['guard', 'hunter'].includes(r)); // 人不夠就算打開了也沒有
    this.set = {
      jobs: want,
      count: n,
      names: this.names,
      wolves: 1 + rnd.int(Math.ceil(n / 2) - 1),
      rules: { reveal: rnd.chance(0.5), safeFirst: rnd.chance(0.35), speed: 'fast', talk: rnd.pick([0, 30, 60]) },
    };
    await this.page.addInitScript((s) => {
      if (!sessionStorage.robot) { sessionStorage.robot = 1; localStorage.setItem('werewolf.settings', JSON.stringify(s)); }
      window.addEventListener('hushed', (e) => console.error(`吞掉的錯誤 ${e.detail?.stack || e.detail}`));
      // 瀏覽器真的收到幾次點擊
      window.__clicks = 0;
      window.addEventListener('click', () => { window.__clicks += 1; }, true);
      // 主持人每說一句（字幕換一句）就記下來
      window.__caps = [];
      let last = '';
      new MutationObserver(() => {
        const c = document.querySelector('.caption:not(.vote-hint)');
        const t = c ? c.textContent : '';
        if (t !== last) { last = t; if (t) window.__caps.push(t); }
      }).observe(document, { childList: true, subtree: true, characterData: true });
      // 假裝切到背景
      let hidden = false;
      Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
      window.__hide = (v) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')); };
    }, this.set);
    await this.turn();
    await this.page.goto(BASE);
    this.url = null;
  }

  async turn() { const [width, height] = this.rnd.pick(SCREENS); await this.page.setViewportSize({ width, height }); }
  touch(type, x, y) { return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); }
  /** 連點的話一次送出去，電腦再忙也是很快的連點。 */
  tap(p, times = 1) { return Promise.all(Array.from({ length: times }, () => [this.touch('touchStart', p.x, p.y), this.touch('touchEnd')]).flat()); }

  /** 點下去會跳出視窗的話，等它畫出來、0.3 秒的保護也過去，再點裡面的東西（快轉後只剩 15 毫秒）。 */
  async tapOpen(p) { await this.tap(p); await sleep(300 / K + 70); }

  /** 看一眼畫面，順便檢查一定要成立的事。 */
  async look() {
    const ui = await this.page.evaluate(look);
    this.caps.push(...ui.caps);
    for (const c of ui.caps) { const who = ID[c.split('請睜眼')[0]]; if (who && c.includes('請睜眼')) this.called.add(who); } // 主持人今晚真的叫過誰
    this.url = this.url || ui.url;
    this.check(!this.noise.length, `不該有的訊息 ${this.noise.join('、')}`);
    this.check(ui.title === '狼人殺' && ui.url === this.url, `標題或網址變了 ${ui.title} ${ui.url}`);
    this.check(!/undefined|NaN|null|\[object/.test(ui.all), `畫面上有怪字 ${ui.all.slice(0, 80)}`);
    if (!['setup', 'result'].includes(ui.screen) && ui.screen) this.check(ui.scroll <= 1, `${ui.screen} 可以上下捲 ${ui.scroll}px`);
    if (ui.screen === 'gate' && ui.saved === 'NIGHT' && !ui.over) this.check(ui.all.trim() === '繼續', `晚上的「繼續」頁多了字：${ui.all}`);
    if (ui.screen === 'night' && !ui.role && ui.phase !== 'intro') this.check(/^(天黑，請閉眼。|\S+請閉眼。)?\s*長按暫停$/.test(ui.all.trim()) || /請睜眼/.test(ui.all), `眼睛閉著卻有字：${ui.all}`);
    const mark = [ui.screen, ui.over, ui.role, ui.center.join(), ui.voter, ui.btns.length, ui.all.length].join('|');
    if (mark !== this.mark) { this.mark = mark; this.moved = Date.now(); }
    this.check(Date.now() - this.moved < STUCK_MS, `卡住了：${ui.screen} ${ui.over || ''} ${ui.all.slice(0, 60)}`);
    return ui;
  }

  /** 一直看到 ok(ui) 成立。中途被打斷（出現「繼續」）就先按繼續。 */
  async until(ok, why) {
    for (;;) {
      const ui = await this.look();
      if (ok(ui)) return ui;
      if (ui.screen === 'gate') { await this.resume(ui); return null; }
      void why;
      await sleep(12);
    }
  }

  btn(ui, name) { return ui.btns.find((b) => !b.off && (typeof name === 'string' ? b.text === name : name.test(b.text))); }

  /** 點一顆按鈕，直到畫面真的換了。三成的機率連點。 */
  async press(name, gone) {
    const times = name !== '收回上一票' && this.rnd.chance(0.3) ? 2 + this.rnd.int(3) : 1;
    this.trail.push(`按「${name}」x${times}`);
    let before = -1; // 點下去之前收到幾次
    for (let i = 0; ; i++) {
      const ui = await this.look();
      if (gone(ui)) return ui;
      if (ui.screen === 'gate' && name !== '繼續') { await this.resume(ui); return null; }
      if (ui.over === 'dialog') { // 重新整理後語音還在載，好了會自己往下走
        this.check(/^主持人的語音還沒載完/.test(ui.all), `不該有的視窗：${ui.all}`);
        await sleep(20);
        continue;
      }
      const b = this.btn(ui, name);
      if (b && i % 12 === 0) { // 剛換畫面的連點保護會擋掉第一下，過一下再點
        if (ui.clicks === before) this.lost.push(name); // 不是被擋掉，是瀏覽器根本沒送出來
        before = ui.clicks;
        await this.tap(b, times);
      }
      await sleep(12);
    }
  }

  async resume(ui) {
    const guarded = ['NIGHT', 'DAWN'].includes(ui.saved);
    this.check(guarded ? same(ui.btns.map((b) => b.text), ['繼續']) : same(ui.btns.map((b) => b.text), ['放棄', '繼續']), `「繼續」頁的按鈕不對：${ui.btns.map((b) => b.text)}`);
    if (ui.saved === 'NIGHT' && ui.phase === 'guard') this.night.guard = null;
    if (ui.saved === 'NIGHT' && ui.phase === 'wolf') this.night.wolf = null; // 從狼人階段開頭重來，沒算數的選擇要清掉
    this.caps = [];
    await this.press('繼續', (x) => x.screen !== 'gate');
  }

  /** 隨機搗亂。回傳 true 是畫面可能換了，要重新看。 */
  async mess(ui, where) {
    const { rnd } = this;
    if (!rnd.chance(this.wild)) return false;
    const what = rnd.pick(['reload', 'hide', 'turn', 'layout', ...(where === 'night' ? ['hold'] : ['menu', 'howto', 'pause', 'peek', 'peek', 'drag', 'mute'])]);
    this.trail.push(`搗亂 ${what}`);
    this.messed[what] = (this.messed[what] || 0) + 1;
    if (what === 'reload') { await this.page.reload(); this.caps = []; await this.gateNow(); return true; }
    if (what === 'hide') {
      await this.page.evaluate(() => { window.__hide(true); window.__hide(false); });
      const now = await this.look();
      if (['night', 'dawn'].includes(ui.screen)) this.check(now.screen === 'gate' || now.saved !== ui.saved, `切到背景回來，${ui.screen} 沒有收起來`);
      return true;
    }
    if (what === 'turn') { await this.turn(); await sleep(60); return true; }
    if (what === 'layout') {
      if (where === 'night' && !ui.open) return false;
      await sleep(350); // 等進場動畫跑完
      const problems = async () => (await this.page.evaluate(layoutProblems)).filter((b) => !(this.dragged && b.startsWith('座位疊')) && !/caption|疊在一起：(seat|night)|應該剛好/.test(b));
      let bad = await problems();
      if (bad.length) { await sleep(400); bad = await problems(); } // 電腦忙的時候動畫會慢，隔一下還在才算
      const now = await this.look();
      if (now.screen === ui.screen && now.role === ui.role && now.open === ui.open) this.check(!bad.length, `排版 ${ui.size.join('x')} ${ui.screen}：${bad.slice(0, 4).join('；')}`);
      return true;
    }
    if (what === 'hold') {
      const b = ui.btns.find((x) => x.text === '長按暫停');
      await this.touch('touchStart', b.x, b.y);
      await sleep(1000 / K + 90);
      await this.touch('touchEnd');
      const now = await this.look();
      this.check(now.screen === 'gate' || now.saved !== 'NIGHT', '長按暫停沒有反應');
      return true;
    }
    if (what === 'drag') {
      if (!['words', 'speak', 'tiebreak'].includes(ui.screen)) return false;
      const id = rnd.int(ui.ring.length);
      const s = ui.ring[id];
      const cx = ui.ring.reduce((t, r) => t + r.x, 0) / ui.ring.length;
      const cy = ui.ring.reduce((t, r) => t + r.y, 0) / ui.ring.length;
      const a = rnd.next() * 6.28;
      await this.touch('touchStart', s.x, s.y);
      await this.touch('touchMove', cx + Math.sin(a) * 90, cy + Math.cos(a) * 90);
      await this.touch('touchMove', cx + Math.sin(a) * 100, cy + Math.cos(a) * 100);
      await this.touch('touchEnd');
      this.dragged = true;
      const now = await this.look();
      this.check(same(now.ring.map((r) => [r.out, r.now]), ui.ring.map((r) => [r.out, r.now])), '拖動座位後，輪到的人變了');
      return true;
    }
    // 其他都從選單進去
    const menu = this.btn(ui, '選單');
    if (!menu) return false;
    await this.tapOpen(menu);
    const m = await this.look();
    if (m.over !== 'menu') return true; // 剛好換畫面，沒開成
    const want = { menu: '關閉選單', howto: /^玩法說明/, pause: /^暫停/, peek: /^忘記身分/, mute: /主持人/ }[what];
    const item = this.btn(m, want);
    if (what === 'peek' && !item) { this.check(ui.screen === 'dealing', '選單裡沒有「忘記身分」'); await this.tap(this.btn(m, '關閉選單')); return true; }
    this.check(item, `選單裡找不到 ${want}`);
    this.check(!(what === 'peek' && ui.screen === 'dealing' && this.seen < this.names.length), '還有人沒看過身分，卻可以用「忘記身分」');
    await this.tapOpen(item);
    if (what === 'pause') { const p = await this.look(); this.check(p.over === 'pause', '沒有暫停'); await this.tap({ x: 100, y: 100 }); }
    if (what === 'howto') { const p = await this.look(); this.check(p.over === 'howto', '玩法說明沒打開'); await this.tap(p.btns[p.btns.length - 1]); }
    if (what === 'mute') { this.muted = !this.muted; if (this.muted) { await this.tapOpen(this.btn(await this.look(), '選單')); const m2 = await this.look(); const on = this.btn(m2, /打開主持人/); if (on) { await this.tap(on); this.muted = false; } } }
    if (what === 'peek') await this.peek();
    const end = await this.look();
    this.check(!end.over, `${what} 關不掉`);
    return true;
  }

  async peek() {
    const { rnd } = this;
    const p = await this.look();
    this.check(p.over === 'peek' && p.votes.length === this.names.length, '「忘記身分」沒有列出每個人');
    if (rnd.chance(0.2)) { await sleep(GUARD + 30); await this.tap(this.btn(p, '取消')); return; }
    const id = rnd.int(this.names.length);
    await this.tap(p.votes[id]);
    const ask = await this.look();
    this.check(ask.all.includes(`${id + 1} 號`), '「忘記身分」交接給錯人');
    await sleep(GUARD + 30);
    await this.tap(this.btn(ask, /^我是/));
    const role = await this.readNote();
    this.check(role === this.roles[id], `忘記身分：${id + 1} 號看到 ${role}，應該是 ${this.roles[id]}`);
    await sleep(GUARD + 30);
    await this.tap(this.btn(await this.look(), /放回桌上/));
    for (let i = 0; i < 100 && (await this.look()).over; i++) await sleep(10);
  }

  /** 按住紙條看身分，再放開。放開後一定要立刻蓋回去。 */
  async readNote() {
    const ui = await this.look();
    this.check(ui.note && !ui.note.open, '紙條一開始就是打開的');
    this.check(!this.btn(ui, /看好了/), '還沒看就可以傳給下一位');
    const p = { x: ui.note.x + ui.note.w * 0.2, y: ui.note.y + ui.note.h * 0.3 };
    await this.touch('touchStart', p.x, p.y);
    const held = await this.look();
    this.check(held.note.open, '按住紙條沒有打開');
    if (this.rnd.chance(0.3)) { await this.touch('touchMove', ui.note.x, ui.note.y - ui.note.h); this.check(!(await this.look()).note.open, '手指移出去紙條還開著'); }
    await this.touch('touchEnd');
    this.check(!(await this.look()).note.open, '放開後紙條還開著');
    return ID[held.note.role];
  }

  async gateNow() { for (let i = 0; i < 200; i++) { const ui = await this.look(); if (ui.screen === 'gate') { await this.resume(ui); return; } if (ui.screen === 'setup' || ui.screen === 'result') return; await sleep(10); } this.fail('重新整理後沒有看到「繼續」'); }

  // ---------- 規則：照規格另外寫 ----------
  alive() { return this.roles.map((_, i) => i).filter((i) => !this.dead[i]); }
  living(role) { return this.alive().some((i) => this.roles[i] === role); }
  winner() {
    const w = this.alive().filter((i) => this.roles[i] === 'wolf').length;
    if (w === 0) return 'good';
    return w >= this.alive().length - w ? 'wolf' : null;
  }
  clockwise(from, only = this.alive()) { const n = this.roles.length; return Array.from({ length: n }, (_, k) => (from + k) % n).filter((i) => only.includes(i)); }
  safeNight() { return this.set.rules.safeFirst && this.round === 1; }

  // ---------- 一局 ----------
  async play() {
    Object.assign(this, { roles: [], dead: {}, round: 0, night: null, potions: { save: true, poison: true }, hadDeath: false, story: [], caps: [], called: new Set(), missed: 0, seen: 0, moved: Date.now(), messed: this.messed || {}, dragged: false, muted: false });
    this.wild = this.rnd.pick([0, 0.02, 0.06]);
    await this.press('開始', (ui) => ui.screen === 'dealing');
    await this.deal();
    for (;;) {
      await this.nightTime();
      if (await this.dawnTime()) break;
      const out = await this.voteTime();
      if (await this.afterVote(out)) break;
      this.check(this.round < 30, '玩了 30 天還沒結束');
    }
    await this.resultPage();
  }

  async deal() {
    const n = this.names.length;
    for (let i = 0; i < n; i++) {
      for (let done = false; !done;) {
        let ui = await this.until((x) => x.screen === 'dealing' && (this.btn(x, /^我是/) || x.center.length), '交接');
        if (!ui) continue;
        if (ui.center.length || !ui.all.includes(`${i + 1} 號`)) { this.check(this.seen > i, `應該輪到 ${i + 1} 號看身分：${ui.all.slice(0, 60)}`); break; }
        if (await this.mess(ui, 'deal')) continue;
        ui = await this.press(/^我是/, (x) => x.note);
        if (!ui) continue;
        this.check(ui.note.to === `${i + 1} 號${this.names[i]}`, `紙條寫的是 ${ui.note.to}，應該是 ${i + 1} 號`);
        const role = await this.readNote();
        this.check(role, '紙條上沒有身分');
        this.roles[i] = role;
        this.seen = i + 1;
        if (this.rnd.chance(this.wild)) { this.trail.push('看完重新整理'); await this.page.reload(); this.caps = []; await this.gateNow(); done = true; continue; }
        await this.press('看好了，傳給下一位', (x) => x.note?.to !== `${i + 1} 號${this.names[i]}`);
        done = true;
      }
    }
    const count = (r) => this.roles.filter((x) => x === r).length;
    this.check(count('wolf') === this.set.wolves && ['seer', 'witch', 'guard', 'hunter'].every((r) => count(r) === (this.jobs.includes(r) ? 1 : 0)) && this.roles.length === n, `身分數量不對：${this.roles}`);
    for (;;) {
      const ui = await this.until((x) => x.screen === 'dealing' && x.center.length && this.btn(x, '開始天黑'), '天黑前');
      if (!ui || await this.mess(ui, 'ready')) continue;
      this.caps = [];
      this.newNight();
      const next = await this.press('開始天黑', (x) => x.screen === 'night');
      if (next) return;
    }
  }

  newNight() { this.round += 1; this.called = new Set(); this.lastGuard = this.night?.guard ?? null; this.night = { guard: null, wolf: null, saved: false, poison: null, seen: null }; }

  async nightTime() {
    const { rules } = this.set;
    const want = ['guard', 'wolf', 'witch', 'seer'].filter((r) => r === 'wolf' || this.jobs.includes(r)).filter((r) => !rules.reveal || this.living(r));
    this.trail.push(`第 ${this.round} 晚 ${want}`);
    let turn = 0;
    for (;;) {
      const ui = await this.look();
      if (ui.screen === 'gate') { await this.resume(ui); if (ui.saved === 'NIGHT') turn = Math.max(0, want.indexOf(ui.phase)); continue; }
      if (ui.screen === 'dawn' || (ui.screen !== 'night' && ui.saved !== 'NIGHT')) break;
      if (await this.mess(ui, 'night')) continue;
      if (ui.role && ui.open) {
        const role = ID[ui.role];
        while (role !== want[turn] && role !== want[turn - 1] && this.called.has(want[turn])) { turn += 1; this.missed += 1; } // 主持人叫過了，是機器人在忙別的沒看到
        this.check(role === want[turn] || role === want[turn - 1], `現在應該叫 ${want[turn]}，畫面是 ${role}`);
        if (role === want[turn]) { turn += 1; await this.act(role); await this.finish(role); }
      }
      await sleep(12);
    }
    while (turn < want.length && this.called.has(want[turn])) { turn += 1; this.missed += 1; }
    this.check(turn === want.length, `晚上只叫了 ${turn} 個角色，應該是 ${want}`);
    const { guard, wolf, saved, poison } = this.night;
    const by = {};
    if (wolf != null && saved === (guard === wolf)) by[wolf] = 'wolf'; // 都沒有，或是又救又守
    if (poison != null) by[poison] = by[poison] ? 'both' : 'poison';
    this.fresh = Object.keys(by).map(Number).sort((a, b) => a - b);
    this.story.push({ night: this.round, ...this.night, fresh: this.fresh, witch: this.living('witch'), seer: this.living('seer'), guarding: this.living('guard') });
    for (const id of this.fresh) this.dead[id] = { by: by[id], round: this.round };
    this.trail.push(`守 ${guard} 狼選 ${wolf} 救 ${saved} 毒 ${poison} 查 ${this.night.seen} → 出局 ${this.fresh}`);
  }

  /** 畫面上可以點的號碼要跟規則一樣。 */
  can(ui, ids, who) { this.check(same(ui.seats.map((s, i) => (s.off ? -1 : i)).filter((i) => i >= 0), ids), `${who}可以點的號碼不對：${ui.seats.map((s) => (s.off ? 0 : 1)).join('')}，應該是 ${ids.map((i) => i + 1)}`); }

  /** 點號碼，看畫面有沒有選到。時間剛好到的話就沒選到，不算錯。 */
  async seat(ui, id, shown) { await this.tap(ui.seats[id]); const now = await this.look(); return now.role === ui.role && now.lines[0] === shown ? now : null; }

  /** 做完按按鈕，要馬上換下一個。有時候故意不按，等時間跑完；出局的角色沒有人按。 */
  async finish(role) {
    if (!this.living(role) || this.rnd.chance(0.3)) return;
    for (let i = 0; i < 40; i++) {
      const ui = await this.look();
      if (ID[ui.role] !== role || !ui.open) return;
      const b = this.btn(ui, /^(確定|好了|空刀|不守|不查|不用藥)$/);
      if (b) { this.finished = (this.finished || 0) + 1; await this.tap(b); }
      await sleep(30);
    }
    const ui = await this.look();
    this.check(ID[ui.role] !== role || !ui.open || !this.btn(ui, /^(確定|好了|空刀|不守|不查|不用藥)$/), `${role} 按了做完，卻沒有換人`);
  }

  async act(role) {
    const { rnd, night } = this;
    let ui = await this.look();
    if (ID[ui.role] !== role || !ui.seats.length) return;
    this.check(same(ui.seats.map((s) => s.out), this.roles.map((_, i) => !!this.dead[i])), '出局的人標示不對');
    const me = this.roles.indexOf(role);
    if (!this.living(role)) { this.check(ui.lines[0] === '無人行動', `已經出局的 ${role} 應該是無人行動：${ui.lines}`); this.can(ui, [], role); return; }
    if (this.safeNight() && role !== 'seer') { this.check(ui.lines[0] === '第一晚不殺人', `第一晚不殺人：${ui.lines}`); this.can(ui, [], role); return; }
    const off = ui.seats.findIndex((s) => s.off);
    if (off >= 0 && rnd.chance(0.5)) { await this.tap(ui.seats[off], 2); const now = await this.look(); if (now.role === ui.role) this.check(same(now.lines, ui.lines), `點了不能點的 ${off + 1} 號，畫面卻變了：${now.lines}`); }

    if (role === 'guard') {
      const last = this.lastGuard;
      const ids = this.alive().filter((i) => i !== last);
      this.can(ui, ids, '守衛');
      this.check(ui.lines[1] === (last != null && !this.dead[last] ? `昨晚守過 ${last + 1} 號，不能連守` : '不選就是不守') || night.guard != null, `守衛的提示不對：${ui.lines}`);
      const times = rnd.pick([0, 1, 1, 1, 2, 4]);
      for (let i = 0; i < times; i++) {
        const id = rnd.pick(ids);
        ui = await this.seat(ui, id, `守 ${id + 1} 號`);
        if (!ui) return;
        night.guard = id;
      }
      if (times && rnd.chance(0.1)) { await this.tap(this.btn(ui, '取消')); ui = await this.look(); if (ui.role === '守衛' && ui.lines[0] === '選一個人守') night.guard = null; }
      return;
    }

    if (role === 'wolf') {
      this.can(ui, this.alive(), '狼人');
      const times = rnd.pick([0, 1, 1, 1, 2, 4]);
      for (let i = 0; i < times; i++) {
        const id = rnd.pick(this.alive());
        ui = await this.seat(ui, id, `${id + 1} 號`);
        if (!ui) return;
        night.wolf = id;
      }
      if (times && rnd.chance(0.1)) { const b = this.btn(ui, '取消'); await this.tap(b); ui = await this.look(); if (ui.role === '狼人' && ui.lines[0] === '選一個人') night.wolf = null; }
      return;
    }

    const others = this.alive().filter((i) => i !== me);
    if (role === 'witch') {
      if (night.saved || night.poison != null) { this.can(ui, [], '用過藥的女巫'); this.check(/已經/.test(ui.lines[0]), `用過藥了，畫面卻是 ${ui.lines}`); return; }
      this.can(ui, this.potions.poison ? others : [], '女巫');
      const firstKill = this.round === (this.set.rules.safeFirst ? 2 : 1);
      const blocked = night.wolf === me && !firstKill;
      if (this.potions.save) {
        this.check(ui.lines[0] === (night.wolf == null ? '今晚沒有人被殺' : `今晚被殺的是 ${night.wolf + 1} 號`), `女巫看到的不對：${ui.lines}，狼人選 ${night.wolf}`);
        this.check(!!this.btn(ui, /^救/) === (night.wolf != null && !blocked), `女巫能不能救不對：${ui.btns.map((b) => b.text)}`);
        this.check(ui.lines.includes('不能自救') === blocked, `不能自救的提示不對：${ui.lines}`);
      } else this.check(!/被殺/.test(ui.all), `解藥用掉了還看得到誰被殺：${ui.lines}`);
      const plan = rnd.pick(['none', 'save', 'save', 'poison', 'poison', 'cancel']);
      if (plan === 'save' && this.potions.save && night.wolf != null && !blocked) {
        await this.tap(this.btn(ui, /^救/), rnd.pick([1, 3]));
        const now = await this.look();
        if (now.role === '女巫' && now.lines[0] === '已經用了解藥') { night.saved = true; this.potions.save = false; this.can(now, [], '救過人的女巫'); }
      } else if (plan !== 'none' && plan !== 'save' && this.potions.poison) {
        let id;
        for (let i = 0; i < rnd.pick([1, 2]); i++) { id = rnd.pick(others); ui = await this.seat(ui, id, `毒 ${id + 1} 號？`); if (!ui) return; }
        if (plan === 'cancel' && rnd.chance(0.5)) return; // 沒按確定就不算
        await this.tap(this.btn(ui, plan === 'cancel' ? '先不要' : '確定下毒'), rnd.pick([1, 3]));
        const now = await this.look();
        if (now.role === '女巫' && now.lines[0] === `已經對 ${id + 1} 號下毒`) { night.poison = id; this.potions.poison = false; this.can(now, [], '下過毒的女巫'); }
        else if (plan === 'cancel' && now.role === '女巫') this.can(now, others, '按了先不要的女巫');
      }
      return;
    }

    if (night.seen != null) { this.check(ui.lines[0] === `${night.seen + 1} 號是${this.roles[night.seen] === 'wolf' ? '狼人' : '好人'}`, `查過的結果不見了：${ui.lines}`); this.can(ui, [], '查過的預言家'); return; }
    this.can(ui, others, '預言家');
    if (rnd.chance(0.2)) return;
    let id;
    for (let i = 0; i < rnd.pick([1, 1, 3]); i++) { id = rnd.pick(others); ui = await this.seat(ui, id, `${id + 1} 號`); if (!ui) return; }
    if (rnd.chance(0.1)) return; // 選了沒按查驗
    await this.tap(this.btn(ui, '查驗'), rnd.pick([1, 3]));
    const now = await this.look();
    if (now.role !== '預言家' || now.lines[0] === `${id + 1} 號`) return;
    this.check(now.lines[0] === `${id + 1} 號是${this.roles[id] === 'wolf' ? '狼人' : '好人'}`, `查驗結果不對：${now.lines}，他是 ${this.roles[id]}`);
    night.seen = id;
  }

  async dawnTime() {
    const { reveal } = this.set.rules;
    const role = (i) => (reveal ? [`他的身分是${LABEL[this.roles[i]]}。`] : []);
    const f = this.fresh;
    const say = ['天亮了，請睜眼。', ...(!f.length ? ['昨晚是平安夜，沒有人出局。'] : f.length === 1 ? [`昨晚出局的是 ${f[0] + 1} 號。`, ...role(f[0])] : ['昨晚有兩個人出局。', ...f.flatMap((i) => [`${i + 1} 號。`, ...role(i)])])];
    const gun = f.find((i) => this.roles[i] === 'hunter' && this.dead[i].by === 'wolf') ?? null;
    let win = this.winner();
    let words = f.length && !this.hadDeath && !win;
    const next = gun != null ? '獵人開槍' : win ? '看結果' : words ? '留遺言' : '開始發言';
    for (;;) {
      const ui = await this.until((x) => x.screen === 'dawn' && this.btn(x, /^(看結果|留遺言|開始發言|獵人開槍)$/), '天亮');
      if (!ui) continue;
      const from = this.caps.lastIndexOf(say[0]);
      this.check(same(this.caps.slice(from), say), `天亮念的不對：${this.caps.slice(from).join('')}，應該是 ${say.join('')}`);
      this.check(this.btn(ui, next), `天亮後應該是「${next}」：${ui.btns.map((b) => b.text)}`);
      this.table(ui);
      if (await this.mess(ui, 'dawn')) continue;
      this.caps = [];
      if (!await this.press(next, (x) => x.screen !== 'dawn')) continue;
      break;
    }
    if (gun != null) { win = await this.shoot(gun, (w) => (w ? '看結果' : this.hadDeath ? '開始發言' : '留遺言')); words = !this.hadDeath && !win; }
    if (f.length) this.hadDeath = true;
    if (win) return true;
    if (words) await this.talk('words', f, () => '開始發言');
    this.first = f.length ? this.clockwise((f[0] + 1) % this.roles.length)[0] : null;
    return false;
  }

  /** 獵人開槍：選一個活著的人，或不開槍，或放到時間到。回傳現在誰贏了。 */
  async shoot(id, after) {
    const { rnd } = this;
    const { reveal } = this.set.rules;
    const plan = rnd.pick(['shoot', 'shoot', 'shoot', 'skip', 'late']);
    const targets = this.alive();
    let target = null;
    let began = null;
    this.caps = [];
    for (;;) {
      const ui = await this.until((x) => x.screen === 'outact' && (x.votes.length || x.center.length), '獵人');
      if (!ui) continue;
      if (ui.center.length) { this.check(plan === 'late' || target != null, '還沒選，獵人就做完了'); break; }
      began = began || Date.now();
      this.check(ui.voter?.startsWith(`${id + 1} 號`), `應該是 ${id + 1} 號開槍，畫面是 ${ui.voter}`);
      this.check(same(ui.votes.map((v) => v.n - 1), targets), `獵人可以帶走的人不對：${ui.votes.map((v) => v.n)}`);
      if (plan !== 'late' && await this.mess(ui, 'outact')) continue;
      if (plan === 'late') { await sleep(20); continue; }
      if (plan === 'skip') { target = 'skip'; if (await this.press('不開槍', (x) => x.screen === 'outact' && x.center.length)) break; target = null; continue; }
      const t = rnd.pick(targets);
      await this.tap(ui.votes.find((v) => v.n === t + 1));
      const now = await this.look();
      const ok = this.btn(now, `帶走 ${t + 1} 號`);
      if (now.screen !== 'outact' || !ok) continue; // 保護時間內，或又被點掉了
      target = t;
      if (await this.press(`帶走 ${t + 1} 號`, (x) => x.screen === 'outact' && x.center.length)) break;
      if ((await this.look()).votes.length) target = null;
    }
    // 真的帶走了誰，看畫面；要嘛是選的人，要嘛時間到了沒有人
    const shown = await this.until((x) => x.screen === 'outact' && x.center.length, '獵人公布');
    if (target === 'skip') target = null;
    if (shown && shown.center[0].includes('沒有開槍')) { this.check(target == null || Date.now() - began > (20000 / K) * 0.8, '按了帶走，卻變成沒有開槍'); target = null; } else if (shown) this.check(shown.center.includes(`${target + 1} 號`), `帶走的人不對：${shown.center}，應該是 ${target + 1} 號`);
    this.trail.push(`${id + 1} 號獵人帶走 ${target == null ? '沒有人' : target + 1}`);
    if (target != null) this.dead[target] = { by: 'shot', round: this.round };
    this.story.push({ gun: true, day: this.round, id, target });
    const win = this.winner();
    const say = target == null ? ['獵人沒有開槍。'] : [`${target + 1} 號出局。`, ...(reveal ? [`他的身分是${LABEL[this.roles[target]]}。`] : [])];
    for (;;) {
      const ui = await this.until((x) => x.screen === 'outact' && this.btn(x, /^(看結果|留遺言|開始發言)$/), '獵人做完');
      if (!ui) continue;
      this.check(this.btn(ui, after(win)), `開槍後應該是「${after(win)}」：${ui.btns.map((b) => b.text)}`);
      this.check(same(this.caps.slice(-say.length), say), `獵人之後念的不對：${this.caps.slice(-3)}，應該是 ${say}`);
      this.table(ui);
      if (await this.mess(ui, 'outact')) continue;
      this.caps = [];
      if (await this.press(after(win), (x) => x.screen !== 'outact')) break;
      if ((await this.look()).screen !== 'outact') break;
    }
    return win;
  }

  /** 圓桌：出局的人都蓋章；有公開身分的話章上是身分。 */
  table(ui) {
    const { reveal } = this.set.rules;
    const want = this.roles.map((r, i) => (!this.dead[i] ? null : reveal ? LABEL[r] : '出局'));
    this.check(same(ui.ring.map((s) => s.stamp), want), `圓桌上的章不對：${ui.ring.map((s) => s.stamp)}，應該是 ${want}`);
  }

  /** 輪流說話：遺言、發言、平票。每一位都要對，連點不能跳過人。 */
  async talk(screen, order, after) {
    for (let i = 0; i < order.length;) {
      const ui = await this.until((x) => x.screen === screen && x.center.length, screen);
      if (!ui) continue;
      const now = ui.ring.findIndex((s) => s.now);
      this.check(now === order[i], `${screen} 應該輪到 ${order[i] + 1} 號，畫面是 ${now + 1} 號`);
      this.check(ui.center.includes(`${order[i] + 1} 號`), `桌子中間不是 ${order[i] + 1} 號：${ui.center}`);
      this.table(ui);
      if (await this.mess(ui, screen)) continue;
      if (this.rnd.chance(0.05)) await sleep(400);
      const last = i === order.length - 1;
      const b = ui.btns.find((x) => /下一位|說完了|開始投票|重新投票/.test(x.text));
      this.check(b.text.includes(last ? after() : '下一位'), `第 ${i + 1} 位的按鈕不對：${b.text}`);
      const next = await this.press(b.text, (x) => x.screen !== screen || x.ring.findIndex((s) => s.now) !== now);
      if (next) i += 1;
      else { const again = await this.look(); if (again.screen !== screen) return; if (again.ring.findIndex((s) => s.now) !== now) i += 1; }
    }
  }

  async voteTime() {
    if (this.first == null) { // 平安夜：隨機一個活著的人開始
      const ui = await this.until((x) => x.screen === 'speak' && x.ring.some((s) => s.now), '發言');
      this.first = (ui || await this.until((x) => x.screen === 'speak' && x.ring.some((s) => s.now), '發言')).ring.findIndex((s) => s.now);
      this.check(!this.dead[this.first], '平安夜從出局的人開始發言');
    }
    await this.talk('speak', this.clockwise(this.first), () => '開始投票');
    this.late = false;
    const one = await this.ballot(this.alive(), false);
    if (one.kind !== 'tie') return one;
    await this.talk('tiebreak', this.clockwise(this.first, one.top), () => '重新投票');
    return this.ballot(one.top, true);
  }

  async ballot(targets, again) {
    const { rnd } = this;
    const order = this.clockwise(this.first);
    const cast = [];
    const mood = rnd.pick(['any', 'any', 'one', 'skip', 'split']); // 亂投、集中投、大多棄票、故意平票
    const hot = rnd.pick(targets);
    while (cast.length < order.length) {
      const ui = await this.until((x) => x.screen === 'voting' && x.votes.length, '投票');
      if (!ui) continue;
      const me = order[cast.length];
      this.check(ui.voter?.startsWith(`${me + 1} 號`), `應該輪到 ${me + 1} 號投票，畫面是 ${ui.voter}`);
      this.check(same(ui.votes.filter((v) => !v.off).map((v) => v.n - 1), targets), `可以投的人不對：${ui.votes.filter((v) => !v.off).map((v) => v.n)}，應該是 ${targets.map((t) => t + 1)}`);
      this.check(same(ui.votes.map((v) => v.marks), ui.votes.map((v) => cast.filter((c) => c === v.n - 1).length)), '章的數量跟票數不一樣');
      if (await this.mess(ui, 'voting')) continue;
      if (cast.length && rnd.chance(0.06)) { this.trail.push('收回上一票'); cast.pop(); const n = cast.length; await this.press('收回上一票', (x) => x.voter?.startsWith(`${order[n] + 1} 號`)); continue; }
      const t = mood === 'one' ? hot : mood === 'skip' && rnd.chance(0.85) ? null : mood === 'split' ? targets[cast.length % Math.min(2, targets.length)] : rnd.chance(0.12) ? null : rnd.pick(targets);
      const b = t == null ? this.btn(ui, /^棄票/) : ui.votes.find((v) => v.n === t + 1);
      const last = cast.length === order.length - 1;
      await this.tap({ x: b.x + b.w * (rnd.next() - 0.5) * 0.8, y: b.y + b.h * (rnd.next() - 0.5) * 0.7 });
      const now = await this.look();
      if (now.screen === 'voting' && now.voter === ui.voter) continue; // 剛換畫面的保護時間，這一下不算
      if (now.screen === 'gate') continue;
      cast.push(t);
      if (now.screen === 'voting') this.check(same(now.votes.map((v) => v.marks), now.votes.map((v) => cast.filter((c) => c === v.n - 1).length)), `投 ${t == null ? '棄票' : `${t + 1} 號`}，章蓋到別人身上`);
      if (last && now.screen === 'voting' && rnd.chance(0.15)) { // 最後一票開票前還可以反悔
        const undo = this.btn(now, '收回上一票');
        await this.tap(undo);
        const back = await this.look();
        this.late = back.screen !== 'voting'; // 手太慢，已經開票了，可能按到下一頁的按鈕
        if (back.screen === 'voting' && back.voter?.startsWith(`${me + 1} 號`)) cast.pop();
      }
    }
    const count = targets.map((t) => cast.filter((c) => c === t).length);
    const max = Math.max(...count);
    const top = max ? targets.filter((_, i) => count[i] === max) : [];
    const kind = !top.length ? 'nobody' : top.length === 1 ? 'out' : again ? 'tie_again' : 'tie';
    this.trail.push(`投票 ${cast.map((c) => (c == null ? '棄' : c + 1))} → ${kind} ${top.map((t) => t + 1)}`);
    this.story.push({ day: this.round, again, kind, id: kind === 'out' ? top[0] : null, order, cast });
    return { kind, top, max, id: top[0] };
  }

  async afterVote({ kind, id, max }) {
    const { reveal } = this.set.rules;
    if (kind === 'out') this.dead[id] = { by: 'vote', round: this.round };
    const gun = kind === 'out' && this.roles[id] === 'hunter';
    let win = this.winner();
    const next = gun ? '獵人開槍' : win ? '看結果' : kind === 'out' ? '留遺言' : '天黑';
    for (;;) {
      const ui = await this.until((x) => (x.screen === 'verdict' ? this.btn(x, /^(看結果|留遺言|天黑|獵人開槍)$/) : this.late && x.screen !== 'voting'), '開票');
      if (!ui) continue;
      if (ui.screen !== 'verdict') { if (next === '天黑') this.newNight(); break; }
      this.check(this.btn(ui, next), `開票後應該是「${next}」：${ui.btns.map((b) => b.text)}`);
      if (kind === 'out') this.check(same([ui.out?.num, ui.out?.votes, ui.out?.card], [`${id + 1} 號`, `${max} 票`, reveal ? LABEL[this.roles[id]] : null]), `出局的紙條不對：${JSON.stringify(ui.out)}`);
      else this.check(same(ui.done, ['沒有人出局', kind === 'nobody' ? '大家都棄票' : '又是平票']), `沒人出局的字不對：${ui.done}`);
      if (await this.mess(ui, 'verdict')) continue;
      if (next === '天黑') { this.newNight(); this.caps = []; }
      if (await this.press(next, (x) => x.screen !== 'verdict')) break;
      if (next === '天黑' && (await this.look()).saved !== 'NIGHT') this.round -= 1;
    }
    if (gun) win = await this.shoot(id, (w) => (w ? '看結果' : '留遺言'));
    if (win) return true;
    if (kind === 'out') { this.newNight(); this.caps = []; await this.talk('words', [id], () => '天黑'); }
    return false;
  }

  async resultPage() {
    const ui = await this.until((x) => x.screen === 'result' && x.result, '結果');
    const { title, people, story } = ui.result;
    const win = this.winner();
    this.check(title === { good: '好人獲勝', wolf: '狼人獲勝' }[win], `結果不對：${title}，應該是 ${win}`);
    const fate = (i) => { const d = this.dead[i]; return !d ? '活到最後' : { wolf: `第 ${d.round} 晚被狼人殺`, poison: `第 ${d.round} 晚被毒`, both: `第 ${d.round} 晚被殺又被毒`, shot: `第 ${d.round} 天被帶走`, vote: `第 ${d.round} 天投票出局` }[d.by]; };
    this.check(same(people, this.roles.map((r, i) => [LABEL[r], fate(i)])), `結果頁的人不對：${JSON.stringify(people)}`);
    const n = (i) => `${i + 1} 號`;
    const want = this.story.map((s) => {
      if (s.night) {
        const safe = this.set.rules.safeFirst && s.night === 1;
        return [`第 ${s.night} 晚${s.fresh.length ? `${s.fresh.map(n).join('、')}出局` : '平安夜'}`,
          ...(this.jobs.includes('guard') ? [`守衛${!s.guarding ? '已出局' : safe ? '不能守人' : s.guard == null ? '沒有守人' : `守了 ${n(s.guard)}`}`] : []),
          `狼人${safe ? '第一晚不殺人' : s.wolf == null ? '空刀' : `選了 ${n(s.wolf)}`}`,
          ...(!this.jobs.includes('witch') ? [] : [`女巫${!s.witch ? '已出局' : safe ? '不能用藥' : s.saved ? `救了 ${n(s.wolf)}` : s.poison != null ? `毒了 ${n(s.poison)}` : '沒有用藥'}`]),
          ...(!this.jobs.includes('seer') ? [] : [`預言家${!s.seer ? '已出局' : s.seen == null ? '沒有查驗' : `查 ${n(s.seen)}，是${this.roles[s.seen] === 'wolf' ? '狼人' : '好人'}`}`])];
      }
      if (s.gun) return [`第 ${s.day} 天獵人${s.target == null ? '沒有開槍' : `${n(s.target)}出局`}`, `${n(s.id)}${s.target == null ? '沒有帶走人' : `帶走 ${n(s.target)}`}`];
      const got = [...new Set(s.cast)].map((t) => [t, s.order.filter((_, i) => s.cast[i] === t)]).sort((a, b) => (a[0] == null) - (b[0] == null) || b[1].length - a[1].length || a[0] - b[0]);
      return [`第 ${s.day} 天${s.again ? '重新投票' : '投票'}${{ out: `${n(s.id)}出局`, tie: '平票，再投一次', tie_again: '又平票，沒有人出局', nobody: '全部棄票，沒有人出局' }[s.kind]}`,
        ...got.map(([t, by]) => `${t == null ? `棄票 ${by.length} 票` : `${n(t)} ${by.length} 票`}${by.map((v) => v + 1).join('、')} 號投的`)];
    });
    for (let i = 0; i < Math.max(want.length, story.length); i++) this.check(same(story[i], want[i]), `整局經過第 ${i + 1} 格不對：${JSON.stringify(story[i])}，應該是 ${JSON.stringify(want[i])}`);
    if (this.rnd.chance(0.3)) { const bad = await this.page.evaluate(layoutProblems); this.check(!bad.length, `結果頁排版 ${ui.size.join('x')}：${bad.slice(0, 4).join('；')}`); }
    if (this.rnd.chance(0.2)) { await this.page.reload(); const again = await this.until((x) => x.screen, '重新整理'); this.check(again.screen === 'result' && again.result.title === title, '結果頁重新整理後不見了'); }
  }
}

(async () => {
  const total = Number(GAMES);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const t0 = Date.now();
  const wins = {};
  const messed = {};
  const failed = [];
  const lost = [];
  let next = 0;
  let days = 0;
  let missed = 0;
  const work = async () => {
    while (next < total) {
      const r = new Robot(browser, next++);
      try {
        await r.open();
        await r.play();
        missed += r.missed;
        wins[r.winner()] = (wins[r.winner()] || 0) + 1;
        days += r.round;
        // 同一批人再來一局：上一局的東西不能留下來
        if (r.rnd.chance(0.25)) { r.trail.push('再來一局'); r.press = ((press) => function first(name, gone) { this.press = press; return press.call(this, '再來一局', gone); })(r.press); await r.play(); }
        else { await r.press('回設定', (ui) => ui.screen === 'setup'); }
      } catch (e) {
        failed.push(r.no);
        console.log(`  失敗  第 ${r.no} 局（${r.names?.length} 人）：${e.message.split('\n')[0]}\n        ${r.trail.slice(-9).join(' → ')}`);
        fs.mkdirSync(DIR, { recursive: true });
        await r.page?.screenshot({ path: path.join(DIR, `robot-${r.no}.png`) }).catch(() => {});
      }
      for (const [k, v] of Object.entries(r.messed || {})) messed[k] = (messed[k] || 0) + v;
      lost.push(...r.lost);
      await r.ctx?.close().catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(total, Number(PAGES)) }, work));
  await browser.close();
  console.log(`  ${failed.length ? '失敗' : '通過'}  機器人玩了 ${total} 局、${days} 天，失敗 ${failed.length} 局（好人贏 ${wins.good || 0}、狼人贏 ${wins.wolf || 0}），${Math.round((Date.now() - t0) / 1000)} 秒`);
  console.log(`        搗亂：${Object.entries(messed).map(([k, v]) => `${k} ${v}`).join('、') || '沒有'}`);
  console.log(`        點了沒收到：${lost.length ? lost.join('、') : '0 次'}`);
  console.log(`        主持人叫了、機器人在忙沒看到：${missed} 次`);
  process.exitCode = failed.length ? 1 : 0;
})();
