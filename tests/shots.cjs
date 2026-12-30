// 每個畫面在每種尺寸截圖，並檢查排版。先開伺服器：python3 -m http.server 8765
// 用法：node tests/shots.cjs [尺寸,尺寸|all] [畫面,畫面|all] [截圖資料夾] [網址]
// 尺寸和畫面的清單在 scenes.cjs，檢查的內容在 layout.cjs。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { NAMES, SIZES, SCENES } = require('./scenes.cjs');
const layoutProblems = require('./layout.cjs');
const speedUp = require('./speed.cjs');

const [, , sizes = 'all', scenes = 'all', DIR = path.join(__dirname, 'screenshots'), BASE = 'http://127.0.0.1:8765/'] = process.argv;
const K = 5; // 時間快轉幾倍
const PAGES = Number(process.env.PAGES || 5); // 同時開幾頁

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const pick = (list, all) => (list === 'all' ? Object.keys(all) : list.split(','));
  const jobs = pick(scenes, SCENES).flatMap((name) => pick(sizes, SIZES).map((size) => [size, name]));
  const total = jobs.length;
  const bad = [];
  const one = async (size, name) => {
    const [game, go, set = {}] = SCENES[name];
    const [width, height, safe = null] = SIZES[size];
    const c = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
    const p = await c.newPage();
    const say = (x) => bad.push(`${size} ${name}：${x}`);
    p.on('console', (m) => { if (!m.text().includes('blocked by Playwright')) say(`console ${m.text()}`); });
    p.on('pageerror', (e) => say(`例外 ${e.message}`));
    const cdp = await speedUp(p, K);
    if (safe) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 0, left: 0, ...safe } });
    await p.addInitScript(([g, names, s]) => {
      window.addEventListener('hushed', (e) => console.error(`吞掉的錯誤 ${e.detail?.stack || e.detail}`));
      if (g && !sessionStorage.x) { sessionStorage.x = 1; localStorage.setItem('werewolf.state', JSON.stringify(g)); }
      localStorage.setItem('werewolf.settings', JSON.stringify({ count: 6, names, ...s }));
    }, [game, NAMES, set]);
    try {
      await p.goto(BASE);
      await p.evaluate(() => document.fonts.ready);
      await p.waitForSelector('#app *');
      await new Promise((r) => setTimeout(r, 250));
      await go(p);
      (await p.evaluate(layoutProblems, { safe })).forEach(say);
    } catch (e) { say(`走不到：${e.message.split('\n')[0]}`); }
    await p.screenshot({ path: path.join(DIR, `${size}-${name}.png`) });
    await c.close();
  };
  await Promise.all(Array.from({ length: PAGES }, async () => { while (jobs.length) await one(...jobs.shift()); }));
  await browser.close();
  bad.forEach((b) => console.log(`  - ${b}`));
  console.log(bad.length ? `  失敗  ${bad.length} 個問題` : `  通過  ${total} 張截圖：沒有字被切掉、疊在一起或太小，按鈕都按得到，不用捲動`);
  process.exitCode = bad.length ? 1 : 0;
})();
